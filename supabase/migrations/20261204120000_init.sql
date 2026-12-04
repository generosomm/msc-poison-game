-- MSC Poison Game: schema, RLS and RPCs.
-- Rule: players never write tables directly. Every change goes through a
-- security definer function below, which checks identity and game state.
-- Anonymous players also have the `authenticated` role, so admin checks
-- always use private.is_admin(), never the role.

create extension if not exists unaccent with schema extensions;
create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------- tables

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'MSC Poison Game' check (char_length(title) between 1 and 80),
  phase text not null default 'lobby' check (phase in ('lobby', 'playing', 'ended')),
  lobby_open boolean not null default false,
  join_deadline timestamptz,
  current_round_id uuid,
  player_count integer not null default 0,
  alive_count integer not null default 0,
  created_at timestamptz not null default now()
);
-- Only one game can be running at a time; players join "the" active game.
create unique index games_one_active on public.games ((true)) where phase <> 'ended';

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  number integer not null check (number > 0),
  mode text not null check (mode in ('text', 'cam')),
  category text not null check (char_length(category) between 1 and 80),
  status text not null default 'draft' check (status in ('draft', 'open', 'closed', 'revealed')),
  started_at timestamptz,
  ends_at timestamptz,
  revealed_answer text,
  created_at timestamptz not null default now(),
  unique (game_id, number)
);

alter table public.games
  add constraint games_current_round_fk foreign key (current_round_id)
  references public.rounds (id) on delete set null;

-- Poison answers live apart from rounds so players can never select them.
create table public.round_secrets (
  round_id uuid primary key references public.rounds (id) on delete cascade,
  poison text not null check (char_length(poison) between 1 and 80),
  poison_keys text[] not null check (cardinality(poison_keys) > 0)
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  auth_uid uuid references auth.users (id) on delete set null,
  rejoin_allowed boolean not null default false,
  full_name text not null check (char_length(full_name) between 2 and 60),
  name_key text not null,
  status text not null default 'alive' check (status in ('alive', 'eliminated')),
  eliminated_round_id uuid references public.rounds (id) on delete set null,
  eliminated_reason text check (eliminated_reason in ('poison', 'no_answer', 'invalid', 'cam', 'manual')),
  eliminated_at timestamptz,
  consent_at timestamptz not null,
  joined_at timestamptz not null default now(),
  unique (game_id, name_key),
  unique (game_id, auth_uid)
);
create index players_auth_uid_idx on public.players (auth_uid);
create index players_eliminated_round_idx on public.players (eliminated_round_id);

create table public.answers (
  round_id uuid not null references public.rounds (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  raw text not null check (char_length(raw) between 1 and 60),
  normalized text not null check (normalized <> ''),
  submitted_at timestamptz not null default now(),
  primary key (round_id, player_id)
);
create index answers_round_normalized_idx on public.answers (round_id, normalized);
create index answers_player_idx on public.answers (player_id);

-- ---------------------------------------------------------------- helpers

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

-- lower-case, strip accents and punctuation, collapse spaces, max 60 chars
create function private.normalize_answer(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select left(btrim(regexp_replace(
    lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_text, ''))),
    '[^a-z0-9]+', ' ', 'g')), 60);
$$;

create function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

