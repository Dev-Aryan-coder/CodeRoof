/** Todos whose title contains the query. Upper and lower case do not matter. */
function search(todos, query) {
  const wanted = query.trim().toLowerCase();
  return todos.filter(t => t.title.toLowerCase().includes(wanted));
}

module.exports = { search };
