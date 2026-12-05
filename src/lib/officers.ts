// MSC officers can play but cannot win (Dec 5, Nichole). No database flag: an officer
// joins with "MSC" before their name (the join tick adds it), and the officer page puts
// officers out before sudden death.

/** True for names that start with the word MSC ("MSC Althea Tagao", "msc teya"). */
export const isOfficerName = (name: string) => /^msc\b/i.test(name.trim())

/** The name sent at join: with the officer tick, "MSC " goes in front (once). */
export function joinName(name: string, officer: boolean) {
  const trimmed = name.trim()
  return officer && !isOfficerName(trimmed) ? `MSC ${trimmed}` : name
}
