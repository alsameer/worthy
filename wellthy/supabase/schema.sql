-- Wellthy database. Everything lives in the `wellthy` schema so it can move to its own project later (see SEPARATION.md).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
--
-- What the server can read: whose record it is, its section, version numbers and times. Nothing about health.
-- `blob`, `key_blob`, `settings_blob` and `keys` are ciphertext made in the browser (see crypto.js).
-- No table is reachable directly. Row level security is on with no policies, and signed-in users may only call the
-- functions granted at the end of this file. Each function checks the caller itself.

create schema if not exists wellthy;

-- 1. Tables ------------------------------------------------------------------------------------------------------------

-- The only table that knows the login. Every other table points here (SEP-03).
create table if not exists wellthy.accounts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null unique references auth.users(id) on delete cascade,
  public_key    jsonb not null,
  key_blob      jsonb not null check (pg_column_size(key_blob) < 8000),
  settings_blob jsonb check (pg_column_size(settings_blob) < 100000),
  status        text not null default 'active' check (status in ('active', 'paused')),
  prefs         jsonb not null default '{"reminders":false,"access":true,"digest":"daily","quiet_from":21,"quiet_to":8,"tz":"Asia/Kolkata"}',
  created_at    timestamptz not null default now(),
  last_seen     date not null default current_date
);

create table if not exists wellthy.profiles (
  id         uuid primary key,
  owner_id   uuid not null references wellthy.accounts(id) on delete cascade,
  kv         jsonb not null,                         -- current key version per section, e.g. {"basic":1,"core":1}
  rotate     boolean not null default false,         -- someone left, so the owner's app should change the keys
  created_at timestamptz not null default now()
);
create index if not exists profiles_owner on wellthy.profiles (owner_id);

