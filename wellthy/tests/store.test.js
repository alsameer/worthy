import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Db, available, memoryCache } from './db.js';
import { createStore, uuid } from '../store.js';
import * as C from '../crypto.js';
import { makeResult } from '../health.js';

const opt = { skip: !available && 'set WELLTHY_TEST_DB to run the server tests' }, N = 'test', PASS = 'correct horse battery';
let db; const no = (p, re = /not allowed|permission denied|no wellthy account|forbidden/) => assert.rejects(p, re);
before(async () => { if (!available) return; db = await Db.create('wellthy_test'); db.schema(); await db.sql(`update wellthy.flags set enabled = true where key = 'signups'`); });
after(() => db?.close());
async function member(email, name) { const uid = await db.user(email), cache = memoryCache(), api = db.api(uid), s = createStore(api, cache); await s.start(); const rk = await s.setup(PASS, N, true, 'Asia/Kolkata'); await s.refresh(true); const pid = name ? await s.addPerson({ name }, 'self', N) : null; return { uid, api, cache, s, rk, pid, rpc: (f, a) => db.rpc(uid, f, a) }; }
const lab = (p, o = {}) => ({ id: uuid(), p, s: 'labs', ...makeResult({ name: 'HbA1c', value: '7.2', unit: '%', date: '2026-01-01', rangeText: '4.0 - 5.6', ...o }) });

