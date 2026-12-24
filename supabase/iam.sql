-- Worthy Inactive Account Manager (IAM). Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to re-run.
-- Needs supabase/schema.sql first. The feature is also gated by the admin feature flag "iam" (see iam_flag_on below).
--
-- Design: the user's data key is sealed in the browser with (release key + access code). The server holds only the release
-- key, and only hands it to a verified contact once the notice period has run. The access code is told to the contact by the
-- user in person and is never stored by Worthy, so the server alone can never open anyone's data.

create table if not exists public.worthy_iam (
  user_id          uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  enabled          boolean not null default false,
  remind_days      integer not null default 180 check (remind_days between 14 and 730),  -- inactivity before the user is reminded
  notice_days      integer not null default 30  check (notice_days between 14 and 730),  -- then until contacts get the first notice
  access_days      integer not null default 30  check (access_days between 14 and 730),  -- then until contacts can open the data
  owner_email      text,
  last_active_at   timestamptz not null default now(),
  reminder_sent_at timestamptz,
  notice_sent_at   timestamptz,
  access_opened_at timestamptz,                 -- when the "access is open" email went out
  contact_opened_at timestamptz,                -- when a contact first opened the data (shown to the owner)
  renewed_until    timestamptz,                 -- set only by the service role (admin or a future payment flow); extends contact access past the free year
  updated_at       timestamptz not null default now()
);

alter table public.worthy_iam add column if not exists renewed_until timestamptz;

create table if not exists public.worthy_iam_contacts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  email      text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  relation   text check (relation is null or char_length(relation) <= 40),
  sealed     jsonb not null,                    -- data key wrapped by (release key + access code); useless without both
  created_at timestamptz not null default now()
);
create unique index if not exists worthy_iam_contacts_email on public.worthy_iam_contacts (user_id, lower(email));

-- The release key lives apart and is never readable by the owner's browser or by anon.
create table if not exists public.worthy_iam_secrets (
  contact_id  uuid primary key references public.worthy_iam_contacts(id) on delete cascade,
  release_key text not null check (char_length(release_key) between 20 and 100)
);

alter table public.worthy_iam enable row level security;
alter table public.worthy_iam_contacts enable row level security;
alter table public.worthy_iam_secrets enable row level security;
drop policy if exists "own iam" on public.worthy_iam;
create policy "own iam" on public.worthy_iam for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "own iam contacts" on public.worthy_iam_contacts;
create policy "own iam contacts" on public.worthy_iam_contacts for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.worthy_iam, public.worthy_iam_contacts, public.worthy_iam_secrets from anon, authenticated;
grant select on public.worthy_iam, public.worthy_iam_contacts to authenticated;   -- all writes go through the functions below

-- Admin feature flag. ADJUST this one function if the flags table differs (the admin dashboard owns worthy_flags).
-- Fails closed: if the flag cannot be read, IAM is treated as off.
create or replace function public.iam_flag_on() returns boolean language plpgsql security definer set search_path = '' as $$
declare r boolean;
begin
  execute 'select coalesce(bool_or(enabled), false) from public.worthy_flags where key = ''iam''' into r;
  return coalesce(r, false);
exception when others then return false;
end $$;

create or replace function public.iam_save(p_enabled boolean, p_remind int, p_notice int, p_access int) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); was boolean;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select enabled into was from public.worthy_iam where user_id = uid;
  insert into public.worthy_iam (user_id, enabled, remind_days, notice_days, access_days, owner_email)
    values (uid, p_enabled, p_remind, p_notice, p_access, auth.jwt() ->> 'email')
  on conflict (user_id) do update set enabled = excluded.enabled, remind_days = excluded.remind_days,
    notice_days = excluded.notice_days, access_days = excluded.access_days, owner_email = excluded.owner_email, updated_at = now();
  if p_enabled and coalesce(was, false) = false then   -- switching on starts a fresh clock
    update public.worthy_iam set last_active_at = now(), reminder_sent_at = null, notice_sent_at = null, access_opened_at = null, contact_opened_at = null where user_id = uid;
  end if;
end $$;

