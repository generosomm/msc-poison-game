-- Validated answers for ready-made text categories (Dec 5, Nichole): officers paste the
-- accepted answers, comma separated. During a round, answers that are not on the list
-- show first for officers to check; listed answers sit below. Officer-only, like the
-- rest of round_presets. answer_keys holds the same normalized form players' answers get.

alter table public.round_presets
  add column answers text[] not null default '{}',
  add column answer_keys text[] not null default '{}';

create function public.set_preset_answers(p_id uuid, p_answers text)
returns public.round_presets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list text[];
  v_keys text[];
  v_row public.round_presets;
begin
  perform private.require_admin();
  -- split on commas, tidy spaces, keep the first spelling of each answer, in order
  select coalesce(array_agg(item order by pos), '{}'), coalesce(array_agg(key order by pos), '{}')
    into v_list, v_keys
    from (
      select distinct on (key) item, key, pos
        from (
          select regexp_replace(btrim(x), '\s+', ' ', 'g') as item,
                 private.normalize_answer(x) as key, pos
            from unnest(string_to_array(coalesce(p_answers, ''), ',')) with ordinality as t(x, pos)
        ) s
       where key <> ''
       order by key, pos
    ) d;
  if cardinality(v_list) > 300 or exists (select 1 from unnest(v_list) a where char_length(a) > 60) then
    raise exception 'invalid_answers' using errcode = 'P0001';
  end if;

  update public.round_presets set answers = v_list, answer_keys = v_keys
   where id = p_id
  returning * into v_row;
  if not found then
    raise exception 'preset_not_found' using errcode = 'P0001';
  end if;
  return v_row;
end;
$$;

revoke execute on function public.set_preset_answers(uuid, text) from public, anon, authenticated;
grant execute on function public.set_preset_answers(uuid, text) to authenticated;
