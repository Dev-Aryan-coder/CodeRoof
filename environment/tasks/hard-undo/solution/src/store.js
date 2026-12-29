const MAX_STEPS = 50;
const copy = todos => todos.map(t => ({ ...t }));

/** Keeps the todos. add() returns the new id, the other changes return true when something changed. */
function createStore() {
  let todos = [];
  let nextId = 1; // never goes back, so no id is used twice
  let past = [];
  let future = [];

  /** Call this right before a real change. */
  const remember = () => {
    past = [...past, copy(todos)].slice(-MAX_STEPS);
    future = [];
  };

  return {
    all() {
      return copy(todos);
    },
    add(title) {
      const clean = String(title ?? '').trim();
      if (!clean) return false;
      remember();
      todos.push({ id: nextId, title: clean, done: false });
      return nextId++;
    },
    rename(id, title) {
      const todo = todos.find(t => t.id === id), clean = String(title ?? '').trim();
      if (!todo || !clean || todo.title === clean) return false;
      remember();
      todo.title = clean;
      return true;
    },
    toggle(id) {
      const todo = todos.find(t => t.id === id);
      if (!todo) return false;
      remember();
      todo.done = !todo.done;
      return true;
    },
    remove(id) {
      if (!todos.some(t => t.id === id)) return false;
      remember();
      todos = todos.filter(t => t.id !== id);
      return true;
    },
    undo() {
      if (!past.length) return false;
      future.push(todos);
      todos = past.pop();
      return true;
    },
    redo() {
      if (!future.length) return false;
      past.push(todos);
      todos = future.pop();
      return true;
    },
  };
}

module.exports = { createStore };
