-- Once a round has started the lobby stays locked: opening it is allowed only
-- while the game is still in the lobby phase. Closing it is always allowed.
-- (The officer panel already hides Open lobby after the start; this makes the
-- server refuse it too.)
create or replace function public.set_lobby(p_game_id uuid, p_open boolean, p_deadline timestamptz default null)
returns public.games
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  perform private.require_admin();
  select * into v_game from public.games where id = p_game_id and phase <> 'ended' for update;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;
  if p_open and v_game.phase <> 'lobby' then
    raise exception 'game_started' using errcode = 'P0001';
  end if;
  update public.games
     set lobby_open = p_open, join_deadline = p_deadline
   where id = p_game_id
  returning * into v_game;
  return v_game;
end;
$$;
