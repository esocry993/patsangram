import { useEffect, useRef, useState } from "react"
import { still } from "./motion"
import { StarIcon } from "./Shapes"

// The star of the stars, as thick everywhere as a biscuit and a little bent: it looks after
// the cursor, is turned with the mouse and comes back by itself. One small mesh and one
// light, no library. A frame is drawn only while something moves.
const SIDE = 168

type Point = [x: number, y: number, nx: number, ny: number]
const TIP = 0.155
// The outline: broad rays with round ends and slightly swollen sides. Between them are sharp
// hollows, and the one on the left goes almost to the middle.
function outline(): Point[] {
  const line: Point[] = []
  const at = (degrees: number, far: number) => {
    const angle = (degrees * Math.PI) / 180
    return [Math.cos(angle) * far, Math.sin(angle) * far]
  }
  const hollow = (k: number) =>
    k === 1 ? [-0.2, -0.05] : at(126 + 72 * k, 0.545)
  // From the end of a ray to a hollow, or back, along a curve with one bend.
  const side = (from: number[], bend: number[], to: number[]) => {
    const steps = 9
    for (let i = 0; i <= steps; i++) {
      const s = i / steps
      const [x, y] = [0, 1].map(
        (c) =>
          (1 - s) ** 2 * from[c] + 2 * s * (1 - s) * bend[c] + s * s * to[c],
      )
      const [dx, dy] = [0, 1].map(
        (c) => (1 - s) * (bend[c] - from[c]) + s * (to[c] - bend[c]),
      )
      const long = Math.hypot(dx, dy)
      line.push([x, y, dy / long, -dx / long])
    }
  }
  for (let k = 0; k < 5; k++) {
    const middle = 90 + 72 * k
    const [cx, cy] = at(middle, 1.04 - TIP)
    const open = 67
    const end = (sign: number) => {
      const [nx, ny] = at(middle + sign * open, 1)
      return { x: cx + nx * TIP, y: cy + ny * TIP, nx, ny }
    }
    // Where the side of a ray would go straight on from its round end.
    const bend = (sign: number, to: number[], share: number) => {
      const p = end(sign)
      const far = Math.hypot(to[0] - p.x, to[1] - p.y) * share
      return [p.x - p.ny * sign * far, p.y + p.nx * sign * far]
    }
    const [before, after] = [hollow((k + 4) % 5), hollow(k)]
    const [a, b] = [end(-1), end(1)]
    side(before, bend(-1, before, k === 2 ? 0.58 : 0.5), [a.x, a.y])
    for (let i = 1; i < 10; i++) {
      const [nx, ny] = at(middle + open * (i / 5 - 1), 1)
      line.push([cx + nx * TIP, cy + ny * TIP, nx, ny])
    }
    side([b.x, b.y], bend(1, after, k === 1 ? 0.32 : 0.5), after)
  }
  return line
}
// Half of the thickness, how far the tips are bent back, and the broken edge.
const HALF = 0.105
const BENT = 0.22
const EDGE = 0.022
function mesh() {
  const line = outline()
  const data: number[] = []
  const index: number[] = []
  // From here every point of the outline is seen.
  const [mx, my] = [0.06, 0.03]
  const put = (x: number, y: number, high: number, n: number[]) => {
    const long = Math.hypot(...n)
    data.push(x, y, high - BENT * (x * x + y * y), ...n.map((v) => v / long))
  }
  // The two faces are the same bowl, seen from outside and from inside.
  const face = (side: number, part: number) => {
    for (const [px, py, nx, ny] of line) {
      const x = mx + (px - nx * EDGE - mx) * part
      const y = my + (py - ny * EDGE - my) * part
      put(x, y, HALF * side, [2 * BENT * x * side, 2 * BENT * y * side, side])
    }
  }
  const wall = (side: number) => {
    for (const [x, y, nx, ny] of line)
      put(x, y, (HALF - EDGE) * side, [nx, ny, -2 * BENT * (x * nx + y * ny)])
  }
  const parts = [0, 0.3, 0.55, 0.8, 1]
  for (const part of parts) face(1, part)
  wall(1)
  wall(-1)
  for (const part of parts.toReversed()) face(-1, part)
  const n = line.length
  for (let r = 0; r <= parts.length * 2; r++)
    for (let i = 0; i < n; i++) {
      const [a, b] = [r * n + i, r * n + ((i + 1) % n)]
      index.push(a, a + n, b, b, a + n, b + n)
    }
  return { data: new Float32Array(data), index: new Uint16Array(index) }
}

