-- Worthy admin dashboard, feature flags and optional anonymous usage stats.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.
-- Nothing here can read encrypted vault data. Stats tables hold only coarse, pre-approved labels (see worthy_collect).

-- 1. Mark the one administrator. app_metadata can only be changed with the service role, never by the user.
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"worthy_role":"superadmin"}'::jsonb
 where lower(email) = 'alsameer@gmail.com';
-- The role reaches the login token on the next sign-in, so sign out and in again once after running this.

-- 2. Tables (row level security on, no direct access for anyone; everything goes through the functions below)
create table if not exists public.worthy_flags (
  key         text primary key check (key ~ '^[a-z_]{2,24}$'),
  label       text not null,
  description text not null default '',
  enabled     boolean not null default true,
  updated_at  timestamptz not null default now()
);
insert into public.worthy_flags (key, label, description, enabled) values
  ('zakat',       'Zakat module',             'Zakat calculator, plans, payments, the Zakat menu item and the Home prompt.', true),
  ('iam',         'Inactive Account Manager', 'Reminders and trusted-contact access after long inactivity. In development.', false),
  ('insurance',   'Insurance register',       'Insurance policies, nominees and the Insurance menu item.', true),
  ('logins',      'Important logins',         'Encrypted list of account logins under More.', true),
  ('excel',       'Excel import and export',  'Template download, import and export of versions.', true),
  ('usage_stats', 'Usage statistics',         'Shows the optional anonymous stats prompt and accepts stats. Off stops all collection.', true)
on conflict (key) do nothing;

create table if not exists public.worthy_stats_daily (
  install_id uuid not null,
  day date not null,
  country text not null default 'ZZ',
  platform text not null,
  mode text not null,
  app_version text not null,
  lang text not null default 'xx',
  launches smallint not null default 1,
  offline_launches smallint not null default 0,
  sec jsonb not null default '{}',          -- seconds per section, rounded down to 10
  vbucket text not null default '0',         -- how many versions the install holds, as a range
  saves_new smallint not null default 0,
  saves_over smallint not null default 0,
  feat jsonb not null default '{}',          -- yes/no feature flags
  errs smallint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (install_id, day)
);
create index if not exists worthy_stats_day_idx on public.worthy_stats_daily (day);

create table if not exists public.worthy_stats_rollup (
  day date primary key, active int not null, cloud int not null, zakat int not null, sec jsonb not null default '{}'
);
create table if not exists public.worthy_admin_log (
  id bigserial primary key, at timestamptz not null default now(), who text, action text not null
);

alter table public.worthy_flags enable row level security;
alter table public.worthy_stats_daily enable row level security;
alter table public.worthy_stats_rollup enable row level security;
alter table public.worthy_admin_log enable row level security;
revoke all on public.worthy_flags, public.worthy_stats_daily, public.worthy_stats_rollup, public.worthy_admin_log from public, anon, authenticated;
revoke all on sequence public.worthy_admin_log_id_seq from public, anon, authenticated;

-- 3. Who is the administrator? Both the protected role and the verified email must match.
create or replace function public.worthy_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'worthy_role', '') = 'superadmin'
     and lower(coalesce(auth.jwt() ->> 'email', '')) = 'alsameer@gmail.com'
$$;

-- 4. Feature flags: anyone can read the on/off map; only the administrator can change it.
create or replace function public.worthy_get_flags() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, enabled), '{}'::jsonb) from public.worthy_flags
$$;

create or replace function public.admin_flags() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'description', description, 'enabled', enabled, 'updated_at', updated_at) order by label), '[]'::jsonb) from public.worthy_flags);
end $$;

