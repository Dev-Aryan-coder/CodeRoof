// Settings for the database version of the API (src/server.js).
// DEMO: the password below is planted on purpose so /codebase-security has something to find. It is not a real password.
const DB_PASSWORD = 'Tod0Demo!2026';

module.exports = {
  port: Number(process.env.PORT) || 3000,
  db: {
    host: process.env.DB_HOST || 'localhost',
    user: 'todo',
    password: DB_PASSWORD,
    database: 'todos',
  },
};