const vertex = `
attribute vec3 at; attribute vec3 way;
uniform vec4 turn; // cos and sin of both angles
varying vec3 n; varying vec3 p;
vec3 spin(vec3 v) {
  v = vec3(v.x * turn.x + v.z * turn.y, v.y, v.z * turn.x - v.x * turn.y);
  return vec3(v.x, v.y * turn.z - v.z * turn.w, v.z * turn.z + v.y * turn.w);
}
void main() {
  vec3 q = spin(at);
  n = spin(way); p = at;
  float w = 1.0 - q.z * 0.16;
  gl_Position = vec4(q.xy * 0.74, -q.z * 0.4 * w, w);
}`
const gold = `
precision mediump float;
varying vec3 n; varying vec3 p;
const vec3 deep = vec3(0.96, 0.55, 0.09), warm = vec3(1.0, 0.66, 0.12);
const vec3 gold = vec3(1.0, 0.79, 0.17), pale = vec3(1.0, 0.92, 0.24);
void main() {
  // One soft light from the left: what looks there is yellow, what looks away is orange.
  float lit = dot(normalize(n), vec3(-0.77, 0.36, 0.53)) - p.x * 0.1 + p.y * 0.14;
  vec3 c = mix(deep, warm, smoothstep(-0.8, 0.1, lit));
  c = mix(c, gold, smoothstep(0.1, 0.55, lit));
  gl_FragColor = vec4(mix(c, pale, smoothstep(0.5, 0.86, lit)), 1.0);
}`

// The same light on the colours of Premium: from blue below through violet to pink above.
const premium = `
precision mediump float;
varying vec3 n; varying vec3 p;
void main() {
  float lit = dot(normalize(n), vec3(-0.77, 0.36, 0.53)) - p.x * 0.1 + p.y * 0.14;
  float high = 0.5 + p.x * 0.34 + p.y * 0.42;
  vec3 c = mix(vec3(0.29, 0.49, 1.0), vec3(0.56, 0.37, 1.0), smoothstep(0.05, 0.5, high));
  c = mix(c, vec3(0.93, 0.40, 0.80), smoothstep(0.5, 1.0, high));
  c *= mix(0.68, 1.0, smoothstep(-0.8, 0.35, lit));
  gl_FragColor = vec4(mix(c, vec3(1.0, 0.90, 1.0), smoothstep(0.42, 0.95, lit) * 0.5), 1.0);
}`

// Draws the star turned by two angles, or nothing where there is no WebGL.
function painter(canvas: HTMLCanvasElement, fragment: string) {
  const gl = canvas.getContext("webgl", {
    antialias: true,
    powerPreference: "low-power",
  })
  if (!gl) return
  const drop = () => gl.getExtension("WEBGL_lose_context")?.loseContext()
  const program = gl.createProgram()
  if (!program) return drop()
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind)
    if (!shader) return drop()
    gl.shaderSource(shader, text)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return drop()
  gl.useProgram(program)
  const { data, index } = mesh()
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)
  for (const [name, start] of [
    ["at", 0],
    ["way", 12],
  ] as const) {
    const place = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(place)
    gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 24, start)
  }
  const turn = gl.getUniformLocation(program, "turn")
  gl.enable(gl.DEPTH_TEST)
  gl.viewport(0, 0, canvas.width, canvas.height)
  return {
    draw(side: number, up: number) {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform4f(
        turn,
        Math.cos(side),
        Math.sin(side),
        Math.cos(up),
        Math.sin(up),
      )
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0)
    },
    // The page may keep only a few of such pictures, so it is given back at once.
    drop,
  }
}

