# Inactive Account Manager setup

Needs Google sync (see SETUP-SYNC.md) already working. The feature stays hidden until the admin flag **iam** is switched on in /admin.

## 1. Database
Supabase → SQL Editor → paste all of [`supabase/iam.sql`](supabase/iam.sql) → Run. Safe to re-run.
It adds `worthy_iam`, `worthy_iam_contacts`, `worthy_iam_secrets` (release keys; no one but the database functions can read it) and the functions the app calls.
`iam_flag_on()` reads the admin `worthy_flags` table (`key`, `enabled`). If the admin dashboard names those columns differently, change that one function. If the flag cannot be read it counts as **off**.

## 2. Email (Resend)
Create a Resend account, verify your sending domain (worthy.co.in), make an API key. Then in Supabase → Edge Functions → Secrets (or `supabase secrets set`):
- `RESEND_API_KEY` the Resend key
- `IAM_FROM` e.g. `Worthy <notices@worthy.co.in>`
- `APP_URL` e.g. `https://worthy.co.in`
- `IAM_CRON_SECRET` any long random string

## 3. Deploy the daily job
`supabase functions deploy iam-tick --no-verify-jwt` (it checks `IAM_CRON_SECRET` itself). Then schedule it once a day (SQL Editor; enable the `pg_cron` and `pg_net` extensions first):
```sql
select cron.schedule('iam-tick', '30 3 * * *', $$
  select net.http_post(
    url := 'https://sauqyibaqphcmkemuzhf.supabase.co/functions/v1/iam-tick',
    headers := jsonb_build_object('x-cron-secret', '<IAM_CRON_SECRET>'));
$$);
```

## How it behaves
| Step | When (defaults, user can change each from 2 weeks to 24 months) | What happens |
|---|---|---|
| Reminder | 6 months after the last unlock | Email to the user |
| First notice | +1 month | Email to each contact, user in cc: data will be accessible soon |
| Access | +1 month after the notice actually went out | Contacts can open the data; they are emailed a link to `app.html#inherit` |

Unlocking the app at any time cancels everything and shuts contact access. Switching the feature off in Settings, or the admin flag off, stops all emails and access.

## Why Worthy still cannot read anyone's data
The data key is sealed in the browser with the contact's **access code** plus a **release key**. The server keeps only the release key and hands it to a verified contact (same Google email, notice already sent, waiting period over, user still inactive). The access code is shown once to the user, who passes it to the contact in person; Worthy never stores it. A contact who loses the code must be removed and re-added by the user (which only works while the user can still sign in).
