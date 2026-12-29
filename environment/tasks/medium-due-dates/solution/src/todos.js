const { isDate } = require('./dates');

/** A new list with one more todo. The old list stays as it is. */
function addTodo(todos, title, due = null) {
  const clean = String(title ?? '').trim();
  if (!clean) throw new Error('A todo needs a title');
  if (due !== null && !isDate(due)) throw new Error('The due date must look like 2026-03-09');
  const id = todos.reduce((max, t) => Math.max(max, t.id), 0) + 1;
  return [...todos, { id, title: clean, done: false, due }];
}

function complete(todos, id) {
  return todos.map(t => (t.id === id ? { ...t, done: true } : t));
}

/** Open todos whose day has passed, the oldest first. */
function overdue(todos, today) {
  return todos.filter(t => !t.done && t.due && t.due < today).sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id);
}

module.exports = { addTodo, complete, overdue };
