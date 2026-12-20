-- A player links their own account to their squad name when they sign
-- up, so the site knows whose account is whose (payments, "your day",
-- the chase list). It won't take a name another account already holds;
-- an organiser can still change any link on the chase list.
create or replace function public.bci_claim_player(p_player text)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  n text;
begin
  if me is null then return null; end if;
  select x into n from (select unnest(squad) as x from bci_draft_settings where id = 1) sq
    where lower(x) = lower(trim(p_player)) limit 1;
  if n is null then return null; end if;
  if exists (select 1 from bci_profiles where lower(player_name) = lower(n) and id <> me) then return null; end if;
  insert into bci_profiles (id, name) values (me, n) on conflict (id) do nothing;
  update bci_profiles set player_name = n where id = me;
  return n;
end;
$$;
revoke all on function public.bci_claim_player(text) from public, anon;
grant execute on function public.bci_claim_player(text) to authenticated;
