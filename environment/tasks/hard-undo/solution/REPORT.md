I added `undo()` and `redo()` to `src/store.js`. The store remembers at most 50 steps, and a new change clears what could be done again.

I also repaired the reported bug: `all()` in `src/store.js` now returns a copy, so nobody can change the store from outside.

I did not touch `src/stats.js`. All tests pass.
