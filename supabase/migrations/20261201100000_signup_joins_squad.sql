-- Signing up puts a player in the squad.
--
-- A new row in bci_player_photos (or a hidden player shown again) adds
-- that name to bci_draft_settings.squad. Hiding a player takes them out.
-- Players who already have a locked team (James Baber, Ted Keeling, Tony
-- Bryant, Mark Brackenridge and the rest of 2026) go back to that team;
-- everyone else is undrafted. Nothing changes while the captains are
-- part-way through picking.

create or replace function public.bci_squad_follow_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  picking boolean;
begin
  select exists (select 1 from bci_captain_picks) and announced_at is null into picking
    from bci_draft_settings where id = 1;
  if coalesce(picking, false) then
    return null;
  end if;
  if coalesce(new.hidden, false) then
    update bci_draft_settings set squad = array_remove(squad, new.player_name)
      where id = 1 and new.player_name = any (squad);
  else
    update bci_draft_settings
      set squad = (select array_agg(n order by n) from unnest(coalesce(squad, '{}') || new.player_name) n)
      where id = 1 and not (new.player_name = any (coalesce(squad, '{}')));
  end if;
  return null;
exception when others then
  -- A squad problem must never stop someone signing up.
  return null;
end;
$$;
revoke all on function public.bci_squad_follow_signup() from public, anon, authenticated;

drop trigger if exists bci_signup_joins_squad on public.bci_player_photos;
create trigger bci_signup_joins_squad
  after insert on public.bci_player_photos
  for each row execute function public.bci_squad_follow_signup();

drop trigger if exists bci_hidden_leaves_squad on public.bci_player_photos;
create trigger bci_hidden_leaves_squad
  after update of hidden on public.bci_player_photos
  for each row
  when (old.hidden is distinct from new.hidden)
  execute function public.bci_squad_follow_signup();