create table if not exists wellthy.profile_access (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references wellthy.profiles(id) on delete cascade,
  account_id uuid not null references wellthy.accounts(id) on delete cascade,
  role       text not null check (role in ('owner', 'manager', 'viewer')),
  sections   text[] not null check (sections <@ array['core','labs','medicines','lifestyle','sensitive']),
  keys       jsonb not null check (pg_column_size(keys) < 200000),   -- section keys, locked to this account's public key
  ends_at    timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists access_one_active on wellthy.profile_access (profile_id, account_id) where revoked_at is null;
create index if not exists access_account on wellthy.profile_access (account_id);

create sequence if not exists wellthy.record_seq;
create table if not exists wellthy.records (
  id         uuid primary key,
  profile_id uuid not null references wellthy.profiles(id) on delete cascade,
  section    text not null check (section in ('basic', 'core', 'labs', 'medicines', 'lifestyle', 'sensitive')),
  rev        integer not null default 1,
  kv         integer not null,
  deleted    boolean not null default false,
  blob       jsonb check (blob is null or pg_column_size(blob) < 200000),
  updated_by uuid references wellthy.accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seq        bigint not null default nextval('wellthy.record_seq'),
  check (deleted = (blob is null))                   -- a deleted record keeps no content, only the fact that it is gone
);
create index if not exists records_pull on wellthy.records (profile_id, seq);

create table if not exists wellthy.invites (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references wellthy.profiles(id) on delete cascade,
  from_id    uuid not null references wellthy.accounts(id) on delete cascade,
  email      text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role       text not null check (role in ('manager', 'viewer')),
  sections   text[] not null check (cardinality(sections) > 0 and sections <@ array['core','labs','medicines','lifestyle','sensitive']),
  ends_at    timestamptz,
  status     text not null default 'pending' check (status in ('pending', 'accepted', 'confirmed', 'granted', 'declined', 'cancelled')),
  account_id uuid references wellthy.accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days'
);
create index if not exists invites_email on wellthy.invites (lower(email));

create table if not exists wellthy.reminders (       -- only that something is due on a date, never what it is
  account_id uuid not null references wellthy.accounts(id) on delete cascade,
  due_on     date not null,
  sent_at    timestamptz,
  primary key (account_id, due_on)
);

create table if not exists wellthy.consents (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references wellthy.accounts(id) on delete cascade,
  profile_id   uuid references wellthy.profiles(id) on delete cascade,
  purpose      text not null check (purpose in ('storage', 'ai', 'reminders', 'sharing', 'guardian', 'permission')),
  notice       text not null check (char_length(notice) <= 20),
  given_at     timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index if not exists consents_account on wellthy.consents (account_id);

create table if not exists wellthy.access_log (
  id         bigserial primary key,
  profile_id uuid not null references wellthy.profiles(id) on delete cascade,
  account_id uuid references wellthy.accounts(id) on delete set null,
  target_id  uuid references wellthy.accounts(id) on delete set null,
  action     text not null check (action in ('created', 'invited', 'granted', 'removed', 'ended', 'left', 'opened', 'exported', 'summary', 'ai')),
  at         timestamptz not null default now()
);
create index if not exists access_log_profile on wellthy.access_log (profile_id, at desc);

create table if not exists wellthy.ai_usage (        -- never any content
  id         uuid primary key default gen_random_uuid(),
  account_id uuid references wellthy.accounts(id) on delete set null,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('read', 'explain', 'trend', 'history')),
  model      text,
  bytes      integer not null default 0,
  tokens_in  integer not null default 0,
  tokens_out integer not null default 0,
  cost_usd   numeric(10, 5) not null default 0,
  outcome    text not null default 'started'
);
create index if not exists ai_usage_at on wellthy.ai_usage (at);

create table if not exists wellthy.outbox (          -- emails waiting to go. The wording is fixed per kind in wellthy-tick.
  id         uuid primary key default gen_random_uuid(),
  account_id uuid references wellthy.accounts(id) on delete cascade,
  invite_id  uuid references wellthy.invites(id) on delete cascade,
  kind       text not null check (kind in ('access', 'security', 'invite')),
  created_at timestamptz not null default now(),
  tries      smallint not null default 0,
  sent_at    timestamptz,
  check ((kind = 'invite') = (invite_id is not null)),
  check ((account_id is null) = (invite_id is not null))
);

create table if not exists wellthy.flags (
  key text primary key check (key ~ '^[a-z_]{2,24}$'), label text not null, description text not null default '',
  enabled boolean not null default false, updated_at timestamptz not null default now()
);
insert into wellthy.flags (key, label, description, enabled) values
  ('signups',   'Open to everyone',        'Off: only administrators, people on the early access list and people invited to a record can set up Wellthy.', false),
  ('reports',   'Add a report',            'Read values from a PDF on the device and review them.', true),
  ('ai',        'AI reading and explanations', 'Sends report text or images to the AI provider. Keep off until the no-retention agreement is active.', false),
  ('medicines', 'Medicines',               'Medicine list, dose history and refill dates.', true),
  ('plan',      'Tests due and appointments', 'Repeat tests, appointments and calendar files.', true),
  ('sharing',   'Family sharing',          'Invite another account to a record.', true),
  ('emails',    'Emails',                  'Reminder, invitation and security emails.', true)
on conflict (key) do nothing;

create table if not exists wellthy.limits (key text primary key, label text not null, value numeric not null check (value >= 0));
insert into wellthy.limits (key, label, value) values
  ('ai_monthly', 'AI requests per account per month', 30),
  ('ai_cap_usd', 'Total AI spend per month, in US dollars', 25)
on conflict (key) do nothing;

create table if not exists wellthy.admins (email text primary key check (email = lower(email)));
create table if not exists wellthy.early_access (email text primary key check (email = lower(email)), added_at timestamptz not null default now());
create table if not exists wellthy.admin_log (id bigserial primary key, at timestamptz not null default now(), who text, action text not null);

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'wellthy' loop
    execute format('alter table wellthy.%I enable row level security', t);
    execute format('revoke all on wellthy.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema wellthy from public, anon, authenticated;

-- 2. Who is calling ----------------------------------------------------------------------------------------------------

create or replace function wellthy.my_account() returns uuid language sql stable security definer set search_path = '' as $$
  select id from wellthy.accounts where user_id = auth.uid() $$;

create or replace function wellthy.need_account() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare a uuid := wellthy.my_account();
begin if a is null then raise exception 'no wellthy account' using errcode = '42501'; end if; return a; end $$;

create or replace function wellthy.my_email() returns text language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null $$;

create or replace function wellthy.email_of(p_account uuid) returns text language sql stable security definer set search_path = '' as $$
  select u.email from wellthy.accounts a join auth.users u on u.id = a.user_id where a.id = p_account $$;

create or replace function wellthy.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from wellthy.admins where email = wellthy.my_email()) $$;

create or replace function wellthy.flag_on(k text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from wellthy.flags where key = k), false) $$;

create or replace function wellthy.may_join() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (wellthy.flag_on('signups') or wellthy.is_admin()
    or exists (select 1 from wellthy.early_access where email = wellthy.my_email())
    or exists (select 1 from wellthy.invites where lower(email) = wellthy.my_email() and status = 'pending' and expires_at > now())) $$;

-- The one access rule. Everything that reads or writes health content goes through it.
create or replace function wellthy.can(p_profile uuid, p_section text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from wellthy.profile_access a
    join wellthy.profiles p on p.id = a.profile_id
    join wellthy.accounts o on o.id = p.owner_id
    where a.profile_id = p_profile and a.account_id = wellthy.my_account()
      and a.revoked_at is null and (a.ends_at is null or a.ends_at > now())
      and (a.role = 'owner' or o.status = 'active')
      and (p_section = 'basic' or p_section = any(a.sections))
      and (not p_write or a.role in ('owner', 'manager'))) $$;

create or replace function wellthy.need_owner(p_profile uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare a uuid := wellthy.need_account();
begin
  if not exists (select 1 from wellthy.profiles where id = p_profile and owner_id = a) then raise exception 'not allowed' using errcode = '42501'; end if;
  return a;
end $$;

-- 3. Account -----------------------------------------------------------------------------------------------------------

create or replace function wellthy.get_flags() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, enabled), '{}') from wellthy.flags $$;

