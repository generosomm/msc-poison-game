-- Sudden death (Merwin and Matthew, Dec 5): each game ends with exactly one winner
-- (prize: certificates). When a few players are left, an officer starts a queued
-- text round as sudden death: the fastest answer from a player still in wins and
-- everyone else still in is out (no answer = out as usual). Undo round works as usual.
--
-- Fairness: phones learn of the start over realtime (p95 under 0.7 s for 100 bots),
-- so the round opens 5 s after the officer clicks Start. Phones and the host count
-- 3-2-1 on the server clock and answers before the start are refused.
--
-- New functions only, plus one guard line each in submit_answer and reveal_round
-- (both copied unchanged from the live database otherwise).

-- 1. Flag on rounds, new out reason
alter table public.rounds add column sudden_death boolean not null default false;

alter table public.players drop constraint players_eliminated_reason_check;
alter table public.players add constraint players_eliminated_reason_check
  check (eliminated_reason in ('poison', 'no_answer', 'invalid', 'cam', 'manual', 'sudden_death'));

-- 2. Start a queued text round as sudden death
create function public.start_sudden_death(p_round_id uuid, p_seconds integer)
returns public.rounds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_alive integer;
  v_start timestamptz := now() + interval '5 seconds';
begin
  perform private.require_admin();
  if p_seconds not between 5 and 600 then
    raise exception 'invalid_duration' using errcode = 'P0001';
  end if;

  select * into v_round from public.rounds where id = p_round_id for update;
  if not found or v_round.status <> 'draft' then
    raise exception 'round_not_draft' using errcode = 'P0001';
  end if;
  if v_round.mode <> 'text' then
    raise exception 'sudden_death_text_only' using errcode = 'P0001';
  end if;
  perform 1 from public.games where id = v_round.game_id and phase <> 'ended' for update;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rounds
              where game_id = v_round.game_id and status in ('open', 'closed')) then
    raise exception 'other_round_running' using errcode = 'P0001';
  end if;
  select count(*) into v_alive from public.players where game_id = v_round.game_id and status = 'alive';
  if v_alive < 2 then
    raise exception 'sudden_death_needs_two' using errcode = 'P0001';
  end if;

  update public.rounds
     set status = 'open', sudden_death = true, started_at = v_start,
         ends_at = v_start + make_interval(secs => p_seconds)
   where id = p_round_id
  returning * into v_round;

  -- same single games write as start_round (locks the lobby, nudges every client)
  update public.games
     set phase = 'playing', lobby_open = false, current_round_id = p_round_id
   where id = v_round.game_id;

  return v_round;
end;
$$;

