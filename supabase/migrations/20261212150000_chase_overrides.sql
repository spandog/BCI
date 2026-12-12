-- Organisers can tick or untick any chase list item for a player by hand,
-- for example someone who paid in cash or gave their handicap by text. A
-- hand-set value wins over what the site works out; setting it back to
-- what the site works out removes it.

create table if not exists public.bci_chase_overrides (
  player_name text not null,
  item text not null check (item in ('signed_up', 'photo', 'handicap', 'notifications', 'paid')),
  done boolean not null,
  updated_at timestamptz not null default now(),
  primary key (player_name, item)
);
alter table public.bci_chase_overrides enable row level security;

-- Every hand-set value, for the chase list.
create or replace function public.bci_chase_overrides_list()
returns table (player_name text, item text, done boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  return query select o.player_name, o.item, o.done from bci_chase_overrides o;
end;
$$;
revoke all on function public.bci_chase_overrides_list() from public, anon;
grant execute on function public.bci_chase_overrides_list() to authenticated;

-- Set an item by hand, or clear it (p_done null) to go back to automatic.
create or replace function public.bci_chase_set(p_player text, p_item text, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  if p_done is null then
    delete from bci_chase_overrides where player_name = p_player and item = p_item;
  else
    insert into bci_chase_overrides (player_name, item, done) values (p_player, p_item, p_done)
    on conflict (player_name, item) do update set done = excluded.done, updated_at = now();
  end if;
end;
$$;
revoke all on function public.bci_chase_set(text, text, boolean) from public, anon;
grant execute on function public.bci_chase_set(text, text, boolean) to authenticated;
