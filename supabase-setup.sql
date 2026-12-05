-- Run this once in your Supabase project: SQL Editor -> New query -> paste
-- -> Run. It is safe to run again; nothing is dropped except the policies
-- it immediately recreates.
--
-- One table. Each row is one song, belonging to one signed-in person.
-- The song itself is stored as jsonb, the same shape the app keeps in the
-- browser, so there is no second schema to keep in step with the app.

create table if not exists public.songs (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  id         text        not null,
  song       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Row-level security is what actually keeps songbooks apart. The anon key
-- in config.js is public, so anyone can send a query; these policies are
-- the reason a query can only ever touch the sender's own rows.
alter table public.songs enable row level security;

drop policy if exists "read own songs"   on public.songs;
drop policy if exists "insert own songs" on public.songs;
drop policy if exists "update own songs" on public.songs;
drop policy if exists "delete own songs" on public.songs;

create policy "read own songs" on public.songs
  for select using (auth.uid() = user_id);

create policy "insert own songs" on public.songs
  for insert with check (auth.uid() = user_id);

-- Saving a song is an upsert, so it needs both the update and the insert
-- policy above; without the with-check half, an update could move a row
-- to someone else's user_id.
create policy "update own songs" on public.songs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "delete own songs" on public.songs
  for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.songs to authenticated;

-- The song list reads newest-first, scoped to one person.
create index if not exists songs_user_updated
  on public.songs (user_id, updated_at desc);
