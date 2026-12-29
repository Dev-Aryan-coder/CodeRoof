function open(todos) {
  return todos.filter(t => !t.done).length;
}

module.exports = { open };
