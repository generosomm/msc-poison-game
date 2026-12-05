-- Officers edit the ready-made list from the officer page (Dec 5, Merwin): rename a
-- category, move it to another level, delete it, or add a new one. The list stays in
-- the officer-only round_presets table (never in the site's code). Editing the list
-- never changes rounds already added to a game: those are copies.
-- Writes go through these two functions only; the table stays read-only for clients.

create function public.save_round_preset(
  p_id uuid, p_level text, p_category text, p_mode text default 'text', p_poison text default null
)
returns public.round_presets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category text := regexp_replace(btrim(coalesce(p_category, '')), '\s+', ' ', 'g');
  v_poison text := nullif(btrim(coalesce(p_poison, '')), '');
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
  if p_mode = 'cam' and (v_poison is null or char_length(v_poison) > 80) then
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
           -- moved to another level: goes to the end of that level's list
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

create function public.delete_round_preset(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.round_presets where id = p_id;
  if not found then
    raise exception 'preset_not_found' using errcode = 'P0001';
  end if;
  return true;
end;
$$;

revoke execute on function public.save_round_preset(uuid, text, text, text, text), public.delete_round_preset(uuid)
  from public, anon, authenticated;
grant execute on function public.save_round_preset(uuid, text, text, text, text), public.delete_round_preset(uuid)
  to authenticated;
