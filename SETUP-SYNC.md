# Google sign-in + sync setup (Supabase)

Device-only mode needs none of this. Do it once; about 15 minutes.

## 1. Create the Supabase project
1. supabase.com → sign in → **New project**. Pick a name (Worthy), a strong database password (save it), the region nearest you (Mumbai if offered) → **Create**.
2. **SQL Editor → New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql), **Run**. You should see "Success". This creates the two tables with row level security.
3. **Project Settings → API**: copy the **Project URL** and the **anon / publishable** key. These two are the only values the app needs. Do **not** use or share the `service_role` key.

## 2. Google Cloud OAuth client
1. console.cloud.google.com → create a project (or reuse one).
2. **APIs & Services → OAuth consent screen** (Google Auth platform → Branding): app name Worthy, your email as support and developer contact. Audience: **External**. Scopes: only the defaults (email, profile, openid). Click **Publish app** so you are not limited to test users.
3. **Credentials → Create credentials → OAuth client ID** → type **Web application**.
   - **Authorized JavaScript origins:** your site, `https://worthy-lyart.vercel.app` (and `https://worthy.vercel.app` if used) (and `http://localhost:8000` for testing).
   - **Authorized redirect URIs:** `https://<your-project-ref>.supabase.co/auth/v1/callback` (Supabase shows this exact value on its Google provider page, step 3 below).
4. **Create**, then copy the **Client ID** and **Client secret**.

## 3. Turn on Google in Supabase
**Authentication → Sign In / Providers → Google**: enable, paste the Client ID and Client secret (these stay inside Supabase, never in the repo), **Save**.

## 4. Allow your site to receive the login
**Authentication → URL Configuration**:
- **Site URL:** `https://worthy-lyart.vercel.app`.
- **Redirect URLs:** add the same address with `/**`, `https://worthy-lyart.vercel.app/**` (and `https://worthy.vercel.app/**` if you use that name), plus `http://localhost:8000/**` for local testing. For GitHub Pages add `https://alsameer.github.io/worthy/**`.

## 5. Put the two public values in the app
Edit `config.js`: set `SUPABASE_URL` and `SUPABASE_ANON_KEY`, commit, deploy. Open the site, tap **Continue with Google**, choose a sync passphrase, and save the recovery key.

## How the encryption works (and the tradeoff)
- Google sign-in proves who you are; it does **not** unlock your data. A random 256-bit data key encrypts every version in your browser (AES-256-GCM) before upload. That key is stored on the server only wrapped by your **sync passphrase** (PBKDF2, 600k rounds) and by a **recovery key**.
- Benefit: Supabase, Google, or anyone who gets the database sees only ciphertext.
- Tradeoff: if you lose **both** the passphrase and the recovery key, nobody can recover your data, not even us. A new device needs Google login **plus** the passphrase.
- Sync is last-write-wins per version (and per the settings block). If a save replaces a copy changed on another device, the app says so in a message. Deleted versions sync as deletions. Cloud mode needs a connection to save; offline edits are not queued in this first version.
