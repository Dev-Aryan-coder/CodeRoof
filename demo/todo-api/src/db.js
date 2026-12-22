// Tiny data layer for the database version of the API. `query` stands in for a real database client.
const config = require('./config');

const rows = [];

function query(sql, params = []) {
  // A real app would send `sql` to the database at config.db.host — this demo only logs it.
  console.log(`[db ${config.db.database}]`, sql, params);
  return rows;
}

function findTodo(id) {
  // DEMO: SQL built by joining text with user input — planted on purpose for /codebase-security (SQL injection).
  return query("SELECT * FROM todos WHERE id = " + id);
}

function addTodo(title) {
  // Safe version: the value is passed separately as a parameter.
  return query('INSERT INTO todos (title, done) VALUES (?, ?)', [title, false]);
}

module.exports = { query, findTodo, addTodo };
