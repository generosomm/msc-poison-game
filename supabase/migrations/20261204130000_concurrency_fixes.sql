-- Concurrency fixes found in S01 review.
-- 1. recount: lock the game row first, then count in a separate statement, so
--    two officers eliminating at the same moment cannot leave alive_count stale.
-- 2. submit_answer: read the round FOR SHARE, so a submit waits behind a running
--    reveal (FOR UPDATE) and then sees status 'revealed' instead of slipping in.

create or replace function private.recount(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.games where id = p_game_id for update;
  update public.games g
     set player_count = (select count(*) from public.players p where p.game_id = g.id),
         alive_count = (select count(*) from public.players p where p.game_id = g.id and p.status = 'alive')
   where g.id = p_game_id;
end;
$$;

create or replace function public.submit_answer(p_round_id uuid, p_answer text)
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

  select * into v_round from public.rounds where id = p_round_id for share;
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

-- create or replace keeps existing grants; restate the private lock-down anyway.
revoke all on function private.recount(uuid) from public, anon, authenticated;
