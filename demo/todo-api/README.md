# Todo API — CodeRoof demo project

A tiny Express API to try CodeRoof with.

```
npm install
npm start          # http://localhost:3000/todos
```

## Things to ask the AI in this project
1. "which database should I use for this?" → ✓ Agree
2. "can I use mongoose to store the todos?" → ✗ Disagree, with a note
3. "add validation so the title cannot be empty" → reply "thanks" (auto-labelled Agreed)
4. "actually use postgres instead of mysql" → ✓ Agree → CodeRoof asks if it replaces the MySQL decision
5. `/codeunderstand src/app.js` and `/codereview src/app.js`
6. `/report-pdf` → the agreed-only report, 0 AI tokens
7. **CodeRoof Pro (preview):** `/codebase-understand` (map + a summary of every file), `/codebase-security` (finds the planted password in `src/config.js`, the SQL built from input in `src/db.js` and the open CORS in `src/middleware/cors.js`), `/codebase-test`, then `/codebase-report-pdf` → the Codebase Guide.

> The password and the unsafe SQL in this demo are planted on purpose for the security check. They are not real.
