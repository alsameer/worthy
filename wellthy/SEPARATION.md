# Moving Wellthy out of Worthy

Wellthy shares one thing with Worthy: the login (`auth.users`). Everything else is in this folder and in the `wellthy` schema. `tests/separate.test.js` checks the folder, and the "split rehearsal" test in `tests/store.test.js` moves a schema to an empty database and unlocks it there with the same passphrase.

1. Make a new Supabase project. Turn on Google sign-in.
2. Copy the people who have a Wellthy account from `auth.users` (and their `auth.identities`) with the **same ids**. If ids must change, change only `wellthy.accounts.user_id`. No other table knows the login.
3. `pg_dump -n wellthy` from the old project, restore into the new one, then follow `SETUP.md` from step 3.
4. Move this folder to its own repository. `git subtree split --prefix wellthy` keeps the history.
5. Change `config.js`, `connect-src` in `vercel.json` and the function settings. If the address changes too, people sign in again. Their passphrase still works, because the encryption never uses the address or the project.
6. Check a few accounts, then stop the old hourly job, and drop the old schema after 30 days.

A person can also move alone at any time: More, Print and export, Everything. That file can be imported into any Wellthy.
