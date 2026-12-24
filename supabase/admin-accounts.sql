-- Worthy admin: account activity and inactive-account review. Run once in Supabase SQL Editor AFTER supabase/admin.sql. Safe to re-run.
-- Cloud accounts are service data (we already hold the sign-in record), so this needs no opt-in. It stores one date per
-- account per day on which the app was opened, never anything about what was done.

create table if not exists public.worthy_account_seen (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  first_seen date not null,
  last_seen  date not null
);
create table if not exists public.worthy_account_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);
create index if not exists worthy_account_days_day on public.worthy_account_days (day);
alter table public.worthy_account_seen enable row level security;
alter table public.worthy_account_days enable row level security;
revoke all on public.worthy_account_seen, public.worthy_account_days from public, anon, authenticated;

-- Called by the app at most once a day while a cloud account is open. Keeps "last seen" accurate even when a session
-- stays signed in for months (Supabase's own last sign-in time only moves when a person signs in again).
create or replace function public.worthy_seen() returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'utc')::date; uid uuid := auth.uid();
begin
  if uid is null then return; end if;
  insert into public.worthy_account_seen (user_id, first_seen, last_seen) values (uid, d, d)
    on conflict (user_id) do update set last_seen = greatest(public.worthy_account_seen.last_seen, d);
  insert into public.worthy_account_days (user_id, day) values (uid, d) on conflict do nothing;
  if random() < 0.01 then delete from public.worthy_account_days where day < d - 120; end if;
end $$;

-- Accounts list for the administrator: who has been away how long. Newest activity is the later of the app's last-seen
-- date and the last sign-in. filter: all | 1y | 2y
create or replace function public.admin_accounts(f text default 'all', lim int default 50, off_ int default 0) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare iam_ids uuid[] := '{}'; cut int; res jsonb;
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.worthy_admin_log (who, action) values (auth.jwt() ->> 'email', 'accounts ' || left(coalesce(f, 'all'), 6));
  if to_regclass('public.worthy_iam') is not null then
    execute 'select coalesce(array_agg(user_id), ''{}''::uuid[]) from public.worthy_iam where enabled' into iam_ids;
  end if;
  cut := case f when '1y' then 365 when '2y' then 730 else 0 end;
  with a as (
    select u.id, u.email, u.created_at, coalesce(greatest(s.last_seen::timestamptz, u.last_sign_in_at), u.created_at) la,
           coalesce(v.n, 0) n, coalesce(v.bytes, 0) bytes, (u.id = any(iam_ids)) iam
    from auth.users u
    left join public.worthy_account_seen s on s.user_id = u.id
    left join (select user_id, count(*) filter (where not deleted and id <> '_meta') n, coalesce(sum(pg_column_size(blob)), 0) bytes from public.worthy_versions group by user_id) v on v.user_id = u.id
  ), b as (select *, floor(extract(epoch from (now() - la)) / 86400)::int idle from a)
  select jsonb_build_object(
    'counts', jsonb_build_object('all', (select count(*) from b), 'y1', (select count(*) from b where idle >= 365), 'y2', (select count(*) from b where idle >= 730), 'bytes_y2', (select coalesce(sum(bytes), 0) from b where idle >= 730)),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.idle desc) from (select id, email, created_at, la as last_active, idle, n as versions, bytes, iam from b where idle >= cut order by idle desc limit least(greatest(coalesce(lim, 50), 1), 200) offset greatest(coalesce(off_, 0), 0)) r), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- Delete one account that has been inactive for 2 years or more, with all its encrypted data. The administrator must type
-- the account's email. Refused for yourself, for accounts with an active Inactive Account Manager, and for anyone more recent.
create or replace function public.admin_delete_account(uid uuid, confirm_email text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare em text; la timestamptz; bytes bigint; iam boolean := false;
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if uid = auth.uid() then raise exception 'You cannot delete your own account here' using errcode = '22023'; end if;
  select u.email, coalesce(greatest(s.last_seen::timestamptz, u.last_sign_in_at), u.created_at) into em, la
    from auth.users u left join public.worthy_account_seen s on s.user_id = u.id where u.id = uid;
  if em is null then raise exception 'No such account' using errcode = '22023'; end if;
  if lower(coalesce(confirm_email, '')) <> lower(em) then raise exception 'The email does not match' using errcode = '22023'; end if;
  if la > now() - interval '730 days' then raise exception 'This account was active within the last 2 years' using errcode = '22023'; end if;
  if to_regclass('public.worthy_iam') is not null then execute 'select coalesce(bool_or(enabled), false) from public.worthy_iam where user_id = $1' into iam using uid; end if;
  if iam then raise exception 'This account has Inactive Account Manager switched on' using errcode = '22023'; end if;
  select coalesce(sum(pg_column_size(blob)), 0) into bytes from public.worthy_versions where user_id = uid;
  delete from auth.users where id = uid;     -- cascades to the profile, encrypted versions and activity rows
  insert into public.worthy_admin_log (who, action) values (auth.jwt() ->> 'email', 'deleted account ' || em || ' (' || bytes || ' bytes)');
  return jsonb_build_object('deleted', true, 'bytes', bytes);
end $$;

-- Cloud usage and frequency for infrastructure planning. Totals only.
create or replace function public.admin_cloud_activity(days int default 30) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare n int := least(greatest(coalesce(days, 30), 7), 90); d date := (now() at time zone 'utc')::date; res jsonb;
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  with m as (select user_id, count(*) c from public.worthy_account_days where day > d - 30 group by user_id)
  select jsonb_build_object(
    'series', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'n', c) order by day) from (select day, count(*) c from public.worthy_account_days where day > d - n group by day) s), '[]'::jsonb),
    'dau', (select count(*) from public.worthy_account_days where day = d),
    'wau', (select count(distinct user_id) from public.worthy_account_days where day > d - 7),
    'mau', (select count(*) from m),
    'peak_dau', (select coalesce(max(c), 0) from (select count(*) c from public.worthy_account_days where day > d - n group by day) p),
    'freq', jsonb_build_object('1', (select count(*) from m where c = 1), '2-4', (select count(*) from m where c between 2 and 4), '5-10', (select count(*) from m where c between 5 and 10), '11+', (select count(*) from m where c > 10)),
    'accounts', (select count(*) from auth.users),
    'tracked', (select count(*) from public.worthy_account_seen),
    'storage', jsonb_build_object('bytes', (select coalesce(sum(pg_column_size(blob)), 0) from public.worthy_versions), 'rows', (select count(*) from public.worthy_versions where not deleted)),
    'signups', coalesce((select jsonb_agg(jsonb_build_object('week', wk, 'n', c) order by wk) from (select date_trunc('week', created_at)::date wk, count(*) c from auth.users where created_at > now() - interval '8 weeks' group by 1) q), '[]'::jsonb)
  ) into res;
  return res;
end $$;

revoke all on function public.worthy_seen(), public.admin_accounts(text, int, int), public.admin_delete_account(uuid, text), public.admin_cloud_activity(int) from public, anon, authenticated;
grant execute on function public.worthy_seen(), public.admin_accounts(text, int, int), public.admin_delete_account(uuid, text), public.admin_cloud_activity(int) to authenticated;
