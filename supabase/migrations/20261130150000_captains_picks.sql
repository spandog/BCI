-- Captain's picks for Algarve 2027.
--
-- The two captains take turns picking from the undrafted players, each on
-- their own phone with a private code. Picks are kept in a table nobody can
-- read directly, so nobody sees the teams until an organiser presses
-- Announce. Announcing copies the picks into bci_team_assignments, which
-- every team view already reads, and sends one notification.
--
-- Blue picks first and the turns alternate. The side with fewer places to
-- fill finishes first and the other makes the remaining picks.

-- This year's squad, so the server knows who is travelling.
alter table public.bci_draft_settings add column if not exists squad text[];
alter table public.bci_draft_settings add column if not exists announced_at timestamptz;
update public.bci_draft_settings set squad = array[
  'Aaron Davies','Aaron Sonatun','Alex Tinawi','Angus Killin','Brian Hinojosa','Dan Simkin','Emory Garrett','Harry Corbin',
  'Jack Brown','Jack Taggart','Kane Bailey','Louis Kelly','Matt Higgins','Matt Wreford','Nick Lynch','Oscar Hinojosa','Rich Horsley',
  'Sean Mongan','Will Dodgson','Will Reed']
where id = 1 and squad is null;

-- The hidden picks. No policies, so only the functions below can reach it.
create table if not exists public.bci_captain_picks (
  player_name text primary key,
  team text not null check (team in ('blue', 'green')),
  pick_order integer not null unique,
  created_at timestamptz not null default now()
);
alter table public.bci_captain_picks enable row level security;

-- One private code per captain. Also unreadable except through the functions.
create table if not exists public.bci_captain_codes (
  team text primary key check (team in ('blue', 'green')),
  code text not null unique
);
alter table public.bci_captain_codes enable row level security;
insert into public.bci_captain_codes (team, code)
select t, upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6))
from unnest(array['blue', 'green']) t
on conflict (team) do nothing;

-- Only organisers may change the teams now.
drop policy if exists "Anyone can write team assignments" on public.bci_team_assignments;
drop policy if exists "Organisers write team assignments" on public.bci_team_assignments;
create policy "Organisers write team assignments" on public.bci_team_assignments
  for all to authenticated
  using (exists (select 1 from public.bci_push_admins a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.bci_push_admins a where a.user_id = auth.uid()));
drop policy if exists "Anyone can write draft settings" on public.bci_draft_settings;
drop policy if exists "Organisers write draft settings" on public.bci_draft_settings;
create policy "Organisers write draft settings" on public.bci_draft_settings
  for all to authenticated
  using (exists (select 1 from public.bci_push_admins a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.bci_push_admins a where a.user_id = auth.uid()));

create or replace function public.bci_is_organiser()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bci_push_admins where user_id = auth.uid());
$$;

-- The order of turns, e.g. blue, green, blue, green, blue, green, blue, blue.
create or replace function public.bci_pick_turns()
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  sq text[];
  per_team int;
  need_b int;
  need_g int;
  turns text[] := '{}';
  nxt text := 'blue';
begin
  select squad into sq from bci_draft_settings where id = 1;
  if sq is null then return turns; end if;
  per_team := ceil(coalesce(array_length(sq, 1), 0) / 2.0);
  select per_team - count(*) filter (where team = 'blue'), per_team - count(*) filter (where team = 'green')
    into need_b, need_g
    from bci_team_assignments where locked and player_name = any (sq);
  need_b := greatest(need_b, 0);
  need_g := greatest(need_g, 0);
  while need_b + need_g > 0 loop
    if (nxt = 'blue' and need_b > 0) or need_g = 0 then
      turns := array_append(turns, 'blue'); need_b := need_b - 1; nxt := 'green';
    else
      turns := array_append(turns, 'green'); need_g := need_g - 1; nxt := 'blue';
    end if;
  end loop;
  return turns;
end;
$$;

-- Everyone may see how far the picks have got, never who was picked.
create or replace function public.bci_picks_progress()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  turns text[] := bci_pick_turns();
  made int;
  s record;
begin
  select count(*) into made from bci_captain_picks;
  select * into s from bci_draft_settings where id = 1;
  return jsonb_build_object(
    'made', made,
    'total', coalesce(array_length(turns, 1), 0),
    'turn', case when made < coalesce(array_length(turns, 1), 0) then turns[made + 1] end,
    'announced_at', s.announced_at,
    'blue_captain', s.blue_captain,
    'green_captain', s.green_captain
  );
end;
$$;

create or replace function public.bci_captain_team(p_code text)
returns text language sql stable security definer set search_path = public as $$
  select team from bci_captain_codes where code = upper(trim(coalesce(p_code, '')));
$$;
revoke all on function public.bci_captain_team(text) from public, anon, authenticated;

