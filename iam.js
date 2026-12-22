// Inactive Account Manager: pure helpers (timeline, stage, duration units). No DOM, no network, so they can be tested.
export const MIN_DAYS = 14, MAX_DAYS = 730, MONTH = 30, WEEK = 7;
export const DEFAULTS = { remind_days: 180, notice_days: 30, access_days: 30 };
const DAY = 864e5;

export const toDays = (n, unit) => Math.round(Number(n) * (unit === 'weeks' ? WEEK : MONTH));
export function fromDays(d) { return d % MONTH === 0 ? { n: d / MONTH, unit: 'months' } : d % WEEK === 0 ? { n: d / WEEK, unit: 'weeks' } : { n: Math.round(d / WEEK * 10) / 10, unit: 'weeks' }; }
export function label(d) { const { n, unit } = fromDays(d); return n + ' ' + (n === 1 ? unit.slice(0, -1) : unit); }
export function validate(c) {
  for (const [k, name] of [['remind_days', 'Reminder'], ['notice_days', 'Notice to contacts'], ['access_days', 'Access']]) {
    const d = c[k]; if (!Number.isFinite(d) || d < MIN_DAYS || d > MAX_DAYS) return `${name} period must be between 2 weeks and 24 months.`;
  }
  return '';
}
// When each step happens if the owner never signs in again.
export function timeline(c) {
  const last = new Date(c.last_active_at).getTime();
  const remind = last + c.remind_days * DAY, notice = remind + c.notice_days * DAY, access = notice + c.access_days * DAY;
  return { remind: new Date(remind), notice: new Date(notice), access: new Date(access) };
}
// Where the account stands now: off | active | reminded | noticed | open
export function stage(c, now = Date.now()) {
  if (!c || !c.enabled) return 'off';
  const t = timeline(c);
  if (c.notice_sent_at && now >= new Date(c.notice_sent_at).getTime() + c.access_days * DAY && now >= t.access.getTime()) return 'open';
  if (c.notice_sent_at) return 'noticed';
  if (c.reminder_sent_at || now >= t.remind.getTime()) return 'reminded';
  return 'active';
}
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
