-- Only the sign-up page adds a player to the squad.
--
-- The sign-up page stamps signed_up_at on the player's row. Adding a
-- player from the admin panel on the Players page leaves it empty, so
-- that doesn't touch the squad. Hiding a player still takes them out.

alter table public.bci_player_photos add column if not exists signed_up_at timestamptz;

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
  elsif tg_argv[0] = 'signup' then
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
drop trigger if exists bci_signup_joins_squad_ins on public.bci_player_photos;
create trigger bci_signup_joins_squad_ins
  after insert on public.bci_player_photos
  for each row when (new.signed_up_at is not null)
  execute function public.bci_squad_follow_signup('signup');

drop trigger if exists bci_signup_joins_squad_upd on public.bci_player_photos;
create trigger bci_signup_joins_squad_upd
  after update of signed_up_at on public.bci_player_photos
  for each row when (new.signed_up_at is distinct from old.signed_up_at and new.signed_up_at is not null)
  execute function public.bci_squad_follow_signup('signup');

-- Hiding only ever removes.
drop trigger if exists bci_hidden_leaves_squad on public.bci_player_photos;
create trigger bci_hidden_leaves_squad
  after update of hidden on public.bci_player_photos
  for each row when (new.hidden and old.hidden is distinct from new.hidden)
  execute function public.bci_squad_follow_signup('hide');
