-- Keep realtime under the Supabase Free limit (100 messages/second; one change
-- delivered to N subscribers counts as N messages).
--
-- Before: every join/elimination updated the games row that all ~85 clients
-- watch, and a reveal pushed up to 80 player-row changes to every officer.
-- After:
--   * counts live in game_stats, watched only by officer/host screens;
--   * games changes only on transitions (lobby, round start/close/reveal,
--     revive, end): about one message per client per transition;
--   * players, rounds and answers leave the realtime publication; clients
--     refetch them when games or game_stats changes (and on a slow poll).

create table public.game_stats (
  game_id uuid primary key references public.games (id) on delete cascade,
  player_count integer not null default 0,
  alive_count integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.game_stats enable row level security;
revoke all on public.game_stats from anon, authenticated;
grant select on public.game_stats to anon, authenticated;
create policy game_stats_read on public.game_stats for select to anon, authenticated using (true);

insert into public.game_stats (game_id, player_count, alive_count)
select g.id,
       (select count(*) from public.players p where p.game_id = g.id),
       (select count(*) from public.players p where p.game_id = g.id and p.status = 'alive')
  from public.games g;

alter table public.games drop column player_count, drop column alive_count;
alter table public.games add column updated_at timestamptz not null default now();

-- every new game gets its stats row
create function private.game_stats_init()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.game_stats (game_id) values (new.id);
  return new;
end;
$$;
create trigger games_stats_init after insert on public.games
  for each row execute function private.game_stats_init();

-- Counts: lock the stats row, then count in a fresh statement (see migration 002).
create or replace function private.recount(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.game_stats where game_id = p_game_id for update;
  update public.game_stats s
     set player_count = (select count(*) from public.players p where p.game_id = s.game_id),
         alive_count = (select count(*) from public.players p where p.game_id = s.game_id and p.status = 'alive'),
         updated_at = now()
   where s.game_id = p_game_id;
end;
$$;

-- Round closed or revealed: nudge every client once through games.
-- (Starting a round already updates games inside start_round.)
create function private.touch_game_from_round()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.games set updated_at = now() where id = new.game_id;
  return null;
end;
$$;
create trigger rounds_touch_game after update of status on public.rounds
  for each row when (new.status in ('closed', 'revealed') and old.status is distinct from new.status)
  execute function private.touch_game_from_round();

-- Revivals (revive_player, undo_round): one nudge per statement, not per row,
-- so revived players learn it without 80 separate broadcasts.
create function private.touch_game_on_revive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.games g set updated_at = now()
   where g.id in (
     select n.game_id from new_rows n join old_rows o on o.id = n.id
      where o.status = 'eliminated' and n.status = 'alive'
   );
  return null;
end;
$$;
create trigger players_touch_game_on_revive after update on public.players
  referencing old table as old_rows new table as new_rows
  for each statement execute function private.touch_game_on_revive();

-- Device reset changes no count, but the officer roster should show it live.
create function private.touch_stats_on_reset()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.game_stats set updated_at = now() where game_id = new.game_id;
  return null;
end;
$$;
create trigger players_touch_stats_on_reset after update of rejoin_allowed on public.players
  for each row when (new.rejoin_allowed and not old.rejoin_allowed)
  execute function private.touch_stats_on_reset();

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_admin() to authenticated;

alter publication supabase_realtime drop table public.players, public.answers, public.rounds;
alter publication supabase_realtime add table public.game_stats;
