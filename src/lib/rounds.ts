import type { Level } from './types'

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
    if (!category || (mode === 'cam' && !poison)) {
      errors.push(
        mode === 'cam'
          ? `Line ${i + 1}: a cam round needs a category and the poison item.`
          : `Line ${i + 1}: needs a category.`,
      )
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
