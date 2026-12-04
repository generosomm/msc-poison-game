-- Round levels and ready-made rounds (Merwin, Dec 5).
-- Each round may carry a level so officers can pick the next one by how many
-- players it should take out:
--   narrow = few likely answers, big groups, more players out
--   medium
--   broad  = many likely answers, small groups, fewer players out
-- The ready-made list lives in round_presets: officers only, filled by hand
-- with SQL (the list itself stays out of the repo and the site's code).

-- 1. Level on rounds (null = not set)
alter table public.rounds
  add column level text check (level in ('narrow', 'medium', 'broad'));

-- 2. create_round takes an optional level (old callers without it still work)
drop function public.create_round(uuid, text, text, text, text[]);
create function public.create_round(
  p_game_id uuid, p_mode text, p_category text, p_poison text, p_aliases text[] default '{}',
  p_level text default null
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

  if p_level is not null and p_level not in ('narrow', 'medium', 'broad') then
    raise exception 'invalid_level' using errcode = 'P0001';
  end if;

  select array_agg(distinct k) into v_keys
    from (
      select private.normalize_answer(x) as k
        from unnest(array_prepend(p_poison, coalesce(p_aliases, '{}'))) as x
    ) s
   where k <> '';
  if v_keys is null and p_mode is distinct from 'text' then
    raise exception 'invalid_poison' using errcode = 'P0001';
  end if;

  perform 1 from public.games where id = p_game_id and phase <> 'ended' for update;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;

  insert into public.rounds (game_id, number, mode, category, level)
  values (
    p_game_id,
    coalesce((select max(number) from public.rounds where game_id = p_game_id), 0) + 1,
    p_mode,
    btrim(p_category),
    p_level
  )
  returning * into v_round;

  if v_keys is not null then
    insert into public.round_secrets (round_id, poison, poison_keys)
    values (v_round.id, btrim(p_poison), v_keys);
  end if;

  return v_round;
end;
$$;

-- 3. Change the level of a round that has not started yet
create function public.set_round_level(p_round_id uuid, p_level text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_level is not null and p_level not in ('narrow', 'medium', 'broad') then
    raise exception 'invalid_level' using errcode = 'P0001';
  end if;
  update public.rounds set level = p_level where id = p_round_id and status = 'draft';
  if not found then
    raise exception 'round_not_draft' using errcode = 'P0001';
  end if;
  return true;
end;
$$;

revoke execute on function public.create_round(uuid, text, text, text, text[], text),
  public.set_round_level(uuid, text) from public, anon, authenticated;
grant execute on function public.create_round(uuid, text, text, text, text[], text),
  public.set_round_level(uuid, text) to authenticated;

-- 4. Ready-made rounds: officers read them; nobody writes through the API
create table public.round_presets (
  id uuid primary key default gen_random_uuid(),
  level text not null check (level in ('narrow', 'medium', 'broad')),
  mode text not null default 'text' check (mode in ('text', 'cam')),
  category text not null check (char_length(category) between 1 and 80),
  poison text check (poison is null or char_length(poison) between 1 and 80),
  position integer not null default 0,
  check (mode = 'text' or poison is not null),
  unique (level, category)
);
alter table public.round_presets enable row level security;
revoke all on public.round_presets from anon, authenticated;
grant select on public.round_presets to authenticated;
create policy round_presets_admin on public.round_presets for select to authenticated
  using ((select private.is_admin()));
