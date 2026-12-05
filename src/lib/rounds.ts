import type { Level, Round } from './types'

/**
 * Typed camera rounds get a check window after answers close (Christian, Dec 5):
 * camera officers check every camera and the Host picks the poison, and every
 * screen shows the same countdown. Reveal unlocks when it reaches zero.
 */
export const CAM_CHECK_MS = 30_000

/** Milliseconds left in the camera check window, counted from ends_at (0 = none or over). */
export function camCheckLeft(r: Pick<Round, 'on_cam' | 'sudden_death' | 'status' | 'ends_at'>, now: number) {
  if (!r.on_cam || r.sudden_death || r.status === 'revealed' || !r.ends_at) return 0
  return Math.max(0, Date.parse(r.ends_at) + CAM_CHECK_MS - now)
}

/** One round from the officer's pasted list. */
export type RoundDraft = { mode: 'text' | 'cam'; category: string; poison: string; aliases: string[]; level: Level | null }

/**
 * Parses pasted rounds, one per line:
 *   text | Fruit                       (crowd poison: the most common answer, picked at the reveal)
 *   cam | Musical instrument | Guitar  (cam rounds need the poison item)
 *   Fruit                              (mode left out = text)
 *   narrow | text | A planet           (optional level first: narrow, medium or broad)
 *   text | NU-L Office | SDAO | sdao office   (optional: a preset poison + spellings, pre-ticked at the reveal)
 * Lines without a level get `defaultLevel`. Blank lines and lines starting with # are skipped.
 * Tabs work too (pasted from a sheet).
 */
export function parseRounds(text: string, defaultLevel: Level | null = null) {
  const rounds: RoundDraft[] = []
  const errors: string[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const parts = trimmed.split(/\s*[|\t]\s*/).map((p) => p.trim())
    let level = defaultLevel
    if (/^(narrow|medium|broad)$/i.test(parts[0] ?? '')) level = parts.shift()!.toLowerCase() as Level
    let mode: RoundDraft['mode'] = 'text'
    if (/^(text|cam)$/i.test(parts[0] ?? '')) mode = parts.shift()!.toLowerCase() as RoundDraft['mode']
    const [category = '', poison = '', aliasText = ''] = parts
    // a cam line without a poison item = a typed camera round (players type what they show)
    if (!category) {
      errors.push(`Line ${i + 1}: needs a category.`)
      return
    }
    if (category.length > 80 || poison.length > 80) {
      errors.push(`Line ${i + 1}: category and poison must be 80 characters or less.`)
      return
    }
    const aliases = aliasText
      .split(/[;,]/)
      .map((a) => a.trim())
      .filter(Boolean)
    rounds.push({ mode, category, poison, aliases, level })
  })
  return { rounds, errors }
}