create or replace function public.admin_set_flag(k text, on_ boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.worthy_flags set enabled = on_, updated_at = now() where key = k;
  if not found then raise exception 'unknown flag' using errcode = '22023'; end if;
  insert into public.worthy_admin_log (who, action) values (auth.jwt() ->> 'email', 'flag ' || k || ' = ' || on_);
  return public.admin_flags();
end $$;

-- 5. Anonymous stats intake. Accepts only the fields and values listed here; everything else is dropped.
-- Country comes from the CDN header on the request. The IP address is never read or stored.
create or replace function public.worthy_collect(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  iid uuid; d date := (now() at time zone 'utc')::date; ctry text; sc jsonb := '{}'; ft jsonb := '{}';
  k text; n int; plat text; md text; ver text; lng text; vb text; prev timestamptz; hdr jsonb;
begin
  if not coalesce((select enabled from public.worthy_flags where key = 'usage_stats'), false) then return; end if;
  if jsonb_typeof(p) is distinct from 'object' then return; end if;
  begin iid := (p ->> 'id')::uuid; exception when others then return; end;
  plat := p ->> 'p';  if plat is null or plat not in ('web', 'pwa', 'android', 'ios') then return; end if;
  md := p ->> 'm';    if md is null or md not in ('device', 'cloud') then return; end if;
  ver := coalesce(p ->> 'v', ''); if ver !~ '^[0-9A-Za-z._-]{1,12}$' then return; end if;
  lng := lower(left(coalesce(p ->> 'l', 'xx'), 5)); if lng !~ '^[a-z]{2}(-[a-z]{2})?$' then lng := 'xx'; end if;
  vb := p ->> 'vb'; if vb is null or vb not in ('0', '1', '2-5', '6-10', '11+') then vb := '0'; end if;
  begin hdr := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then hdr := null; end;
  ctry := upper(coalesce(hdr ->> 'cf-ipcountry', 'ZZ')); if ctry !~ '^[A-Z]{2}$' then ctry := 'ZZ'; end if;

  foreach k in array array['home','versions','editor','rates','zakat','insurance','settings','logins','other'] loop
    begin n := least(greatest((p -> 'sec' ->> k)::int, 0), 86400); exception when others then n := 0; end;
    if n > 0 then sc := sc || jsonb_build_object(k, (n / 10) * 10); end if;
  end loop;
  foreach k in array array['zakat','excel_export','excel_import','compare','rates','insurance','logins'] loop
    if (p -> 'f' ->> k) = 'true' then ft := ft || jsonb_build_object(k, true); end if;
  end loop;

  select updated_at into prev from public.worthy_stats_daily where install_id = iid and day = d;
  if prev is not null and prev > now() - interval '20 seconds' then return; end if;            -- per-install rate limit
  if prev is null and (select count(*) from public.worthy_stats_daily where day = d) > 200000 then return; end if;  -- flood cap

  insert into public.worthy_stats_daily as t (install_id, day, country, platform, mode, app_version, lang, launches, offline_launches, sec, vbucket, saves_new, saves_over, feat, errs, updated_at)
  values (iid, d, ctry, plat, md, ver, lng,
    greatest(1, least(coalesce((p ->> 'n')::int, 1), 500)), greatest(0, least(coalesce((p ->> 'off')::int, 0), 500)),
    sc, vb, greatest(0, least(coalesce((p ->> 'sn')::int, 0), 100)), greatest(0, least(coalesce((p ->> 'so')::int, 0), 100)),
    ft, greatest(0, least(coalesce((p ->> 'er')::int, 0), 100)), now())
  on conflict (install_id, day) do update set
    country = excluded.country, platform = excluded.platform, mode = excluded.mode, app_version = excluded.app_version, lang = excluded.lang,
    launches = excluded.launches, offline_launches = excluded.offline_launches, sec = excluded.sec, vbucket = excluded.vbucket,
    saves_new = excluded.saves_new, saves_over = excluded.saves_over, feat = excluded.feat, errs = excluded.errs, updated_at = now();

  if random() < 0.02 then perform public.worthy_stats_maintain(); end if;
exception when others then return;   -- bad input never produces an error that reveals anything
end $$;

-- Opt-out: the app calls this with its install id, which deletes everything stored for it.
create or replace function public.worthy_stats_forget(iid uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.worthy_stats_daily where install_id = iid
$$;

-- Retention: raw rows 90 days (older days become totals with no install id), totals 25 months, admin log 12 months.
create or replace function public.worthy_stats_maintain() returns void
language plpgsql security definer set search_path = public as $$
begin
  with old as (select * from public.worthy_stats_daily where day < current_date - 85),
  c as (select day, count(*) a, count(*) filter (where mode = 'cloud') cl, count(*) filter (where feat ? 'zakat') z from old group by day),
  s as (select day, jsonb_object_agg(k, t) sec from (select o.day, e.key k, sum(e.value::int) t from old o, jsonb_each_text(o.sec) e group by o.day, e.key) q group by day)
  insert into public.worthy_stats_rollup (day, active, cloud, zakat, sec)
  select c.day, c.a, c.cl, c.z, coalesce(s.sec, '{}') from c left join s using (day)
  on conflict (day) do nothing;
  delete from public.worthy_stats_daily where day < current_date - 90;
  delete from public.worthy_stats_rollup where day < current_date - 760;
  delete from public.worthy_admin_log where at < now() - interval '12 months';
end $$;

-- Groups smaller than 5 are merged into "Under 5" so nobody can be singled out.
create or replace function public.worthy_mask(j jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
    select key k, value::int v from jsonb_each_text(j) where value::int >= 5
    union all
    select 'Under 5', sum(value::int) from jsonb_each_text(j) where value::int < 5 having sum(value::int) > 0
  ) q
$$;

-- 6. Dashboard numbers: totals only, no rows, no emails, no install ids.
create or replace function public.admin_dashboard(days int default 30) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  n int := least(greatest(coalesce(days, 30), 7), 365);
  d0 date := current_date - (least(greatest(coalesce(days, 30), 7), 365) - 1);
  res jsonb;
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.worthy_admin_log (who, action) values (auth.jwt() ->> 'email', 'dashboard ' || n || 'd');

  with raw as (select * from public.worthy_stats_daily where day >= d0),
  latest as (select distinct on (install_id) * from raw order by install_id, day desc),
  firsts as (select install_id, min(day) fd from public.worthy_stats_daily group by install_id),
  vcount as (select user_id, count(*) filter (where not deleted and id <> '_meta') c from public.worthy_versions group by user_id),
  series as (
    select day, count(*)::int a from raw group by day
    union all select day, active from public.worthy_stats_rollup where day >= d0 and day < (select coalesce(min(day), current_date + 1) from public.worthy_stats_daily)
  ),
  secmed as (
    select e.key k, percentile_cont(0.5) within group (order by e.value::int) med, count(*) c
    from raw, jsonb_each_text(raw.sec) e group by e.key
  ),
  coh as (
    select f.wk, count(distinct f.install_id) size,
      count(distinct a.install_id) filter (where a.w = 0) w0, count(distinct a.install_id) filter (where a.w = 1) w1,
      count(distinct a.install_id) filter (where a.w = 2) w2, count(distinct a.install_id) filter (where a.w = 3) w3,
      count(distinct a.install_id) filter (where a.w = 4) w4
    from (select install_id, date_trunc('week', fd)::date wk from firsts where fd >= current_date - 42) f
    join (select s.install_id, s.day, (s.day - date_trunc('week', fs.fd)::date) / 7 w from public.worthy_stats_daily s join firsts fs using (install_id)) a using (install_id)
    group by f.wk
  )
  select jsonb_build_object(
    'generated', now(), 'days', n,
    'accounts', (select jsonb_build_object('total', count(*), 'new', count(*) filter (where created_at >= d0), 'active7', count(*) filter (where last_sign_in_at > now() - interval '7 days'), 'active30', count(*) filter (where last_sign_in_at > now() - interval '30 days')) from auth.users),
    'synced', (select jsonb_build_object('accounts', count(*), 'avg_versions', coalesce(round(avg(c), 1), 0)) from vcount where c > 0),
    'installs', jsonb_build_object(
      'total', (select count(*) from firsts), 'in_range', (select count(*) from latest),
      'new', (select count(*) from firsts where fd >= d0),
      'dau', (select count(*) from public.worthy_stats_daily where day = current_date),
      'wau', (select count(distinct install_id) from public.worthy_stats_daily where day >= current_date - 6),
      'mau', (select count(distinct install_id) from public.worthy_stats_daily where day >= current_date - 29)),
    'series', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'n', a) order by day), '[]') from (select day, sum(a)::int a from series group by day) s),
    'mode', public.worthy_mask(coalesce((select jsonb_object_agg(mode, c) from (select mode, count(*) c from latest group by mode) q), '{}')),
    'country', public.worthy_mask(coalesce((select jsonb_object_agg(country, c) from (select country, count(*) c from latest group by country) q), '{}')),
    'platform', public.worthy_mask(coalesce((select jsonb_object_agg(platform, c) from (select platform, count(*) c from latest group by platform) q), '{}')),
    'version', public.worthy_mask(coalesce((select jsonb_object_agg(app_version, c) from (select app_version, count(*) c from latest group by app_version) q), '{}')),
    'offline_pct', (select case when sum(launches) > 0 then round(100.0 * sum(offline_launches) / sum(launches)) else 0 end from raw),
    'sections', coalesce((select jsonb_object_agg(k, round(med)) from secmed where c >= 5), '{}'),
    'vbucket', public.worthy_mask(coalesce((select jsonb_object_agg(vbucket, c) from (select vbucket, count(*) c from latest group by vbucket) q), '{}')),
    'saves', (select jsonb_build_object('new', coalesce(sum(saves_new), 0), 'over', coalesce(sum(saves_over), 0)) from raw),
    'features', coalesce((select jsonb_object_agg(k, c) from (select e.key k, count(*) c from latest, jsonb_each_text(latest.feat) e where e.value = 'true' group by e.key) q), '{}'),
    'funnel', (select jsonb_build_object('opened', count(*), 'first', count(*) filter (where vbucket <> '0'), 'second', count(*) filter (where vbucket not in ('0', '1')), 'zakat', count(*) filter (where feat ? 'zakat')) from latest),
    'errors', (select coalesce(sum(errs), 0) from raw),
    'cohorts', (select coalesce(jsonb_agg(jsonb_build_object('week', wk, 'size', size, 'ret', case when size < 5 then null else jsonb_build_array(w0, w1, w2, w3, w4) end) order by wk), '[]') from coh),
    'privacy', jsonb_build_object(
      'raw_older_than_90d', (select count(*) from public.worthy_stats_daily where day < current_date - 90),
      'admin_reads_30d', (select count(*) from public.worthy_admin_log where at > now() - interval '30 days' and action like 'dashboard%'))
  ) into res;
  return res;
end $$;

-- 7. Who may call what. Ordinary signed-in users and visitors can only read flags and send stats.
revoke all on function public.worthy_is_admin(), public.worthy_get_flags(), public.admin_flags(), public.admin_set_flag(text, boolean),
  public.worthy_collect(jsonb), public.worthy_stats_forget(uuid), public.worthy_stats_maintain(), public.worthy_mask(jsonb), public.admin_dashboard(int)
  from public, anon, authenticated;
grant execute on function public.worthy_get_flags(), public.worthy_collect(jsonb), public.worthy_stats_forget(uuid) to anon, authenticated;
grant execute on function public.worthy_is_admin(), public.admin_flags(), public.admin_set_flag(text, boolean), public.admin_dashboard(int) to authenticated;