const FULL = Math.PI * 2
const limit = (v: number, most: number) => Math.min(most, Math.max(-most, v))
// Where the star is, how fast it turns, and what it wants to look at.
function motion(
  canvas: HTMLCanvasElement,
  draw: (x: number, y: number) => void,
) {
  let [side, up, vs, vu] = [0, 0, 0, 0]
  let [toSide, toUp, home] = [0, 0, 0]
  let held: { x: number; y: number; time: number; far: number } | undefined
  let [frame, last] = [0, 0]
  const step = (now: number) => {
    const dt = Math.min(0.032, Math.max(0, now - last) / 1000)
    last = now
    if (!held) {
      if (Math.abs(vs) > 5) {
        // Thrown: it turns freely until it is slow enough to be caught by its place.
        vs *= Math.exp(-1.5 * dt)
        home = Math.round((side + vs * 0.3) / FULL) * FULL
      } else vs += (-38 * (side - home - toSide) - 7.5 * vs) * dt
      vu += (-38 * (up - toUp) - 7.5 * vu) * dt
      side += vs * dt
      up += vu * dt
    }
    draw(side, up)
    const rest =
      Math.abs(vs) + Math.abs(vu) < 0.004 &&
      Math.abs(side - home - toSide) + Math.abs(up - toUp) < 0.002
    frame = held || rest ? 0 : requestAnimationFrame(step)
  }
  const wake = () => {
    if (frame) return
    last = performance.now()
    frame = requestAnimationFrame(step)
  }
  // It looks at the cursor anywhere in the window.
  const look = (e: PointerEvent) => {
    if (held || still()) return
    const box = canvas.getBoundingClientRect()
    toSide = limit((e.clientX - box.x - box.width / 2) / 420, 0.62)
    toUp = limit((e.clientY - box.y - box.height / 2) / 420, 0.42)
    wake()
  }
  const away = () => {
    toSide = toUp = 0
    wake()
  }
  const down = (e: PointerEvent) => {
    if (e.button) return
    canvas.setPointerCapture(e.pointerId)
    held = { x: e.clientX, y: e.clientY, time: e.timeStamp, far: 0 }
    vs = vu = 0
  }
  const move = (e: PointerEvent) => {
    if (!held) return
    const [dx, dy] = [e.clientX - held.x, e.clientY - held.y]
    const dt = Math.max(4, e.timeStamp - held.time) / 1000
    side += dx * 0.014
    up = limit(up + dy * 0.014, 1.2)
    vs = vs * 0.4 + ((dx * 0.014) / dt) * 0.6
    held = {
      x: e.clientX,
      y: e.clientY,
      time: e.timeStamp,
      far: held.far + Math.abs(dx) + Math.abs(dy),
    }
    wake()
  }
  const release = (e: PointerEvent) => {
    if (!held) return
    // Held still before it was let go: nothing to go on with. A press turns it once.
    if (held.far < 4) vs = still() ? 0 : 13
    else if (still() || e.timeStamp - held.time > 90) vs = 0
    vs = limit(vs, 26)
    home = Math.round((side + vs * 0.3) / FULL) * FULL
    held = undefined
    if (still()) [side, up, home] = [0, 0, 0]
    wake()
  }
  window.addEventListener("pointermove", look)
  document.addEventListener("pointerleave", away)
  canvas.addEventListener("pointerdown", down)
  canvas.addEventListener("pointermove", move)
  canvas.addEventListener("pointerup", release)
  canvas.addEventListener("pointercancel", release)
  // It comes with one turn.
  if (!still()) [side, vs] = [-2.6, 6]
  wake()
  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener("pointermove", look)
    document.removeEventListener("pointerleave", away)
    canvas.removeEventListener("pointerdown", down)
    canvas.removeEventListener("pointermove", move)
    canvas.removeEventListener("pointerup", release)
    canvas.removeEventListener("pointercancel", release)
  }
}

// Where the sparks around the star stop, and how large they are.
const sparks = [
  [-104, -22, 12],
  [-84, 34, 10],
  [-74, -46, 9],
  [-120, 12, 7],
  [76, -46, 10],
  [102, -12, 13],
  [82, 38, 11],
  [122, 26, 7],
]
export const Sparks = () => (
  <>
    {sparks.map(([x, y, size], i) => (
      <svg
        key={i}
        viewBox="0 0 10 10"
        width={size}
        height={size}
        style={
          {
            "--x": x + "px",
            "--y": y + "px",
            "--wait": i * 22 + "ms",
          } as React.CSSProperties
        }
      >
        <path
          d={
            i % 3
              ? "M5 0 6 4 10 5 6 6 5 10 4 6 0 5 4 4Z"
              : "M5 .6 6.300 3.600 9.600 3.900 7.100 6 7.900 9.200 5 7.500 2.100 9.200 2.900 6 .4 3.900 3.700 3.600Z"
          }
        />
      </svg>
    ))}
  </>
)
// The star with its sparks, golden for the stars or in the colours of Premium.
export const BigStar = ({ premium }: { premium?: boolean }) => (
  <i className="big-star" data-premium={premium ? "" : undefined} aria-hidden>
    <Star3D premium={premium} />
    <Sparks />
  </i>
)
function Star3D({ premium: violet }: { premium?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [flat, setFlat] = useState(false)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    canvas.width = canvas.height =
      SIDE * Math.min(2, Math.max(1, devicePixelRatio || 1))
    const paint = painter(canvas, violet ? premium : gold)
    if (!paint) return setFlat(true)
    const stop = motion(canvas, paint.draw)
    const lost = () => setFlat(true)
    canvas.addEventListener("webglcontextlost", lost)
    return () => {
      canvas.removeEventListener("webglcontextlost", lost)
      stop()
      paint.drop()
    }
  }, [flat])
  return flat ? (
    <StarIcon size={104} premium={violet} />
  ) : (
    <canvas ref={ref} className="star-3d" />
  )
}
