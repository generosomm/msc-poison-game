// Game sounds and lobby music, synthesized with Web Audio: no audio files,
// nothing to license, nothing to download. Browsers only allow sound after a
// tap, so sound starts from a click handler (or the next tap after a reload).
import { useEffect, useSyncExternalStore } from 'react'

type Prefs = { sfx: boolean; music: boolean }
const KEYS = { sfx: 'msc-sound', music: 'msc-music' } as const

function read(key: string) {
  try {
    return localStorage.getItem(key) === 'on'
  } catch {
    return false
  }
}

let prefs: Prefs = { sfx: read(KEYS.sfx), music: read(KEYS.music) }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

let ctx: AudioContext | null = null
let master: GainNode | null = null

/** Create/resume audio. Only works inside a tap or click (or after one). */
function unlock() {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0.9
    master.connect(ctx.destination)
    ctx.onstatechange = emit
  }
  if (ctx.state !== 'running') void ctx.resume()
}

// Audio needs a tap to start, and iPhones/iPads pause it ("interrupted") every
// time the player switches to the Teams app. So every tap while sound or music
// is on wakes it up again; the check is free when it is already running.
if (typeof document !== 'undefined') {
  const onTap = () => {
    if ((prefs.sfx || prefs.music) && ctx?.state !== 'running') unlock()
  }
  document.addEventListener('pointerdown', onTap, { capture: true })
  document.addEventListener('keydown', onTap, { capture: true })
}

function setPref(key: keyof Prefs, on: boolean) {
  prefs = { ...prefs, [key]: on }
  try {
    localStorage.setItem(KEYS[key], on ? 'on' : 'off')
  } catch {
    // private mode: the choice lasts until reload
  }
  if (on) unlock()
  emit()
}

export const setSoundEffects = (on: boolean) => setPref('sfx', on)
export const setMusic = (on: boolean) => setPref('music', on)

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => prefs

/** { sfx, music } preferences, live. */
export function useSoundPrefs() {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

const running = () => ctx !== null && master !== null && ctx.state === 'running'

function tone(
  freq: number,
  start: number,
  length: number,
  { type = 'sine', gain = 0.12, out }: { type?: OscillatorType; gain?: number; out?: AudioNode } = {},
) {
  if (!ctx || !master) return
  const osc = ctx.createOscillator()
  const amp = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  const t = ctx.currentTime + start
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(gain, t + 0.012)
  amp.gain.exponentialRampToValueAtTime(0.0001, t + length)
  osc.connect(amp).connect(out ?? master)
  osc.start(t)
  osc.stop(t + length + 0.05)
}

const effect =
  (play: () => void) =>
  () => {
    if (prefs.sfx && running()) play()
  }

/** Short, quiet effects. Each one is under a second and plays only when sound is on. */
export const sfx = {
  /** Joined: a two-note "device connected" chime. */
  join: effect(() => {
    tone(587, 0, 0.18)
    tone(880, 0.12, 0.32)
  }),
  /** Answer locked in: a soft double click. */
  lockIn: effect(() => {
    tone(988, 0, 0.07, { type: 'triangle', gain: 0.1 })
    tone(1319, 0.06, 0.12, { type: 'triangle', gain: 0.1 })
  }),
  /** Round start: two rising notes. */
  start: effect(() => {
    tone(523, 0, 0.18, { gain: 0.14 })
    tone(784, 0.14, 0.3, { gain: 0.14 })
  }),
  /** Last five seconds. */
  tick: effect(() => tone(1100, 0, 0.05, { type: 'square', gain: 0.035 })),
  /** Survived a round: a bright three-note lift. */
  survive: effect(() => {
    ;[659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.28, { gain: 0.11 }))
  }),
  /** Out: a low, falling two-note "error". */
  out: effect(() => {
    tone(330, 0, 0.22, { type: 'triangle', gain: 0.16 })
    tone(220, 0.18, 0.5, { type: 'triangle', gain: 0.16 })
  }),
  /** A dropdown (How to play, About, privacy notice) opens: a soft rising pop. */
  open: effect(() => {
    tone(784, 0, 0.07, { type: 'triangle', gain: 0.07 })
    tone(1175, 0.045, 0.1, { type: 'triangle', gain: 0.07 })
  }),
  /** ...and closes: the same pop, falling and quieter. */
  close: effect(() => {
    tone(1175, 0, 0.06, { type: 'triangle', gain: 0.05 })
    tone(784, 0.04, 0.08, { type: 'triangle', gain: 0.05 })
  }),
  /** Host reveal: a low "uh-oh" chord. */
  reveal: effect(() => {
    tone(196, 0, 0.6, { type: 'triangle', gain: 0.2 })
    tone(233, 0, 0.6, { type: 'triangle', gain: 0.14 })
    tone(147, 0.25, 0.8, { type: 'triangle', gain: 0.18 })
  }),
  /** Winners: a short fanfare. */
  win: effect(() => {
    ;[523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, { type: 'triangle', gain: 0.14 }))
    tone(1047, 0.48, 0.9, { type: 'triangle', gain: 0.1 })
  }),
}