-- Called whenever the owner unlocks the app. Resets the clock and cancels any notice or access: "contact access stops if the user signs in again".
create or replace function public.iam_heartbeat() returns void language sql security definer set search_path = '' as $$
  update public.worthy_iam set last_active_at = now(), reminder_sent_at = null, notice_sent_at = null, access_opened_at = null, contact_opened_at = null
  where user_id = auth.uid();
$$;

create or replace function public.iam_add_contact(p_name text, p_email text, p_relation text, p_sealed jsonb, p_release_key text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); cid uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.worthy_iam where user_id = uid) then raise exception 'save your settings first'; end if;
  if (select count(*) from public.worthy_iam_contacts where user_id = uid) >= 5 then raise exception 'You can add up to 5 contacts'; end if;
  if lower(p_email) = lower(coalesce(auth.jwt() ->> 'email', '')) then raise exception 'Add someone other than yourself'; end if;
  insert into public.worthy_iam_contacts (user_id, name, email, relation, sealed) values (uid, trim(p_name), trim(p_email), nullif(trim(p_relation), ''), p_sealed) returning id into cid;
  insert into public.worthy_iam_secrets (contact_id, release_key) values (cid, p_release_key);
  return cid;
end $$;

create or replace function public.iam_remove_contact(p_id uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.worthy_iam_contacts where id = p_id and user_id = auth.uid();
$$;

-- (The free year is the one membership rule here; there is no payment system yet, so renewed_until is set by hand.)
-- Is this contact row currently allowed to open its owner's data? Used by both functions below.
-- All must hold: IAM on for the owner, the first notice really went out, access_days have passed since it, and the owner
-- is still inactive for the full period. The caller must be a verified Google email that matches the contact.
create or replace function public.iam_grant_ok(p_contact uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.worthy_iam_contacts c
    join public.worthy_iam i on i.user_id = c.user_id
    where c.id = p_contact and i.enabled and public.iam_flag_on()
      and lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null)
      and i.notice_sent_at is not null
      and now() >= i.notice_sent_at + make_interval(days => i.access_days)
      and now() >= i.last_active_at + make_interval(days => i.remind_days + i.notice_days + i.access_days)
      -- Membership rule: contact access is free for 1 year from the day it opens; after that the account must be renewed.
      and (now() < i.notice_sent_at + make_interval(days => i.access_days + 365) or coalesce(i.renewed_until, '-infinity') > now()));
$$;

drop function if exists public.iam_contact_grants();
create or replace function public.iam_contact_grants() returns table (contact_id uuid, owner_email text, contact_name text, sealed jsonb, release_key text, access_until timestamptz)
language sql security definer set search_path = '' as $$
  select c.id, i.owner_email, c.name, c.sealed, s.release_key,
         greatest(i.notice_sent_at + make_interval(days => i.access_days + 365), coalesce(i.renewed_until, '-infinity'))
  from public.worthy_iam_contacts c join public.worthy_iam i on i.user_id = c.user_id join public.worthy_iam_secrets s on s.contact_id = c.id
  where public.iam_grant_ok(c.id);
$$;

create or replace function public.iam_contact_data(p_contact uuid) returns table (id text, rev integer, deleted boolean, blob jsonb)
language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  if not public.iam_grant_ok(p_contact) then raise exception 'No access is open'; end if;
  select user_id into owner from public.worthy_iam_contacts where worthy_iam_contacts.id = p_contact;
  update public.worthy_iam set contact_opened_at = coalesce(contact_opened_at, now()) where user_id = owner;
  return query select v.id, v.rev, v.deleted, v.blob from public.worthy_versions v where v.user_id = owner and not v.deleted;
end $$;

-- Only signed-in users may call these; the checks inside each function do the real gatekeeping.
revoke all on function public.iam_save, public.iam_heartbeat, public.iam_add_contact, public.iam_remove_contact, public.iam_grant_ok, public.iam_contact_grants, public.iam_contact_data, public.iam_flag_on from public, anon;
grant execute on function public.iam_save, public.iam_heartbeat, public.iam_add_contact, public.iam_remove_contact, public.iam_contact_grants, public.iam_contact_data to authenticated;
grant execute on function public.iam_flag_on to service_role;