create function private.recount(p_game_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.games g
     set player_count = (select count(*) from public.players p where p.game_id = g.id),
         alive_count = (select count(*) from public.players p where p.game_id = g.id and p.status = 'alive')
   where g.id = p_game_id;
$$;

revoke all on all functions in schema private from public, anon, authenticated;
-- policies call is_admin() as the requesting role
grant execute on function private.is_admin() to authenticated;

-- ---------------------------------------------------------------- RLS

alter table public.admins enable row level security;
alter table public.games enable row level security;
alter table public.rounds enable row level security;
alter table public.round_secrets enable row level security;
alter table public.players enable row level security;
alter table public.answers enable row level security;

revoke all on public.admins, public.games, public.rounds, public.round_secrets,
  public.players, public.answers from anon, authenticated;
grant select on public.games to anon, authenticated;
grant select on public.admins, public.rounds, public.round_secrets,
  public.players, public.answers to authenticated;

create policy admins_self on public.admins for select to authenticated
  using (user_id = (select auth.uid()));

create policy games_read on public.games for select to anon, authenticated
  using (true);

create policy rounds_read on public.rounds for select to authenticated
  using (status <> 'draft' or (select private.is_admin()));

create policy round_secrets_admin on public.round_secrets for select to authenticated
  using ((select private.is_admin()));

create policy players_read on public.players for select to authenticated
  using (auth_uid = (select auth.uid()) or (select private.is_admin()));

create policy answers_read on public.answers for select to authenticated
  using (
    player_id in (select p.id from public.players p where p.auth_uid = (select auth.uid()))
    or (select private.is_admin())
  );

-- ---------------------------------------------------------------- player RPCs

create function public.server_now()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now(); $$;

-- Join the active game, or return the caller's existing player row.
-- Also rebinds a player whose device an admin reset (works after lock).
create function public.join_game(p_full_name text, p_consent boolean)
returns public.players
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_key text := private.normalize_answer(p_full_name);
  v_game public.games;
  v_player public.players;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if p_consent is not true then
    raise exception 'consent_required' using errcode = 'P0001';
  end if;
  if char_length(v_name) not between 2 and 60 or char_length(v_key) < 2 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;

  select * into v_game from public.games where phase <> 'ended' for update;
  if not found then
    raise exception 'no_active_game' using errcode = 'P0001';
  end if;

  select * into v_player from public.players
   where game_id = v_game.id and auth_uid = v_uid;
  if found then
    return v_player;
  end if;

  select * into v_player from public.players
   where game_id = v_game.id and name_key = v_key
   for update;
  if found then
    if v_player.rejoin_allowed and v_player.auth_uid is null then
      update public.players
         set auth_uid = v_uid, rejoin_allowed = false
       where id = v_player.id
      returning * into v_player;
      return v_player;
    end if;
    raise exception 'name_taken' using errcode = 'P0001';
  end if;

  if not v_game.lobby_open
     or (v_game.join_deadline is not null and now() > v_game.join_deadline) then
    raise exception 'lobby_closed' using errcode = 'P0001';
  end if;

  insert into public.players (game_id, auth_uid, full_name, name_key, consent_at)
  values (v_game.id, v_uid, v_name, v_key, now())
  returning * into v_player;

  perform private.recount(v_game.id);
  return v_player;
end;
$$;

create function public.submit_answer(p_round_id uuid, p_answer text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_round public.rounds;
  v_player public.players;
  v_raw text := btrim(coalesce(p_answer, ''));
  v_norm text := private.normalize_answer(p_answer);
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into v_round from public.rounds where id = p_round_id;
  if not found or v_round.status <> 'open' or v_round.mode <> 'text' then
    raise exception 'round_not_open' using errcode = 'P0001';
  end if;
  if now() > v_round.ends_at + interval '2 seconds' then
    raise exception 'time_up' using errcode = 'P0001';
  end if;

  select * into v_player from public.players
   where game_id = v_round.game_id and auth_uid = v_uid;
  if not found then
    raise exception 'not_a_player' using errcode = 'P0001';
  end if;
  if v_player.status <> 'alive' then
    raise exception 'eliminated' using errcode = 'P0001';
  end if;

  if char_length(v_raw) not between 1 and 60 or v_norm = '' then
    raise exception 'invalid_answer' using errcode = 'P0001';
  end if;

  insert into public.answers (round_id, player_id, raw, normalized)
  values (p_round_id, v_player.id, v_raw, v_norm)
  on conflict (round_id, player_id) do nothing;
  if not found then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;

  return v_norm;
end;
$$;

-- ---------------------------------------------------------------- admin RPCs

create function public.create_game(p_title text default 'MSC Poison Game')
returns public.games
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  perform private.require_admin();
  insert into public.games (title) values (coalesce(nullif(btrim(p_title), ''), 'MSC Poison Game'))
  returning * into v_game;
  return v_game;
exception when unique_violation then
  raise exception 'game_already_active' using errcode = 'P0001';
end;
$$;

create function public.set_lobby(p_game_id uuid, p_open boolean, p_deadline timestamptz default null)
returns public.games
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  perform private.require_admin();
  update public.games
     set lobby_open = p_open, join_deadline = p_deadline
   where id = p_game_id and phase <> 'ended'
  returning * into v_game;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;
  return v_game;
end;
$$;

create function public.create_round(
  p_game_id uuid, p_mode text, p_category text, p_poison text, p_aliases text[] default '{}'
)
returns public.rounds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_keys text[];
begin
  perform private.require_admin();

  select array_agg(distinct k) into v_keys
    from (
      select private.normalize_answer(x) as k
        from unnest(array_prepend(p_poison, coalesce(p_aliases, '{}'))) as x
    ) s
   where k <> '';
  if v_keys is null then
    raise exception 'invalid_poison' using errcode = 'P0001';
  end if;

  perform 1 from public.games where id = p_game_id and phase <> 'ended' for update;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;

  insert into public.rounds (game_id, number, mode, category)
  values (
    p_game_id,
    coalesce((select max(number) from public.rounds where game_id = p_game_id), 0) + 1,
    p_mode,
    btrim(p_category)
  )
  returning * into v_round;

  insert into public.round_secrets (round_id, poison, poison_keys)
  values (v_round.id, btrim(p_poison), v_keys);

  return v_round;
end;
$$;

create function public.start_round(p_round_id uuid, p_seconds integer)
returns public.rounds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
begin
  perform private.require_admin();
  if p_seconds not between 5 and 300 then
    raise exception 'invalid_duration' using errcode = 'P0001';
  end if;

  select * into v_round from public.rounds where id = p_round_id for update;
  if not found or v_round.status <> 'draft' then
    raise exception 'round_not_draft' using errcode = 'P0001';
  end if;
  perform 1 from public.games where id = v_round.game_id and phase <> 'ended' for update;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rounds
              where game_id = v_round.game_id and status in ('open', 'closed')) then
    raise exception 'other_round_running' using errcode = 'P0001';
  end if;

  update public.rounds
     set status = 'open', started_at = now(), ends_at = now() + make_interval(secs => p_seconds)
   where id = p_round_id
  returning * into v_round;

  -- starting any round locks the lobby
  update public.games
     set phase = 'playing', lobby_open = false, current_round_id = p_round_id
   where id = v_round.game_id;

  return v_round;
end;
$$;

create function public.close_round(p_round_id uuid)
returns public.rounds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
begin
  perform private.require_admin();
  update public.rounds
     set status = 'closed', ends_at = least(ends_at, now())
   where id = p_round_id and status = 'open'
  returning * into v_round;
  if not found then
    raise exception 'round_not_open' using errcode = 'P0001';
  end if;
  return v_round;
end;
$$;

-- Eliminates every alive player whose normalized answer equals p_normalized.
create function public.eliminate_answer_group(p_round_id uuid, p_normalized text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game_id uuid;
  v_count integer;
begin
  perform private.require_admin();
  select game_id into v_game_id from public.rounds where id = p_round_id;
  if not found then
    raise exception 'round_not_found' using errcode = 'P0001';
  end if;

  update public.players p
     set status = 'eliminated', eliminated_round_id = p_round_id,
         eliminated_reason = 'invalid', eliminated_at = now()
    from public.answers a
   where a.round_id = p_round_id and a.normalized = p_normalized
     and a.player_id = p.id and p.status = 'alive';
  get diagnostics v_count = row_count;

  perform private.recount(v_game_id);
  return v_count;
end;
$$;

-- Text round: eliminates poison matches and alive players who did not answer.
-- Cam round: only reveals; officers eliminate by hand.
create function public.reveal_round(p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_secret public.round_secrets;
  v_poison integer := 0;
  v_missing integer := 0;
begin
  perform private.require_admin();

  select * into v_round from public.rounds where id = p_round_id for update;
  if not found or v_round.status not in ('open', 'closed') then
    raise exception 'round_not_revealable' using errcode = 'P0001';
  end if;
  if v_round.status = 'open' and now() < v_round.ends_at then
    raise exception 'timer_running' using errcode = 'P0001';
  end if;
  select * into v_secret from public.round_secrets where round_id = p_round_id;

  if v_round.mode = 'text' then
    update public.players p
       set status = 'eliminated', eliminated_round_id = p_round_id,
           eliminated_reason = 'poison', eliminated_at = now()
      from public.answers a
     where a.round_id = p_round_id and a.player_id = p.id
       and p.status = 'alive' and a.normalized = any (v_secret.poison_keys);
    get diagnostics v_poison = row_count;

    update public.players p
       set status = 'eliminated', eliminated_round_id = p_round_id,
           eliminated_reason = 'no_answer', eliminated_at = now()
     where p.game_id = v_round.game_id and p.status = 'alive'
       and not exists (select 1 from public.answers a
                        where a.round_id = p_round_id and a.player_id = p.id);
    get diagnostics v_missing = row_count;
  end if;

  update public.rounds
     set status = 'revealed', revealed_answer = v_secret.poison,
         ends_at = least(ends_at, now())
   where id = p_round_id;

  perform private.recount(v_round.game_id);
  return jsonb_build_object('poison', v_poison, 'no_answer', v_missing);
end;
$$;

create function public.eliminate_player(p_player_id uuid, p_reason text default 'manual')
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game_id uuid;
begin
  perform private.require_admin();
  if p_reason not in ('cam', 'manual', 'invalid') then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;
  update public.players p
     set status = 'eliminated', eliminated_reason = p_reason, eliminated_at = now(),
         eliminated_round_id = (select g.current_round_id from public.games g where g.id = p.game_id)
   where p.id = p_player_id and p.status = 'alive'
  returning p.game_id into v_game_id;
  if v_game_id is null then
    return false; -- already eliminated (another admin was faster) or unknown
  end if;
  perform private.recount(v_game_id);
  return true;
end;
$$;

create function public.revive_player(p_player_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game_id uuid;
begin
  perform private.require_admin();
  update public.players
     set status = 'alive', eliminated_round_id = null, eliminated_reason = null, eliminated_at = null
   where id = p_player_id and status = 'eliminated'
  returning game_id into v_game_id;
  if v_game_id is null then
    return false;
  end if;
  perform private.recount(v_game_id);
  return true;
end;
$$;

-- Revives everyone eliminated in a round (lag, mistakes, everyone died).
create function public.undo_round(p_round_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game_id uuid;
  v_count integer;
begin
  perform private.require_admin();
  select game_id into v_game_id from public.rounds where id = p_round_id;
  if not found then
    raise exception 'round_not_found' using errcode = 'P0001';
  end if;
  update public.players
     set status = 'alive', eliminated_round_id = null, eliminated_reason = null, eliminated_at = null
   where eliminated_round_id = p_round_id and status = 'eliminated';
  get diagnostics v_count = row_count;
  perform private.recount(v_game_id);
  return v_count;
end;
$$;

-- Lets a player rejoin by name on a new device, even after the lobby locks.
create function public.reset_player_device(p_player_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.players set auth_uid = null, rejoin_allowed = true where id = p_player_id;
  return found;
end;
$$;

create function public.end_game(p_game_id uuid)
returns public.games
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  perform private.require_admin();
  update public.games set phase = 'ended', lobby_open = false
   where id = p_game_id and phase <> 'ended'
  returning * into v_game;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;
  return v_game;
end;
$$;

-- ---------------------------------------------------------------- function grants

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.server_now() to anon, authenticated;
grant execute on function
  public.join_game(text, boolean),
  public.submit_answer(uuid, text),
  public.create_game(text),
  public.set_lobby(uuid, boolean, timestamptz),
  public.create_round(uuid, text, text, text, text[]),
  public.start_round(uuid, integer),
  public.close_round(uuid),
  public.eliminate_answer_group(uuid, text),
  public.reveal_round(uuid),
  public.eliminate_player(uuid, text),
  public.revive_player(uuid),
  public.undo_round(uuid),
  public.reset_player_device(uuid),
  public.end_game(uuid)
to authenticated;

-- ---------------------------------------------------------------- realtime

alter publication supabase_realtime
  add table public.games, public.rounds, public.players, public.answers;
