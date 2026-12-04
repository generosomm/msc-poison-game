-- games.updated_at is the "something changed, re-read" signal for player
-- screens (migration 004). set_lobby, start_round and end_game wrote games
-- without moving it, so a screen keyed on it would miss a round start.
-- Now every write to games moves it, unless the write sets it itself.

create function private.games_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_at is not distinct from old.updated_at then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
create trigger games_set_updated_at before update on public.games
  for each row execute function private.games_set_updated_at();

revoke all on function private.games_set_updated_at() from public, anon, authenticated;
