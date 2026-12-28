import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { keyNote, noteText, noteHtml, findKey } from '../recovery.js';
import { Vault } from '../vault.js';

const K4 = 'ABCDE-FGHJK-LMNPQ-RST23', K5 = K4 + '-45678';
const base = { app: 'Worthy', url: 'https://worthy.co.in', about: 'A private net worth tracker.', holds: 'your financial records', secret: 'passphrase', account: 'a@example.com', date: '28 Dec 2026', sister: { name: 'Wellthy', about: 'the family health app' } };

test('the note says which app, what it does, why the key matters and how to use it', () => {
  const t = noteText(keyNote({ ...base, key: K4 }));
  for (const x of [K4, 'Worthy', 'A private net worth tracker.', 'a@example.com', 'WHY YOU NEED THIS KEY', 'HOW TO USE IT', 'https://worthy.co.in']) assert.ok(t.includes(x), x);
});
test('a device-only note names no account', () => { const t = noteText(keyNote({ ...base, key: K4, account: undefined, deviceOnly: true, secret: 'password' })); assert.doesNotMatch(t, /undefined|Google|passphrase/); assert.match(t, /same browser/); });
test('the printed note escapes what is put into it', () => assert.doesNotMatch(noteHtml(keyNote({ ...base, key: K4, account: '<img src=x>' })), /<img/));
test('the key is found in the whole note, also when a browser drops the line breaks', () => {
  for (const [key, n] of [[K4, 4], [K5, 5]]) { const t = noteText(keyNote({ ...base, key })); for (const x of [t, t.replace(/\n/g, ''), t.replace(/\n/g, ' '), key.toLowerCase(), ` ${key} `]) assert.equal(findKey(x, n), key); assert.equal(findKey(t, n === 4 ? 5 : 4), null); }
  assert.equal(findKey('nothing here', 4), null);
});
test('a new recovery key works, the old one stops, and the passphrase stays', async () => {
  const { rk, blob } = await Vault.newCloudKey('first passphrase'), n = await Vault.newRecoveryFor(blob, 'first passphrase');
  await Vault.openCloudKey(n.blob, 'first passphrase', false);
  await Vault.openCloudKey(n.blob, noteText(keyNote({ ...base, key: n.rk })), true);
  await assert.rejects(Vault.openCloudKey(n.blob, rk, true)); await assert.rejects(Vault.newRecoveryFor(blob, 'wrong'));
});
test('both apps hold the same recovery.js', { skip: !existsSync(new URL('../wellthy/recovery.js', import.meta.url)) }, () => assert.equal(readFileSync(new URL('../recovery.js', import.meta.url), 'utf8'), readFileSync(new URL('../wellthy/recovery.js', import.meta.url), 'utf8')));
