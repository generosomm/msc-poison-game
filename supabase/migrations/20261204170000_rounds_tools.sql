-- S03: round tools.
--  * reveal_round waits for the same 2 s grace submit_answer gives, so an
--    answer sent in the last second is never cut off by a quick reveal.
--  * delete_round removes a draft and renumbers the drafts after it.
--  * round_results feeds /host: answered count any time; answer groups only
--    after the reveal, and only groups at least 2 players typed (or the
--    poison), so one troll cannot put text on the shared screen.
--  * remove_player takes a player (e.g. an offensive name) out of the game.

create or replace function public.reveal_round(p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_secret public.round_secrets;
  v_poison integer := 0;
  v_missing integer := 0;
begin
  perform private.require_admin();

  select * into v_round from public.rounds where id = p_round_id for update;
  if not found or v_round.status not in ('open', 'closed') then
    raise exception 'round_not_revealable' using errcode = 'P0001';
  end if;
  if v_round.status = 'open' and now() < v_round.ends_at + interval '2 seconds' then
    raise exception 'timer_running' using errcode = 'P0001';
  end if;
  select * into v_secret from public.round_secrets where round_id = p_round_id;

  if v_round.mode = 'text' then
    update public.players p
       set status = 'eliminated', eliminated_round_id = p_round_id,
           eliminated_reason = 'poison', eliminated_at = now()
      from public.answers a
     where a.round_id = p_round_id and a.player_id = p.id
       and p.status = 'alive' and a.normalized = any (v_secret.poison_keys);
    get diagnostics v_poison = row_count;

    update public.players p
       set status = 'eliminated', eliminated_round_id = p_round_id,
           eliminated_reason = 'no_answer', eliminated_at = now()
     where p.game_id = v_round.game_id and p.status = 'alive'
       and not exists (select 1 from public.answers a
                        where a.round_id = p_round_id and a.player_id = p.id);
    get diagnostics v_missing = row_count;
  end if;

  update public.rounds
     set status = 'revealed', revealed_answer = v_secret.poison,
         ends_at = least(ends_at, now())
   where id = p_round_id;

  perform private.recount(v_round.game_id);
  return jsonb_build_object('poison', v_poison, 'no_answer', v_missing);
end;
$$;

create function public.delete_round(p_round_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
begin
  perform private.require_admin();
  delete from public.rounds where id = p_round_id and status = 'draft'
  returning * into v_round;
  if not found then
    raise exception 'round_not_draft' using errcode = 'P0001';
  end if;
  -- two steps so the unique (game_id, number) never sees a duplicate
  update public.rounds set number = number + 100000
   where game_id = v_round.game_id and number > v_round.number;
  update public.rounds set number = number - 100001
   where game_id = v_round.game_id and number > 100000;
  return true;
end;
$$;

create function public.round_results(p_round_id uuid)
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
begin
  perform private.require_admin();
  select * into v_round from public.rounds where id = p_round_id;
  if not found then
    raise exception 'round_not_found' using errcode = 'P0001';
  end if;

  select count(*) into v_answered from public.answers where round_id = p_round_id;

  if v_round.status = 'revealed' then
    select poison_keys into v_keys from public.round_secrets where round_id = p_round_id;
    select count(*) into v_eliminated from public.players where eliminated_round_id = p_round_id;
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
        having count(*) >= 2 or a.normalized = any (v_keys)
         order by a.normalized = any (v_keys) desc, count(*) desc
         limit 8
      ) g;
  end if;

  return jsonb_build_object(
    'status', v_round.status,
    'answered', v_answered,
    'eliminated', v_eliminated,
    'groups', v_groups
  );
end;
$$;

create function public.remove_player(p_player_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game_id uuid;
begin
  perform private.require_admin();
  delete from public.players where id = p_player_id returning game_id into v_game_id;
  if v_game_id is null then
    return false;
  end if;
  perform private.recount(v_game_id);
  return true;
end;
$$;

revoke execute on function public.delete_round(uuid), public.round_results(uuid),
  public.remove_player(uuid) from public, anon, authenticated;
grant execute on function public.delete_round(uuid), public.round_results(uuid),
  public.remove_player(uuid) to authenticated;
