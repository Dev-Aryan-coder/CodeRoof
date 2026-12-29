/** Keeps the todos. add() returns the new id, the other changes return true when something changed. */
function createStore() {
  let todos = [];
  let nextId = 1;

  return {
    all() {
      return todos;
    },
    add(title) {
      const clean = String(title ?? '').trim();
      if (!clean) return false;
      todos.push({ id: nextId, title: clean, done: false });
      return nextId++;
    },
    rename(id, title) {
      const todo = todos.find(t => t.id === id), clean = String(title ?? '').trim();
      if (!todo || !clean || todo.title === clean) return false;
      todo.title = clean;
      return true;
    },
    toggle(id) {
      const todo = todos.find(t => t.id === id);
      if (!todo) return false;
      todo.done = !todo.done;
      return true;
    },
    remove(id) {
      const before = todos.length;
      todos = todos.filter(t => t.id !== id);
      return todos.length < before;
    },
  };
}

module.exports = { createStore };
