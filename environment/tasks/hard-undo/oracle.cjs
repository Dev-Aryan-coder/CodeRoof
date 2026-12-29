const store = () => {
  let list = [], id = 1, past = [], next = [];
  const c = l => l.map(t => ({ ...t })), step = f => { past.push(c(list)); if (past.length > 50) past.shift(); next = []; return f(); }, find = i => list.find(t => t.id === i), clean = t => String(t ?? '').trim();
  return { all: () => c(list), add: t => (clean(t) ? step(() => { list.push({ id, title: clean(t), done: false }); return id++; }) : false), rename: (i, t) => (find(i) && clean(t) && find(i).title !== clean(t) ? step(() => { find(i).title = clean(t); return true; }) : false), toggle: i => (find(i) ? step(() => { find(i).done = !find(i).done; return true; }) : false), remove: i => (find(i) ? step(() => { list = list.filter(t => t.id !== i); return true; }) : false), undo: () => (past.length ? (next.push(c(list)), (list = past.pop()), true) : false), redo: () => (next.length ? (past.push(c(list)), (list = next.pop()), true) : false) };
};
module.exports = {
  cases(rnd) {
    const out = [], S = (call, ...args) => ({ on: 's', call, args }), make = { file: 'src/store.js', call: 'createStore', as: 's' }, look = () => ({ on: 's', call: 'all', args: [], spoil: !!rnd(2) });
    for (let i = 0; i < 40; i++) {
      const steps = [make], n = i < 34 ? 10 + rnd(40) : 130;
      for (let k = 0; k < n; k++) {
        const r = rnd(i < 34 ? 12 : 30), id = 1 + rnd(7);
        steps.push(r < 3 ? S('add', ['Milk', ' Tea ', '', 'T' + rnd(99)][rnd(4)]) : r < 5 ? S('rename', id, ['Milk', 'Neu ' + rnd(3), ' '][rnd(3)]) : r < 7 ? S('toggle', id) : r === 7 ? S('remove', id) : r < 11 ? S('undo') : S(i < 34 ? 'redo' : 'add', i < 34 ? undefined : 'L' + k));
        if (steps[steps.length - 1].call === 'redo') steps[steps.length - 1].args = [];
        if (!rnd(3)) steps.push(look());
      }
      if (i >= 34) for (let k = 0; k < 55; k++) steps.push(S('undo'));
      steps.push(look(), { on: 's', call: 'all', args: [] });
      out.push({ name: `${steps.length} random steps with undo and redo`, steps });
    }
    out.push({ name: 'two stores do not share anything', steps: [make, { ...make, as: 't' }, S('add', 'a'), { on: 't', call: 'all', args: [] }, { on: 't', call: 'undo', args: [] }] });
    out.push({ name: 'open() still works', steps: [{ file: 'src/stats.js', call: 'open', args: [[{ done: true }, { done: false }, { done: !!rnd(2) }]] }] });
    return out;
  },
  answer(steps) {
    const o = {};
    return steps.map(s => {
      if (s.as) { o[s.as] = store(); return { made: true }; }
      return { value: s.on ? o[s.on][s.call](...s.args) : s.args[0].filter(t => !t.done).length, args: s.args };
    });
  },
};
