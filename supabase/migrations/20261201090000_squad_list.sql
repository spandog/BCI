-- One squad list for the whole site.
--
-- bci_draft_settings.squad is the list of players travelling. Every page
-- reads it, and organisers change it from the Draft page with
-- bci_set_squad. Picks can only start once the squad is an even number,
-- and the squad can't change while picks are under way.

create or replace function public.bci_picks_progress()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  turns text[] := bci_pick_turns();
  made int;
  s record;
  n int;
begin
  select count(*) into made from bci_captain_picks;
  select * into s from bci_draft_settings where id = 1;
  n := coalesce(array_length(s.squad, 1), 0);
  return jsonb_build_object(
    'made', made,
    'total', coalesce(array_length(turns, 1), 0),
    'turn', case when n % 2 = 0 and made < coalesce(array_length(turns, 1), 0) then turns[made + 1] end,
    'announced_at', s.announced_at,
    'blue_captain', s.blue_captain,
    'green_captain', s.green_captain,
    'squad_size', n,
    'odd', n % 2 = 1
  );
end;
$$;
grant execute on function public.bci_picks_progress() to anon, authenticated;

-- The pick itself refuses while the squad is odd.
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
  if (prog->>'odd')::boolean then raise exception 'The squad has an odd number of players. Picks start once it is even.'; end if;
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

-- Organisers: replace the squad. Not while picks are under way.
create or replace function public.bci_set_squad(p_names text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  clean text[];
begin
  if not bci_is_organiser() then raise exception 'Sign in as an organiser.'; end if;
  perform pg_advisory_xact_lock(2027);
  if exists (select 1 from bci_captain_picks)
     and (select announced_at from bci_draft_settings where id = 1) is null then
    raise exception 'The captains have started picking. Clear the picks before changing the squad.';
  end if;
  select array_agg(n order by n) into clean
  from (select distinct trim(x) n from unnest(p_names) x where trim(coalesce(x, '')) <> '') t;
  update bci_draft_settings set squad = coalesce(clean, '{}') where id = 1;
  return bci_picks_progress();
end;
$$;
revoke all on function public.bci_set_squad(text[]) from public, anon;
grant execute on function public.bci_set_squad(text[]) to authenticated;
