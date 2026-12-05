// 80-player stress test: bots that behave like the real player page.
//
//   node --env-file=.env.local scripts/stress.mjs [--bots 80] [--no-answer 0.05] [--poison 0.1] [--poison-word mango] [--photo-kb 100]
//
// Cam rounds: each bot sends one photo (a tiny red JPEG padded to --photo-kb, like a real
// phone photo's size), with the same --no-answer share sending none.
//
// Before running: an officer creates a game and opens its lobby in /admin.
// Then the officer starts rounds, reveals and ends the game from /admin as
// usual; the bots join, answer and report what they saw. The script exits
// when the game ends and prints delivery times for each transition.
//
// Each bot copies the client's realtime pattern exactly: one `games`
// channel, plus polls (games 8 s, own player 10 s). Bot sessions are saved
// in .stress-bots.json (gitignored) so reruns do not hit the anonymous
// sign-in limit. Delete the bot users afterwards (see docs/testing.md).

import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? Number(process.argv[i + 1]) : fallback
}
const BOTS = arg('bots', 80)
const NO_ANSWER = arg('no-answer', 0.05)
const POISON = arg('poison', 0.1)
const pw = process.argv.indexOf('--poison-word')
const POISON_WORD = pw > 0 ? process.argv[pw + 1] : 'mango'
const PHOTO_KB = arg('photo-kb', 100)
// 60x80 red "BOT" JPEG; zero bytes after its end marker are ignored by image viewers,
// so padding gives it a real phone photo's size and it still shows
const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCABQADwDASIAAhEBAxEB/8QAGAABAQEBAQAAAAAAAAAAAAAAAAUEAgb/xAAoEAABBAICAQMDBQAAAAAAAAAAAQIDBAUREiFRBhMxFGGBQXGRoaL/xAAZAQEAAwEBAAAAAAAAAAAAAAAAAgMEAQb/xAAeEQEBAAICAgMAAAAAAAAAAAAAAQIRAyESMTJRwf/aAAwDAQACEQMRAD8AggAwPSgAAAAAAAAAAAAAAAAAAF30hBDYyz2TwxzNSFyo17Ucm9p5IRZ9L3q2Pyb5rcvtxrEreXFV72nglh8ptVzy3juvb0q04JYLKX8HXpQsYqpK1zFX/KbQkUocfiMFFkLlRtuewumMfpURPymk6+xuhy+IpPknblr1p3FUSGVXOav7IrUT+yfTyuMvY36DLNfC1jldHIxN8U30iaT76+NF1sYccc9Xcutz7/e3V2HH5fBy5CnUbUnrqiPYzpqp+Ov1+dG3G3cddx9uyuFqs+lZy48Wrz6388evgm5DJ42piH43ELJIkq7kmemt/wAonfXgz4a/Wq4nJwTScZJ4+MbeKryXS+CPlJVl47lher769710w5S5DetJLBUjqM4onts1rfnpEMYBTbtuxkxmoAAOgAAAAAAAAAAAAAAAAAA//9k=', 'base64')
const PHOTO = 'data:image/jpeg;base64,' + Buffer.concat([TINY_JPEG, Buffer.alloc(Math.round(PHOTO_KB * 1024))]).toString('base64')
const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) throw new Error('Run with --env-file=.env.local')

const SESSIONS = '.stress-bots.json'
const saved = existsSync(SESSIONS) ? JSON.parse(readFileSync(SESSIONS, 'utf8')) : {}
const saveSessions = () => writeFileSync(SESSIONS, JSON.stringify(saved, null, 1))

const ANSWERS = ['apple', 'banana', 'grapes', 'orange', 'pineapple', 'watermelon', 'papaya', 'guava', 'lanzones', 'durian']
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a)

// what each bot saw, keyed by event, e.g. "start:<roundId>" -> [ms, ...]
const seen = new Map()
const mark = (event, at = Date.now()) => {
  if (!seen.has(event)) seen.set(event, [])
  seen.get(event).push(at)
}
const errors = []
let gameEnded = false

async function makeBot(i) {
  const name = `Stress Bot ${String(i + 1).padStart(2, '0')}`
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: true } })
  sb.auth.onAuthStateChange((_e, s) => {
    if (s?.refresh_token) {
      saved[name] = s.refresh_token
    }
  })
  let session = null
  if (saved[name]) {
    const { data } = await sb.auth.refreshSession({ refresh_token: saved[name] })
    session = data.session
  }
  if (!session) {
    const { data, error } = await sb.auth.signInAnonymously()
    if (error) throw new Error(`${name} sign-in: ${error.message}`)
    session = data.session
  }
  saved[name] = session.refresh_token
  return { i, name, sb, uid: session.user.id, player: null, game: null, round: null, answered: new Set(), status: null }
}

