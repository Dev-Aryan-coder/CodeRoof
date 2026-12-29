function label(todo) {
  return `${todo.done ? '[x]' : '[ ]'} ${todo.title}`;
}

module.exports = { label };
