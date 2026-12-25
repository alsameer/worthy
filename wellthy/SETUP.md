# Setting up Wellthy

Do steps 1 to 5 on each Supabase project that serves the app.

1. **Database.** SQL Editor: run `supabase/schema.sql`. Safe to run again.
2. **Administrator.** `insert into wellthy.admins values ('you@example.com');` in lower case. This email can open `/admin`.
3. **Open the schema to the API.** Run `supabase/expose.sql`. If the project already exposes other schemas, add them to the list first.
4. **Functions.** Deploy `wellthy-ai` and `wellthy-tick`, both without the JWT check (`--no-verify-jwt`). `wellthy-ai` checks the sign-in itself, and `wellthy-tick` checks its own password.
5. **Hourly emails.** Put the project reference in `supabase/cron.sql` and run it.
6. **Sign-in.** Authentication, URL Configuration, Redirect URLs: add `https://wellthy.worthy.co.in/**`. Google sign-in is the one Worthy already uses.
7. **Hosting.** Vercel project with root directory `wellthy`, no framework and no build command.

## Secrets (Edge Functions, Secrets)
| Name | Needed for |
|---|---|
| `RESEND_API_KEY` or `WELLTHY_RESEND_API_KEY` | Emails |
| `WELLTHY_ANTHROPIC_API_KEY` | AI. Use a key from an organisation with the no-retention agreement |
| `WELLTHY_FROM`, `WELLTHY_URL`, `WELLTHY_ORIGINS`, `WELLTHY_AI_MODEL` | Optional. Defaults are in the functions |

## Switches at /admin
**Open to everyone** and **AI** start off. Before the first: the database is in India, the privacy notice has had legal review, and a backup has been restored as a test. Before the second: the agreement and the key above, and a check of AI reading on real reports (the plan says 60).

## Moving to another database
Change `config.js` (URL, key, `DATA_REGION`), `connect-src` in `vercel.json`, `privacy.html` and, if consent must be asked again, `NOTICE_VERSION`. Run the steps above there. Stop the old hourly job first, so that nobody gets two emails.
