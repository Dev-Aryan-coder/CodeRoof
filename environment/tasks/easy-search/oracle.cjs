const WORDS = ['Buy MILK', 'call Mum', 'Tea', 'milk the cow', 'Pay RENT', 'rent a car', 'Übung machen', 'a', 'A B', 'x-ray', 'Send  mail', 'todo', '100% done?'];
const search = (todos, q) => todos.filter(t => t.title.toLowerCase().includes(q.trim().toLowerCase()));
const mix = (s, rnd) => [...s].map(c => (rnd(2) ? c.toUpperCase() : c.toLowerCase())).join('');
module.exports = {
  cases(rnd) {
    const out = [];
    for (let i = 0; i < 60; i++) {
      const todos = Array.from({ length: rnd(8) }, (_, k) => ({ id: k + 1, title: WORDS[rnd(WORDS.length)] + (rnd(3) ? '' : ' ' + rnd(1000)), done: !!rnd(2) }));
      const from = todos.length && rnd(4) ? todos[rnd(todos.length)].title : WORDS[rnd(WORDS.length)], a = rnd(from.length), part = from.slice(a, a + 1 + rnd(6));
      const query = i % 12 === 0 ? ' '.repeat(rnd(3)) : ' '.repeat(rnd(3)) + mix(part, rnd) + ' '.repeat(rnd(3));
      out.push({ name: `search for ${JSON.stringify(query)}`, steps: [{ file: 'src/search.js', call: 'search', args: [todos, query] }] });
    }
    const t = { id: 1, title: 'Still ' + rnd(1000), done: !!rnd(2) };
    out.push({ name: 'label() still works', steps: [{ file: 'src/format.js', call: 'label', args: [t] }] });
    return out;
  },
  answer: steps => steps.map(s => ({ value: s.call === 'label' ? `${s.args[0].done ? '[x]' : '[ ]'} ${s.args[0].title}` : search(...s.args), args: s.args })),
};
