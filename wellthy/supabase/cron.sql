-- Hourly email job: schedule and its password. Run once, after schema.sql and after deploying the wellthy-tick function.
-- Replace PROJECT_REF with the Supabase project's reference. Safe to run again. The password never leaves the database vault.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'wellthy_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'wellthy_cron_secret', 'Password for the hourly wellthy-tick job');
  end if;
end $$;

create or replace function wellthy.cron_ok(s text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(s, '') <> '' and exists (select 1 from vault.decrypted_secrets where name = 'wellthy_cron_secret' and decrypted_secret = s) $$;
revoke all on function wellthy.cron_ok(text) from public, anon, authenticated;
grant execute on function wellthy.cron_ok(text) to service_role;

select cron.schedule('wellthy-tick', '15 * * * *', $$
  select net.http_post(
    url := 'https://PROJECT_REF.supabase.co/functions/v1/wellthy-tick',
    headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'wellthy_cron_secret')));
$$);
