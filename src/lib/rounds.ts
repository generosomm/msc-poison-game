/** One round from the officer's pasted list. */
export type RoundDraft = { mode: 'text' | 'cam'; category: string; poison: string; aliases: string[] }

/**
 * Parses pasted rounds, one per line:
 *   text | NU-L Office | SDAO | student development and activities office; sdao office
 *   cam | Musical instrument | Guitar
 *   Fruit | Mango                      (mode left out = text)
 * Blank lines and lines starting with # are skipped. Tabs work too (pasted from a sheet).
 */
export function parseRounds(text: string) {
  const rounds: RoundDraft[] = []
  const errors: string[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const parts = trimmed.split(/\s*[|\t]\s*/).map((p) => p.trim())
    let mode: RoundDraft['mode'] = 'text'
    if (/^(text|cam)$/i.test(parts[0] ?? '')) mode = parts.shift()!.toLowerCase() as RoundDraft['mode']
    const [category = '', poison = '', aliasText = ''] = parts
    if (!category || !poison) {
      errors.push(`Line ${i + 1}: needs at least a category and a poison answer.`)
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
    rounds.push({ mode, category, poison, aliases })
  })
  return { rounds, errors }
}
