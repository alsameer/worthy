-- Worthy loans email job: schedule. Run once in Supabase SQL Editor AFTER loans.sql and iam-cron.sql (it reuses the IAM job password).
-- Safe to re-run. Deploy the loans-tick function first (SETUP-LOANS.md). Replace the project URL below if it is not the live project.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('loans-tick', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://pytergcsbcnfrciiudfz.supabase.co/functions/v1/loans-tick',
    headers := jsonb_build_object('x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'iam_cron_secret')));
$$);
