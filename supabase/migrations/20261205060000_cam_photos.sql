-- Cam photos (Dec 5, Merwin): in a cam round each player still in can take ONE photo with
-- the phone camera inside the site (no gallery upload) and send it before the timer ends.
-- Officers check the photos one by one and mark players Out as before; nobody goes out
-- automatically for having no photo (a camera may be busy with Teams or blocked).
--
-- Stored in a table (not Storage) so game deletes, the retention SQL and the rollback
-- tests cover photos like every other game row. A JPEG data URL of about 100 KB per photo:
-- 100 players x 10 cam rounds is about 100 MB of the 500 MB database.
-- Sending a photo never writes games (realtime budget): officers poll.

create table public.cam_photos (
  round_id uuid not null references public.rounds (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  photo text not null check (photo like 'data:image/jpeg;base64,%' and char_length(photo) <= 400000),
  submitted_at timestamptz not null default now(),
  primary key (round_id, player_id)
);
create index cam_photos_player_idx on public.cam_photos (player_id);

alter table public.cam_photos enable row level security;
revoke all on public.cam_photos from anon, authenticated;
grant select on public.cam_photos to authenticated;

-- officers see every photo; a player sees only their own
create policy cam_photos_read on public.cam_photos for select to authenticated
  using (
    player_id in (select p.id from public.players p where p.auth_uid = (select auth.uid()))
    or (select private.is_admin())
  );

create function public.submit_cam_photo(p_round_id uuid, p_photo text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_round public.rounds;
  v_player public.players;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into v_round from public.rounds where id = p_round_id for share;
  if not found or v_round.status <> 'open' or v_round.mode <> 'cam' then
    raise exception 'round_not_open' using errcode = 'P0001';
  end if;
  if now() > v_round.ends_at + interval '2 seconds' then
    raise exception 'time_up' using errcode = 'P0001';
  end if;

  select * into v_player from public.players
   where game_id = v_round.game_id and auth_uid = v_uid;
  if not found then
    raise exception 'not_a_player' using errcode = 'P0001';
  end if;
  if v_player.status <> 'alive' then
    raise exception 'eliminated' using errcode = 'P0001';
  end if;

  if p_photo is null or p_photo not like 'data:image/jpeg;base64,%' or char_length(p_photo) > 400000 then
    raise exception 'invalid_photo' using errcode = 'P0001';
  end if;

  insert into public.cam_photos (round_id, player_id, photo)
  values (p_round_id, v_player.id, p_photo)
  on conflict (round_id, player_id) do nothing;
  if not found then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  return true;
end;
$$;

revoke execute on function public.submit_cam_photo(uuid, text) from public, anon, authenticated;
grant execute on function public.submit_cam_photo(uuid, text) to authenticated;