-- 3. Reveal: fastest answer from a player still in wins, every other player still in is out
create function public.reveal_sudden_death(p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_winner uuid;
  v_slower integer := 0;
  v_missing integer := 0;
begin
  perform private.require_admin();

  select * into v_round from public.rounds where id = p_round_id for update;
  if not found or v_round.status not in ('open', 'closed') or not v_round.sudden_death then
    raise exception 'round_not_revealable' using errcode = 'P0001';
  end if;
  if v_round.status = 'open' and now() < v_round.ends_at + interval '2 seconds' then
    raise exception 'timer_running' using errcode = 'P0001';
  end if;

  -- players ruled out as trolls during the round are no longer alive, so they cannot win
  select a.player_id into v_winner
    from public.answers a join public.players p on p.id = a.player_id
   where a.round_id = p_round_id and p.status = 'alive'
   order by a.submitted_at, a.player_id
   limit 1;

  update public.players p
     set status = 'eliminated', eliminated_round_id = p_round_id,
         eliminated_reason = 'no_answer', eliminated_at = now()
   where p.game_id = v_round.game_id and p.status = 'alive'
     and not exists (select 1 from public.answers a where a.round_id = p_round_id and a.player_id = p.id);
  get diagnostics v_missing = row_count;

  update public.players p
     set status = 'eliminated', eliminated_round_id = p_round_id,
         eliminated_reason = 'sudden_death', eliminated_at = now()
   where p.game_id = v_round.game_id and p.status = 'alive' and p.id is distinct from v_winner;
  get diagnostics v_slower = row_count;

  update public.rounds
     set status = 'revealed', revealed_answer = null, ends_at = least(ends_at, now())
   where id = p_round_id;

  perform private.recount(v_round.game_id);
  return jsonb_build_object('winner', v_winner, 'slower', v_slower, 'no_answer', v_missing);
end;
$$;

revoke execute on function public.start_sudden_death(uuid, integer), public.reveal_sudden_death(uuid)
  from public, anon, authenticated;
grant execute on function public.start_sudden_death(uuid, integer), public.reveal_sudden_death(uuid)
  to authenticated;

-- 4. submit_answer: refuse answers before a sudden-death round opens (one added check)
create or replace function public.submit_answer(p_round_id uuid, p_answer text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

  select * into v_round from public.rounds where id = p_round_id for share;
  if not found or v_round.status <> 'open' or v_round.mode <> 'text' then
    raise exception 'round_not_open' using errcode = 'P0001';
  end if;
  if v_round.sudden_death and now() < v_round.started_at then
    raise exception 'not_started' using errcode = 'P0001';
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
$function$;

-- 5. reveal_round: sudden-death rounds use reveal_sudden_death (one added check)
create or replace function public.reveal_round(p_round_id uuid, p_poison_keys text[] default null::text[])
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_round public.rounds;
  v_secret public.round_secrets;
  v_keys text[];
  v_shown text;
  v_poison integer := 0;
  v_missing integer := 0;
begin
  perform private.require_admin();

  select * into v_round from public.rounds where id = p_round_id for update;
  if not found or v_round.status not in ('open', 'closed') then
    raise exception 'round_not_revealable' using errcode = 'P0001';
  end if;
  if v_round.sudden_death then
    raise exception 'sudden_death_round' using errcode = 'P0001';
  end if;
  if v_round.status = 'open' and now() < v_round.ends_at + interval '2 seconds' then
    raise exception 'timer_running' using errcode = 'P0001';
  end if;
  select * into v_secret from public.round_secrets where round_id = p_round_id;

  if v_round.mode = 'text' and p_poison_keys is not null then
    if cardinality(p_poison_keys) > 100 then
      raise exception 'invalid_poison' using errcode = 'P0001';
    end if;
    select array_agg(distinct k) into v_keys
      from (select private.normalize_answer(x) as k from unnest(p_poison_keys) as x) s
     where k <> '';
    if v_keys is not null then
      -- shown as "the poison": the spelling most players typed among the picked groups
      select a.raw into v_shown
        from public.answers a
       where a.round_id = p_round_id and a.normalized = any (v_keys)
       group by a.raw
       order by count(*) desc, a.raw
       limit 1;
      v_shown := left(coalesce(v_shown, v_keys[1]), 80);
      insert into public.round_secrets (round_id, poison, poison_keys)
      values (p_round_id, v_shown, v_keys)
      on conflict (round_id) do update set poison = excluded.poison, poison_keys = excluded.poison_keys;
    else
      delete from public.round_secrets where round_id = p_round_id;
    end if;
  elsif v_secret.round_id is not null then
    v_keys := v_secret.poison_keys;
    v_shown := v_secret.poison;
  elsif v_round.mode = 'text' then
    raise exception 'poison_required' using errcode = 'P0001';
  end if;

  if v_round.mode = 'text' then
    if v_keys is not null then
      update public.players p
         set status = 'eliminated', eliminated_round_id = p_round_id,
             eliminated_reason = 'poison', eliminated_at = now()
        from public.answers a
       where a.round_id = p_round_id and a.player_id = p.id
         and p.status = 'alive' and a.normalized = any (v_keys);
      get diagnostics v_poison = row_count;
    end if;

    update public.players p
       set status = 'eliminated', eliminated_round_id = p_round_id,
           eliminated_reason = 'no_answer', eliminated_at = now()
     where p.game_id = v_round.game_id and p.status = 'alive'
       and not exists (select 1 from public.answers a
                        where a.round_id = p_round_id and a.player_id = p.id);
    get diagnostics v_missing = row_count;
  end if;

  -- null revealed_answer = no poison this round (screens say so)
  update public.rounds
     set status = 'revealed', revealed_answer = v_shown,
         ends_at = least(ends_at, now())
   where id = p_round_id;

  perform private.recount(v_round.game_id);
  return jsonb_build_object('poison', v_poison, 'no_answer', v_missing);
end;
$function$;
