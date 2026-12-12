-- The organiser chase list: for each player in this year's squad, what's
-- still missing. Organisers only.
--
--   signed_up      signed up through the sign-up page
--   photo          a photo on their player card
--   handicap       a handicap that isn't TBC
--   notifications  a phone with notifications on, linked to their name
--   account        a site account (profile) under their name, which they
--                  need to log payments
--   remaining      balance still to pay, if they have an account

create or replace function public.bci_chase_list()
returns table (
  player_name text,
  signed_up boolean,
  photo boolean,
  handicap text,
  notifications boolean,
  account boolean,
  owed numeric,
  remaining numeric
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  return query
  with sq as (
    select unnest(squad) as n from bci_draft_settings where id = 1
  ),
  prof as (
    select distinct on (lower(trim(p.name))) lower(trim(p.name)) as k, p.id
    from bci_profiles p where coalesce(trim(p.name), '') <> ''
    order by lower(trim(p.name)), p.created_at
  )
  select
    sq.n,
    (ph.signed_up_at is not null),
    (ph.photo_url is not null),
    case when ph.hcap is null or ph.hcap ~* '^\s*tbc\s*$' then null else ph.hcap end,
    exists (select 1 from bci_push_subscriptions s where lower(s.player_name) = lower(sq.n)),
    (prof.id is not null),
    bv.amount_owed,
    bv.remaining
  from sq
  left join bci_player_photos ph on lower(ph.player_name) = lower(sq.n)
  left join prof on prof.k = lower(trim(sq.n))
  left join bci_trip_balance_view bv on bv.user_id = prof.id
  order by sq.n;
end;
$$;
revoke all on function public.bci_chase_list() from public, anon;
grant execute on function public.bci_chase_list() to authenticated;
