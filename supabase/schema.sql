-- Worthy sync schema. Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- The server only ever stores ciphertext: `key_blob` is the data key wrapped by the user's sync passphrase
-- and recovery key; `blob` is AES-256-GCM ciphertext of a version (or of the settings row `_meta`).

create table if not exists public.worthy_profiles (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  key_blob   jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.worthy_versions (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null check (char_length(id) <= 64),
  rev        integer not null default 1,        -- bumped on every write; used to detect "changed on another device"
  deleted    boolean not null default false,    -- tombstone so deletes sync to other devices
  blob       jsonb,                             -- {"iv": "...", "ct": "..."} ciphertext only
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  check (deleted or blob is not null),
  check (blob is null or pg_column_size(blob) < 2000000)
);

create or replace function public.worthy_touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists worthy_profiles_touch on public.worthy_profiles;
create trigger worthy_profiles_touch before update on public.worthy_profiles for each row execute function public.worthy_touch();
drop trigger if exists worthy_versions_touch on public.worthy_versions;
create trigger worthy_versions_touch before update on public.worthy_versions for each row execute function public.worthy_touch();

-- Row level security: a signed-in user can only see and change their own rows.
alter table public.worthy_profiles enable row level security;
alter table public.worthy_versions enable row level security;

drop policy if exists "own profile" on public.worthy_profiles;
create policy "own profile" on public.worthy_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own versions" on public.worthy_versions;
create policy "own versions" on public.worthy_versions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Anonymous (not signed in) callers get nothing.
revoke all on public.worthy_profiles, public.worthy_versions from anon;
grant select, insert, update, delete on public.worthy_profiles, public.worthy_versions to authenticated;
