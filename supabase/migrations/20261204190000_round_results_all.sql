-- /host after the reveal: show every answer, not just the top 8 groups of 2+,
-- so the screen adds up (Merwin, Dec 4: "parang mali tingnan").
--   groups sum + ruled_out + no_answer = everyone who was alive for the round
-- Still no names, and answers an officer ruled out (troll groups, eliminated as
-- 'invalid') are only counted, never shown, so a rude answer stays off the
-- shared screen. At most 100 players, so at most 100 groups.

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
        select case when a.normalized = any (v_keys) then v_round.revealed_answer
                    else mode() within group (order by a.raw) end as answer,
               count(*)::integer as count,
               a.normalized = any (v_keys) as poison
          from public.answers a
         where a.round_id = p_round_id
           and not exists (select 1 from public.players p
                            where p.id = a.player_id and p.eliminated_round_id = p_round_id
                              and p.eliminated_reason = 'invalid')
         group by a.normalized
         order by a.normalized = any (v_keys) desc, count(*) desc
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
