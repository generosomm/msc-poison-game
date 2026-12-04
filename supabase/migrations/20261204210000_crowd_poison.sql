-- S06 crowd poison (Merwin, committee GC, Dec 4): in text rounds officers set
-- only the category; at the reveal they send the answer group(s) that count as
-- the poison (the most common answer, spellings merged by hand). Cam rounds
-- keep an officer-picked poison set when the round is created.

-- 1. create_round: a text round may have no poison. Cam rounds still need one.
create or replace function public.create_round(
  p_game_id uuid, p_mode text, p_category text, p_poison text, p_aliases text[] default '{}'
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

  insert into public.rounds (game_id, number, mode, category)
  values (
    p_game_id,
    coalesce((select max(number) from public.rounds where game_id = p_game_id), 0) + 1,
    p_mode,
    btrim(p_category)
  )
  returning * into v_round;

  if v_keys is not null then
    insert into public.round_secrets (round_id, poison, poison_keys)
    values (v_round.id, btrim(p_poison), v_keys);
  end if;

  return v_round;
end;
$$;

-- 2. reveal_round(round, poison_keys): text rounds take the officers' pick.
--    p_poison_keys null: use the poison set at creation (cam rounds, or a text
--    round given a poison); a text round without one raises poison_required.
--    p_poison_keys '{}': nobody is out for the poison (every answer different);
--    players who did not answer are still out.
drop function public.reveal_round(uuid);

create function public.reveal_round(p_round_id uuid, p_poison_keys text[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round public.rounds;
  v_secret public.round_secrets;
  v_keys text[];
  v_shown text;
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

  if v_round.mode = 'text' and p_poison_keys is not null then
    if cardinality(p_poison_keys) > 100 then
      raise exception 'invalid_poison' using errcode = 'P0001';
    end if;
    select array_agg(distinct k) into v_keys
      from (select private.normalize_answer(x) as k from unnest(p_poison_keys) as x) s
     where k <> '';
    if v_keys is not null then
      -- shown as "the poison": the spelling most players typed among the picked groups
      select a.raw into v_shown
        from public.answers a
       where a.round_id = p_round_id and a.normalized = any (v_keys)
       group by a.raw
       order by count(*) desc, a.raw
       limit 1;
      v_shown := left(coalesce(v_shown, v_keys[1]), 80);
      insert into public.round_secrets (round_id, poison, poison_keys)
      values (p_round_id, v_shown, v_keys)
      on conflict (round_id) do update set poison = excluded.poison, poison_keys = excluded.poison_keys;
    else
      delete from public.round_secrets where round_id = p_round_id;
    end if;
  elsif v_secret.round_id is not null then
    v_keys := v_secret.poison_keys;
    v_shown := v_secret.poison;
  elsif v_round.mode = 'text' then
    raise exception 'poison_required' using errcode = 'P0001';
  end if;

  if v_round.mode = 'text' then
    if v_keys is not null then
      update public.players p
         set status = 'eliminated', eliminated_round_id = p_round_id,
             eliminated_reason = 'poison', eliminated_at = now()
        from public.answers a
       where a.round_id = p_round_id and a.player_id = p.id
         and p.status = 'alive' and a.normalized = any (v_keys);
      get diagnostics v_poison = row_count;
    end if;

    update public.players p
       set status = 'eliminated', eliminated_round_id = p_round_id,
           eliminated_reason = 'no_answer', eliminated_at = now()
     where p.game_id = v_round.game_id and p.status = 'alive'
       and not exists (select 1 from public.answers a
                        where a.round_id = p_round_id and a.player_id = p.id);
    get diagnostics v_missing = row_count;
  end if;

  -- null revealed_answer = no poison this round (screens say so)
  update public.rounds
     set status = 'revealed', revealed_answer = v_shown,
         ends_at = least(ends_at, now())
   where id = p_round_id;

  perform private.recount(v_round.game_id);
  return jsonb_build_object('poison', v_poison, 'no_answer', v_missing);
end;
$$;

revoke execute on function public.reveal_round(uuid, text[]) from public, anon, authenticated;
grant execute on function public.reveal_round(uuid, text[]) to authenticated;
