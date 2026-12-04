// Database functions raise short codes; turn them into words a player can act on.
const MESSAGES: Record<string, string> = {
  not_signed_in: 'Your session expired. Reload the page and try again.',
  officer_session:
    'This browser is signed in as an officer. Sign out on the officer page, or open the game in a private window to play.',
  consent_required: 'Tick the privacy notice box to join.',
  invalid_name: 'Enter your full name (at least 2 letters).',
  no_active_game: 'No game is open right now. Keep this page open and try again when the host says so.',
  name_taken:
    'Someone already joined with that name. If that is you on another phone, ask an officer to reset your device, then enter the same name here. A different person with the same name? Add your middle initial.',
  lobby_closed: 'Joining is closed. Ask an officer in the Teams chat if you think this is a mistake.',
  forbidden: 'Only officers can do that.',
  game_already_active: 'A game is already running. End it before creating a new one.',
  game_not_found: 'That game has ended or no longer exists. Reload the page.',
}

export function friendlyError(error: { message?: string; code?: string } | null | undefined) {
  if (!error) return null
  const raw = error.message ?? ''
  const code = Object.keys(MESSAGES).find((k) => raw === k || raw.includes(k))
  if (code) return MESSAGES[code]
  if (/rate limit/i.test(raw)) return 'Too many people joining from this network. Wait a minute and try again.'
  if (/fetch|network/i.test(raw)) return 'Could not reach the game server. Check your connection and try again.'
  return 'Something went wrong. Try again, or tell an officer in the Teams chat.'
}
