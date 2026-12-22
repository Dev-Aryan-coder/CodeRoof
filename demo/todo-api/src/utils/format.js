// Small helpers for turning todos into API responses.
function toResponse(todo) {
  return { id: todo.id, title: todo.title.trim(), done: Boolean(todo.done) };
}

function isValidTitle(title) {
  return typeof title === 'string' && title.trim().length > 0 && title.length <= 200;
}

module.exports = { toResponse, isValidTitle };
