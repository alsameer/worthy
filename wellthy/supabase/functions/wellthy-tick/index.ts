// Wellthy emails: runs every hour and sends what wellthy.mail_batch() hands over. Deploy with verify_jwt off; it is protected
// by a password kept in the database vault (see supabase/cron.sql).
// The wording is fixed here and never mentions health, a person or what a reminder is for: the server does not know.
// Secrets: WELLTHY_RESEND_API_KEY (falls back to RESEND_API_KEY). Optional: WELLTHY_FROM, WELLTHY_URL.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false }, db: { schema: 'wellthy' } });
const APP = (env('WELLTHY_URL') || 'https://wellthy.worthy.co.in').replace(/\/$/, ''), FROM = env('WELLTHY_FROM') || 'Wellthy <wellthy@worthy.co.in>', KEY = env('WELLTHY_RESEND_API_KEY') || env('RESEND_API_KEY');
const TEXT: Record<string, [string, string, string]> = {
  reminder: ['You have a reminder in Wellthy', 'You have a reminder in Wellthy. Open the app to see it.', 'You asked Wellthy to email you reminders. You can turn them off under More, Notifications.'],
  access: ['Something changed about sharing in Wellthy', 'There is news about a record you share, or that is shared with you. Open the app to see it.', 'You can turn these emails off under More, Notifications.'],
  security: ['Your Wellthy passphrase or recovery key was changed', 'The passphrase or recovery key of your Wellthy account was just changed. If this was you, there is nothing to do. If it was not, open Wellthy and check your account now.', 'Security emails are always sent.'],
  invite: ['You have an invitation in Wellthy', 'Someone has invited you to Wellthy. Sign in with this email address to see who it is from. If you were not expecting this, you can ignore it.', 'You received this because someone entered your email address. Nothing is shared until you accept.'],
};
const page = ([, body, foot]: [string, string, string]) => `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:auto;color:#06392A"><p style="margin:0 0 20px"><img src="${APP}/brand/logo-word.png" alt="Wellthy" width="146" height="35" style="border:0"></p><p style="font-size:16px;line-height:1.5">${body}</p><p><a href="${APP}/app.html" style="display:inline-block;background:#006845;color:#fff;text-decoration:none;font-weight:600;border-radius:10px;padding:12px 18px">Open Wellthy</a></p><p style="color:#556070;font-size:13px;margin-top:24px">${foot}</p></div>`;

Deno.serve(async (req) => {
  const ok = await sb.rpc('cron_ok', { s: req.headers.get('x-cron-secret') ?? '' });
  if (ok.error || ok.data !== true) return new Response('forbidden', { status: 403 });
  if (!KEY) return Response.json({ skipped: 'no email key' });
  const { data, error } = await sb.rpc('mail_batch'); if (error) return new Response('error', { status: 500 });
  const out = { sent: 0, failed: 0 };
  for (const m of data as { key: string; kind: string; email: string }[]) {
    const t = TEXT[m.kind]; let good = false;
    try {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'wellthy-' + m.key }, body: JSON.stringify({ from: FROM, to: [m.email], subject: t[0], html: page(t), text: `${t[1]}\n\n${APP}/app.html\n\n${t[2]}` }) });
      good = r.ok; if (!good) console.error('wellthy-tick', m.kind, r.status);
    } catch { console.error('wellthy-tick', m.kind, 'network'); }
    if (good) out.sent++; else { out.failed++; await sb.rpc('mail_failed', { p_key: m.key }); }
    await new Promise((r) => setTimeout(r, 550));          // stay under Resend's rate limit
  }
  return Response.json(out);
});