-- What one captain sees: their own picks and who is still available.
create or replace function public.bci_captain_view(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  my_team text := bci_captain_team(p_code);
  sq text[];
begin
  if my_team is null then raise exception 'That code is not recognised.'; end if;
  select squad into sq from bci_draft_settings where id = 1;
  return bci_picks_progress() || jsonb_build_object(
    'team', my_team,
    'mine', coalesce((select jsonb_agg(player_name order by pick_order) from bci_captain_picks where team = my_team), '[]'::jsonb),
    'squad', coalesce((select jsonb_agg(a.player_name order by a.player_name) from bci_team_assignments a
                        where a.team = my_team and a.player_name = any (sq)), '[]'::jsonb),
    'pool', coalesce((select jsonb_agg(n order by n) from unnest(sq) n
                       where not exists (select 1 from bci_team_assignments a where a.player_name = n)
                         and not exists (select 1 from bci_captain_picks p where p.player_name = n)), '[]'::jsonb),
    'last_mine', (select team = my_team from bci_captain_picks order by pick_order desc limit 1)
  );
end;
$$;

create or replace function public.bci_captain_pick(p_code text, p_player text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  my_team text := bci_captain_team(p_code);
  prog jsonb;
  sq text[];
begin
  if my_team is null then raise exception 'That code is not recognised.'; end if;
  perform pg_advisory_xact_lock(2027);
  prog := bci_picks_progress();
  if prog->>'announced_at' is not null then raise exception 'The teams have already been announced.'; end if;
  if prog->>'turn' is null then raise exception 'All the picks have been made.'; end if;
  if prog->>'turn' <> my_team then raise exception 'It is the other captain''s turn.'; end if;
  select squad into sq from bci_draft_settings where id = 1;
  if not (p_player = any (sq))
     or exists (select 1 from bci_team_assignments where player_name = p_player)
     or exists (select 1 from bci_captain_picks where player_name = p_player) then
    raise exception 'That player is not available.';
  end if;
  insert into bci_captain_picks (player_name, team, pick_order)
  values (p_player, my_team, (prog->>'made')::int + 1);
  return bci_captain_view(p_code);
end;
$$;

-- A captain can take back their pick until the other captain has picked.
create or replace function public.bci_captain_undo(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  my_team text := bci_captain_team(p_code);
  last record;
begin
  if my_team is null then raise exception 'That code is not recognised.'; end if;
  perform pg_advisory_xact_lock(2027);
  if (select announced_at from bci_draft_settings where id = 1) is not null then
    raise exception 'The teams have already been announced.';
  end if;
  select * into last from bci_captain_picks order by pick_order desc limit 1;
  if last is null or last.team <> my_team then raise exception 'There is no pick of yours to take back.'; end if;
  delete from bci_captain_picks where player_name = last.player_name;
  return bci_captain_view(p_code);
end;
$$;

-- Organisers: the two codes and the progress.
create or replace function public.bci_picks_admin()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  return bci_picks_progress() || jsonb_build_object(
    'blue_code', (select code from bci_captain_codes where team = 'blue'),
    'green_code', (select code from bci_captain_codes where team = 'green'));
end;
$$;

-- Organisers: clear the picks before they are announced.
create or replace function public.bci_picks_reset()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  perform pg_advisory_xact_lock(2027);
  if (select announced_at from bci_draft_settings where id = 1) is not null then
    raise exception 'The teams have already been announced.';
  end if;
  delete from bci_captain_picks where true;
  return bci_picks_admin();
end;
$$;

-- Organisers: reveal the teams. One notification goes out, from the
-- trigger on bci_draft_settings below, not one per player.
create or replace function public.bci_picks_announce()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  prog jsonb;
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  perform pg_advisory_xact_lock(2027);
  prog := bci_picks_progress();
  if prog->>'announced_at' is not null then raise exception 'The teams have already been announced.'; end if;
  if (prog->>'made')::int < (prog->>'total')::int then raise exception 'Not every pick has been made yet.'; end if;
  perform set_config('bci.quiet_draft', 'on', true);
  insert into bci_team_assignments (player_name, team, locked, pick_order)
  select player_name, team, false, pick_order from bci_captain_picks
  on conflict (player_name) do update set team = excluded.team, locked = false, pick_order = excluded.pick_order;
  update bci_draft_settings set announced_at = now() where id = 1;
  return bci_picks_admin();
end;
$$;

revoke all on function public.bci_pick_turns() from public, anon, authenticated;
grant execute on function public.bci_picks_progress() to anon, authenticated;
grant execute on function public.bci_captain_view(text) to anon, authenticated;
grant execute on function public.bci_captain_pick(text, text) to anon, authenticated;
grant execute on function public.bci_captain_undo(text) to anon, authenticated;
grant execute on function public.bci_is_organiser() to authenticated;
grant execute on function public.bci_picks_admin() to authenticated;
grant execute on function public.bci_picks_reset() to authenticated;
grant execute on function public.bci_picks_announce() to authenticated;
revoke execute on function public.bci_is_organiser(), public.bci_picks_admin(), public.bci_picks_reset(), public.bci_picks_announce() from anon;

-- The push hand-off, now able to stay quiet for the picks copied in by
-- an announcement.
create or replace function public.bci_notify_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  secret text;
begin
  if tg_argv[0] = 'draft-insert' and current_setting('bci.quiet_draft', true) = 'on' then
    return null;
  end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'bci_push_secret' limit 1;
  if secret is null then
    return null;
  end if;
  perform net.http_post(
    url := 'https://ccczckdewwlpofgjigdi.supabase.co/functions/v1/clever-action',
    body := jsonb_build_object(
      'type', tg_argv[0],
      'record', to_jsonb(new),
      'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) else null end
    ),
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-BCI-Push-Secret', secret),
    timeout_milliseconds := 8000
  );
  return null;
exception when others then
  -- A notification problem must never stop a score being saved.
  return null;
end;
$$;
revoke all on function public.bci_notify_push() from public, anon, authenticated;

drop trigger if exists bci_push_teams_announced on public.bci_draft_settings;
create trigger bci_push_teams_announced
  after update of announced_at on public.bci_draft_settings
  for each row
  when (old.announced_at is null and new.announced_at is not null)
  execute function public.bci_notify_push('teams-announced');
