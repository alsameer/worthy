// Worthy Inactive Account Manager: daily job that sends the three emails. Deploy with --no-verify-jwt; it is protected by a password kept in the database vault (see supabase/iam-cron.sql).
// Secrets needed: RESEND_API_KEY, IAM_FROM (e.g. "Worthy <notices@worthy.co.in>"), APP_URL (e.g. https://worthy.co.in).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. See SETUP-IAM.md.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const DAY = 864e5;
const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const APP = (Deno.env.get('APP_URL') || 'https://worthy.co.in').replace(/\/$/, '');
const FROM = Deno.env.get('IAM_FROM') || 'Worthy <notices@worthy.co.in>';

async function send(to: string[], subject: string, html: string, cc: string[] = []) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to, cc: cc.length ? cc : undefined, subject, html }),
  });
  if (!r.ok) throw new Error('email failed ' + r.status);
}
const wrap = (body: string) => `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:auto;color:#0b2b20"><p style="margin:0 0 16px"><img src="${APP}/brand/logo-full.png" alt="Worthy" height="40" style="height:40px;width:auto;border:0"></p>${body}<p style="color:#667;font-size:12px;margin-top:24px">Worthy Inactive Account Manager. You are receiving this because of a setting chosen by the account owner.</p></div>`;
const when = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

Deno.serve(async (req) => {
  const auth = await sb.rpc('iam_cron_ok', { s: req.headers.get('x-cron-secret') ?? '' });
  if (auth.error || auth.data !== true) return new Response('forbidden', { status: 403 });
  const flag = await sb.rpc('iam_flag_on');
  if (flag.error || flag.data !== true) return Response.json({ skipped: 'flag off or unreadable' });

  const { data: rows, error } = await sb.from('worthy_iam').select('*').eq('enabled', true);
  if (error) return new Response(error.message, { status: 500 });
  const now = Date.now(), out = { reminders: 0, notices: 0, opened: 0, failed: 0 };

  for (const r of rows ?? []) {
    try {
      const last = new Date(r.last_active_at).getTime();
      const remindAt = last + r.remind_days * DAY, noticeAt = remindAt + r.notice_days * DAY;
      const { data: contacts } = await sb.from('worthy_iam_contacts').select('name,email').eq('user_id', r.user_id);
      const list = contacts ?? [];
      const mark = (patch: Record<string, unknown>, col: string) => sb.from('worthy_iam').update(patch).eq('user_id', r.user_id).eq('last_active_at', r.last_active_at).is(col, null);

      // 3. Access opens: only after the first notice went out and access_days have passed since it.
      if (r.notice_sent_at && !r.access_opened_at && now >= new Date(r.notice_sent_at).getTime() + r.access_days * DAY && now >= noticeAt + r.access_days * DAY) {
        for (const c of list) await send([c.email], 'You can now open the Worthy data shared with you', wrap(
          `<p>Hello ${esc(c.name)},</p><p><b>${esc(r.owner_email)}</b> has not used Worthy for a long time, and chose to let you open their financial records at this point.</p>
           <p>Sign in with this email address at <a href="${APP}/app.html#inherit">${APP}/app.html#inherit</a> and enter the access code they gave you. Worthy cannot open the data without that code.</p>
           <p>Your access is free for one year from today, so you have time to collect what is needed. After that the account must be renewed to keep it open.</p>
           <p>If ${esc(r.owner_email)} signs in again, your access stops automatically.</p>`), [r.owner_email].filter(Boolean));
        if (list.length) { await mark({ access_opened_at: new Date().toISOString() }, 'access_opened_at'); out.opened++; }
        continue;
      }
      // 2. First notice to contacts, copying the owner.
      if (!r.notice_sent_at && now >= noticeAt) {
        const opens = new Date(now + r.access_days * DAY);
        for (const c of list) await send([c.email], 'Notice: Worthy data will be shared with you soon', wrap(
          `<p>Hello ${esc(c.name)},</p><p><b>${esc(r.owner_email)}</b> named you as a trusted contact in Worthy, and has not signed in for about ${Math.round((now - last) / DAY)} days.</p>
           <p>No data is shared yet. If they do not sign in, you will be able to open their records on about <b>${when(opens)}</b>, with the access code they gave you. You do not need to do anything now.</p>`), [r.owner_email].filter(Boolean));
        if (list.length) { await mark({ notice_sent_at: new Date().toISOString() }, 'notice_sent_at'); out.notices++; }
        continue;
      }
      // 1. Reminder to the owner.
      if (!r.reminder_sent_at && now >= remindAt && r.owner_email) {
        const notice = new Date(noticeAt);
        await send([r.owner_email], 'Are you still there? Sign in to Worthy', wrap(
          `<p>You have not used Worthy for about ${Math.round((now - last) / DAY)} days.</p>
           <p>Because you turned on the Inactive Account Manager, your trusted contacts will be notified on about <b>${when(notice)}</b> if you do not sign in. Signing in at <a href="${APP}/app.html">${APP}/app.html</a> resets everything.</p>`));
        await mark({ reminder_sent_at: new Date().toISOString() }, 'reminder_sent_at'); out.reminders++;
      }
    } catch (e) { console.error('iam-tick', r.user_id, String(e)); out.failed++; }
  }
  return Response.json(out);
});
