// The database version of the API: same idea as src/app.js, split into routes, a data layer and middleware.
const express = require('express');
const config = require('./config');
const { allowAll } = require('./middleware/cors');
const todos = require('./routes/todos');

const app = express();
app.use(express.json());
app.use(allowAll);
app.use(todos);

app.listen(config.port, () => console.log(`API on http://localhost:${config.port}`));
