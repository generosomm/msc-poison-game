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
  game_started: 'The game has started, so the lobby stays locked. New players cannot join mid-game.',
  already_submitted: 'Your answer is already locked in. Only one answer per round.',
  time_up: "Time's up. Answers sent after the timer don't count.",
  round_not_open: 'This round is not taking answers right now.',
  eliminated: "You're out of the game, so you can't answer anymore.",
  invalid_answer: 'Type an answer with at least one letter or number.',
  not_a_player: "This phone isn't joined to the game. Ask an officer to reset your device, then rejoin with the same name.",
  timer_running: 'Wait for the timer to finish (plus 2 seconds) before revealing.',
  round_not_revealable: 'That round was already revealed.',
  round_not_draft: 'Only rounds that have not started can be changed.',
  round_not_found: 'That round no longer exists. Reload the page.',
  other_round_running: 'Another round is still running. Reveal it first.',
  invalid_duration: 'Pick a timer between 5 seconds and 10 minutes.',
  invalid_level: 'Pick Narrow, Medium or Broad.',
  invalid_category: 'Type a category (1 to 80 characters).',
  preset_exists: 'That category is already in this level.',
  preset_not_found: 'That category was already deleted. The list has been refreshed.',
  invalid_answers: 'Each answer can be up to 60 characters, and a list up to 300 answers.',
  invalid_mode: 'Unknown round type.',
  sudden_death_text_only: 'Sudden death needs a text round. Pick or add a text round.',
  sudden_death_needs_two: 'Sudden death needs at least 2 players still in.',
  not_started: 'Wait for the countdown to finish, then send your answer.',
  sudden_death_round: 'This is a sudden-death round: use Reveal the winner.',
  invalid_poison: 'A camera round needs a poison item with letters or numbers.',
  poison_required: 'Pick the poison answer (tick it in the answer list) before revealing.',
  invalid_target: 'Pick a number of winners from 1 to 100, or leave it empty.',
  invalid_reason: 'Unknown elimination reason.',
}

export function friendlyError(error: { message?: string; code?: string } | null | undefined) {
  if (!error) return null
  const raw = error.message ?? ''
  const code = raw in MESSAGES ? raw : Object.keys(MESSAGES).find((k) => raw.includes(k))
  if (code) return MESSAGES[code]
  if (/rate limit/i.test(raw)) return 'Too many people joining from this network. Wait a minute and try again.'
  if (/fetch|network/i.test(raw)) return 'Could not reach the game server. Check your connection and try again.'
  return 'Something went wrong. Try again, or tell an officer in the Teams chat.'
}
