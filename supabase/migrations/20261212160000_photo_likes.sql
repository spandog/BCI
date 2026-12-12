-- Likes on gallery photos, and photo of the day.
--
-- A double-tap in the gallery likes a photo; each phone can like a photo
-- once (it sends a private key, stored only as a hash). Photo of the day
-- is the photo with the most likes in the last 24 hours.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.bci_photo_likes (
  photo_url text not null,
  liker_hash text not null,
  created_at timestamptz not null default now(),
  primary key (photo_url, liker_hash)
);
alter table public.bci_photo_likes enable row level security;

-- Like counts for every photo, and which ones this phone has liked.
create or replace function public.bci_photo_likes_for(p_key text)
returns table (photo_url text, likes bigint, mine boolean)
language sql stable security definer set search_path = public, extensions as $$
  select l.photo_url, count(*),
         bool_or(l.liker_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex'))
  from bci_photo_likes l group by l.photo_url;
$$;
grant execute on function public.bci_photo_likes_for(text) to anon, authenticated;

-- Like or unlike a photo. p_like true likes, false unlikes.
create or replace function public.bci_photo_like(p_url text, p_key text, p_like boolean)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  if coalesce(p_key, '') = '' or coalesce(p_url, '') = '' then raise exception 'Missing photo.'; end if;
  if p_url !~ '^https://ccczckdewwlpofgjigdi\.supabase\.co/storage/' and p_url !~ '^https?://[^/]*bcinvitational\.com/' and p_url !~ '^images/' then
    raise exception 'Not a gallery photo.';
  end if;
  h := encode(extensions.digest(p_key, 'sha256'), 'hex');
  if p_like then
    insert into bci_photo_likes (photo_url, liker_hash) values (p_url, h) on conflict do nothing;
  else
    delete from bci_photo_likes where photo_url = p_url and liker_hash = h;
  end if;
  return (select count(*) from bci_photo_likes where photo_url = p_url);
end;
$$;
grant execute on function public.bci_photo_like(text, text, boolean) to anon, authenticated;

-- The photo with the most likes in the last 24 hours.
create or replace function public.bci_photo_of_the_day()
returns table (photo_url text, likes bigint)
language sql stable security definer set search_path = public as $$
  select photo_url, count(*) from bci_photo_likes
  where created_at > now() - interval '24 hours'
  group by photo_url
  order by count(*) desc, max(created_at) desc
  limit 1;
$$;
grant execute on function public.bci_photo_of_the_day() to anon, authenticated;
