// The one place that names addresses, the database and the app (SEP-06). Everything here is public and safe to ship.
// NEVER put the service_role key, the AI key or an email key here.
export const APP_NAME = 'Wellthy';
export const APP_VERSION = '1.0';
export const TAGLINE = 'Know Your Health. Live Wellthy.';
export const SITE_URL = 'https://wellthy.worthy.co.in';
export const ABOUT = 'A private place for your family\'s health records: lab results, medicines, dental care and what is due next.';
export const SISTER = { name: 'Worthy', url: 'https://worthy.co.in', about: 'the private net worth tracker from the same makers' };
// Same Supabase project as Worthy, so the login is shared. If the project changes, also change DATA_REGION here, connect-src in
// vercel.json and the place named in privacy.html.
export const SUPABASE_URL = 'https://pytergcsbcnfrciiudfz.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_Ru25rJQLZQuyYyVVV0UQWQ_ltjFlcUg';
export const DATA_REGION = 'Mumbai, India';
export const SCHEMA = 'wellthy';
export const NOTICE_VERSION = '2026-12-28';   // bump when privacy.html changes in a way that needs fresh consent
