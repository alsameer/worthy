// Worthy friends and family loans: sends the loan emails (invites, notices, due-date reminders). Runs every 15 minutes.
// Deploy with --no-verify-jwt; it is protected by a password kept in the database vault (see supabase/loans-cron.sql).
// Secrets: RESEND_API_KEY, IAM_FROM (same sender as the IAM emails), APP_URL. No email ever contains an amount.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const DAY = 864e5;
const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const APP = (Deno.env.get('APP_URL') || 'https://worthy.co.in').replace(/\/$/, '');
const FROM = Deno.env.get('IAM_FROM') || 'Worthy <notices@worthy.co.in>';

async function send(to: string, subject: string, html: string) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, html }),
  });
  if (!r.ok) throw new Error('email failed ' + r.status);
}
const wrap = (body: string, foot: string) => `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:auto;color:#0b2b20"><p style="margin:0 0 16px"><img src="${APP}/brand/logo-full.png" alt="Worthy" height="40" style="height:40px;width:auto;border:0"></p>${body}<p style="color:#667;font-size:12px;margin-top:24px">${foot}</p></div>`;
const open = `<p><a href="${APP}/app.html#set-loans" style="background:#006845;color:#fff;padding:10px 18px;border-radius:20px;text-decoration:none">Open Worthy</a></p>`;
const stopLink = (t: string) => `<a href="${APP}/app.html#loan-stop=${t}">Stop these emails</a>`;

Deno.serve(async (req) => {
  const auth = await sb.rpc('iam_cron_ok', { s: req.headers.get('x-cron-secret') ?? '' });
  if (auth.error || auth.data !== true) return new Response('forbidden', { status: 403 });
  const flag = await sb.from('worthy_flags').select('enabled').eq('key', 'loans').maybeSingle();
  if (!flag.data?.enabled) return Response.json({ skipped: 'flag off or unreadable' });

  const out = { sent: 0, invites: 0, due: 0, failed: 0 };
  const joined = async (e: string) => (await sb.rpc('loan_joined', { p_email: e })).data === true;
  const blocked = async (to: string, from: string) => !!(await sb.from('worthy_loan_blocks').select('blocker_email').eq('blocker_email', to).eq('blocked_email', from).maybeSingle()).data;
  const token = async (from: string, to: string) => (await sb.from('worthy_loan_invites').select('token').eq('sender_email', from).eq('to_email', to).maybeSingle()).data?.token as string | undefined;

  // 1. Queued notices
  const { data: queue } = await sb.from('worthy_loan_outbox').select('*').is('sent_at', null).order('id').limit(100);
  const seen = new Set<string>();
  for (const m of queue ?? []) {
    try {
      const key = m.kind + m.to_email + m.from_email;
      if (!seen.has(key) && !(await blocked(m.to_email, m.from_email))) {
        seen.add(key);
        const isMember = await joined(m.to_email), f = esc(m.from_email);
        if (m.kind === 'new_loan' && !isMember) {
          const t = await token(m.from_email, m.to_email);
          await send(m.to_email, `${m.from_email} recorded a loan with you on Worthy`, wrap(`<p><b>${f}</b> recorded a loan between you and them on Worthy, a private money tracker.</p><p>Sign in with Google using this email address to see it, confirm it, and plan repayments. You do not need to pay anything to view it.</p>${open}`, `If you do not know this person, you can ignore this email or ${t ? stopLink(t) : 'ignore it'}. You will get a few reminders at most.`));
        } else {
          const text = { new_loan: `<b>${f}</b> recorded a loan with you.`, payment: `<b>${f}</b> recorded a payment on a loan between you.`, dispute: `<b>${f}</b> marked something on a loan between you as wrong. Open Worthy to see what.`, writeoff: `<b>${f}</b> forgave the rest of a loan you had with them.`, remind: `<b>${f}</b> is asking about repayment of a loan between you.` }[m.kind as string];
          const subj = { new_loan: 'A loan was recorded with you', payment: 'A loan payment was recorded', dispute: 'A loan entry was disputed', writeoff: 'A loan was written off', remind: 'A reminder about a loan' }[m.kind as string];
          await send(m.to_email, subj!, wrap(`<p>${text}</p>${open}`, 'Worthy friends and family loans. Amounts are never included in emails.'));
        }
        out.sent++;
      }
      await sb.from('worthy_loan_outbox').update({ sent_at: new Date().toISOString() }).eq('id', m.id);
    } catch (e) { console.error('loans-tick outbox', m.id, String(e)); out.failed++; }
  }

  // 2. Weekly reminders to friends who have not joined: up to 4 after the first email
  const { data: inv } = await sb.from('worthy_loan_invites').select('*').lt('sent_count', 5).lt('last_sent_at', new Date(Date.now() - 7 * DAY).toISOString()).limit(100);
  for (const i of inv ?? []) {
    try {
      if (await joined(i.to_email) || await blocked(i.to_email, i.sender_email)) { await sb.from('worthy_loan_invites').update({ sent_count: 5 }).eq('sender_email', i.sender_email).eq('to_email', i.to_email); continue; }
      const { count } = await sb.from('worthy_loans').select('id', { count: 'exact', head: true }).eq('status', 'open').or(`and(lender_email.eq.${i.sender_email},borrower_email.eq.${i.to_email}),and(lender_email.eq.${i.to_email},borrower_email.eq.${i.sender_email})`);
      if (!count) { await sb.from('worthy_loan_invites').update({ sent_count: 5 }).eq('sender_email', i.sender_email).eq('to_email', i.to_email); continue; }
      await send(i.to_email, `Reminder: ${i.sender_email} is waiting for you on Worthy`, wrap(`<p><b>${esc(i.sender_email)}</b> recorded a loan with you on Worthy and you have not signed in yet.</p><p>Sign in with Google using this email address to see it.</p>${open}`, `Reminder ${i.sent_count} of 4. ${stopLink(i.token)}`));
      await sb.from('worthy_loan_invites').update({ sent_count: i.sent_count + 1, last_sent_at: new Date().toISOString() }).eq('sender_email', i.sender_email).eq('to_email', i.to_email);
      out.invites++;
    } catch (e) { console.error('loans-tick invite', String(e)); out.failed++; }
  }

  // 3. Due-date reminders: 3 days before, then weekly while overdue (4 at most)
  const due = await sb.rpc('loans_due_list');
  for (const d of due.data ?? []) {
    try {
      const late = new Date(d.next_due) < new Date(new Date().toISOString().slice(0, 10));
      await send(d.borrower_email, late ? 'A loan repayment is overdue' : 'A loan repayment is due soon', wrap(`<p>A repayment to <b>${esc(d.lender_email)}</b> ${late ? 'was due on' : 'is due on'} <b>${esc(d.next_due)}</b>. Open Worthy to see the details and record it once paid.</p>${open}`, 'Worthy friends and family loans. Amounts are never included in emails.'));
      const { data: l } = await sb.from('worthy_loans').select('due_mail_n,due_mail_for').eq('id', d.id).single();
      await sb.from('worthy_loans').update({ due_mail_at: new Date().toISOString(), due_mail_n: l?.due_mail_for === d.next_due ? (l.due_mail_n ?? 0) + 1 : 1, due_mail_for: d.next_due }).eq('id', d.id);
      out.due++;
    } catch (e) { console.error('loans-tick due', d.id, String(e)); out.failed++; }
  }
  return Response.json(out);
});
