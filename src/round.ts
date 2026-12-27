import { mp4, type Frame, type Track } from "./mp4"

export const SIDE = 384
const RATE = 30
const LIMIT = 60
const video = {
  codec: "avc1.42E01E",
  width: SIDE,
  height: SIDE,
  bitrate: 1_100_000,
  framerate: RATE,
  latencyMode: "realtime" as const,
  avc: { format: "avc" as const },
}

// Records a square video with sound. Telegram takes only H.264 in MP4.
export class RoundRecorder {
  private stopped = false
  private timer = 0
  private frames: Frame[] = []
  private sounds: Frame[] = []
  private videoConfig = new Uint8Array()
  private audioConfig = new Uint8Array()
  private audioCodec: "aac" | "opus" = "aac"
  private channels = 1
  private rate = 48000
  private started = 0
  private encoder: VideoEncoder
  private speech?: AudioEncoder
  private reader?: ReadableStreamDefaultReader<AudioData>
  private count = 0
  private context?: AudioContext
  error?: unknown

  private constructor(
    private stream: MediaStream,
    private view: HTMLVideoElement,
    readonly canvas: HTMLCanvasElement,
  ) {
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        const description = meta?.decoderConfig?.description
        if (description) this.videoConfig = copy(description)
        this.frames.push({
          data,
          time: chunk.timestamp,
          key: chunk.type === "key",
        })
      },
      error: (e) => (this.error = e),
    })
  }

  static async open(canvas: HTMLCanvasElement) {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: RATE },
      },
      audio: { channelCount: 1 },
    })
    try {
      const view = document.createElement("video")
      view.muted = true
      view.playsInline = true
      view.srcObject = stream
      await view.play()
      canvas.width = canvas.height = SIDE
      const self = new RoundRecorder(stream, view, canvas)
      const { supported } = await VideoEncoder.isConfigSupported(video)
      if (!supported) throw Error("codec")
      self.encoder.configure(video)
      await self.listen()
      self.started = performance.now()
      self.draw()
      self.timer = window.setInterval(() => self.draw(), 1000 / RATE)
      return self
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop())
      throw e
    }
  }
  get seconds() {
    return this.started
      ? Math.min(LIMIT, (performance.now() - this.started) / 1000)
      : 0
  }
  private draw() {
    if (this.stopped || this.seconds >= LIMIT) return
    const { videoWidth: w, videoHeight: h } = this.view
    const side = Math.min(w, h)
    if (!side) return
    this.canvas
      .getContext("2d")!
      .drawImage(
        this.view,
        (w - side) / 2,
        (h - side) / 2,
        side,
        side,
        0,
        0,
        SIDE,
        SIDE,
      )
    // A slow machine skips frames, the sound does not wait for them.
    if (this.encoder.encodeQueueSize > 8) return
    const frame = new VideoFrame(this.canvas, {
      timestamp: Math.round((performance.now() - this.started) * 1000),
    })
    this.encoder.encode(frame, { keyFrame: this.count++ % (RATE * 2) === 0 })
    frame.close()
  }
  private async listen() {
    const track = this.stream.getAudioTracks()[0]
    if (!track) return
    if (!("MediaStreamTrackProcessor" in window)) return this.hear()
    const processor = new (
      window as unknown as {
        MediaStreamTrackProcessor: new (o: { track: MediaStreamTrack }) => {
          readable: ReadableStream<AudioData>
        }
      }
    ).MediaStreamTrackProcessor({ track })
    this.reader = processor.readable.getReader()
    const { value: first } = await this.reader.read()
    if (!first) return
    this.channels = Math.min(2, first.numberOfChannels)
    this.rate = first.sampleRate
    const base = {
      sampleRate: this.rate,
      numberOfChannels: this.channels,
      bitrate: 64000,
    }
    const aac = { ...base, codec: "mp4a.40.2" }
    // The system may have no AAC encoder, Telegram plays Opus as well.
    const opus = { ...base, codec: "opus" }
    const good = (await AudioEncoder.isConfigSupported(aac)).supported
    this.audioCodec = good ? "aac" : "opus"
    this.speech = new AudioEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        const description = meta?.decoderConfig?.description
        if (description) this.audioConfig = copy(description)
        this.sounds.push({ data, time: chunk.timestamp, key: true })
      },
      error: (e) => (this.error = e),
    })
    this.speech.configure(good ? aac : opus)
    first.close()
    void this.pump()
  }
  // The same through Web Audio: Safari gives the sound of a track only to workers.
  private async hear() {
    if (!window.AudioEncoder) throw Error("codec")
    const context = new AudioContext()
    this.context = context
    this.channels = 1
    this.rate = context.sampleRate
    this.speech = new AudioEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        const description = meta?.decoderConfig?.description
        if (description) this.audioConfig = copy(description)
        this.sounds.push({ data, time: chunk.timestamp, key: true })
      },
      error: (e) => (this.error = e),
    })
    const base = { sampleRate: this.rate, numberOfChannels: 1, bitrate: 64000 }
    const aac = { ...base, codec: "mp4a.40.2" }
    const good = (await AudioEncoder.isConfigSupported(aac)).supported
    this.audioCodec = good ? "aac" : "opus"
    this.speech.configure(good ? aac : { ...base, codec: "opus" })
    const source = context.createMediaStreamSource(this.stream)
    const ear = context.createScriptProcessor(2048, 1, 1)
    let heard = 0
    ear.onaudioprocess = (e) => {
      if (this.stopped || !this.started || this.seconds >= LIMIT) return
      const data = new Float32Array(e.inputBuffer.getChannelData(0))
      const sound = new AudioData({
        format: "f32-planar",
        sampleRate: this.rate,
        numberOfFrames: data.length,
        numberOfChannels: 1,
        timestamp: Math.round((heard / this.rate) * 1e6),
        data,
      })
      heard += data.length
      this.speech!.encode(sound)
      sound.close()
    }
    source.connect(ear)
    ear.connect(context.destination)
    await context.resume()
  }
  private async pump() {
    let origin: number | undefined
    for (;;) {
      const { value, done } = await this.reader!.read()
      if (done || !value) return
      if (!this.stopped && this.started && this.seconds < LIMIT) {
        // The clock of the sound starts together with the first picture.
        origin ??=
          value.timestamp -
          Math.round((performance.now() - this.started) * 1000)
        const data = new Float32Array(value.numberOfFrames)
        const plane = new AudioData({
          format: "f32-planar",
          sampleRate: value.sampleRate,
          numberOfFrames: value.numberOfFrames,
          numberOfChannels: this.channels,
          timestamp: Math.max(0, value.timestamp - origin),
          data: (() => {
            const all = new Float32Array(value.numberOfFrames * this.channels)
            for (let c = 0; c < this.channels; c++) {
              value.copyTo(data, { planeIndex: c, format: "f32-planar" })
              all.set(data, c * value.numberOfFrames)
            }
            return all
          })(),
        })
        this.speech!.encode(plane)
        plane.close()
      }
      value.close()
    }
  }
  close() {
    this.stopped = true
    clearInterval(this.timer)
    this.stream.getTracks().forEach((t) => t.stop())
    this.view.srcObject = null
    void this.reader?.cancel().catch(() => {})
    void this.context?.close().catch(() => {})
  }
  async finish() {
    const seconds = this.seconds
    this.close()
    await this.encoder.flush()
    if (this.speech?.state === "configured") await this.speech.flush()
    this.encoder.close()
    if (this.speech?.state === "configured") this.speech.close()
    if (this.error || !this.frames.length) throw this.error ?? Error("empty")
    const scale = 90000
    const track = (
      frames: Frame[],
      units: number,
      last: number,
    ): Omit<Track, "config"> => ({
      frames: frames.map((f) => ({
        ...f,
        time: Math.round((f.time * units) / 1e6),
      })),
      scale: units,
      last,
    })
    const file = mp4(
      {
        ...track(this.frames, scale, scale / RATE),
        config: this.videoConfig,
        width: SIDE,
        height: SIDE,
      },
      this.sounds.length
        ? {
            ...track(
              this.sounds,
              this.rate,
              this.audioCodec === "aac" ? 1024 : this.rate / 50,
            ),
            config: this.audioConfig,
            codec: this.audioCodec,
            rate: this.rate,
            channels: this.channels,
          }
        : undefined,
    )
    return {
      blob: new Blob([file], { type: "video/mp4" }),
      duration: Math.max(1, Math.min(LIMIT, Math.round(seconds))),
    }
  }
}
function copy(source: AllowSharedBufferSource) {
  return source instanceof ArrayBuffer
    ? new Uint8Array(source.slice(0))
    : new Uint8Array(
        (source as ArrayBufferView).buffer.slice(
          (source as ArrayBufferView).byteOffset,
          (source as ArrayBufferView).byteOffset +
            (source as ArrayBufferView).byteLength,
        ) as ArrayBuffer,
      )
}