create or replace function wellthy.me() returns jsonb language plpgsql security definer set search_path = '' as $$
declare a wellthy.accounts;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  update wellthy.accounts set last_seen = current_date where user_id = auth.uid() and last_seen < current_date;
  select * into a from wellthy.accounts where user_id = auth.uid();
  return jsonb_build_object('email', wellthy.my_email(), 'admin', wellthy.is_admin(), 'may_join', wellthy.may_join(),
    'account', case when a.id is null then null else jsonb_build_object('id', a.id, 'public_key', a.public_key, 'key_blob', a.key_blob,
      'settings_blob', a.settings_blob, 'status', a.status, 'prefs', a.prefs, 'created_at', a.created_at) end,
    'consents', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'purpose', c.purpose, 'profile', c.profile_id, 'notice', c.notice, 'given_at', c.given_at) order by c.given_at)
      from wellthy.consents c where c.account_id = a.id and c.withdrawn_at is null), '[]'));
end $$;

create or replace function wellthy.open_account(p_public_key jsonb, p_key_blob jsonb, p_notice text, p_reminders boolean, p_tz text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  if not wellthy.may_join() then raise exception 'Wellthy is not open to everyone yet' using errcode = '42501'; end if;
  insert into wellthy.accounts (user_id, public_key, key_blob) values (auth.uid(), p_public_key, p_key_blob) returning id into a;
  update wellthy.accounts set prefs = prefs || jsonb_build_object('reminders', coalesce(p_reminders, false))
    || case when exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) then jsonb_build_object('tz', p_tz) else '{}' end where id = a;
  insert into wellthy.consents (account_id, purpose, notice) values (a, 'storage', p_notice);
  if p_reminders then insert into wellthy.consents (account_id, purpose, notice) values (a, 'reminders', p_notice); end if;
  return a;
end $$;

