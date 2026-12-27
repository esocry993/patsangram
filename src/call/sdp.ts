// Telegram clients describe the channels of a call in JSON, a browser speaks SDP.
export type Codec = {
  id: number
  name: string
  clockrate: number
  channels: number
  parameters: Record<string, string>
  feedbackTypes: { type: string; subtype: string }[]
}
// One stream of one side: whoever sends it, offers it.
export type Content = {
  type: "audio" | "video"
  ssrc: string
  ssrcGroups?: { semantics: string; ssrcs: string[] }[]
  payloadTypes?: Codec[]
  rtpExtensions?: { id: number; uri: string }[]
}
export type Setup = {
  ufrag: string
  pwd: string
  renomination?: boolean
  fingerprints: { hash: string; setup: string; fingerprint: string }[]
}
export type Section = {
  kind: string
  mid: string
  rejected: boolean
  direction: string
  lines: string[]
  content?: Content
}

const wanted = /^(opus|vp8|vp9|h264|h265|av1|rtx)$/i
// These name the sections of one side and mean nothing for the other.
const local = /sdes:(mid|rtp-stream-id|repaired-rtp-stream-id)$/

const value = (lines: string[], name: string) =>
  lines.find((l) => l.startsWith(`a=${name}:`))?.slice(name.length + 3)
const values = (lines: string[], name: string) =>
  lines
    .filter((l) => l.startsWith(`a=${name}:`))
    .map((l) => l.slice(name.length + 3))

function codecs(lines: string[]) {
  const list: Codec[] = []
  for (const line of values(lines, "rtpmap")) {
    const [, id, name, clockrate, channels] =
      /^(\d+) ([^/]+)\/(\d+)(?:\/(\d+))?/.exec(line) ?? []
    if (!id || !wanted.test(name)) continue
    const parameters: Record<string, string> = {}
    for (const raw of values(lines, "fmtp"))
      if (raw.startsWith(id + " "))
        for (const pair of raw.slice(id.length + 1).split(";")) {
          const [key, ...rest] = pair.trim().split("=")
          if (rest.length) parameters[key] = rest.join("=")
        }
    list.push({
      id: Number(id),
      name,
      clockrate: Number(clockrate),
      channels: Number(channels ?? 0),
      parameters,
      feedbackTypes: values(lines, "rtcp-fb")
        .filter((l) => l.startsWith(id + " "))
        .map((l) => {
          const [type, ...rest] = l.slice(id.length + 1).split(" ")
          return { type, subtype: rest.join(" ") }
        }),
    })
  }
  // A repair stream is useless without the stream it repairs.
  return list.filter(
    (c) =>
      c.name.toLowerCase() !== "rtx" ||
      list.some((x) => String(x.id) === c.parameters.apt),
  )
}

export function parse(sdp: string) {
  const [head, ...rest] = sdp.split(/\r?\n(?=m=)/)
  const session = head.split(/\r?\n/)
  const sections = rest.map((text): Section => {
    const lines = text.split(/\r?\n/).filter(Boolean)
    const [, kind, port] = /^m=(\w+) (\d+)/.exec(lines[0]) ?? []
    const ssrcs = [
      ...new Set(values(lines, "ssrc").map((l) => l.split(" ")[0])),
    ]
    const direction =
      lines
        .find((l) => /^a=(sendrecv|sendonly|recvonly|inactive)$/.test(l))
        ?.slice(2) ?? "sendrecv"
    const media = kind === "audio" || kind === "video"
    return {
      kind,
      mid: value(lines, "mid") ?? "",
      rejected: port === "0",
      direction,
      lines,
      content: media
        ? {
            type: kind as "audio" | "video",
            ssrc: ssrcs[0] ?? "",
            ssrcGroups: values(lines, "ssrc-group").map((l) => {
              const [semantics, ...list] = l.split(" ")
              return { semantics, ssrcs: list }
            }),
            payloadTypes: codecs(lines),
            rtpExtensions: values(lines, "extmap")
              .map((l) => {
                const [id, uri] = l.split(" ")
                return { id: parseInt(id), uri }
              })
              .filter((e) => !local.test(e.uri)),
          }
        : undefined,
    }
  })
  const all = session.concat(sections.flatMap((s) => s.lines))
  const [hash, fingerprint] = (value(all, "fingerprint") ?? "").split(" ")
  return {
    sections,
    setup: {
      ufrag: value(all, "ice-ufrag") ?? "",
      pwd: value(all, "ice-pwd") ?? "",
      hash,
      fingerprint,
    },
  }
}

