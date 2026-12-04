-- Officers can set a round timer of up to 10 minutes (was 5).
-- Same function as in init, only the upper bound changes.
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