create or replace function wellthy.set_key_blob(p_key_blob jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account();
begin
  update wellthy.accounts set key_blob = p_key_blob where id = a;
  insert into wellthy.outbox (account_id, kind) values (a, 'security');
end $$;

create or replace function wellthy.set_settings(p_blob jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin update wellthy.accounts set settings_blob = p_blob where id = wellthy.need_account(); end $$;

create or replace function wellthy.set_prefs(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account(); r jsonb;
begin
  if (p ->> 'digest') not in ('daily', 'weekly') or (p ->> 'quiet_from')::int not between 0 and 23 or (p ->> 'quiet_to')::int not between 0 and 23
     or not exists (select 1 from pg_catalog.pg_timezone_names where name = p ->> 'tz') then raise exception 'bad settings' using errcode = '22023'; end if;
  update wellthy.accounts set prefs = jsonb_build_object('reminders', coalesce((p ->> 'reminders')::boolean, false), 'access', coalesce((p ->> 'access')::boolean, true),
    'digest', p ->> 'digest', 'quiet_from', (p ->> 'quiet_from')::int, 'quiet_to', (p ->> 'quiet_to')::int, 'tz', p ->> 'tz') where id = a returning prefs into r;
  return r;
end $$;

create or replace function wellthy.set_paused(p boolean) returns void language plpgsql security definer set search_path = '' as $$
begin update wellthy.accounts set status = case when p then 'paused' else 'active' end where id = wellthy.need_account(); end $$;

create or replace function wellthy.give_consent(p_purpose text, p_profile uuid, p_notice text) returns uuid language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account(); c uuid;
begin
  if p_profile is not null and not wellthy.can(p_profile, 'basic', false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_purpose = 'ai' and (p_profile is null or not exists (select 1 from wellthy.profiles where id = p_profile and owner_id = a)) then raise exception 'not allowed' using errcode = '42501'; end if;
  select id into c from wellthy.consents where account_id = a and purpose = p_purpose and profile_id is not distinct from p_profile and withdrawn_at is null;
  if c is null then insert into wellthy.consents (account_id, purpose, profile_id, notice) values (a, p_purpose, p_profile, p_notice) returning id into c; end if;
  return c;
end $$;

create or replace function wellthy.withdraw_consent(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update wellthy.consents set withdrawn_at = now() where id = p_id and account_id = wellthy.my_account() and withdrawn_at is null and purpose <> 'storage' $$;

-- Removes Wellthy only. The login, and Worthy, are untouched (SEP-05).
create or replace function wellthy.delete_wellthy() returns void language plpgsql security definer set search_path = '' as $$
begin delete from wellthy.accounts where id = wellthy.need_account(); end $$;

-- Removes the shared login, which also removes everything any app keeps for it. The app asks for the passphrase and a typed word first.
create or replace function wellthy.delete_login() returns void language plpgsql security definer set search_path = '' as $$
begin
  perform wellthy.need_account();
  delete from auth.users where id = auth.uid();
end $$;

-- 4. Records -----------------------------------------------------------------------------------------------------------

-- p_keys: {"basic":{"1":envelope}, "core":{...}, ...} locked to the caller's own public key.
create or replace function wellthy.create_profile(p_id uuid, p_keys jsonb, p_kind text, p_notice text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account(); s text;
begin
  if p_kind not in ('self', 'adult', 'child') then raise exception 'bad kind' using errcode = '22023'; end if;
  if (select count(*) from wellthy.profiles where owner_id = a) >= 20 then raise exception 'You can keep up to 20 people'; end if;
  foreach s in array array['basic', 'core', 'labs', 'medicines', 'lifestyle', 'sensitive'] loop
    if p_keys -> s -> '1' is null then raise exception 'missing key' using errcode = '22023'; end if;
  end loop;
  insert into wellthy.profiles (id, owner_id, kv) values (p_id, a, '{"basic":1,"core":1,"labs":1,"medicines":1,"lifestyle":1,"sensitive":1}');
  insert into wellthy.profile_access (profile_id, account_id, role, sections, keys) values (p_id, a, 'owner', array['core','labs','medicines','lifestyle','sensitive'], p_keys);
  if p_kind <> 'self' then insert into wellthy.consents (account_id, profile_id, purpose, notice) values (a, p_id, case p_kind when 'child' then 'guardian' else 'permission' end, p_notice); end if;
  insert into wellthy.access_log (profile_id, account_id, action) values (p_id, a, 'created');
  return p_id;
end $$;

create or replace function wellthy.delete_profile(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform wellthy.need_owner(p_id); delete from wellthy.profiles where id = p_id; end $$;

-- Saves up to 500 records at once, all or nothing on errors. Items: {id, profile, section, base, kv, blob}; blob null deletes.
-- A record changed elsewhere since `base` is not overwritten: it comes back as a conflict for the person to settle.
create or replace function wellthy.save_records(p_items jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account(); it jsonb; r wellthy.records; out jsonb := '[]'; pid uuid; sec text; base int; k int; b jsonb;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then raise exception 'too many records' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    pid := (it ->> 'profile')::uuid; sec := it ->> 'section'; base := (it ->> 'base')::int; k := (it ->> 'kv')::int; b := nullif(it -> 'blob', 'null');
    if not wellthy.can(pid, sec, true) then raise exception 'not allowed' using errcode = '42501'; end if;
    perform 1 from wellthy.profiles where id = pid for share;            -- wait for a key change in progress
    if b is not null and k is distinct from (select (kv ->> sec)::int from wellthy.profiles where id = pid) then raise exception 'stale key' using errcode = 'P0001'; end if;
    select * into r from wellthy.records where id = (it ->> 'id')::uuid for update;
    if not found then
      if base <> 0 then raise exception 'unknown record' using errcode = '22023'; end if;
      if b is null then out := out || jsonb_build_object('id', it ->> 'id', 'ok', true, 'rev', 0); continue; end if;
      if (select count(*) from wellthy.records where profile_id = pid) >= 20000 then raise exception 'This record is full'; end if;
      insert into wellthy.records (id, profile_id, section, kv, blob, updated_by) values ((it ->> 'id')::uuid, pid, sec, k, b, a) returning * into r;
    else
      if r.profile_id <> pid or r.section <> sec then raise exception 'not allowed' using errcode = '42501'; end if;
      if r.rev <> base then
        out := out || jsonb_build_object('id', r.id, 'ok', false, 'rev', r.rev, 'kv', r.kv, 'deleted', r.deleted, 'blob', r.blob, 'updated_at', r.updated_at);
        continue;
      end if;
      update wellthy.records set rev = rev + 1, kv = coalesce(k, kv), blob = b, deleted = (b is null), updated_by = a, updated_at = now(), seq = nextval('wellthy.record_seq')
        where id = r.id returning * into r;
    end if;
    out := out || jsonb_build_object('id', r.id, 'ok', true, 'rev', r.rev, 'updated_at', r.updated_at);
  end loop;
  return out;
end $$;

-- Everything the caller may open: people, their locked keys, and records changed after p_since.
create or replace function wellthy.pull(p_since bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account(); res jsonb;
begin
  insert into wellthy.access_log (profile_id, account_id, action)
    select x.profile_id, a, 'opened' from wellthy.profile_access x
    where x.account_id = a and x.role <> 'owner' and wellthy.can(x.profile_id, 'basic', false) and x.revoked_at is null
      and not exists (select 1 from wellthy.access_log l where l.profile_id = x.profile_id and l.account_id = a and l.action = 'opened' and l.at > now() - interval '1 day');
  with mine as (
    select x.*, p.kv, p.rotate, p.owner_id, p.created_at as made from wellthy.profile_access x join wellthy.profiles p on p.id = x.profile_id
    where x.account_id = a and x.revoked_at is null and wellthy.can(x.profile_id, 'basic', false))
  select jsonb_build_object(
    'profiles', coalesce((select jsonb_agg(jsonb_build_object('id', m.profile_id, 'access', m.id, 'role', m.role, 'sections', m.sections, 'keys', m.keys, 'kv', m.kv, 'ends_at', m.ends_at,
        'created_at', m.made, 'owner_email', case when m.role = 'owner' then null else wellthy.email_of(m.owner_id) end,
        'rotate', m.role = 'owner' and (m.rotate or exists (select 1 from wellthy.profile_access e where e.profile_id = m.profile_id and e.revoked_at is null and e.ends_at <= now()))) order by m.made)
      from mine m), '[]'),
    'records', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'p', r.profile_id, 's', r.section, 'rev', r.rev, 'kv', r.kv, 'd', r.deleted, 'b', r.blob, 'at', r.updated_at) order by r.seq)
      from wellthy.records r join mine m on m.profile_id = r.profile_id and (r.section = 'basic' or r.section = any(m.sections)) where r.seq > p_since), '[]'),
    'seq', coalesce((select max(r.seq) from wellthy.records r join mine m on m.profile_id = r.profile_id), 0)) into res;
  return res;
end $$;

create or replace function wellthy.set_reminders(p_dates date[]) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account();
begin
  if cardinality(p_dates) > 1000 then raise exception 'too many dates' using errcode = '22023'; end if;
  delete from wellthy.reminders where account_id = a and not (due_on = any(p_dates));
  insert into wellthy.reminders (account_id, due_on) select distinct a, d from unnest(p_dates) d where d >= current_date - 1 on conflict do nothing;
end $$;

-- 5. Sharing -----------------------------------------------------------------------------------------------------------

create or replace function wellthy.invite(p_profile uuid, p_email text, p_role text, p_sections text[], p_ends timestamptz, p_notice text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_owner(p_profile); i uuid;
begin
  if not wellthy.flag_on('sharing') then raise exception 'Sharing is switched off'; end if;
  if lower(trim(p_email)) = wellthy.my_email() then raise exception 'Invite someone other than yourself'; end if;
  if p_ends is not null and p_ends <= now() then raise exception 'The end date has passed'; end if;
  if (select count(*) from wellthy.invites where from_id = a and created_at > now() - interval '1 day') >= 20 then raise exception 'Too many invitations today'; end if;
  if exists (select 1 from wellthy.profile_access x where x.profile_id = p_profile and x.revoked_at is null and x.role <> 'owner' and lower(wellthy.email_of(x.account_id)) = lower(trim(p_email)))
    then raise exception 'This person already has access. Remove it first to change what they see'; end if;
  update wellthy.invites set status = 'cancelled' where profile_id = p_profile and lower(email) = lower(trim(p_email)) and status in ('pending', 'accepted', 'confirmed');
  insert into wellthy.invites (profile_id, from_id, email, role, sections, ends_at) values (p_profile, a, trim(p_email), p_role, p_sections, p_ends) returning id into i;
  perform wellthy.give_consent('sharing', p_profile, p_notice);
  insert into wellthy.access_log (profile_id, account_id, action) values (p_profile, a, 'invited');
  insert into wellthy.outbox (invite_id, kind) values (i, 'invite');
  return i;
end $$;

create or replace function wellthy.list_invites() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a uuid := wellthy.need_account();
begin
  return jsonb_build_object(
    'in', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'from', wellthy.email_of(i.from_id), 'from_key', f.public_key, 'role', i.role, 'sections', i.sections, 'ends_at', i.ends_at, 'status', i.status) order by i.created_at)
      from wellthy.invites i join wellthy.accounts f on f.id = i.from_id
      where i.expires_at > now() and ((i.status = 'pending' and lower(i.email) = wellthy.my_email()) or (i.status in ('accepted', 'confirmed') and i.account_id = a))), '[]'),
    'out', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'profile', i.profile_id, 'email', i.email, 'role', i.role, 'sections', i.sections, 'ends_at', i.ends_at, 'status', i.status, 'to_key', t.public_key, 'account', i.account_id) order by i.created_at)
      from wellthy.invites i left join wellthy.accounts t on t.id = i.account_id where i.from_id = a and i.expires_at > now() and i.status in ('pending', 'accepted', 'confirmed')), '[]'));
