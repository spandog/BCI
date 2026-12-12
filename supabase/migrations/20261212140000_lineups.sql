-- Captain's lineups.
--
-- Each captain sets their side of each day's matches privately, with the
-- same code they use for the picks: who plays in match 1, 2 and so on
-- (a pair on Day 1, one player on Day 2). Neither captain can see the
-- other's. When both are in, an organiser announces the day: the names go
-- into bci_matches in match order, one notification goes out, and the
-- lineup is revealed on lineup.html.

create table if not exists public.bci_lineups (
  day integer not null check (day in (1, 2)),
  team text not null check (team in ('blue', 'green')),
  slot integer not null check (slot >= 1),
  players text not null,
  updated_at timestamptz not null default now(),
  primary key (day, team, slot)
);
alter table public.bci_lineups enable row level security;

create table if not exists public.bci_lineup_state (
  day integer primary key check (day in (1, 2)),
  announced_at timestamptz
);
alter table public.bci_lineup_state enable row level security;
drop policy if exists "Anyone can read lineup state" on public.bci_lineup_state;
create policy "Anyone can read lineup state" on public.bci_lineup_state for select to anon, authenticated using (true);
insert into public.bci_lineup_state (day) values (1), (2) on conflict (day) do nothing;

-- Matches on a day, in order.
create or replace function public.bci_day_matches(p_day int)
returns setof public.bci_matches language sql stable security definer set search_path = public as $$
  select * from bci_matches where day = p_day order by match_no, created_at;
$$;
revoke all on function public.bci_day_matches(int) from public, anon, authenticated;

-- Everyone can see whether each captain has submitted, never what.
create or replace function public.bci_lineup_status(p_day int)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'day', p_day,
    'slots', (select count(*) from bci_matches where day = p_day),
    'blue_in', exists (select 1 from bci_lineups where day = p_day and team = 'blue'),
    'green_in', exists (select 1 from bci_lineups where day = p_day and team = 'green'),
    'announced_at', (select announced_at from bci_lineup_state where day = p_day)
  );
$$;
grant execute on function public.bci_lineup_status(int) to anon, authenticated;

-- What one captain sees for a day: their squad and their own lineup.
create or replace function public.bci_lineup_view(p_code text, p_day int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  my_team text := bci_captain_team(p_code);
  sq text[];
begin
  if my_team is null then raise exception 'That code is not recognised.'; end if;
  select squad into sq from bci_draft_settings where id = 1;
  return bci_lineup_status(p_day) || jsonb_build_object(
    'team', my_team,
    'per_slot', case when p_day = 1 then 2 else 1 end,
    'squad', coalesce((select jsonb_agg(player_name order by player_name) from bci_team_assignments
                        where team = my_team and player_name = any (sq)), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(players order by slot) from bci_lineups where day = p_day and team = my_team), '[]'::jsonb),
    'tees', coalesce((select jsonb_agg(coalesce(tee_time, '') order by match_no, created_at) from bci_matches where day = p_day), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.bci_lineup_view(text, int) to anon, authenticated;

-- Save a captain's lineup for a day: one entry per match, in order. Can be
-- changed until the day is announced.
create or replace function public.bci_lineup_save(p_code text, p_day int, p_slots text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  my_team text := bci_captain_team(p_code);
  n int := (select count(*) from bci_matches where day = p_day);
  per int := case when p_day = 1 then 2 else 1 end;
  sq text[];
  i int;
  names text[];
  nm text;
begin
  if my_team is null then raise exception 'That code is not recognised.'; end if;
  if (select announced_at from bci_lineup_state where day = p_day) is not null then
    raise exception 'Day % has already been announced.', p_day;
  end if;
  if coalesce(array_length(p_slots, 1), 0) <> n then
    raise exception 'Fill in all % matches.', n;
  end if;
  select squad into sq from bci_draft_settings where id = 1;
  for i in 1..n loop
    names := array(select trim(x) from unnest(string_to_array(p_slots[i], '&')) x where trim(x) <> '');
    if coalesce(array_length(names, 1), 0) <> per then
      raise exception 'Match % needs % player%.', i, per, case when per = 1 then '' else 's' end;
    end if;
    foreach nm in array names loop
      if not exists (select 1 from bci_team_assignments where player_name = nm and team = my_team and player_name = any (sq)) then
        raise exception '% isn''t on your team.', nm;
      end if;
    end loop;
  end loop;
  delete from bci_lineups where day = p_day and team = my_team;
  insert into bci_lineups (day, team, slot, players)
  select p_day, my_team, s.i, array_to_string(array(select trim(x) from unnest(string_to_array(p_slots[s.i], '&')) x where trim(x) <> ''), ' & ')
  from generate_series(1, n) as s(i);
  return bci_lineup_view(p_code, p_day);
end;
$$;
grant execute on function public.bci_lineup_save(text, int, text[]) to anon, authenticated;

-- Organisers: who has submitted, for each day.
create or replace function public.bci_lineup_admin()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  return jsonb_build_array(bci_lineup_status(1), bci_lineup_status(2));
end;
$$;
grant execute on function public.bci_lineup_admin() to authenticated;

-- Organisers: put both lineups into the day's matches and reveal them.
create or replace function public.bci_lineup_announce(p_day int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  m record;
  k int := 0;
  b text;
  g text;
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  if (select announced_at from bci_lineup_state where day = p_day) is not null then
    raise exception 'Day % has already been announced.', p_day;
  end if;
  if (select count(*) from bci_lineups where day = p_day and team = 'blue') <> (select count(*) from bci_matches where day = p_day)
     or (select count(*) from bci_lineups where day = p_day and team = 'green') <> (select count(*) from bci_matches where day = p_day) then
    raise exception 'Both captains need to submit a full lineup first.';
  end if;
  for m in select id from bci_matches where day = p_day order by match_no, created_at loop
    k := k + 1;
    select players into b from bci_lineups where day = p_day and team = 'blue' and slot = k;
    select players into g from bci_lineups where day = p_day and team = 'green' and slot = k;
    update bci_matches set baber_players = b, weff_players = g where id = m.id;
  end loop;
  update bci_lineup_state set announced_at = now() where day = p_day;
  return bci_lineup_status(p_day);
end;
$$;
grant execute on function public.bci_lineup_announce(int) to authenticated;
revoke execute on function public.bci_lineup_announce(int) from anon;

-- Organisers: clear a day's lineups before it's announced.
create or replace function public.bci_lineup_reset(p_day int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  if (select announced_at from bci_lineup_state where day = p_day) is not null then
    raise exception 'Day % has already been announced.', p_day;
  end if;
  delete from bci_lineups where day = p_day;
  return bci_lineup_status(p_day);
end;
$$;
grant execute on function public.bci_lineup_reset(int) to authenticated;
revoke execute on function public.bci_lineup_reset(int) from anon;

-- One notification when a day's lineup is announced.
drop trigger if exists bci_push_lineup_announced on public.bci_lineup_state;
create trigger bci_push_lineup_announced
  after update of announced_at on public.bci_lineup_state
  for each row
  when (old.announced_at is null and new.announced_at is not null)
  execute function public.bci_notify_push('lineup-announced');
