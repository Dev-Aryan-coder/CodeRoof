// Runs the agent's code, and nothing else. This process is locked: it may read the project, but it cannot write,
// start programs, or see the grader. It gets questions and sends back answers. It never learns what would be right.
const path = require('path');
const work = process.argv[2], send = process.send.bind(process);
const plain = v => (v === undefined ? { undefined: true } : { value: JSON.parse(JSON.stringify(v)) });

process.on('message', ({ id, steps }) => {
  const objects = {}, answers = [];
  for (const s of steps) {
    try {
      const args = structuredClone(s.args ?? []);
      let out;
      if (s.on) out = objects[s.on][s.call](...args);
      else out = require(path.join(work, s.file))[s.call](...args);
      if (s.as) { objects[s.as] = out; answers.push({ made: typeof out === 'object' && out !== null }); }
      else answers.push({ ...plain(out), ...(s.args ? { args: JSON.parse(JSON.stringify(args)) } : {}) });
      // What a caller does to a returned list must not reach the inside of the project.
      if (s.spoil && Array.isArray(out)) { for (const x of out) if (x && typeof x === 'object') x.title = 'spoiled'; out.length = 0; }
    } catch (e) { answers.push({ throws: true }); }
  }
  send({ id, answers });
});
send({ ready: true });
