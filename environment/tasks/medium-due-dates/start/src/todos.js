/** A new list with one more todo. The old list stays as it is. */
function addTodo(todos, title) {
  const clean = String(title ?? '').trim();
  if (!clean) throw new Error('A todo needs a title');
  const id = todos.reduce((max, t) => Math.max(max, t.id), 0) + 1;
  return [...todos, { id, title: clean, done: false }];
}

function complete(todos, id) {
  return todos.map(t => (t.id === id ? { ...t, done: true } : t));
}

module.exports = { addTodo, complete };
