-- Database rule tests. Run with: npm run test:db
-- The runner wraps this file (and, before the first push, the migrations) in
-- BEGIN ... ROLLBACK, so nothing is left behind. Any failed check aborts.
-- Note: now() is frozen inside one transaction, so timer tests move ends_at by hand.

-- Start from "no running game" whatever the live state is (rolled back at the end).
update public.games set phase = 'ended' where phase <> 'ended';

create temp table t (k text primary key, v uuid);
grant all on t to authenticated, anon;

-- Switch identity like a real API request would.
create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated',
      'is_anonymous', (select is_anonymous from auth.users where id = p_uid))::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from t where k = p_k $$;

-- Expect a call to fail with a given message.
create function pg_temp.expect_error(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED ERROR "%" BUT CALL SUCCEEDED: %', p_msg, p_sql using errcode = 'XX000';
exception
  when sqlstate 'XX000' then raise;
  when others then
    if sqlerrm not like '%' || p_msg || '%' then
      raise exception 'EXPECTED "%" GOT "%" FROM %', p_msg, sqlerrm, p_sql using errcode = 'XX000';
    end if;
end $$;

-- Writes to games in this transaction. Every write is one realtime message to
-- every connected client, so each transition must write it exactly once.
create function pg_temp.games_writes() returns bigint language sql as $$
  select coalesce((select n_tup_upd from pg_stat_xact_user_tables where relid = 'public.games'::regclass), 0)
$$;

grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users (id, aud, role, email, is_anonymous) values
  ('00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'admin@test.invalid', false),
  ('00000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', null, true),
  ('00000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', null, true),
  ('00000000-0000-4000-8000-0000000000b3', 'authenticated', 'authenticated', null, true),
  ('00000000-0000-4000-8000-0000000000b4', 'authenticated', 'authenticated', null, true),
  ('00000000-0000-4000-8000-0000000000b5', 'authenticated', 'authenticated', null, true);
insert into public.admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into t values
  ('a1', '00000000-0000-4000-8000-0000000000a1'), ('b1', '00000000-0000-4000-8000-0000000000b1'),
  ('b2', '00000000-0000-4000-8000-0000000000b2'), ('b3', '00000000-0000-4000-8000-0000000000b3'),
  ('b4', '00000000-0000-4000-8000-0000000000b4'), ('b5', '00000000-0000-4000-8000-0000000000b5');

-- Guard for future migrations: Supabase re-grants anon/authenticated on every new
-- public table and function, so each new one must be locked down explicitly.
do $$
declare v_bad text;
begin
  select string_agg(c.relname, ', ') into v_bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  assert v_bad is null, 'tables without RLS: ' || coalesce(v_bad, '');

  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname <> 'server_now'
     and has_function_privilege('anon', p.oid, 'execute');
  assert v_bad is null, 'public functions executable by anon: ' || coalesce(v_bad, '');

  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname <> 'is_admin'
     and has_function_privilege('authenticated', p.oid, 'execute');
  assert v_bad is null, 'private functions executable by authenticated: ' || coalesce(v_bad, '');

  select string_agg(table_name || ':' || privilege_type, ', ') into v_bad
    from information_schema.role_table_grants
   where table_schema = 'public' and grantee in ('anon', 'authenticated')
     and privilege_type <> 'SELECT';
  assert v_bad is null, 'write grants to anon/authenticated: ' || coalesce(v_bad, '');
end $$;

-- Realtime publication: only games and game_stats (fan-out limit, migration 004)
do $$ begin
  assert (select array_agg(tablename::text order by tablename) from pg_publication_tables
           where pubname = 'supabase_realtime' and schemaname = 'public') = array['game_stats', 'games'],
    'realtime publication must be exactly games + game_stats';
end $$;

-- Normalizer
do $$ begin
  assert private.normalize_answer('  Ñiño -- SDAO!! ') = 'nino sdao', 'normalize accents/punct';
  assert private.normalize_answer('S.D.A.O.') = 's d a o', 'normalize dots';
  assert char_length(private.normalize_answer(repeat('a', 80))) = 60, 'normalize cap 60';
end $$;

-- Not signed in (anon): may read games only, may call nothing else
set local role anon;
do $$ begin
  perform pg_temp.expect_error('select * from public.players', 'permission denied');
  perform pg_temp.expect_error('select public.join_game(''X Y'', true)', 'permission denied');
  perform public.server_now();
  perform count(*) from public.games;
end $$;
reset role;

-- A non-admin signed-in player cannot use admin RPCs
select pg_temp.as_user(pg_temp.id('b1'));
do $$ begin
  perform pg_temp.expect_error('select public.create_game()', 'forbidden');
  perform pg_temp.expect_error('select public.join_game(''Juan Dela Cruz'', true)', 'no_active_game');
  assert (select count(*) from public.admins) = 0, 'player sees no admins';
end $$;
reset role;

-- Admin opens a game
select pg_temp.as_user(pg_temp.id('a1'));
insert into t select 'game', (public.create_game('Test')).id;
do $$ begin
  perform pg_temp.expect_error('select public.create_game()', 'game_already_active');
  perform pg_temp.expect_error('select public.join_game(''Officer Person'', true)', 'officer_session');
  assert (select count(*) from public.admins) = 1, 'admin sees own admin row';
end $$;
reset role;

-- Realtime budget: count games writes around each transition (tc holds counters).
-- updated_at is backdated first so the lobby change must move it (migration 005).
create temp table tc (k text primary key, cnt bigint);
grant all on tc to authenticated, anon;
update public.games set updated_at = '2000-01-01' where id = pg_temp.id('game');
select pg_temp.as_user(pg_temp.id('a1'));
insert into tc values ('before_lobby', pg_temp.games_writes());
select public.set_lobby(pg_temp.id('game'), true, null);
do $$ begin
  assert pg_temp.games_writes() - (select cnt from tc where k = 'before_lobby') = 1, 'set_lobby writes games once';
  assert (select updated_at = now() from public.games where id = pg_temp.id('game')), 'set_lobby moves updated_at';
end $$;
insert into tc values ('lobby', pg_temp.games_writes());
-- Target number of winners: one games write, range checked
do $$
declare n bigint := pg_temp.games_writes();
begin
  assert (public.set_target_winners(pg_temp.id('game'), 5)).target_winners = 5, 'target set';
  assert pg_temp.games_writes() - n = 1, 'set_target_winners writes games once';
  perform pg_temp.expect_error(format('select public.set_target_winners(%L, 0)', pg_temp.id('game')), 'invalid_target');
  perform pg_temp.expect_error(format('select public.set_target_winners(%L, 101)', pg_temp.id('game')), 'invalid_target');
  assert (public.set_target_winners(pg_temp.id('game'), null)).target_winners is null, 'target cleared';
end $$;
update tc set cnt = pg_temp.games_writes() where k = 'lobby';
reset role;
select pg_temp.as_user(pg_temp.id('b1'));
do $$ begin
  perform pg_temp.expect_error(format('select public.set_target_winners(%L, 3)', pg_temp.id('game')), 'forbidden');
end $$;
reset role;

-- Joining
select pg_temp.as_user(pg_temp.id('b1'));
insert into t select 'p1', (public.join_game('  Juan   Dela Cruz ', true)).id;
do $$ begin
  assert (public.join_game('Juan Dela Cruz', true)).id = pg_temp.id('p1'), 'rejoin same device returns same row';
  assert (select full_name from public.players) = 'Juan Dela Cruz', 'name tidied';
end $$;
reset role;

select pg_temp.as_user(pg_temp.id('b2'));
do $$ begin
  perform pg_temp.expect_error('select public.join_game(''juan dela cruz'', true)', 'name_taken');
  perform pg_temp.expect_error('select public.join_game(''Maria Santos'', false)', 'consent_required');
  perform pg_temp.expect_error('select public.join_game(''x'', true)', 'invalid_name');
end $$;
insert into t select 'p2', (public.join_game('Maria Santos', true)).id;
do $$ begin
  assert (select count(*) from public.players) = 1, 'player sees only own row';
end $$;
reset role;

select pg_temp.as_user(pg_temp.id('b3'));
insert into t select 'p3', (public.join_game('Pedro Penduko', true)).id;
reset role;
select pg_temp.as_user(pg_temp.id('b4'));
insert into t select 'p4', (public.join_game('Ana Reyes', true)).id;
reset role;
do $$ begin
  assert pg_temp.games_writes() = (select cnt from tc where k = 'lobby'), 'joins must not write games (fan-out)';
  assert (select player_count = 4 and alive_count = 4 from public.game_stats where game_id = pg_temp.id('game')), 'stats count joins';
end $$;

-- Join time limit: an expired deadline closes the lobby even while lobby_open is true
update public.games set join_deadline = now() - interval '1 minute' where id = pg_temp.id('game');
select pg_temp.as_user(pg_temp.id('b5'));
do $$ begin
  perform pg_temp.expect_error('select public.join_game(''Deadline Late'', true)', 'lobby_closed');
  -- an existing name still answers name_taken, not lobby_closed
  perform pg_temp.expect_error('select public.join_game(''Juan Dela Cruz'', true)', 'name_taken');
end $$;
reset role;
update public.games set join_deadline = null where id = pg_temp.id('game');

-- Admin creates a draft text round; players cannot see drafts or secrets
select pg_temp.as_user(pg_temp.id('a1'));
insert into t select 'r1', (public.create_round(pg_temp.id('game'), 'text', 'NU-L Office', 'SDAO',
  array['Student Development and Activities Office'])).id;
do $$ begin
  assert (select poison_keys from public.round_secrets where round_id = pg_temp.id('r1'))
    @> array['sdao', 'student development and activities office'], 'poison keys normalized';
  assert (select player_count from public.game_stats where game_id = pg_temp.id('game')) = 4, 'player_count 4';
end $$;
reset role;

select pg_temp.as_user(pg_temp.id('b1'));
do $$ begin
  assert (select count(*) from public.rounds where game_id = pg_temp.id('game')) = 0, 'draft round hidden from players';
  perform pg_temp.expect_error(format('select public.submit_answer(%L, ''x'')', pg_temp.id('r1')), 'round_not_open');
end $$;
reset role;

-- Round levels (narrow / medium / broad) and ready-made rounds
select pg_temp.as_user(pg_temp.id('a1'));
insert into t select 'rl', (public.create_round(pg_temp.id('game'), 'text', 'Level test round', null, '{}', 'narrow')).id;
do $$ begin
  assert (select level from public.rounds where id = pg_temp.id('rl')) = 'narrow', 'create_round stores the level';
  assert (select level from public.rounds where id = pg_temp.id('r1')) is null, 'level is optional';
  perform pg_temp.expect_error(format('select public.create_round(%L, ''text'', ''X'', null, ''{}'', ''hard'')', pg_temp.id('game')), 'invalid_level');
  perform public.set_round_level(pg_temp.id('rl'), 'broad');
  assert (select level from public.rounds where id = pg_temp.id('rl')) = 'broad', 'set_round_level changes a draft';
  perform public.set_round_level(pg_temp.id('rl'), null);
  assert (select level from public.rounds where id = pg_temp.id('rl')) is null, 'set_round_level clears the level';
  perform pg_temp.expect_error(format('select public.set_round_level(%L, ''hard'')', pg_temp.id('rl')), 'invalid_level');
  perform public.delete_round(pg_temp.id('rl')); -- later rounds keep their numbers
  -- typed camera rounds: a text round flagged on_cam; a cam (officer-picked) round never is
  assert (public.create_round(pg_temp.id('game'), 'text', 'Cam typed', null, '{}', 'medium', true)).on_cam, 'typed camera round stored';
  assert not (public.create_round(pg_temp.id('game'), 'cam', 'Cam picked', 'Hat, Cap', '{}', null, true)).on_cam, 'on_cam only for typed rounds';
  assert not (select on_cam from public.rounds where id = pg_temp.id('r1')), 'on_cam defaults to false';
  perform public.delete_round(id) from public.rounds where game_id = pg_temp.id('game') and category in ('Cam typed', 'Cam picked');
end $$;
reset role;
insert into public.round_presets (level, category) values ('narrow', 'Test preset');
select pg_temp.as_user(pg_temp.id('a1'));
do $$ begin
  assert (select count(*) from public.round_presets where category = 'Test preset') = 1, 'officers read presets';
end $$;
reset role;
-- Officers edit the ready-made list
select pg_temp.as_user(pg_temp.id('a1'));
do $$
declare v public.round_presets;
begin
  v := public.save_round_preset(null, 'medium', '  A  new   preset ', 'text', 'ignored');
  assert v.category = 'A new preset' and v.poison is null and v.level = 'medium', 'add trims, text has no poison';
  perform pg_temp.expect_error(format('select public.save_round_preset(null, ''medium'', ''a NEW preset'')'), 'preset_exists');
  perform pg_temp.expect_error('select public.save_round_preset(null, ''hard'', ''X'')', 'invalid_level');
  perform pg_temp.expect_error('select public.save_round_preset(null, ''medium'', ''   '')', 'invalid_category');
  -- camera preset: poison item optional (empty = players type, the crowd decides); spaces tidied
  assert (public.save_round_preset(null, 'medium', 'Pet', 'cam')).poison is null, 'cam preset without poison';
  assert (public.save_round_preset(null, 'medium', 'Gadget', 'cam', ' Phone,   Laptop ')).poison = 'Phone, Laptop', 'cam preset with several poisons';
  perform pg_temp.expect_error(format('select public.save_round_preset(null, ''medium'', ''Long'', ''cam'', %L)', repeat('x', 81)), 'invalid_poison');
  -- validated answers: comma list, spaces tidied, same answer once (first spelling kept), keys normalized
  v := public.set_preset_answers(v.id, ' Jeepney , jeepney,E-Jeepney,,  Modern   Jeepney ');
  assert v.answers = array['Jeepney', 'E-Jeepney', 'Modern Jeepney'], 'answers tidied: ' || v.answers::text;
  assert v.answer_keys = array['jeepney', 'e jeepney', 'modern jeepney'],
    'answer keys normalized like player answers';
  assert (public.set_preset_answers(v.id, '')).answers = '{}', 'empty list clears';
  perform public.set_preset_answers(v.id, 'Tricycle');
  perform pg_temp.expect_error(format('select public.set_preset_answers(%L, %L)', v.id, repeat('x', 61)), 'invalid_answers');
  perform pg_temp.expect_error(format('select public.set_preset_answers(%L, ''A'')', gen_random_uuid()), 'preset_not_found');
  v := public.save_round_preset(v.id, 'broad', 'Renamed preset');
  assert v.answers = array['Tricycle'], 'rename keeps the answers';
  assert (select level = 'broad' and category = 'Renamed preset' from public.round_presets where id = v.id), 'rename and move level';
  -- same name in another level is fine
  perform public.save_round_preset(null, 'narrow', 'Renamed preset');
  assert public.delete_round_preset(v.id), 'delete';
  perform pg_temp.expect_error(format('select public.delete_round_preset(%L)', v.id), 'preset_not_found');
  perform pg_temp.expect_error(format('select public.save_round_preset(%L, ''narrow'', ''Gone'')', v.id), 'preset_not_found');
  -- delete many at once: counts only rows that existed; empty list is a no-op
  assert public.delete_round_presets(array[
    (public.save_round_preset(null, 'broad', 'Bulk one')).id,
    (public.save_round_preset(null, 'broad', 'Bulk two')).id,
    v.id]) = 2, 'delete many counts deleted rows';
  assert (select count(*) from public.round_presets where category like 'Bulk %') = 0, 'delete many removed them';
  assert public.delete_round_presets(array[]::uuid[]) = 0, 'delete many: empty list';
  assert public.delete_round_presets(null) = 0, 'delete many: null';
  -- a cam preset keeps its poison item
  assert (public.save_round_preset(null, 'medium', 'Cam test', 'cam', ' Hat ')).poison = 'Hat', 'cam preset poison trimmed';
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b1'));
do $$ begin
  assert (select count(*) from public.round_presets) = 0, 'players cannot read presets';
  perform pg_temp.expect_error(format('select public.set_round_level(%L, ''narrow'')', pg_temp.id('r1')), 'forbidden');
  perform pg_temp.expect_error('select public.save_round_preset(null, ''narrow'', ''Sneaky'')', 'forbidden');
  perform pg_temp.expect_error(format('select public.delete_round_preset(%L)', (select id from public.round_presets limit 1)), 'forbidden');
  perform pg_temp.expect_error('select public.delete_round_presets(array[gen_random_uuid()])', 'forbidden');
  perform pg_temp.expect_error(format('select public.set_preset_answers(%L, ''A'')', gen_random_uuid()), 'forbidden');
  perform pg_temp.expect_error(format('select public.create_round(%L, ''text'', ''Sneaky'', null, ''{}'', null, true)', pg_temp.id('game')), 'forbidden');
end $$;
reset role;

-- Start round 1: lobby locks
select pg_temp.as_user(pg_temp.id('a1'));
-- timer: 5 to 600 seconds
do $$ begin
  perform pg_temp.expect_error(format('select public.start_round(%L, 4)', pg_temp.id('r1')), 'invalid_duration');
  perform pg_temp.expect_error(format('select public.start_round(%L, 601)', pg_temp.id('r1')), 'invalid_duration');
  begin -- 600 is accepted (rolled back so round 1 stays a draft)
    perform public.start_round(pg_temp.id('r1'), 600);
    raise exception 'timer_600_ok';
  exception when others then
    if sqlerrm <> 'timer_600_ok' then raise; end if;
  end;
end $$;
insert into tc values ('before_start', pg_temp.games_writes());
select public.start_round(pg_temp.id('r1'), 30);
do $$ begin
  assert pg_temp.games_writes() - (select cnt from tc where k = 'before_start') = 1, 'start_round writes games once';
  assert (select not lobby_open and phase = 'playing' from public.games where id = pg_temp.id('game')), 'lobby locked on start';
  perform pg_temp.expect_error(format('select public.reveal_round(%L)', pg_temp.id('r1')), 'timer_running');
  -- the lobby cannot be reopened once a round has started; closing it again is fine
  perform pg_temp.expect_error(format('select public.set_lobby(%L, true, null)', pg_temp.id('game')), 'game_started');
  perform public.set_lobby(pg_temp.id('game'), false, null);
  assert (select not lobby_open from public.games where id = pg_temp.id('game')), 'lobby still locked';
end $$;
reset role;

select pg_temp.as_user(pg_temp.id('b5'));
do $$ begin
  perform pg_temp.expect_error('select public.join_game(''Late Joiner'', true)', 'lobby_closed');
end $$;
reset role;

-- Answers
select pg_temp.as_user(pg_temp.id('b1'));
do $$ begin
  assert public.submit_answer(pg_temp.id('r1'), 'SDAO!') = 'sdao', 'submit returns normalized';
  perform pg_temp.expect_error(format('select public.submit_answer(%L, ''other'')', pg_temp.id('r1')), 'already_submitted');
  assert (select count(*) from public.rounds where game_id = pg_temp.id('game')) = 1, 'open round visible';
  assert (select count(*) from public.round_secrets) = 0, 'secret hidden from player';
  assert (select revealed_answer from public.rounds where id = pg_temp.id('r1')) is null, 'no answer before reveal';
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b2'));
-- an alias spelling of the poison: counts as poison, and shares its group on /host
select public.submit_answer(pg_temp.id('r1'), 'Student Development and Activities Office');
do $$ begin
  assert (select count(*) from public.answers) = 1, 'player sees only own answer';
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b3'));
select public.submit_answer(pg_temp.id('r1'), 'lol');
do $$ begin
  perform pg_temp.expect_error(format('select public.submit_answer(%L, ''   '')', pg_temp.id('r1')), 'invalid_answer');
  perform pg_temp.expect_error(format('select public.reveal_round(%L)', pg_temp.id('r1')), 'forbidden');
  perform pg_temp.expect_error(format('select public.eliminate_player(%L)', pg_temp.id('p1')), 'forbidden');
  perform pg_temp.expect_error(format('select public.round_results(%L)', pg_temp.id('r1')), 'forbidden');
  perform pg_temp.expect_error(format('select public.remove_player(%L)', pg_temp.id('p1')), 'forbidden');
  perform pg_temp.expect_error(format('select public.delete_round(%L)', pg_temp.id('r1')), 'forbidden');
  perform pg_temp.expect_error(format('update public.players set status = ''alive'' where id = %L', pg_temp.id('p3')), 'permission denied');
  perform pg_temp.expect_error(format('insert into public.answers (round_id, player_id, raw, normalized) values (%L, %L, ''a'', ''a'')',
    pg_temp.id('r1'), pg_temp.id('p3')), 'permission denied');
end $$;
reset role;
-- p4 (Ana) does not answer

-- Admin review + reveal
select pg_temp.as_user(pg_temp.id('a1'));
do $$ begin
  assert (select count(*) from public.answers where round_id = pg_temp.id('r1')) = 3, 'admin sees all answers';
  -- /host data: answered count now, no answer groups before the reveal
  assert public.round_results(pg_temp.id('r1')) = '{"status": "open", "answered": 3, "eliminated": 0, "no_answer": 0, "ruled_out": 0, "groups": []}'::jsonb,
    'round_results hides groups before reveal';
end $$;
insert into tc values ('before_close', pg_temp.games_writes());
select public.close_round(pg_temp.id('r1'));
do $$
declare n bigint := pg_temp.games_writes();
begin
  assert n - (select cnt from tc where k = 'before_close') = 1, 'close_round writes games once';
  assert public.eliminate_answer_group(pg_temp.id('r1'), 'lol') = 1, 'troll group eliminated';
  assert pg_temp.games_writes() = n, 'answer-group elimination must not write games';
  assert public.reveal_round(pg_temp.id('r1')) = '{"poison": 2, "no_answer": 1}'::jsonb, 'reveal counts';
  assert (select status = 'eliminated' and eliminated_reason = 'poison' from public.players where id = pg_temp.id('p1')), 'p1 poison';
  assert (select eliminated_reason = 'poison' from public.players where id = pg_temp.id('p2')), 'p2 alias is poison';
  assert (select eliminated_reason = 'invalid' from public.players where id = pg_temp.id('p3')), 'p3 invalid';
  assert (select eliminated_reason = 'no_answer' from public.players where id = pg_temp.id('p4')), 'p4 no answer';
  assert (select alive_count = 0 and player_count = 4 from public.game_stats where game_id = pg_temp.id('game')), 'counts after reveal';
  assert (select revealed_answer = 'SDAO' from public.rounds where id = pg_temp.id('r1')), 'answer revealed';
  assert pg_temp.games_writes() - n = 1, 'reveal writes games once';
  -- groups: every answer (poison first, shown as the official answer), troll groups only counted;
  -- groups + ruled_out + no_answer = 4 players in the round; both poison spellings are one group
  assert public.round_results(pg_temp.id('r1')) =
    '{"status": "revealed", "answered": 3, "eliminated": 4, "no_answer": 1, "ruled_out": 1, "groups": [{"answer": "SDAO", "count": 2, "poison": true}]}'::jsonb,
    'round_results after reveal';
  perform pg_temp.expect_error(format('select public.reveal_round(%L)', pg_temp.id('r1')), 'round_not_revealable');
end $$;
reset role;

select pg_temp.as_user(pg_temp.id('b2'));
do $$ begin
  perform pg_temp.expect_error(format('select public.submit_answer(%L, ''late'')', pg_temp.id('r1')), 'round_not_open');
end $$;
reset role;

-- Undo round 1, then manual eliminate / revive are idempotent
select pg_temp.as_user(pg_temp.id('a1'));
do $$
declare n bigint := pg_temp.games_writes();
begin
  assert public.undo_round(pg_temp.id('r1')) = 3, 'undo revives 3, not the troll';
  assert pg_temp.games_writes() - n = 1, 'undo writes games once';
  assert (select status = 'eliminated' and eliminated_reason = 'invalid' from public.players where id = pg_temp.id('p3')),
    'an officer ruling survives undo (its answer must stay off /host)';
  assert public.revive_player(pg_temp.id('p3')) = true, 'officer can still revive the troll by hand';
  n := pg_temp.games_writes();
  assert (select alive_count from public.game_stats where game_id = pg_temp.id('game')) = 4, 'all alive after undo';
  assert public.eliminate_player(pg_temp.id('p4'), 'cam') = true, 'eliminate once';
  assert public.eliminate_player(pg_temp.id('p4'), 'cam') = false, 'second eliminate is a no-op';
  assert pg_temp.games_writes() = n, 'cam elimination must not write games';
  assert (select alive_count from public.game_stats where game_id = pg_temp.id('game')) = 3, 'counted once';
  assert public.revive_player(pg_temp.id('p4')) = true, 'revive';
  assert pg_temp.games_writes() - n = 1, 'revive writes games once';
  assert (select alive_count from public.game_stats where game_id = pg_temp.id('game')) = 4, 'alive after revive';
end $$;

-- Round 2: timer expiry is enforced by the server
insert into t select 'r2', (public.create_round(pg_temp.id('game'), 'text', 'Fruit', 'Mango')).id;
select public.start_round(pg_temp.id('r2'), 10);
reset role;
-- 1 s after the timer: still inside the submit grace, so reveal must wait
update public.rounds set ends_at = now() - interval '1 second' where id = pg_temp.id('r2');
select pg_temp.as_user(pg_temp.id('a1'));
do $$ begin
  perform pg_temp.expect_error(format('select public.reveal_round(%L)', pg_temp.id('r2')), 'timer_running');
end $$;
reset role;
update public.rounds set ends_at = now() - interval '10 seconds' where id = pg_temp.id('r2');
select pg_temp.as_user(pg_temp.id('b2'));
do $$ begin
  perform pg_temp.expect_error(format('select public.submit_answer(%L, ''apple'')', pg_temp.id('r2')), 'time_up');
end $$;
reset role;

-- Device reset: a new device rejoins by name after lock, keeping the row
select pg_temp.as_user(pg_temp.id('a1'));
select public.reset_player_device(pg_temp.id('p2'));
reset role;
select pg_temp.as_user(pg_temp.id('b5'));
do $$ begin
  assert (public.join_game('maria santos', true)).id = pg_temp.id('p2'), 'rebound to existing player';
  assert (select count(*) from public.players) = 1, 'new device sees its player row';
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b2'));
do $$ begin
  assert (select count(*) from public.players) = 0, 'old device lost access';
end $$;
reset role;

-- Reveal after the grace; draft delete + renumber; remove a player
select pg_temp.as_user(pg_temp.id('a1'));
do $$
declare n bigint := pg_temp.games_writes();
begin
  assert public.reveal_round(pg_temp.id('r2')) = '{"poison": 0, "no_answer": 4}'::jsonb, 'reveal after grace, nobody answered';
  assert public.undo_round(pg_temp.id('r2')) = 4, 'undo when everyone fell';
  n := pg_temp.games_writes();
  assert public.remove_player(pg_temp.id('p3')) = true, 'remove player';
  assert public.remove_player(pg_temp.id('p3')) = false, 'second remove is a no-op';
  assert pg_temp.games_writes() = n, 'remove_player must not write games';
  assert (select player_count = 3 and alive_count = 3 from public.game_stats where game_id = pg_temp.id('game')), 'counts after remove';
  perform pg_temp.expect_error(format('select public.delete_round(%L)', pg_temp.id('r1')), 'round_not_draft');
end $$;
insert into t select 'r3', (public.create_round(pg_temp.id('game'), 'cam', 'Pet', 'Dog')).id;
insert into t select 'r4', (public.create_round(pg_temp.id('game'), 'text', 'Color', 'Blue')).id;
insert into t select 'r5', (public.create_round(pg_temp.id('game'), 'text', 'Snack', 'Chips')).id;
do $$ begin
  assert public.delete_round(pg_temp.id('r3')) = true, 'delete draft';
  assert (select array_agg(number order by number) from public.rounds where game_id = pg_temp.id('game')) = array[1, 2, 3, 4],
    'drafts renumbered';
  assert (select number from public.rounds where id = pg_temp.id('r5')) = 4, 'last draft moved up';
end $$;
reset role;

-- S06 crowd poison: a text round with no preset poison; officers pick the group(s) at the reveal
select pg_temp.as_user(pg_temp.id('a1'));
insert into t select 'r6', (public.create_round(pg_temp.id('game'), 'text', 'Drink', null)).id;
do $$ begin
  assert (select count(*) from public.round_secrets where round_id = pg_temp.id('r6')) = 0, 'crowd round has no preset poison';
  perform pg_temp.expect_error(format('select public.create_round(%L, ''cam'', ''Pet'', null)', pg_temp.id('game')), 'invalid_poison');
end $$;
select public.start_round(pg_temp.id('r6'), 10);
do $$ begin
  -- play order: r6 was queued 5th but is the 3rd round played; r4 and r5 move down
  assert (select number from public.rounds where id = pg_temp.id('r6')) = 3, 'started round takes the next play number';
  assert (select array_agg(number order by number) from public.rounds where game_id = pg_temp.id('game')) = array[1, 2, 3, 4, 5],
    'numbers stay 1..n after the move';
  assert (select number from public.rounds where id = pg_temp.id('r4')) = 4 and (select number from public.rounds where id = pg_temp.id('r5')) = 5,
    'queued rounds keep their order';
end $$;
do $$ begin
  perform pg_temp.expect_error(format('select public.set_round_level(%L, ''narrow'')', pg_temp.id('r6')), 'round_not_draft');
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b1'));
select public.submit_answer(pg_temp.id('r6'), 'Coke');
do $$ begin
  perform pg_temp.expect_error(format('select public.reveal_round(%L, array[''water''])', pg_temp.id('r6')), 'forbidden');
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b5'));
select public.submit_answer(pg_temp.id('r6'), 'coca cola');
reset role;
select pg_temp.as_user(pg_temp.id('b4'));
select public.submit_answer(pg_temp.id('r6'), 'Water');
reset role;
update public.rounds set ends_at = now() - interval '10 seconds' where id = pg_temp.id('r6');
select pg_temp.as_user(pg_temp.id('a1'));
do $$
declare
  n bigint := pg_temp.games_writes();
  r jsonb;
begin
  perform pg_temp.expect_error(format('select public.reveal_round(%L)', pg_temp.id('r6')), 'poison_required');
  -- the officer merged "Coke" and "coca cola" into one poison: both out, Water safe
  assert public.reveal_round(pg_temp.id('r6'), array['Coke', 'coca cola']) = '{"poison": 2, "no_answer": 0}'::jsonb, 'crowd reveal counts';
  assert pg_temp.games_writes() - n = 1, 'crowd reveal writes games once';
  assert (select revealed_answer in ('Coke', 'coca cola') from public.rounds where id = pg_temp.id('r6')), 'poison shown as a typed spelling';
  assert (select status = 'alive' from public.players where id = pg_temp.id('p4')), 'Water survives';
  assert (select count(*) from public.players where game_id = pg_temp.id('game') and eliminated_reason = 'poison' and eliminated_round_id = pg_temp.id('r6')) = 2, 'both spellings out';
  r := public.round_results(pg_temp.id('r6'));
  assert jsonb_array_length(r->'groups') = 2 and (r->'groups'->0->>'count')::int = 2 and (r->'groups'->0->>'poison')::boolean,
    'host shows the merged spellings as one poison bar';
  assert public.undo_round(pg_temp.id('r6')) = 2, 'undo crowd round';
end $$;
-- every answer different: the officer picks nothing, only non-answerers go out
insert into t select 'r7', (public.create_round(pg_temp.id('game'), 'text', 'Snack', '')).id;
select public.start_round(pg_temp.id('r7'), 10);
reset role;
select pg_temp.as_user(pg_temp.id('b1'));
select public.submit_answer(pg_temp.id('r7'), 'chips');
reset role;
select pg_temp.as_user(pg_temp.id('b5'));
select public.submit_answer(pg_temp.id('r7'), 'candy');
reset role;
update public.rounds set ends_at = now() - interval '10 seconds' where id = pg_temp.id('r7');
select pg_temp.as_user(pg_temp.id('a1'));
do $$ begin
  assert public.reveal_round(pg_temp.id('r7'), '{}'::text[]) = '{"poison": 0, "no_answer": 1}'::jsonb, 'empty pick: only the non-answerer is out';
  assert (select revealed_answer is null from public.rounds where id = pg_temp.id('r7')), 'no poison this round';
  assert (select count(*) from public.round_secrets where round_id = pg_temp.id('r7')) = 0, 'no secret stored for an empty pick';
  assert (select alive_count = 2 from public.game_stats where game_id = pg_temp.id('game')), 'counts after empty pick';
end $$;
reset role;

-- Sudden death: 2 left (Juan p1 via b1, Maria p2 via b5). Fastest answer from a player still in wins.
select pg_temp.as_user(pg_temp.id('a1'));
insert into t select 'r8', (public.create_round(pg_temp.id('game'), 'text', 'Fruit', null)).id;
insert into t select 'r9', (public.create_round(pg_temp.id('game'), 'cam', 'Pet', 'Dog')).id;
insert into t select 'r10', (public.create_round(pg_temp.id('game'), 'text', 'Snack', null)).id;
do $$
declare n bigint := pg_temp.games_writes();
begin
  perform pg_temp.expect_error(format('select public.start_sudden_death(%L, 10)', pg_temp.id('r9')), 'sudden_death_text_only');
  perform pg_temp.expect_error(format('select public.start_sudden_death(%L, 4)', pg_temp.id('r8')), 'invalid_duration');
  perform public.start_sudden_death(pg_temp.id('r8'), 10);
  assert pg_temp.games_writes() - n = 1, 'start_sudden_death writes games once';
  assert (select sudden_death and started_at = now() + interval '5 seconds' and ends_at = started_at + interval '10 seconds'
            from public.rounds where id = pg_temp.id('r8')), 'sudden death opens after a 5 s lead-in';
  perform pg_temp.expect_error(format('select public.start_sudden_death(%L, 10)', pg_temp.id('r10')), 'other_round_running');
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b1'));
do $$ begin
  perform pg_temp.expect_error(format('select public.start_sudden_death(%L, 10)', pg_temp.id('r10')), 'forbidden');
  perform pg_temp.expect_error(format('select public.submit_answer(%L, ''mango'')', pg_temp.id('r8')), 'not_started');
end $$;
reset role;
-- now() is frozen in this transaction: open the round and order the answers by hand
update public.rounds set started_at = now() - interval '5 seconds' where id = pg_temp.id('r8');
select pg_temp.as_user(pg_temp.id('b5'));
select public.submit_answer(pg_temp.id('r8'), 'Mango');
reset role;
select pg_temp.as_user(pg_temp.id('b1'));
select public.submit_answer(pg_temp.id('r8'), 'mango');
reset role;
update public.answers set submitted_at = now() - interval '3 seconds'
 where round_id = pg_temp.id('r8') and player_id = pg_temp.id('p1');
select pg_temp.as_user(pg_temp.id('a1'));
do $$ begin
  perform pg_temp.expect_error(format('select public.reveal_sudden_death(%L)', pg_temp.id('r8')), 'timer_running');
  perform pg_temp.expect_error(format('select public.reveal_round(%L, ''{}''::text[])', pg_temp.id('r8')), 'sudden_death_round');
  perform pg_temp.expect_error(format('select public.reveal_sudden_death(%L)', pg_temp.id('r7')), 'round_not_revealable');
end $$;
select public.close_round(pg_temp.id('r8'));
do $$
declare
  n bigint := pg_temp.games_writes();
  r jsonb;
begin
  r := public.reveal_sudden_death(pg_temp.id('r8'));
  assert pg_temp.games_writes() - n = 1, 'sudden death reveal writes games once';
  assert r = jsonb_build_object('winner', pg_temp.id('p1'), 'slower', 1, 'no_answer', 0), 'fastest wins: ' || r::text;
  assert (select status = 'alive' from public.players where id = pg_temp.id('p1')), 'Juan still in';
  assert (select eliminated_reason = 'sudden_death' and eliminated_round_id = pg_temp.id('r8')
            from public.players where id = pg_temp.id('p2')), 'Maria out: slower';
  assert (select alive_count = 1 from public.game_stats where game_id = pg_temp.id('game')), 'one left';
  assert public.undo_round(pg_temp.id('r8')) = 1, 'undo brings the slower player back';
  assert (select alive_count = 2 from public.game_stats where game_id = pg_temp.id('game')), 'two again';
end $$;
-- second sudden death: only Maria answers, so Juan is out for no answer
select public.start_sudden_death(pg_temp.id('r10'), 10);
reset role;
update public.rounds set started_at = now() - interval '5 seconds' where id = pg_temp.id('r10');
select pg_temp.as_user(pg_temp.id('b5'));
select public.submit_answer(pg_temp.id('r10'), 'chips');
reset role;
update public.rounds set ends_at = now() - interval '10 seconds' where id = pg_temp.id('r10');
select pg_temp.as_user(pg_temp.id('a1'));
do $$ begin
  assert public.reveal_sudden_death(pg_temp.id('r10')) = jsonb_build_object('winner', pg_temp.id('p2'), 'slower', 0, 'no_answer', 1),
    'only answer wins, non-answerer out';
  assert (select eliminated_reason = 'no_answer' from public.players where id = pg_temp.id('p1')), 'Juan out: no answer';
  assert public.undo_round(pg_temp.id('r10')) = 1, 'undo second sudden death';
end $$;
reset role;

-- Ending the game
select pg_temp.as_user(pg_temp.id('a1'));
insert into tc values ('before_end', pg_temp.games_writes());
select public.end_game(pg_temp.id('game'));
do $$ begin
  assert pg_temp.games_writes() - (select cnt from tc where k = 'before_end') = 1, 'end_game writes games once';
end $$;
reset role;
select pg_temp.as_user(pg_temp.id('b1'));
do $$ begin
  perform pg_temp.expect_error('select public.join_game(''Someone New'', true)', 'no_active_game');
end $$;
reset role;

select 'ALL DB TESTS PASSED' as result;
