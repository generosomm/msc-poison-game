-- Two fixes to what /host shows after migration 008 (advisor review, Dec 4):
-- 1. Poison spellings (the answer plus its aliases) are one bar, not one red
--    "Mango" bar per spelling.
-- 2. Undo round no longer revives players an officer ruled out as trolls
--    ('invalid'): their answer would then show on the shared screen. Undo is
--    for "the poison got everyone"; an officer can still Revive one by hand.

create or replace function public.round_results(p_round_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_keys text[];
  v_answered integer;
  v_groups jsonb := '[]'::jsonb;
  v_eliminated integer := 0;
  v_no_answer integer := 0;
  v_ruled_out integer := 0;
begin
  perform private.require_admin();
  select * into v_round from public.rounds where id = p_round_id;
  if not found then
    raise exception 'round_not_found' using errcode = 'P0001';
  end if;

  select count(*) into v_answered from public.answers where round_id = p_round_id;

  if v_round.status = 'revealed' then
    select poison_keys into v_keys from public.round_secrets where round_id = p_round_id;
    select count(*),
           count(*) filter (where eliminated_reason = 'no_answer'),
           count(*) filter (where eliminated_reason = 'invalid')
      into v_eliminated, v_no_answer, v_ruled_out
      from public.players where eliminated_round_id = p_round_id;
    select coalesce(jsonb_agg(g order by g.poison desc, g.count desc, g.answer), '[]'::jsonb) into v_groups
      from (
        select case when bool_or(x.poison) then v_round.revealed_answer
                    else mode() within group (order by x.raw) end as answer,
               count(*)::integer as count,
               bool_or(x.poison) as poison
          from (select a.raw,
                       a.normalized = any (v_keys) as poison,
                       -- every poison spelling shares one key ('' is never a real answer)
                       case when a.normalized = any (v_keys) then '' else a.normalized end as k
                  from public.answers a
                 where a.round_id = p_round_id
                   and not exists (select 1 from public.players p
                                    where p.id = a.player_id and p.eliminated_round_id = p_round_id
                                      and p.eliminated_reason = 'invalid')) x
         group by x.k
         order by bool_or(x.poison) desc, count(*) desc
         limit 100
      ) g;
  end if;

  return jsonb_build_object(
    'status', v_round.status,
    'answered', v_answered,
    'eliminated', v_eliminated,
    'no_answer', v_no_answer,
    'ruled_out', v_ruled_out,
    'groups', v_groups
  );
end;
$$;

create or replace function public.undo_round(p_round_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game_id uuid;
  v_count integer;
begin
  perform private.require_admin();
  select game_id into v_game_id from public.rounds where id = p_round_id;
  if not found then
    raise exception 'round_not_found' using errcode = 'P0001';
  end if;
  update public.players
     set status = 'alive', eliminated_round_id = null, eliminated_reason = null, eliminated_at = null
   where eliminated_round_id = p_round_id and status = 'eliminated'
     and eliminated_reason is distinct from 'invalid';
  get diagnostics v_count = row_count;
  perform private.recount(v_game_id);
  return v_count;
end;
$$;
