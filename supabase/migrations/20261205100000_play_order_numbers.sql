-- Round numbers follow play order (Dec 5 committee test, Merwin): officers pick any
-- queued round with Play next, so players saw "Round 1", then "Round 17". Now the
-- round being started takes the next number after the rounds already played, and
-- the queued rounds in between move down one place. Every screen keeps showing
-- rounds.number, so phones, the host screen and the reports read 1, 2, 3...

create function private.take_next_number(p_round_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_next integer;
begin
  -- callers already hold the round row and the game row (for update)
  select * into v_round from public.rounds where id = p_round_id;
  select coalesce(max(number), 0) + 1 into v_next
    from public.rounds
   where game_id = v_round.game_id and status <> 'draft' and id <> p_round_id;
  if v_round.number <= v_next then
    return; -- already in place (only drafts can sit above the played rounds)
  end if;
  -- three steps so the unique (game_id, number) never sees a duplicate
  update public.rounds set number = number + 100000
   where game_id = v_round.game_id and number >= v_next and number < v_round.number;
  update public.rounds set number = v_next where id = p_round_id;
  update public.rounds set number = number - 99999
   where game_id = v_round.game_id and number > 100000;
end;
$$;
revoke execute on function private.take_next_number(uuid) from public, anon, authenticated;

create or replace function public.start_round(p_round_id uuid, p_seconds integer)
 returns public.rounds
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_round public.rounds;
begin
  perform private.require_admin();
  if p_seconds not between 5 and 600 then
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

  perform private.take_next_number(p_round_id);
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
$function$;

create or replace function public.start_sudden_death(p_round_id uuid, p_seconds integer)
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

  perform private.take_next_number(p_round_id);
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