async function refresh(bot) {
  const { data: game, error } = await bot.sb.from('games').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) return errors.push(`${bot.name} games: ${error.message}`)
  if (!game) return
  const changed = bot.game?.updated_at !== game.updated_at
  bot.game = game
  if (game.phase === 'ended') {
    if (bot.status !== 'ended') mark(`end:${game.id}`)
    bot.status = 'ended'
    return
  }
  if (!changed && bot.round) return
  if (game.current_round_id) {
    const { data: round } = await bot.sb.from('rounds').select('*').eq('id', game.current_round_id).maybeSingle()
    if (round) {
      const key = `${round.status}:${round.id}`
      if (bot.round?.status !== round.status || bot.round?.id !== round.id) mark(key)
      bot.round = round
      if (round.status === 'open' && !bot.answered.has(round.id)) answer(bot, round)
    }
  }
  await loadOwnPlayer(bot)
}

async function loadOwnPlayer(bot) {
  if (!bot.game) return
  const { data } = await bot.sb.from('players').select('*').eq('game_id', bot.game.id).eq('auth_uid', bot.uid).maybeSingle()
  if (data && bot.player?.status !== data.status) {
    if (data.status === 'eliminated') mark(`out:${data.eliminated_round_id}`)
  }
  bot.player = data
}

function answer(bot, round) {
  bot.answered.add(round.id)
  if (bot.player?.status !== 'alive') return
  if (Math.random() < NO_ANSWER) return
  const delay = 500 + Math.random() * Math.max(1000, Date.parse(round.ends_at) - Date.now() - 3000)
  setTimeout(async () => {
    // a share of bots type the poison word (set the round's poison to match), the rest pick a fruit
    const text = Math.random() < POISON ? POISON_WORD : ANSWERS[Math.floor(Math.random() * ANSWERS.length)]
    const { error } =
      round.mode === 'cam'
        ? await bot.sb.rpc('submit_cam_photo', { p_round_id: round.id, p_photo: PHOTO })
        : await bot.sb.rpc('submit_answer', { p_round_id: round.id, p_answer: text })
    if (error) errors.push(`${bot.name} submit: ${error.message}`)
    else mark(`answered:${round.id}`)
  }, delay)
}

async function join(bot) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await bot.sb.rpc('join_game', { p_full_name: bot.name, p_consent: true })
    if (!error) {
      bot.player = data
      mark('joined')
      return
    }
    errors.push(`${bot.name} join: ${error.message}`)
    await sleep(1000 + Math.random() * 2000)
  }
}

function watch(bot) {
  bot.sb
    .channel(`games-${bot.i}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, () => {
      mark('nudge')
      setTimeout(() => void refresh(bot), 150)
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') mark('subscribed')
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') errors.push(`${bot.name} channel: ${status}`)
    })
  setInterval(() => void refresh(bot), 8000)
  setInterval(() => void loadOwnPlayer(bot), 10000)
}

function summarize() {
  const rows = []
  for (const [event, times] of seen) {
    if (event === 'nudge') continue
    times.sort((a, b) => a - b)
    const first = times[0]
    const spread = (p) => ((times[Math.min(times.length - 1, Math.floor(times.length * p))] - first) / 1000).toFixed(2)
    rows.push({ event: event.split(':')[0], round: event.split(':')[1]?.slice(0, 8) ?? '', bots: times.length, p50_s: spread(0.5), p95_s: spread(0.95), max_s: spread(1) })
  }
  console.table(rows)
  console.log(`realtime nudges received: ${seen.get('nudge')?.length ?? 0}`)
  console.log(`errors: ${errors.length}`)
  for (const e of [...new Set(errors)].slice(0, 20)) console.log('  ', e)
}

log(`creating ${BOTS} bots…`)
const bots = []
for (let i = 0; i < BOTS; i++) {
  bots.push(await makeBot(i))
  if (i % 20 === 19) log(`${i + 1} signed in`)
}
saveSessions()
log('all bots signed in; joining in a rush (like a QR scan)…')
await Promise.all(bots.map((b) => sleep(Math.random() * 5000).then(() => join(b))))
log(`${seen.get('joined')?.length ?? 0}/${BOTS} joined`)
bots.forEach(watch)
await Promise.all(bots.map(refresh))

const tick = setInterval(() => {
  const alive = bots.filter((b) => b.player?.status === 'alive').length
  const round = bots[0].round
  log(`alive ${alive}/${BOTS}${round ? `, round ${round.number} ${round.status}` : ''}, errors ${errors.length}`)
  if (bots.every((b) => b.status === 'ended') || gameEnded) {
    gameEnded = true
  }
}, 5000)

while (!gameEnded) await sleep(1000)
clearInterval(tick)
saveSessions()
summarize()
process.exit(0)
