// Sounds of a call, made on the spot: no files are needed.
let context: AudioContext | undefined
function beep(at: number, length: number, notes: number[], loud: number) {
  const c = context!
  for (const note of notes) {
    const tone = c.createOscillator()
    const volume = c.createGain()
    tone.frequency.value = note
    volume.gain.setValueAtTime(0, at)
    volume.gain.linearRampToValueAtTime(loud, at + 0.02)
    volume.gain.setValueAtTime(loud, at + length - 0.04)
    volume.gain.linearRampToValueAtTime(0, at + length)
    tone.connect(volume).connect(c.destination)
    tone.start(at)
    tone.stop(at + length)
  }
}
export function ring(kind: "incoming" | "outgoing" | "ended") {
  context ??= new AudioContext()
  void context.resume().catch(() => {})
  const play = () => {
    const now = context!.currentTime + 0.05
    if (kind === "outgoing") beep(now, 1, [425], 0.05)
    else if (kind === "ended")
      for (let i = 0; i < 3; i++) beep(now + i * 0.35, 0.18, [425], 0.05)
    else
      [659, 784, 988, 784, 659, 784, 988].forEach((n, i) =>
        beep(now + i * 0.19, 0.17, [n], 0.09),
      )
  }
  play()
  if (kind === "ended") return () => {}
  const timer = setInterval(play, kind === "outgoing" ? 4000 : 2600)
  return () => clearInterval(timer)
}
