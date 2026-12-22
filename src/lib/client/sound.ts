'use client'

/**
 * Two sounds, synthesised with WebAudio so there are no audio assets to ship:
 * a dry tick for the last ten seconds of a timer, and a stamp thud on reveal.
 *
 * Browsers refuse to start an AudioContext before a user gesture, so the
 * context is created lazily on the first interaction and everything before that
 * is silently skipped.
 */

let context: AudioContext | null = null
let enabled = true

export type Sound = 'tick' | 'stamp'

let handOff: ((sound: Sound) => void) | null = null

/**
 * Pass sounds to `fn` instead of playing them here. Pass `null` to undo.
 *
 * The four-player page uses this. All four panels make the same sound at the
 * same moment, so one panel passes its sounds up to the page and the other
 * three drop theirs. The page plays them because a click in any panel unlocks
 * audio for the page, but not for the other panels.
 */
export function handOffSounds(fn: ((sound: Sound) => void) | null): void {
  handOff = fn
}

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined' || !enabled) return null
  if (!context) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!Ctor) return null
    try {
      context = new Ctor()
    } catch {
      return null
    }
  }
  if (context.state === 'suspended') void context.resume()
  return context
}

/** Call from a real user gesture so iOS unlocks audio. */
export function primeAudio(): void {
  ensureContext()
}

export function setSoundEnabled(value: boolean): void {
  enabled = value
}

export function isSoundEnabled(): boolean {
  return enabled
}

/** Short, dry, clock-like. One per second over the final stretch. */
export function playTick(): void {
  if (handOff) return handOff('tick')
  const ctx = ensureContext()
  if (!ctx) return

  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'square'
  osc.frequency.setValueAtTime(1180, ctx.currentTime)
  gain.gain.setValueAtTime(0.0001, ctx.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.006)
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05)
  osc.connect(gain).connect(ctx.destination)
  osc.start()
  osc.stop(ctx.currentTime + 0.06)
}

/** A rubber stamp hitting paper: a low thud plus a short noise slap. */
export function playStamp(): void {
  if (handOff) return handOff('stamp')
  const ctx = ensureContext()
  if (!ctx) return

  const thud = ctx.createOscillator()
  const thudGain = ctx.createGain()
  thud.type = 'sine'
  thud.frequency.setValueAtTime(160, ctx.currentTime)
  thud.frequency.exponentialRampToValueAtTime(48, ctx.currentTime + 0.14)
  thudGain.gain.setValueAtTime(0.32, ctx.currentTime)
  thudGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2)
  thud.connect(thudGain).connect(ctx.destination)
  thud.start()
  thud.stop(ctx.currentTime + 0.22)

  const frames = Math.floor(ctx.sampleRate * 0.05)
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2
  }
  const noise = ctx.createBufferSource()
  const noiseGain = ctx.createGain()
  noise.buffer = buffer
  noiseGain.gain.setValueAtTime(0.16, ctx.currentTime)
  noise.connect(noiseGain).connect(ctx.destination)
  noise.start()
}
