const assert = require('assert');
const { search } = require('../src/search');

const todos = [{ id: 1, title: 'Buy Milk', done: false }, { id: 2, title: 'Call mum', done: true }];
assert.deepEqual(search(todos, 'milk').map(t => t.id), [1]);
assert.deepEqual(search(todos, '  CALL ').map(t => t.id), [2]);
assert.equal(search(todos, '').length, 2);
console.log('ok');
