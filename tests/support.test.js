import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../support.js';

const ok = { kind: 'question', subject: 'How do I export?', body: 'Where is the Excel export?', link: '' };
test('a complete ticket is valid', () => assert.equal(P.validate(ok), ''));
test('kind, subject and message are required', () => {
  assert.notEqual(P.validate({ ...ok, kind: 'other' }), '');
  assert.notEqual(P.validate({ ...ok, subject: ' a ' }), '');
  assert.notEqual(P.validate({ ...ok, body: '   ' }), '');
});
test('limits are enforced', () => {
  assert.notEqual(P.validate({ ...ok, subject: 'x'.repeat(121) }), '');
  assert.notEqual(P.validate({ ...ok, body: 'x'.repeat(4001) }), '');
  assert.equal(P.validate({ ...ok, body: 'x'.repeat(4000) }), '');
});
test('the optional link must be https with no spaces, so no files are uploaded or javascript: links stored', () => {
  assert.equal(P.validate({ ...ok, link: 'https://drive.google.com/file/d/abc/view' }), '');
  for (const l of ['http://x.com/a', 'javascript:alert(1)', 'https://a b.com', 'drive.google.com/x']) assert.notEqual(P.validate({ ...ok, link: l }), '', l);
});
