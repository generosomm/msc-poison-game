-- Officers delete many ready-made categories at once (Dec 5, Merwin): tick rows or
-- "Select all" in Edit list, then Delete selected. One call, one transaction.
-- Returns how many were deleted (ids already gone are skipped, not an error).

create function public.delete_round_presets(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform private.require_admin();
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;
  delete from public.round_presets where id = any(p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.delete_round_presets(uuid[]) from public, anon, authenticated;
grant execute on function public.delete_round_presets(uuid[]) to authenticated;