// ---------- lobby music ----------
// An original, mellow loop: four chords, a soft bass and a music-box arpeggio,
// 96 BPM. It plays only while waiting in the lobby, never during a round.
const EIGHTH = 60 / 96 / 2
// chord tones (Hz) for Cmaj7, Am7, Fmaj7, G6
const CHORDS = [
  [261.6, 329.6, 392.0, 493.9],
  [220.0, 261.6, 329.6, 392.0],
  [174.6, 220.0, 261.6, 329.6],
  [196.0, 246.9, 293.7, 329.6],
]
const ARP_A = [0, 1, 2, 3, 2, 1, 2, 3]
const ARP_B = [3, 2, 1, 2, 0, 2, 3, 1]
// a simple melody on every other pass (index into chord tones, -1 = rest)
const MELODY = [3, -1, 2, -1, 1, -1, -1, -1]

let musicBus: GainNode | null = null
let timer: number | undefined
let nextTime = 0
let step = 0

function playStep(s: number, t: number) {
  if (!ctx || !musicBus) return
  const bar = Math.floor(s / 8) % 4
  const pass = Math.floor(s / 32) % 2
  const i = s % 8
  const chord = CHORDS[bar]
  const at = t - ctx.currentTime
  if (i === 0) {
    chord.forEach((f) => tone(f, at, EIGHTH * 8, { type: 'triangle', gain: 0.025, out: musicBus! }))
  }
  if (i === 0 || i === 4) tone(chord[0] / 2, at, EIGHTH * 3.5, { gain: 0.09, out: musicBus })
  const arp = pass === 0 ? ARP_A : ARP_B
  tone(chord[arp[i]] * 2, at, EIGHTH * 1.6, { gain: 0.035, out: musicBus })
  if (pass === 1 && MELODY[i] >= 0) tone(chord[MELODY[i]] * 4, at, EIGHTH * 2.5, { gain: 0.02, out: musicBus })
}

function startMusic() {
  if (!ctx || !master || musicBus) return
  musicBus = ctx.createGain()
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 2400
  musicBus.connect(filter).connect(master)
  musicBus.gain.setValueAtTime(0, ctx.currentTime)
  musicBus.gain.linearRampToValueAtTime(1, ctx.currentTime + 2)
  nextTime = ctx.currentTime + 0.1
  step = 0
  timer = window.setInterval(() => {
    if (!ctx) return
    while (nextTime < ctx.currentTime + 0.5) {
      playStep(step, nextTime)
      nextTime += EIGHTH
      step = (step + 1) % 64
    }
  }, 120)
}

function stopMusic() {
  window.clearInterval(timer)
  timer = undefined
  if (!ctx || !musicBus) return
  const bus = musicBus
  musicBus = null
  bus.gain.cancelScheduledValues(ctx.currentTime)
  bus.gain.setValueAtTime(bus.gain.value, ctx.currentTime)
  bus.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6)
  window.setTimeout(() => bus.disconnect(), 800)
}

/**
 * Plays the lobby loop while `active`, music is on and audio is running.
 * Phones pause it while the page is hidden; the host keeps playing.
 */
export function useLobbyMusic(active: boolean, pauseWhenHidden = true) {
  const { music } = useSoundPrefs()
  useEffect(() => {
    if (!active || !music) return
    const sync = () => {
      const hidden = pauseWhenHidden && document.visibilityState === 'hidden'
      if (running() && !hidden) startMusic()
      else stopMusic()
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    ctx?.addEventListener('statechange', sync)
    const retry = window.setInterval(sync, 1000) // audio may start on a later tap
    return () => {
      window.clearInterval(retry)
      document.removeEventListener('visibilitychange', sync)
      ctx?.removeEventListener('statechange', sync)
      stopMusic()
    }
  }, [active, music, pauseWhenHidden])
}

// Every <details> dropdown on any page pops when a person opens or closes it.
// (A dropdown that starts open fires "toggle" on its own; only react right after a tap.)
if (typeof document !== 'undefined') {
  let lastInput = 0
  const mark = () => {
    lastInput = Date.now()
  }
  document.addEventListener('pointerdown', mark, { capture: true })
  document.addEventListener('keydown', mark, { capture: true })
  document.addEventListener(
    'toggle',
    (e) => {
      if (!(e.target instanceof HTMLDetailsElement) || Date.now() - lastInput > 1500) return
      if (e.target.open) sfx.open()
      else sfx.close()
    },
    { capture: true },
  )
}
