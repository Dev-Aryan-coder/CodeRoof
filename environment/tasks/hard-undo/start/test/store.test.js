const assert = require('assert');
const { createStore } = require('../src/store');

const s = createStore();
s.add('Milk');
s.add('Bread');
s.toggle(1);
assert.equal(s.undo(), true);
assert.equal(s.all()[0].done, false);
assert.equal(s.redo(), true);
assert.equal(s.all()[0].done, true);
s.undo(); s.undo();
assert.deepEqual(s.all().map(t => t.title), ['Milk']);
assert.equal(s.add('Tea'), 3);
assert.equal(s.redo(), false);
console.log('ok');
