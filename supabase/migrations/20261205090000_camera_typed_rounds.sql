-- Camera rounds where the players decide the poison (Dec 5, Merwin + committee GC):
-- players hold an item up on their Teams camera AND type what it is. It is a text round
-- underneath (typing, grouping, the Host's poison tick, reveal, no-answer out, sudden death all
-- work as in text rounds); on_cam only changes the wording on phones and screens. Camera officers
-- check that each camera matches the typed answer BEFORE the reveal and mark mismatches out by hand.
-- Ready-made camera rounds: the poison item becomes optional. Empty = a typed camera round;
-- filled = the officers' poison as before (several items: "Hat, Cap").

alter table public.rounds add column on_cam boolean not null default false;

drop function public.create_round(uuid, text, text, text, text[], text);
create function public.create_round(
  p_game_id uuid, p_mode text, p_category text, p_poison text, p_aliases text[] default '{}',
  p_level text default null, p_on_cam boolean default false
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

  insert into public.rounds (game_id, number, mode, category, level, on_cam)
  values (
    p_game_id,
    coalesce((select max(number) from public.rounds where game_id = p_game_id), 0) + 1,
    p_mode,
    btrim(p_category),
    p_level,
    -- only typed rounds can be camera rounds of this kind; an officer-picked cam round is mode 'cam'
    p_mode = 'text' and coalesce(p_on_cam, false)
  )
  returning * into v_round;

  if v_keys is not null then
    insert into public.round_secrets (round_id, poison, poison_keys)
    values (v_round.id, btrim(p_poison), v_keys);
  end if;

  return v_round;
end;
$$;
revoke execute on function public.create_round(uuid, text, text, text, text[], text, boolean) from public, anon, authenticated;
grant execute on function public.create_round(uuid, text, text, text, text[], text, boolean) to authenticated;

alter table public.round_presets drop constraint round_presets_check;

create or replace function public.save_round_preset(
  p_id uuid, p_level text, p_category text, p_mode text default 'text', p_poison text default null
)
returns public.round_presets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category text := regexp_replace(btrim(coalesce(p_category, '')), '\s+', ' ', 'g');
  v_poison text := nullif(regexp_replace(btrim(coalesce(p_poison, '')), '\s+', ' ', 'g'), '');
  v_row public.round_presets;
begin
  perform private.require_admin();
  if p_level is null or p_level not in ('narrow', 'medium', 'broad') then
    raise exception 'invalid_level' using errcode = 'P0001';
  end if;
  if p_mode is null or p_mode not in ('text', 'cam') then
    raise exception 'invalid_mode' using errcode = 'P0001';
  end if;
  if char_length(v_category) not between 1 and 80 then
    raise exception 'invalid_category' using errcode = 'P0001';
  end if;
  -- camera: the poison item is optional (empty = players type, the crowd decides)
  if p_mode = 'cam' and char_length(coalesce(v_poison, '')) > 80 then
    raise exception 'invalid_poison' using errcode = 'P0001';
  end if;
  if p_mode = 'text' then
    v_poison := null;
  end if;
  -- the same category twice in one level (any case) would add the same round twice
  if exists (select 1 from public.round_presets
              where level = p_level and lower(category) = lower(v_category)
                and id is distinct from p_id) then
    raise exception 'preset_exists' using errcode = 'P0001';
  end if;

  if p_id is null then
    insert into public.round_presets (level, mode, category, poison, position)
    values (p_level, p_mode, v_category, v_poison,
            coalesce((select max(position) + 1 from public.round_presets where level = p_level), 0))
    returning * into v_row;
  else
    update public.round_presets
       set level = p_level, mode = p_mode, category = v_category, poison = v_poison,
           position = case when level = p_level then position
                           else coalesce((select max(r.position) + 1 from public.round_presets r where r.level = p_level), 0) end
     where id = p_id
    returning * into v_row;
    if not found then
      raise exception 'preset_not_found' using errcode = 'P0001';
    end if;
  end if;
  return v_row;
end;
$$;
