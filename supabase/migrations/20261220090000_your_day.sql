-- Your day.
--
-- On each match morning every player gets one notification about their own
-- day: tee time, match, partner, opponents, the transfer and where dinner
-- is. The home page shows the same thing as a card. For that the site needs
-- to know whose phone is whose, so a signed-in player's phone is now linked
-- to their name without asking.

-- What each trip day holds. Organisers can change any of it (the dinner
-- venue is not known yet).
create table if not exists public.bci_trip_days (
  day integer primary key check (day in (1, 2)),
  trip_date date not null,
  label text not null,
  course text not null,
  transfer_time text,
  dinner_venue text,
  lat numeric,
  lon numeric
);
alter table public.bci_trip_days enable row level security;
drop policy if exists "Anyone can read trip days" on public.bci_trip_days;
create policy "Anyone can read trip days" on public.bci_trip_days for select to anon, authenticated using (true);
drop policy if exists "Organisers change trip days" on public.bci_trip_days;
create policy "Organisers change trip days" on public.bci_trip_days for update to authenticated
  using (bci_is_organiser()) with check (bci_is_organiser());

insert into public.bci_trip_days (day, trip_date, label, course, transfer_time, lat, lon) values
  (1, '2027-04-23', 'Pairs', 'Quinta do Vale', '12:30', 37.237, -7.466),
  (2, '2027-04-24', 'Singles', 'Isla Canela Links', '10:30', 37.184, -7.342)
on conflict (day) do nothing;

-- The squad player the signed-in account belongs to, if any.
create or replace function public.bci_my_player()
returns text language sql stable security definer set search_path = public as $$
  select n from (select unnest(squad) as n from bci_draft_settings where id = 1) sq
  where auth.uid() is not null and bci_account_for(n) = auth.uid()
  limit 1;
$$;
revoke all on function public.bci_my_player() from public, anon;
grant execute on function public.bci_my_player() to authenticated;

-- Link this phone's notifications to the signed-in player. Returns the name,
-- or null when the account is not a squad player or the phone is unknown.
create or replace function public.bci_link_my_phone(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare
  me text := bci_my_player();
begin
  if me is null or coalesce(p_token, '') = '' then return null; end if;
  update bci_push_subscriptions set player_name = me where token = p_token;
  if not found then return null; end if;
  return me;
end;
$$;
revoke all on function public.bci_link_my_phone(text) from public, anon;
grant execute on function public.bci_link_my_phone(text) to authenticated;

-- Asks the push function to send each player their day. Called by the
-- schedule below; the function checks the date and the lineup itself.
create or replace function public.bci_your_day_push(p_day int)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'bci_push_secret' limit 1;
  if secret is null then return; end if;
  perform net.http_post(
    url := 'https://ccczckdewwlpofgjigdi.supabase.co/functions/v1/clever-action',
    body := jsonb_build_object('type', 'your-day', 'record', jsonb_build_object('day', p_day)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-BCI-Push-Secret', secret),
    timeout_milliseconds := 15000
  );
end;
$$;
revoke all on function public.bci_your_day_push(int) from public, anon, authenticated;

-- 07:30 in Portugal (06:30 UTC in April) on each match morning.
create extension if not exists pg_cron;
select cron.unschedule(jobname) from cron.job where jobname in ('bci-your-day-1', 'bci-your-day-2');
select cron.schedule('bci-your-day-1', '30 6 23 4 *', 'select public.bci_your_day_push(1)');
select cron.schedule('bci-your-day-2', '30 6 24 4 *', 'select public.bci_your_day_push(2)');
