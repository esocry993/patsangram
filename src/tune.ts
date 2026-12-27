import { base64 } from "./native"

// Windows plays only WAV by itself. Any sound that the browser understands becomes one here:
// no longer than ten seconds, and a longer one fades out.
const LONG = 10
const RATE = 44100
export async function tune(file: Blob): Promise<string> {
  const raw = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(
    await file.arrayBuffer(),
  )
  const seconds = Math.min(LONG, raw.duration)
  const context = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE)
  const source = context.createBufferSource()
  source.buffer = raw
  const gain = context.createGain()
  if (raw.duration > LONG) {
    gain.gain.setValueAtTime(1, LONG - 1)
    gain.gain.linearRampToValueAtTime(0, LONG)
  }
  source.connect(gain).connect(context.destination)
  source.start()
  return base64(wav(await context.startRendering()))
}
function wav(sound: AudioBuffer) {
  const [left, right] = [sound.getChannelData(0), sound.getChannelData(1)]
  const size = left.length * 4
  const view = new DataView(new ArrayBuffer(44 + size))
  const word = (at: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  word(0, "RIFF")
  view.setUint32(4, 36 + size, true)
  word(8, "WAVEfmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, sound.sampleRate, true)
  view.setUint32(28, sound.sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  word(36, "data")
  view.setUint32(40, size, true)
  for (let i = 0; i < left.length; i++) {
    const at = 44 + i * 4
    view.setInt16(at, Math.max(-1, Math.min(1, left[i])) * 32767, true)
    view.setInt16(at + 2, Math.max(-1, Math.min(1, right[i])) * 32767, true)
  }
  return new Blob([view], { type: "audio/wav" })
}
