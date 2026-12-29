/** Todos whose title contains the query. */
function search(todos, query) {
  return todos.filter(t => t.title.includes(query));
}

module.exports = { search };
