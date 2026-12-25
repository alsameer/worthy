-- Worthy IAM daily job: schedule + its password. Run once in Supabase SQL Editor (needs iam.sql first). Safe to re-run.
-- The job's password is generated here, kept in the database vault and never shown or copied by hand.
-- The iam-tick function asks iam_cron_ok() whether the caller knows it, so no IAM_CRON_SECRET function secret is needed.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'iam_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'iam_cron_secret', 'Password for the daily iam-tick job');
  end if;
end $$;

create or replace function public.iam_cron_ok(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(s, '') <> '' and exists (select 1 from vault.decrypted_secrets where name = 'iam_cron_secret' and decrypted_secret = s)
$$;
revoke all on function public.iam_cron_ok(text) from public, anon, authenticated;
grant execute on function public.iam_cron_ok(text) to service_role;

select cron.schedule('iam-tick', '30 3 * * *', $$
  select net.http_post(
    url := 'https://pytergcsbcnfrciiudfz.supabase.co/functions/v1/iam-tick',
    headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'iam_cron_secret')));
$$);
