-- Competition entries: nobody can wipe them from their phone any more.
--
-- Only a signed-in organiser (bci_push_admins) can delete entries
-- directly, which is what Clear all uses. Each phone sends a private key
-- with every entry it logs; only a hash of it is stored, and
-- bci_side_comp_delete_mine lets that phone remove its own entries.

create extension if not exists pgcrypto with schema extensions;

alter table public.bci_side_competitions add column if not exists owner_hash text;

-- The phone sends its key in owner_hash; it's stored hashed, never as sent.
create or replace function public.bci_side_comp_hash_owner()
returns trigger language plpgsql set search_path = public, extensions as $$
begin
  if new.owner_hash is not null and new.owner_hash <> '' then
    new.owner_hash := encode(extensions.digest(new.owner_hash, 'sha256'), 'hex');
  else
    new.owner_hash := null;
  end if;
  return new;
end;
$$;
drop trigger if exists bci_side_comp_hash_owner on public.bci_side_competitions;
create trigger bci_side_comp_hash_owner
  before insert on public.bci_side_competitions
  for each row execute function public.bci_side_comp_hash_owner();

drop policy if exists "Anyone can delete side competition entries" on public.bci_side_competitions;
drop policy if exists "Organisers delete side competition entries" on public.bci_side_competitions;
create policy "Organisers delete side competition entries" on public.bci_side_competitions
  for delete to authenticated
  using (exists (select 1 from public.bci_push_admins a where a.user_id = auth.uid()));

create or replace function public.bci_side_comp_delete_mine(p_id uuid, p_key text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  if coalesce(p_key, '') = '' then return false; end if;
  delete from bci_side_competitions
   where id = p_id and owner_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
revoke all on function public.bci_side_comp_delete_mine(uuid, text) from public;
grant execute on function public.bci_side_comp_delete_mine(uuid, text) to anon, authenticated;
