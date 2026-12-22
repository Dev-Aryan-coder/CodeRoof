// Tests for src/utils/format.js (run with: node --test).
const test = require('node:test');
const assert = require('node:assert');
const { toResponse, isValidTitle } = require('../src/utils/format');

test('toResponse trims the title', () => {
  assert.deepStrictEqual(toResponse({ id: 1, title: ' buy milk ', done: 0 }), { id: 1, title: 'buy milk', done: false });
});

test('isValidTitle rejects empty titles', () => {
  assert.strictEqual(isValidTitle('   '), false);
  assert.strictEqual(isValidTitle('buy milk'), true);
});
