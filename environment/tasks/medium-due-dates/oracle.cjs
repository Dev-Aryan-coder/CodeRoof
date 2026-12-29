const two = n => String(n).padStart(2, '0');
const isDate = t => { const m = typeof t === 'string' && /^(\d{4})-(\d\d)-(\d\d)$/.exec(t); if (!m) return false; const [y, mo, d] = m.slice(1).map(Number), leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; return mo >= 1 && mo <= 12 && d >= 1 && d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]; };
const add = (todos, title, due) => { const c = String(title ?? '').trim(); if (!c || (due !== undefined && due !== null && !isDate(due))) throw new Error(); return [...todos, { id: Math.max(0, ...todos.map(t => t.id)) + 1, title: c, done: false, due: due ?? null }]; };
const overdue = (todos, today) => todos.filter(t => !t.done && t.due && t.due < today).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.id - b.id));
const run = { isDate, addTodo: add, overdue, complete: (l, id) => l.map(t => (t.id === id ? { ...t, done: true } : t)), show: t => t.split('-').map(Number).reverse().join('.') };
module.exports = {
  cases(rnd) {
    const day = () => `${2020 + rnd(12)}-${two(1 + rnd(12))}-${two(1 + rnd(28))}`, out = [];
    const list = n => { const l = Array.from({ length: n }, (_, i) => ({ id: i + 1, title: 'T' + rnd(99), done: !rnd(3), due: rnd(4) ? day().replace(/^\d{4}/, '2026') : null })); for (let i = l.length - 1; i > 0; i--) { const j = rnd(i + 1); [l[i], l[j]] = [l[j], l[i]]; } if (n > 2) l[1].due = l[0].due; return l; };
    const dates = ['2024-02-29', '2025-02-29', '1900-02-29', '2000-02-29', '2100-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-01', '2026-01-1', '2026-01-01T00:00:00Z', ' 2026-01-01', '2026-01-01\n', '', 'today', null, 20260101, ['2026-01-01'], {}, true];
    for (const d of dates) out.push({ name: `isDate(${JSON.stringify(d)})`, steps: [{ file: 'src/dates.js', call: 'isDate', args: [d] }] });
    for (let i = 0; i < 60; i++) { const d = `${1950 + rnd(200)}-${two(rnd(14))}-${two(rnd(33))}`; out.push({ name: `isDate("${d}")`, steps: [{ file: 'src/dates.js', call: 'isDate', args: [d] }] }); }
    for (let i = 0; i < 25; i++) {
      const args = [list(rnd(5)), ['  Buy milk ', 'Call', '', '   ', 'A' + rnd(999)][rnd(5)]];
      // null and '' are left out on purpose: the instruction does not say what they mean, so nobody may fail because of them.
      if (rnd(3)) args.push([day(), day(), '2025-02-30', 'soon'][rnd(4)]);
      out.push({ name: `addTodo with due ${JSON.stringify(args[2])}`, steps: [{ file: 'src/todos.js', call: 'addTodo', args }] });
      out.push({ name: 'overdue() with a random list', steps: [{ file: 'src/todos.js', call: 'overdue', args: [list(2 + rnd(9)), day().replace(/^\d{4}/, '2026')] }] });
    }
    out.push({ name: 'complete() still works', steps: [{ file: 'src/todos.js', call: 'complete', args: [list(4), 1 + rnd(4)] }] }, { name: 'show() still works', steps: [{ file: 'src/dates.js', call: 'show', args: [day()] }] });
    return out;
  },
  answer: steps => steps.map(s => { try { return { value: run[s.call](...s.args), args: s.args }; } catch { return { throws: true }; } }),
};