end $$;

-- pending -> accepted (the invited person says yes) -> confirmed (they checked the code) -> granted (the owner checked it too).
create or replace function wellthy.answer_invite(p_id uuid, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account(); i wellthy.invites;
begin
  select * into i from wellthy.invites where id = p_id and expires_at > now() for update;
  if not found then raise exception 'This invitation has ended'; end if;
  if p_answer = 'cancel' and i.from_id = a and i.status in ('pending', 'accepted', 'confirmed') then update wellthy.invites set status = 'cancelled' where id = p_id; return; end if;
  if p_answer in ('accept', 'decline') and i.status = 'pending' and lower(i.email) = wellthy.my_email() and i.from_id <> a then
    update wellthy.invites set status = case p_answer when 'accept' then 'accepted' else 'declined' end, account_id = a where id = p_id;
  elsif p_answer in ('confirm', 'decline') and i.status in ('accepted', 'confirmed') and i.account_id = a then
    update wellthy.invites set status = case p_answer when 'confirm' then 'confirmed' else 'declined' end where id = p_id;
  else raise exception 'not allowed' using errcode = '42501'; end if;
  insert into wellthy.outbox (account_id, kind) values (i.from_id, 'access');
end $$;

create or replace function wellthy.grant_access(p_invite uuid, p_keys jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account(); i wellthy.invites; s text; cur jsonb; x uuid;
begin
  select * into i from wellthy.invites where id = p_invite and from_id = a and status = 'confirmed' and expires_at > now() for update;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  select kv into cur from wellthy.profiles where id = i.profile_id for update;
  foreach s in array i.sections || 'basic'::text loop
    if p_keys -> s -> (cur ->> s) is null then raise exception 'stale key'; end if;
  end loop;
  if exists (select 1 from jsonb_object_keys(p_keys) k where k <> 'basic' and not (k = any(i.sections))) then raise exception 'too many keys' using errcode = '22023'; end if;
  insert into wellthy.profile_access (profile_id, account_id, role, sections, keys, ends_at) values (i.profile_id, i.account_id, i.role, i.sections, p_keys, i.ends_at) returning id into x;
  update wellthy.invites set status = 'granted' where id = p_invite;
  insert into wellthy.access_log (profile_id, account_id, target_id, action) values (i.profile_id, a, i.account_id, 'granted');
  insert into wellthy.outbox (account_id, kind) values (i.account_id, 'access');
  return x;
end $$;

create or replace function wellthy.list_access(p_profile uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform wellthy.need_owner(p_profile);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'email', wellthy.email_of(x.account_id), 'public_key', c.public_key, 'role', x.role, 'sections', x.sections, 'ends_at', x.ends_at, 'created_at', x.created_at,
      'expired', coalesce(x.ends_at <= now(), false)) order by x.created_at)
    from wellthy.profile_access x join wellthy.accounts c on c.id = x.account_id where x.profile_id = p_profile and x.revoked_at is null), '[]');