export type Part = {
  mid: string
  kind: string
  // How the other side sees the stream.
  direction: "sendonly" | "recvonly" | "inactive" | "sendrecv"
  content?: Content
  rejected?: boolean
  // The first line of a rejected section has to name some format.
  format?: string
}
const clean = (s: unknown) => String(s).replace(/[\r\n]/g, "")

// A description as if it had come from the other side.
export function build(
  parts: Part[],
  setup: Setup,
  role: string,
  version: number,
) {
  const live = parts.filter((p) => !p.rejected)
  const out = [
    "v=0",
    `o=- 7${"0".repeat(12)}1 ${version} IN IP4 127.0.0.1`,
    "s=-",
    "t=0 0",
    `a=group:BUNDLE ${live.map((p) => p.mid).join(" ")}`,
    "a=extmap-allow-mixed",
    "a=msid-semantic: WMS *",
  ]
  const print = setup.fingerprints[0]
  for (const p of parts) {
    if (p.rejected) {
      out.push(
        p.format!.replace(/^(m=\w+) \d+/, "$1 0"),
        "c=IN IP4 0.0.0.0",
        `a=mid:${p.mid}`,
        "a=inactive",
      )
      continue
    }
    const transport = [
      "c=IN IP4 0.0.0.0",
      `a=ice-ufrag:${clean(setup.ufrag)}`,
      `a=ice-pwd:${clean(setup.pwd)}`,
      "a=ice-options:trickle",
      `a=fingerprint:${clean(print.hash)} ${clean(print.fingerprint)}`,
      `a=setup:${role}`,
      `a=mid:${p.mid}`,
    ]
    if (p.kind === "application") {
      out.push(
        "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
        ...transport,
        "a=sctp-port:5000",
        "a=max-message-size:262144",
      )
      continue
    }
    const c = p.content!
    const list = c.payloadTypes ?? []
    out.push(
      `m=${p.kind} 9 UDP/TLS/RTP/SAVPF ${list.map((x) => x.id).join(" ")}`,
      ...transport,
      ...(c.rtpExtensions ?? []).map((e) => `a=extmap:${e.id} ${clean(e.uri)}`),
      `a=${p.direction}`,
      "a=rtcp-mux",
      "a=rtcp-rsize",
    )
    for (const x of list) {
      out.push(
        `a=rtpmap:${x.id} ${clean(x.name)}/${x.clockrate}${p.kind === "audio" && x.channels > 1 ? "/" + x.channels : ""}`,
        ...(x.feedbackTypes ?? []).map((f) =>
          `a=rtcp-fb:${x.id} ${clean(f.type)} ${clean(f.subtype)}`.trimEnd(),
        ),
      )
      const pairs = Object.entries(x.parameters ?? {})
      if (pairs.length)
        out.push(
          `a=fmtp:${x.id} ${pairs.map(([k, v]) => clean(k) + "=" + clean(v)).join(";")}`,
        )
    }
    if (p.direction === "sendonly") {
      const groups = c.ssrcGroups ?? []
      const ssrcs = new Set(
        [c.ssrc, ...groups.flatMap((g) => g.ssrcs)].map(clean),
      )
      out.push(
        `a=msid:s${p.mid} t${p.mid}`,
        ...groups.map(
          (g) =>
            `a=ssrc-group:${clean(g.semantics)} ${g.ssrcs.map(clean).join(" ")}`,
        ),
        ...[...ssrcs].map((s) => `a=ssrc:${s} cname:c${p.mid}`),
      )
    }
  }
  return out.join("\r\n") + "\r\n"
}
