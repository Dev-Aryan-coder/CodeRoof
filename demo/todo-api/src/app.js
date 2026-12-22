// A tiny todo REST API, used to demo CodeRoof. Ask the AI to change it and watch the answers get recorded.
const express = require('express');
const app = express();
app.use(express.json());

let todos = [];
let nextId = 1;

app.get('/todos', (req, res) => res.json(todos));

app.post('/todos', (req, res) => {
  const todo = { id: nextId++, title: req.body.title, done: false };
  todos.push(todo);
  res.status(201).json(todo);
});

app.patch('/todos/:id', (req, res) => {
  const todo = todos.find(t => t.id === Number(req.params.id));
  if (!todo) return res.status(404).json({ error: 'not found' });
  todo.done = Boolean(req.body.done);
  res.json(todo);
});

app.listen(3000, () => console.log('API on http://localhost:3000'));