end $$;

-- Ends the access of p_remove and of anyone whose end date has passed, and changes the keys, in one step.
-- p_kv: new versions, e.g. {"basic":2,"labs":2}. p_keys: {access id: {section: {version: envelope}}} for everyone who stays.
create or replace function wellthy.change_keys(p_profile uuid, p_remove uuid[], p_kv jsonb, p_keys jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_owner(p_profile); cur jsonb; x wellthy.profile_access; s text; merged jsonb;
begin
  select kv into cur from wellthy.profiles where id = p_profile for update;
  for s in select jsonb_object_keys(p_kv) loop
    if cur ->> s is null or (p_kv ->> s)::int <> (cur ->> s)::int + 1 then raise exception 'stale key'; end if;
  end loop;
  for x in select * from wellthy.profile_access where profile_id = p_profile and revoked_at is null and role <> 'owner' and (id = any(p_remove) or ends_at <= now()) for update loop
    foreach s in array x.sections || 'basic'::text loop if p_kv ->> s is null then raise exception 'keys must change for %', s; end if; end loop;
    update wellthy.profile_access set revoked_at = now(), keys = '{}' where id = x.id;
    insert into wellthy.access_log (profile_id, account_id, target_id, action) values (p_profile, a, x.account_id, case when x.id = any(p_remove) then 'removed' else 'ended' end);
    insert into wellthy.outbox (account_id, kind) values (x.account_id, 'access');
  end loop;
  for x in select * from wellthy.profile_access where profile_id = p_profile and revoked_at is null for update loop
    merged := x.keys;
    for s in select jsonb_object_keys(p_kv) loop
      if s = 'basic' or s = any(x.sections) then
        if p_keys -> x.id::text -> s -> (p_kv ->> s) is null then raise exception 'missing key'; end if;
        merged := jsonb_set(merged, array[s], coalesce(merged -> s, '{}') || jsonb_build_object(p_kv ->> s, p_keys -> x.id::text -> s -> (p_kv ->> s)));
      end if;
    end loop;
    update wellthy.profile_access set keys = merged where id = x.id;
  end loop;
  update wellthy.profiles set kv = kv || p_kv, rotate = false where id = p_profile;
end $$;

create or replace function wellthy.leave_profile(p_profile uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a uuid := wellthy.need_account();
begin
  update wellthy.profile_access set revoked_at = now(), keys = '{}' where profile_id = p_profile and account_id = a and role <> 'owner' and revoked_at is null;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  update wellthy.profiles set rotate = true where id = p_profile;
  insert into wellthy.access_log (profile_id, account_id, action) values (p_profile, a, 'left');
end $$;

create or replace function wellthy.list_log(p_profile uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform wellthy.need_owner(p_profile);
  return coalesce((select jsonb_agg(to_jsonb(q)) from (select l.at, l.action, wellthy.email_of(l.account_id) as who, wellthy.email_of(l.target_id) as target
    from wellthy.access_log l where l.profile_id = p_profile order by l.at desc, l.id desc limit 200) q), '[]');
end $$;

create or replace function wellthy.log_event(p_profile uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_action not in ('exported', 'summary') or not wellthy.can(p_profile, 'basic', false) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into wellthy.access_log (profile_id, account_id, action) values (p_profile, wellthy.my_account(), p_action);
end $$;

-- 6. Server jobs (service role only) -----------------------------------------------------------------------------------

create or replace function wellthy.ai_start(p_user uuid, p_profile uuid, p_kind text, p_bytes int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a uuid; i uuid; used int; m timestamptz := date_trunc('month', now());
begin
  if not wellthy.flag_on('ai') then return '{"error":"AI is switched off"}'; end if;
  select id into a from wellthy.accounts where user_id = p_user and status = 'active' for update;
  if a is null or not exists (select 1 from wellthy.profile_access x join wellthy.profiles p on p.id = x.profile_id
      where x.profile_id = p_profile and x.account_id = a and x.revoked_at is null and (x.ends_at is null or x.ends_at > now()) and x.role in ('owner', 'manager')
        and exists (select 1 from wellthy.consents c where c.profile_id = p_profile and c.account_id = p.owner_id and c.purpose = 'ai' and c.withdrawn_at is null))
    then return '{"error":"AI is not turned on for this person"}'; end if;
  select count(*) into used from wellthy.ai_usage where account_id = a and at >= m and outcome not in ('failed');
  if used >= (select value from wellthy.limits where key = 'ai_monthly') then return '{"error":"You have used this month''s AI requests"}'; end if;
  if (select coalesce(sum(cost_usd), 0) from wellthy.ai_usage where at >= m) >= (select value from wellthy.limits where key = 'ai_cap_usd') then return '{"error":"AI is paused until next month"}'; end if;
  insert into wellthy.ai_usage (account_id, kind, bytes) values (a, p_kind, p_bytes) returning id into i;
  insert into wellthy.access_log (profile_id, account_id, action) values (p_profile, a, 'ai');
  return jsonb_build_object('id', i);
end $$;

create or replace function wellthy.ai_finish(p_id uuid, p_model text, p_in int, p_out int, p_cost numeric, p_outcome text) returns void language sql security definer set search_path = '' as $$
  update wellthy.ai_usage set model = p_model, tokens_in = p_in, tokens_out = p_out, cost_usd = p_cost, outcome = left(p_outcome, 40) where id = p_id $$;

create or replace function wellthy.ai_left() returns int language sql stable security definer set search_path = '' as $$
  select greatest(0, (select value from wellthy.limits where key = 'ai_monthly')::int - (select count(*) from wellthy.ai_usage
    where account_id = wellthy.my_account() and at >= date_trunc('month', now()) and outcome <> 'failed')::int) $$;

create or replace function wellthy.is_quiet(p jsonb, p_now timestamptz) returns boolean language sql stable set search_path = '' as $$
  select case when f = t then false when f < t then h >= f and h < t else h >= f or h < t end
  from (select (p ->> 'quiet_from')::int f, (p ->> 'quiet_to')::int t, extract(hour from p_now at time zone (p ->> 'tz'))::int h) q $$;

-- Claims what should be emailed now: [{key, kind, email}]. Claimed reminders are marked sent, and mail_failed puts them back.
create or replace function wellthy.mail_batch(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare res jsonb := '[]'; r record;
begin
  if not wellthy.flag_on('emails') then return res; end if;
  for r in
    select a.id, u.email, array_agg(m.due_on) dates from wellthy.accounts a join auth.users u on u.id = a.user_id join wellthy.reminders m on m.account_id = a.id
    cross join lateral (select (p_now at time zone (a.prefs ->> 'tz'))::date as today) d
    where a.status = 'active' and (a.prefs ->> 'reminders')::boolean and u.email is not null and m.sent_at is null and m.due_on >= d.today - 30
      and not wellthy.is_quiet(a.prefs, p_now)
      and m.due_on <= case when a.prefs ->> 'digest' = 'weekly' then d.today + 6 else d.today end
      and (a.prefs ->> 'digest' <> 'weekly' or extract(isodow from d.today) = 1)
      and exists (select 1 from wellthy.consents c where c.account_id = a.id and c.purpose = 'reminders' and c.withdrawn_at is null)
    group by a.id, u.email limit 200
  loop
    update wellthy.reminders set sent_at = p_now where account_id = r.id and due_on = any(r.dates);
    res := res || jsonb_build_object('key', 'r:' || r.id || ':' || extract(epoch from p_now), 'kind', 'reminder', 'email', r.email);
  end loop;
  for r in
    select o.id, o.kind, coalesce(i.email, u.email) email from wellthy.outbox o
    left join wellthy.invites i on i.id = o.invite_id left join wellthy.accounts a on a.id = o.account_id left join auth.users u on u.id = a.user_id
    where o.sent_at is null and o.tries < 5 and coalesce(i.email, u.email) is not null
      and (o.kind <> 'access' or ((a.prefs ->> 'access')::boolean and a.status = 'active' and not wellthy.is_quiet(a.prefs, p_now)))
      and (o.kind <> 'invite' or i.status = 'pending')
    order by o.created_at limit 200 for update of o skip locked
  loop
    update wellthy.outbox set sent_at = p_now, tries = tries + 1 where id = r.id;
    res := res || jsonb_build_object('key', 'o:' || r.id, 'kind', r.kind, 'email', r.email);
  end loop;
  delete from wellthy.outbox where created_at < p_now - interval '60 days';
  delete from wellthy.access_log where at < p_now - interval '2 years';
  return res;
end $$;

create or replace function wellthy.mail_failed(p_key text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_key like 'o:%' then update wellthy.outbox set sent_at = null where id = substr(p_key, 3)::uuid;
  elsif p_key like 'r:%' then update wellthy.reminders set sent_at = null where account_id = split_part(p_key, ':', 2)::uuid and extract(epoch from sent_at) = split_part(p_key, ':', 3)::numeric;
  end if;
end $$;

-- 7. Administrator: totals and switches only ----------------------------------------------------------------------------

create or replace function wellthy.admin_state() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not wellthy.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'flags', (select jsonb_agg(to_jsonb(f) order by f.key) from wellthy.flags f),
    'limits', (select jsonb_agg(to_jsonb(l) order by l.key) from wellthy.limits l),
    'early_access', coalesce((select jsonb_agg(email order by email) from wellthy.early_access), '[]'),
    'accounts', (select jsonb_build_object('total', count(*), 'paused', count(*) filter (where status = 'paused'), 'active7', count(*) filter (where last_seen > current_date - 7), 'active30', count(*) filter (where last_seen > current_date - 30), 'active90', count(*) filter (where last_seen > current_date - 90)) from wellthy.accounts),
    'profiles', (select count(*) from wellthy.profiles),
    'families', (select count(*) from (select owner_id from wellthy.profiles group by owner_id having count(*) > 1) q),
    'records', (select count(*) from wellthy.records where not deleted),
    'shared', (select count(*) from wellthy.profile_access where role <> 'owner' and revoked_at is null),
    'ai', (select jsonb_build_object('requests', count(*), 'failed', count(*) filter (where outcome <> 'ok'), 'cost', coalesce(sum(cost_usd), 0)) from wellthy.ai_usage where at >= date_trunc('month', now())),
    'mail', (select jsonb_build_object('waiting', count(*) filter (where sent_at is null and tries < 5), 'stuck', count(*) filter (where sent_at is null and tries >= 5)) from wellthy.outbox),
    'log', coalesce((select jsonb_agg(to_jsonb(q)) from (select at, who, action from wellthy.admin_log order by id desc limit 20) q), '[]'));
end $$;

create or replace function wellthy.admin_set(p_what text, p_key text, p_value jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not wellthy.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_what = 'flag' then update wellthy.flags set enabled = (p_value #>> '{}')::boolean, updated_at = now() where key = p_key; if not found then raise exception 'unknown flag'; end if;
  elsif p_what = 'limit' then update wellthy.limits set value = (p_value #>> '{}')::numeric where key = p_key; if not found then raise exception 'unknown limit'; end if;
  elsif p_what = 'early' and (p_value #>> '{}')::boolean then insert into wellthy.early_access (email) values (lower(trim(p_key))) on conflict do nothing;
  elsif p_what = 'early' then delete from wellthy.early_access where email = lower(trim(p_key));
  else raise exception 'unknown setting' using errcode = '22023'; end if;
  insert into wellthy.admin_log (who, action) values (wellthy.my_email(), case when p_what = 'early' then 'early access list changed' else p_what || ' ' || p_key || ' = ' || (p_value #>> '{}') end);
  return wellthy.admin_state();
end $$;

-- 8. Who may call what -------------------------------------------------------------------------------------------------

revoke all on all functions in schema wellthy from public, anon, authenticated;
grant usage on schema wellthy to anon, authenticated, service_role;
grant execute on function wellthy.get_flags() to anon, authenticated;
grant execute on function wellthy.me(), wellthy.open_account(jsonb, jsonb, text, boolean, text), wellthy.set_key_blob(jsonb), wellthy.set_settings(jsonb), wellthy.set_prefs(jsonb), wellthy.set_paused(boolean),
  wellthy.give_consent(text, uuid, text), wellthy.withdraw_consent(uuid), wellthy.delete_wellthy(), wellthy.delete_login(),
  wellthy.create_profile(uuid, jsonb, text, text), wellthy.delete_profile(uuid), wellthy.save_records(jsonb), wellthy.pull(bigint), wellthy.set_reminders(date[]),
  wellthy.invite(uuid, text, text, text[], timestamptz, text), wellthy.list_invites(), wellthy.answer_invite(uuid, text), wellthy.grant_access(uuid, jsonb), wellthy.list_access(uuid),
  wellthy.change_keys(uuid, uuid[], jsonb, jsonb), wellthy.leave_profile(uuid), wellthy.list_log(uuid), wellthy.log_event(uuid, text), wellthy.ai_left(),
  wellthy.admin_state(), wellthy.admin_set(text, text, jsonb) to authenticated;
grant execute on function wellthy.ai_start(uuid, uuid, text, int), wellthy.ai_finish(uuid, text, int, int, numeric, text), wellthy.mail_batch(timestamptz), wellthy.mail_failed(text) to service_role;
