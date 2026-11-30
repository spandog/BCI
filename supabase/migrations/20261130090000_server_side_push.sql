-- Push notifications are now decided and sent on the server.
--
-- The website used to call the push function with a shared secret written
-- into its own JavaScript, so anyone could send a notification to every
-- phone. Now:
--   * the database calls the function itself, through triggers, with a
--     random secret it generates and keeps in Supabase Vault (name:
--     bci_push_secret). Nobody sees it; the function checks a caller's
--     secret with bci_push_secret_ok();
--   * announcements and lineups need a signed-in organiser listed in
--     bci_push_admins.
--
-- A random secret, generated here and never shown.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'bci_push_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'bci_push_secret',
      'Lets the database call the push function');
  end if;
end $$;

-- Lets the push function check a caller's secret without ever reading it.
create or replace function public.bci_push_secret_ok(candidate text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'bci_push_secret' and decrypted_secret = candidate);
$$;
revoke all on function public.bci_push_secret_ok(text) from public, anon, authenticated;
grant execute on function public.bci_push_secret_ok(text) to service_role;

create extension if not exists pg_net with schema extensions;

-- One row per notification already sent, so nothing goes out twice.
create table if not exists public.bci_push_log (
  key text primary key,
  created_at timestamptz not null default now()
);
alter table public.bci_push_log enable row level security;

-- Who may send announcements and lineups.
create table if not exists public.bci_push_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.bci_push_admins enable row level security;

-- How much each phone wants: all, results, or mine.
alter table public.bci_push_subscriptions
  add column if not exists level text not null default 'all';
alter table public.bci_push_subscriptions
  drop constraint if exists bci_push_subscriptions_level_check;
alter table public.bci_push_subscriptions
  add constraint bci_push_subscriptions_level_check check (level in ('all', 'results', 'mine'));

-- Hands a row change to the push function. Runs as its owner so it can
-- read the Vault secret; the HTTP call is queued and never blocks or fails
-- the write itself.
create or replace function public.bci_notify_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  secret text;
begin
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

drop trigger if exists bci_push_match_change on public.bci_matches;
create trigger bci_push_match_change
  after update of holes, status on public.bci_matches
  for each row
  when (old.holes is distinct from new.holes or old.status is distinct from new.status)
  execute function public.bci_notify_push('match-change');

drop trigger if exists bci_push_kitty on public.bci_kitty_log;
create trigger bci_push_kitty
  after insert on public.bci_kitty_log
  for each row execute function public.bci_notify_push('kitty-insert');

drop trigger if exists bci_push_draft on public.bci_team_assignments;
create trigger bci_push_draft
  after insert on public.bci_team_assignments
  for each row execute function public.bci_notify_push('draft-insert');
