// Officer answer review for text rounds: answers with the same normalized text form
// one row, and officers can group spellings of the same answer ("mango", "mangga",
// "apple mango") so their counts add up and they share one Poison tick (Dec 5).
// Groups live on the officer's own screen (like the Poison ticks), not in the database.

export type Group = {
  /** the group's key (its first answer's normalized text); Poison ticks use it */
  normalized: string
  /** every normalized answer in the group: all of them are sent at the reveal */
  keys: string[]
  /** how the answers were typed, most common first ("mango / mangga") */
  sample: string
  count: number
  flag: 'poison' | 'check' | null
}

/** answer key -> the key of the group it was put in (keys not listed stand alone) */
export type Merges = Record<string, string>

type AnswerLike = { normalized: string; raw: string }

/** Rough English singular per word ("mangoes" -> "mango", "dogs" -> "dog") for the Check flag. */
const singular = (text: string) =>
  text
    .split(' ')
    .map((w) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w))
    .join(' ')

const similar = (a: string, b: string) =>
  ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `) || singular(a) === singular(b)

export function groupAnswers(answers: AnswerLike[], poisonKeys: string[], merges: Merges = {}): Group[] {
  const byRoot = new Map<string, AnswerLike[]>()
  for (const a of answers) {
    // a late answer whose spelling was already grouped joins that group
    const root = merges[a.normalized] ?? a.normalized
    byRoot.set(root, [...(byRoot.get(root) ?? []), a])
  }
  const groups: Group[] = []
  for (const [root, list] of byRoot) {
    const perKey = new Map<string, AnswerLike[]>()
    for (const a of list) perKey.set(a.normalized, [...(perKey.get(a.normalized) ?? []), a])
    const parts = [...perKey.entries()].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]))
    const keys = parts.map(([k]) => k)
    const sample = parts
      .map(([, items]) => {
        const raws = new Map<string, number>()
        for (const a of items) raws.set(a.raw, (raws.get(a.raw) ?? 0) + 1)
        return [...raws.entries()].sort((x, y) => y[1] - x[1])[0][0]
      })
      .join(' / ')
    const flag = keys.some((k) => poisonKeys.includes(k))
      ? 'poison'
      : keys.some((k) => poisonKeys.some((p) => similar(k, p)))
        ? 'check'
        : null
    groups.push({ normalized: root, keys, sample, count: list.length, flag })
  }
  return groups.sort((a, b) => b.count - a.count || a.normalized.localeCompare(b.normalized))
}

/** Puts the rows with these group keys into one group, keyed by the first one. */
export function mergeGroups(merges: Merges, roots: string[]): Merges {
  const [into, ...rest] = roots
  if (!into || rest.length === 0) return merges
  const next: Merges = {}
  for (const [k, r] of Object.entries(merges)) next[k] = rest.includes(r) ? into : r
  for (const r of rest) next[r] = into
  return next
}

/** Splits a group back into its spellings. */
export function ungroup(merges: Merges, root: string): Merges {
  return Object.fromEntries(Object.entries(merges).filter(([, r]) => r !== root))
}

/** The answer keys the reveal must send: every spelling in every picked group. */
export function revealKeys(groups: Group[], picked: Set<string>): string[] {
  return groups.filter((g) => picked.has(g.normalized)).flatMap((g) => g.keys)
}
