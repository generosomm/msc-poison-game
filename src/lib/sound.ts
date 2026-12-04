// Host-only sound effects, synthesized (no audio files). Browsers only allow
// sound after a click, so the host turns it on with the speaker button.
let ctx: AudioContext | null = null

export function enableSound() {
  ctx ??= new AudioContext()
  void ctx.resume()
}

export const soundOn = () => ctx !== null && ctx.state === 'running'

function tone(freq: number, start: number, length: number, type: OscillatorType = 'sine', gain = 0.18) {
  if (!ctx) return
  const osc = ctx.createOscillator()
  const amp = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  const t = ctx.currentTime + start
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(gain, t + 0.01)
  amp.gain.exponentialRampToValueAtTime(0.0001, t + length)
  osc.connect(amp).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + length + 0.05)
}

/** Short tick for the last seconds of a round. */
export const playTick = () => tone(1200, 0, 0.06, 'square', 0.06)

/** Round start: two rising notes. */
export const playStart = () => {
  tone(523, 0, 0.18)
  tone(784, 0.14, 0.3)
}

/** Reveal: a low "uh-oh" chord. */
export const playReveal = () => {
  tone(196, 0, 0.6, 'triangle', 0.22)
  tone(233, 0, 0.6, 'triangle', 0.16)
  tone(147, 0.25, 0.8, 'triangle', 0.2)
}

/** Winners: a short fanfare. */
export const playFanfare = () => {
  ;[523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, 'triangle', 0.16))
}
