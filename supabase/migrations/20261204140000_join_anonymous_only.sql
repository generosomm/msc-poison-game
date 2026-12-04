-- S02: join_game accepts anonymous (player) sessions only.

create or replace function public.join_game(p_full_name text, p_consent boolean)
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
  -- Players join from anonymous sessions only; an officer signed in on the same
  -- browser must not end up in the game under their officer account.
  if coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) is not true then
    raise exception 'officer_session' using errcode = 'P0001';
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
