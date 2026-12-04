-- Adjustable number of winners (committee chat, Dec 4): officers set how many
-- players should be left at the end. The game does not end by itself; the
-- officer page says when the target is reached, and the officer ends the game.

alter table public.games
  add column target_winners integer check (target_winners between 1 and 100);

create function public.set_target_winners(p_game_id uuid, p_target integer)
returns public.games
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  perform private.require_admin();
  if p_target is not null and p_target not between 1 and 100 then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  update public.games set target_winners = p_target
   where id = p_game_id and phase <> 'ended'
  returning * into v_game;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;
  return v_game;
end;
$$;

revoke execute on function public.set_target_winners(uuid, integer) from public, anon, authenticated;
grant execute on function public.set_target_winners(uuid, integer) to authenticated;