test('a wrong passphrase fails, and the recovery key opens the data (AC-18)', opt, async () => {
  const a = await member('one@x.in', 'One'); await a.s.save(lab(a.pid)); a.s.lock(); assert.equal(a.s.unlocked, false);
  await assert.rejects(a.s.unlock('wrong passphrase')); await a.s.unlock(a.rk.toLowerCase().replace(/-/g, ' '), true); assert.equal(a.s.of(a.pid, 'result')[0].value, '7.2');
  await a.s.changePassphrase('a new passphrase'); a.s.lock(); await assert.rejects(a.s.unlock(PASS)); await a.s.unlock('a new passphrase');
  const rk2 = await a.s.newRecovery(); a.s.lock(); await assert.rejects(a.s.unlock(a.rk, true)); await a.s.unlock(rk2, true);
});
test('an unrelated account gets nothing from the server (AC-12)', opt, async () => {
  const a = await member('two@x.in', 'Two'), b = await member('three@x.in', 'Three'), r = lab(a.pid); await a.s.save(r);
  const seen = await b.rpc('pull', { p_since: 0 }); assert.ok(!JSON.stringify(seen).includes(a.pid)); assert.ok(!JSON.stringify(seen).includes(r.id));
  await no(b.rpc('save_records', { p_items: [{ id: uuid(), profile: a.pid, section: 'labs', base: 0, kv: 1, blob: { iv: 'x', ct: 'y' } }] }));
  await no(b.rpc('save_records', { p_items: [{ id: r.id, profile: b.pid, section: 'labs', base: 1, kv: 1, blob: null }] }));   // someone else's record under my own person
  for (const [f, x] of [['list_access', { p_profile: a.pid }], ['list_log', { p_profile: a.pid }], ['delete_profile', { p_id: a.pid }], ['log_event', { p_profile: a.pid, p_action: 'exported' }], ['leave_profile', { p_profile: a.pid }], ['give_consent', { p_purpose: 'ai', p_profile: a.pid, p_notice: N }], ['change_keys', { p_profile: a.pid, p_remove: [], p_kv: { labs: 2 }, p_keys: {} }], ['invite', { p_profile: a.pid, p_email: 'q@x.in', p_role: 'viewer', p_sections: ['labs'], p_ends: null, p_notice: N }], ['admin_state', {}], ['admin_set', { p_what: 'flag', p_key: 'ai', p_value: 'true' }]]) await no(b.rpc(f, x));
  for (const f of ['me', 'pull', 'save_records', 'delete_login']) await no(db.rpc(null, f, f === 'pull' ? { p_since: 0 } : f === 'save_records' ? { p_items: [] } : {}));
  await a.s.refresh(true); assert.equal(a.s.of(a.pid, 'result').length, 1);
});
test('no table and no server job can be reached by a signed-in user', opt, async () => {
  const t = (await db.sql(`select string_agg(tablename, ',') from pg_tables where schemaname = 'wellthy'`)).split(','); assert.ok(t.length >= 14);
  for (const x of t) for (const r of ['anon', 'authenticated']) await assert.rejects(db.sql(`set role ${r}; select * from wellthy.${x} limit 1`), /permission denied/, x).finally(() => db.sql('reset role'));
  assert.equal(await db.sql(`select count(*) from pg_tables where schemaname = 'wellthy' and not rowsecurity`), '0');
  const open = await db.sql(`select string_agg(p.proname, ',' order by 1) from pg_proc p where pronamespace = 'wellthy'::regnamespace and has_function_privilege('anon', oid, 'execute')`); assert.equal(open, 'get_flags');
  for (const f of ['ai_start', 'ai_finish', 'mail_batch', 'mail_failed', 'can', 'email_of', 'need_owner', 'my_account']) assert.equal(await db.sql(`select bool_or(has_function_privilege('authenticated', oid, 'execute')) from pg_proc where pronamespace = 'wellthy'::regnamespace and proname = '${f}'`), 'f', f);
});
test('the database holds no readable health content (AC-13)', opt, async () => {
  const a = await member('four@x.in', 'Meenakshi'); await a.s.save([lab(a.pid, { lab: 'Sunrise Lab' }), { id: uuid(), p: a.pid, s: 'sensitive', type: 'condition', name: 'Depression' }]); await a.s.saveSettings({ pins: ['hba1c'] });
  const u = new URL(db.url), dump = execFileSync('pg_dump', [u.href, '-n', 'wellthy', '--data-only'], { maxBuffer: 1e9 }).toString();
  for (const w of ['Meenakshi', 'HbA1c', 'hba1c', 'Sunrise', 'Depression', 'condition', PASS, a.rk]) assert.ok(!dump.includes(w), w); assert.ok(dump.includes(a.pid));
  assert.ok(!JSON.stringify([...a.cache.m.values()]).includes('Meenakshi'), 'the offline copy is encrypted too');
});
test('the server cannot pass one record off as another', opt, async () => {
  const a = await member('five@x.in', 'Five'), r1 = lab(a.pid), r2 = lab(a.pid, { value: '9.9' }); await a.s.save([r1, r2]);
  await db.sql(`update wellthy.records set blob = (select blob from wellthy.records where id = '${r2.id}'), rev = 5 where id = '${r1.id}'`); await a.s.refresh(true); assert.equal(a.s.unreadable, 1); assert.ok(!a.s.recs.has(r1.id));
});
test('two devices: nothing is lost silently', opt, async () => {
  const a = await member('six@x.in', 'Six'), r = lab(a.pid); await a.s.save(r); const d2 = createStore(a.api); await d2.start(); await d2.unlock(PASS);
  await a.s.save({ ...a.s.recs.get(r.id), value: '7.0' }); await d2.save({ ...d2.recs.get(r.id), value: '6.8' });
  assert.equal(d2.conflicts.length, 1); assert.equal(d2.conflicts[0].theirs.value, '7.0'); assert.equal(d2.conflicts[0].mine.value, '6.8'); assert.equal(d2.recs.get(r.id).value, '7.0');
  await d2.settle(d2.conflicts[0], 'both'); await a.s.refresh(); assert.deepEqual(a.s.of(a.pid, 'result').map(x => x.value).sort(), ['6.8', '7.0']);
  await a.s.remove(a.s.recs.get(r.id)); await d2.save({ ...d2.recs.get(r.id), value: '5' }); assert.equal(d2.conflicts[0].theirs, null); await d2.settle(d2.conflicts[0], 'mine'); assert.equal(d2.of(a.pid, 'result').length, 2);
  assert.equal(await db.sql(`select blob is null from wellthy.records where id = '${r.id}'`), 't', 'deleting removes the content');
});
async function share(a, b, email, sections, role = 'viewer', ends = null) {
  await a.rpc('invite', { p_profile: a.pid, p_email: email, p_role: role, p_sections: sections, p_ends: ends, p_notice: N });
  const inv = (await b.rpc('list_invites')).in[0]; await assert.rejects(a.s.grant({ ...(await a.rpc('list_invites')).out[0], to_key: b.s.me.account.public_key }), /not allowed/);
  await b.rpc('answer_invite', { p_id: inv.id, p_answer: 'accept' }); const o = (await a.rpc('list_invites')).out[0]; assert.equal(await a.s.code(o.to_key), await b.s.code(inv.from_key));
  await assert.rejects(a.s.grant(o), /not allowed/); await b.rpc('answer_invite', { p_id: inv.id, p_answer: 'confirm' }); await a.s.grant(o); await b.s.refresh();
}
test('share labs only, then remove access (AC-11)', opt, async () => {
  const a = await member('seven@x.in', 'Seven'), b = await member('eight@x.in', 'Eight'), r = lab(a.pid); await a.s.save([r, { id: uuid(), p: a.pid, s: 'sensitive', type: 'condition', name: 'Private' }, { id: uuid(), p: a.pid, s: 'core', type: 'allergy', name: 'Dust' }]);
  await share(a, b, 'Eight@x.in', ['labs']); assert.equal(b.s.person(a.pid).card.name, 'Seven'); assert.deepEqual(b.s.of(a.pid).map(x => x.type), ['result']);
  await no(b.rpc('save_records', { p_items: [{ id: r.id, profile: a.pid, section: 'labs', base: 1, kv: 1, blob: { iv: 'x', ct: 'y' } }] })); await assert.rejects(b.s.save({ id: uuid(), p: a.pid, s: 'core', type: 'allergy' }), /cannot save/);
  assert.deepEqual(Object.keys((await b.rpc('pull', { p_since: 0 })).profiles.find(p => p.id === a.pid).keys).sort(), ['basic', 'labs']);
  const id = (await a.rpc('list_access', { p_profile: a.pid })).find(x => x.role === 'viewer').id; await a.s.changeKeys(a.pid, [id]);
  await b.s.refresh(); assert.equal(b.s.person(a.pid), undefined); assert.equal(b.s.of(a.pid).length, 0); assert.ok(!JSON.stringify(await b.rpc('pull', { p_since: 0 })).includes(a.pid));
  assert.equal(a.s.person(a.pid).kv.labs, 2); await a.s.save(lab(a.pid, { value: '6.1', date: '2026-05-01' })); a.s.lock(); await a.s.unlock(PASS); assert.equal(a.s.of(a.pid, 'result').length, 2, 'the owner still opens old and new records');
  const log = (await a.rpc('list_log', { p_profile: a.pid })).map(l => l.action); for (const x of ['invited', 'granted', 'opened', 'removed']) assert.ok(log.includes(x), x);
});
test('a manager can edit, an end date ends access, and leaving changes the keys', opt, async () => {
  const a = await member('nine@x.in', 'Nine'), b = await member('ten@x.in', 'Ten'), c = await member('eleven@x.in', 'Eleven');
  await share(a, b, 'ten@x.in', ['labs', 'medicines'], 'manager'); await b.s.save(lab(a.pid, { value: '5.5' })); await a.s.refresh(); assert.equal(a.s.of(a.pid, 'result')[0].value, '5.5'); await no(b.rpc('list_access', { p_profile: a.pid }));
  await share(a, c, 'eleven@x.in', ['labs'], 'viewer', new Date(Date.now() + 864e5).toISOString()); await db.sql(`update wellthy.profile_access set ends_at = now() - interval '1 minute' where ends_at is not null`);
  await c.s.refresh(); assert.equal(c.s.person(a.pid), undefined); await a.s.refresh(); assert.equal(a.s.person(a.pid).kv.labs, 2, 'keys changed after the end date'); await b.s.save(lab(a.pid, { value: '5.6', date: '2026-02-02' })); assert.equal(b.s.of(a.pid, 'result').length, 2, 'the manager picked up the new key');
  await b.s.leave(a.pid); await a.s.refresh(); assert.equal(a.s.person(a.pid).kv.sensitive, 2); assert.equal(a.s.of(a.pid, 'result').length, 2);
});
test('pausing stops others from opening the record', opt, async () => {
  const a = await member('p1@x.in', 'P'), b = await member('p2@x.in', 'Q'); await share(a, b, 'p2@x.in', ['labs']); await a.rpc('set_paused', { p: true }); await b.s.refresh(); assert.equal(b.s.person(a.pid), undefined); await a.s.refresh(true); assert.ok(a.s.person(a.pid)); await a.rpc('set_paused', { p: false }); await b.s.refresh(); assert.ok(b.s.person(a.pid));
});
test('offline: reads work after unlocking, saves say why they cannot', opt, async () => {
  const a = await member('off@x.in', 'Off'); await a.s.save(lab(a.pid)); a.api.offline = true; const d = createStore(a.api, a.cache); await d.start(); assert.ok(d.offline); await assert.rejects(d.unlock('wrong one here')); await d.unlock(PASS); assert.equal(d.of(a.pid, 'result')[0].value, '7.2'); await assert.rejects(d.save(lab(a.pid)), /offline/); a.api.offline = false; await d.refresh(); assert.equal(d.offline, false); await d.save(lab(a.pid)); assert.equal(d.of(a.pid, 'result').length, 2);
});
test('export, then import into an empty account (AC-15)', opt, async () => {
  const a = await member('ex@x.in', 'Exporter'), k = await a.s.addPerson({ name: 'Child', dob: '2020-01-01' }, 'child', N), r = lab(a.pid);
  await a.s.save([r, { id: uuid(), p: a.pid, s: 'core', type: 'condition', name: 'Diabetes', links: [r.id] }, { id: uuid(), p: k, s: 'core', type: 'vaccination', name: 'MMR', date: '2021-01-01' }, { id: uuid(), p: a.pid, s: 'sensitive', type: 'note', text: 'x' }]);
  const file = JSON.parse(JSON.stringify(a.s.exportAll(a.s.people.map(p => p.id)))), b = await member('im@x.in'); assert.deepEqual(await b.s.importAll(file, N), { people: 2, records: 4 }); b.s.lock(); await b.s.unlock(PASS);
  const back = JSON.parse(JSON.stringify(b.s.exportAll(b.s.people.map(p => p.id)))), clean = f => f.people.map(p => ({ card: p.card, records: p.records.map(({ id, links, ...x }) => JSON.stringify(x)).sort() })).sort((x, y) => x.card.name < y.card.name ? -1 : 1); assert.deepEqual(clean(back), clean(file));
  const cond = b.s.people.flatMap(p => b.s.of(p.id, 'condition'))[0]; assert.equal(b.s.recs.get(cond.links[0]).value, '7.2', 'links point to the new records'); await assert.rejects(b.s.importAll({ app: 'x' }), /not a Wellthy/);
});
test('delete Wellthy, or the whole login (AC-16, SEP-05)', opt, async () => {
  const a = await member('del@x.in', 'Del'); await db.sql(`insert into public.sister_app values ('${a.uid}', 'wealth')`); await a.rpc('delete_wellthy');
  assert.equal(await db.sql(`select count(*) from wellthy.profiles where id = '${a.pid}'`), '0'); assert.equal(await db.sql(`select count(*) from public.sister_app where user_id = '${a.uid}'`), '1'); assert.equal((await a.rpc('me')).account, null);
  const s = createStore(a.api); await s.start(); await s.setup(PASS, N, false, 'x'); await a.rpc('delete_login'); assert.equal(await db.sql(`select count(*) from auth.users where id = '${a.uid}'`), '0'); assert.equal(await db.sql(`select count(*) from public.sister_app where user_id = '${a.uid}'`), '0');
});
test('while closed, only invited people, the early list and administrators can join', opt, async () => {
  await db.sql(`update wellthy.flags set enabled = false where key = 'signups'`);
  try {
    const x = await db.user('stranger@x.in'); assert.equal((await db.rpc(x, 'me')).may_join, false); await assert.rejects(createStoreFor(x).then(s => s.setup(PASS, N, false, 'UTC')), /not open/);
    await db.sql(`insert into wellthy.admins values ('boss@x.in') on conflict do nothing`); const boss = await db.user('boss@x.in'); await db.rpc(boss, 'admin_set', { p_what: 'early', p_key: ' Stranger@x.in ', p_value: 'true' }); assert.equal((await db.rpc(x, 'me')).may_join, true);
    assert.ok(!JSON.stringify((await db.rpc(boss, 'admin_state')).log).includes('stranger')); await db.sql(`update auth.users set email_confirmed_at = null where id = '${boss}'`); await no(db.rpc(boss, 'admin_state'));
  } finally { await db.sql(`update wellthy.flags set enabled = true where key = 'signups'`); }
});
const createStoreFor = async uid => { const s = createStore(db.api(uid)); await s.start(); return s; };
test('reminder emails: right day, once, quiet hours, no details (AC-10)', opt, async () => {
  await db.sql(`delete from wellthy.reminders; update wellthy.outbox set sent_at = now()`); const a = await member('mail@x.in', 'Mail'), day = (await db.sql(`select current_date + 5`)), at = t => `${day}T${t}:00+05:30`, batch = async n => (await db.rpc(null, 'mail_batch', { p_now: n }, 'service_role')).filter(m => m.email === 'mail@x.in');
  await a.rpc('set_reminders', { p_dates: [day] }); assert.deepEqual(await batch((await db.sql(`select current_date + 4`)) + 'T12:00:00+05:30'), []); assert.deepEqual(await batch(at('07:30')), [], 'quiet hours'); const m = await batch(at('09:00')); assert.equal(m.length, 1); assert.deepEqual(Object.keys(m[0]).sort(), ['email', 'key', 'kind']); assert.deepEqual(await batch(at('10:00')), [], 'only once');
  await db.rpc(null, 'mail_failed', { p_key: m[0].key }, 'service_role'); assert.equal((await batch(at('11:00'))).length, 1, 'a failed one goes again'); await a.rpc('set_reminders', { p_dates: [day] }); assert.deepEqual(await batch(at('12:00')), [], 'saving again does not resend');
  const c = (await a.rpc('me')).consents.find(x => x.purpose === 'reminders'); await a.rpc('set_reminders', { p_dates: [day, await db.sql(`select current_date + 6`)] }); await a.rpc('withdraw_consent', { p_id: c.id }); assert.deepEqual(await batch(at('12:00').replace(day, await db.sql(`select current_date + 6`))), [], 'no consent, no email');
  const cols = await db.sql(`select string_agg(column_name, ',') from information_schema.columns where table_schema = 'wellthy' and table_name = 'reminders'`); assert.equal(cols, 'account_id,due_on,sent_at');
});
test('AI needs the switch, consent for that person, and room under the limits', opt, async () => {
  const a = await member('ai@x.in', 'Ai'), go = (u = a.uid) => db.rpc(null, 'ai_start', { p_user: u, p_profile: a.pid, p_kind: 'read', p_bytes: 10 }, 'service_role'); assert.match((await go()).error, /switched off/); await db.sql(`update wellthy.flags set enabled = true where key = 'ai'`);
  assert.match((await go()).error, /not turned on/); await a.rpc('give_consent', { p_purpose: 'ai', p_profile: a.pid, p_notice: N }); const u = await go(); assert.ok(u.id); const b = await member('ai2@x.in', 'B'); assert.match((await go(b.uid)).error, /not turned on/);
  await db.rpc(null, 'ai_finish', { p_id: u.id, p_model: 'm', p_in: 1, p_out: 1, p_cost: 30, p_outcome: 'ok' }, 'service_role'); assert.match((await go()).error, /paused/); await db.sql(`update wellthy.ai_usage set cost_usd = 0; update wellthy.limits set value = 1 where key = 'ai_monthly'`); assert.match((await go()).error, /used this month/); assert.equal(await a.rpc('ai_left'), 0); await db.sql(`update wellthy.flags set enabled = false where key = 'ai'; update wellthy.limits set value = 30 where key = 'ai_monthly'`);
});
test('split rehearsal: move the schema to another project and unlock there (AC-17)', opt, async () => {
  const a = await member('split@x.in', 'Split'); await a.s.save(lab(a.pid)); const count = await db.sql(`select count(*) || ':' || md5(string_agg(id::text || rev || blob::text, '' order by id)) from wellthy.records`);
  const two = await Db.create('wellthy_split'); try {
    const dump = execFileSync('pg_dump', [db.url, '-n', 'wellthy', '--data-only', '--disable-triggers'], { maxBuffer: 1e9 }).toString().split('\n').filter(l => !/transaction_timeout/.test(l)).join('\n');
    two.schema(); execFileSync('psql', [two.url, '-q', '-c', 'truncate wellthy.flags, wellthy.limits']); execFileSync('psql', [two.url, '-q', '-v', 'ON_ERROR_STOP=1'], { input: dump, stdio: ['pipe', 'pipe', 'pipe'] });
    const uid = await two.user('split@x.in'); assert.notEqual(uid, a.uid); await two.sql(`update wellthy.accounts set user_id = '${uid}' where user_id = '${a.uid}'`);   // the only link to the login
    assert.equal(await two.sql(`select count(*) || ':' || md5(string_agg(id::text || rev || blob::text, '' order by id)) from wellthy.records`), count); const s = createStore(two.api(uid)); await s.start(); await s.unlock(PASS); assert.equal(s.of(a.pid, 'result')[0].value, '7.2'); await s.save(lab(a.pid, { date: '2026-09-09' })); assert.equal(s.of(a.pid, 'result').length, 2);
  } finally { two.close(); }
});
test('the pairing code changes if a key is swapped', async () => { const [a, b, c] = await Promise.all([1, 2, 3].map(() => C.newAccountKeys('some passphrase'))); assert.equal(await C.pairCode(a.publicKey, b.publicKey), await C.pairCode(b.publicKey, a.publicKey)); assert.notEqual(await C.pairCode(a.publicKey, b.publicKey), await C.pairCode(a.publicKey, c.publicKey)); assert.match(await C.pairCode(a.publicKey, b.publicKey), /^\d{4} \d{4} \d{4}$/); });
test('stored text sizes do not give away what a record holds', async () => { const k = await C.newSectionKey(); assert.equal((await C.seal(k, { a: 1 }, 'w')).ct.length, (await C.seal(k, { a: 'some longer text here' }, 'w')).ct.length); await assert.rejects(C.open(k, await C.seal(k, { a: 1 }, 'w'), 'other place')); });
