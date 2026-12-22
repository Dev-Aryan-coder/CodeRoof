// The /todos routes for the database version of the API.
const express = require('express');
const db = require('../db');
const { toResponse, isValidTitle } = require('../utils/format');

const router = express.Router();

router.get('/todos/:id', (req, res) => {
  const found = db.findTodo(req.params.id);
  if (!found.length) return res.status(404).json({ error: 'not found' });
  res.json(toResponse(found[0]));
});

router.post('/todos', (req, res) => {
  if (!isValidTitle(req.body?.title)) return res.status(400).json({ error: 'title is required' });
  db.addTodo(req.body.title.trim());
  res.status(201).json({ title: req.body.title.trim(), done: false });
});

router.delete('/todos/:id', (req, res) => {
  db.query('DELETE FROM todos WHERE id = ?', [req.params.id]);
  res.status(204).end();
});

module.exports = router;
