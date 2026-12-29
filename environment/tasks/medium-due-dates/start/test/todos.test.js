const assert = require('assert');
const { isDate } = require('../src/dates');
const { addTodo, overdue } = require('../src/todos');

assert.equal(isDate('2026-03-09'), true);
assert.equal(isDate('2025-02-29'), false);
const list = addTodo(addTodo([], 'Pay rent', '2026-01-31'), 'Buy milk');
assert.equal(list[0].due, '2026-01-31');
assert.equal(list[1].due, null);
assert.throws(() => addTodo([], 'x', 'tomorrow'));
assert.deepEqual(overdue(list, '2026-02-01').map(t => t.title), ['Pay rent']);
console.log('ok');
