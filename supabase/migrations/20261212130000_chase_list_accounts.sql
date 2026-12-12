-- Account names on the site are usually the first part of an email
-- address ("harrycorbin95"), so the chase list matches them to players on
-- letters only, and an organiser can link any account to a player by hand.

alter table public.bci_profiles add column if not exists player_name text;

create or replace function public.bci_letters(t text)
returns text language sql immutable as $$
  select regexp_replace(lower(coalesce(t, '')), '[^a-z]', '', 'g');
$$;

-- Which account belongs to which squad player: a hand-made link first,
-- then a letters-only match on the account name.
create or replace function public.bci_account_for(p_player text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from (
    select p.id, 0 as rank, p.created_at from bci_profiles p where lower(p.player_name) = lower(p_player)
    union all
    select p.id, 1, p.created_at from bci_profiles p
     where p.player_name is null and bci_letters(p.name) <> '' and bci_letters(p.name) = bci_letters(p_player)
  ) x
  -- Prefer the account that has a trip balance.
  order by rank, (select count(*) from bci_trip_balance b where b.user_id = x.id) desc, created_at
  limit 1;
$$;
revoke all on function public.bci_account_for(text) from public, anon, authenticated;

drop function if exists public.bci_chase_list();
create or replace function public.bci_chase_list()
returns table (
  player_name text,
  signed_up boolean,
  photo boolean,
  handicap text,
  notifications boolean,
  account_id uuid,
  account_name text,
  owed numeric,
  remaining numeric
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  return query
  with sq as (
    select unnest(squad) as n from bci_draft_settings where id = 1
  ), acc as (
    select sq.n, bci_account_for(sq.n) as id from sq
  )
  select
    acc.n,
    (ph.signed_up_at is not null),
    (ph.photo_url is not null),
    case when ph.hcap is null or ph.hcap ~* '^\s*tbc\s*$' then null else ph.hcap end,
    exists (select 1 from bci_push_subscriptions s where lower(s.player_name) = lower(acc.n)),
    acc.id,
    pr.name,
    bv.amount_owed,
    bv.remaining
  from acc
  left join bci_player_photos ph on lower(ph.player_name) = lower(acc.n)
  left join bci_profiles pr on pr.id = acc.id
  left join bci_trip_balance_view bv on bv.user_id = acc.id
  order by acc.n;
end;
$$;
revoke all on function public.bci_chase_list() from public, anon;
grant execute on function public.bci_chase_list() to authenticated;

-- Every account, for linking by hand.
create or replace function public.bci_chase_accounts()
returns table (id uuid, account_name text, player_name text, has_balance boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  return query
  select p.id, p.name, p.player_name, exists (select 1 from bci_trip_balance b where b.user_id = p.id)
  from bci_profiles p order by p.name;
end;
$$;
revoke all on function public.bci_chase_accounts() from public, anon;
grant execute on function public.bci_chase_accounts() to authenticated;

-- Link an account to a squad player (or unlink with p_player null).
create or replace function public.bci_link_account(p_account uuid, p_player text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  if p_player is not null then
    update bci_profiles set player_name = null where lower(player_name) = lower(p_player) and id <> p_account;
  end if;
  update bci_profiles set player_name = nullif(trim(p_player), '') where id = p_account;
end;
$$;
revoke all on function public.bci_link_account(uuid, text) from public, anon;
grant execute on function public.bci_link_account(uuid, text) to authenticated;
