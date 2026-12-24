// Support tickets: validation shared by the app form (support-ui.js) and the tests. The server re-checks everything (supabase/support.sql).
export const KINDS = { question: 'Question', suggestion: 'Suggestion', problem: 'Something is not working' };
export const LIMITS = { subject: [3, 120], body: [5, 4000], link: 500 };
export const STATUS = { open: 'Waiting for a reply', answered: 'Answered', closed: 'Closed' };

export function validate(t) {
  if (!KINDS[t.kind]) return 'Choose what this is about.';
  const s = (t.subject || '').trim(), b = (t.body || '').trim(), l = (t.link || '').trim();
  if (s.length < LIMITS.subject[0]) return 'Add a short subject.';
  if (s.length > LIMITS.subject[1]) return 'Keep the subject under 120 characters.';
  if (b.length < LIMITS.body[0]) return 'Write your message.';
  if (b.length > LIMITS.body[1]) return 'Your message is too long. Keep it under 4,000 characters.';
  if (l && (!/^https:\/\/\S+$/i.test(l) || l.length > LIMITS.link)) return 'The link must start with https:// and have no spaces.';
  return '';
}
