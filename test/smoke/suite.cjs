// Runs INSIDE the editor's extension host (see run.cjs). Drives CodeRoof through its real commands and checks the
// files they produce. Prompts are answered automatically; every command has a time limit so nothing can hang.
const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

const ROOT = process.env.CODEROOF_SMOKE_WORKSPACE;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const p = (...a) => path.join(ROOT, ...a);

async function waitFor(what, test, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    let v;
    try { v = await test(); } catch { v = false; }
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await sleep(250);
  }
}
const ledger = () => JSON.parse(fs.readFileSync(p('.coderoof', 'ledger.json'), 'utf8'));
const run = (cmd, ...args) => Promise.race([
  vscode.commands.executeCommand(cmd, ...args),
  sleep(30000).then(() => { throw new Error(`${cmd} did not finish in 30 s`); }),
]);

// Answer the extension's prompts the way a user would in this test.
const ANSWERS = ['Load demo data', 'Add', 'Open'];
const prompts = [];
function autoAnswer() {
  const w = vscode.window;
  const pick = (msg, rest) => {
    prompts.push(String(msg));
    const items = rest.filter(x => typeof x === 'string' || (x && typeof x.title === 'string'));
    return Promise.resolve(items.find(x => ANSWERS.includes(typeof x === 'string' ? x : x.title)));
  };
  w.showInformationMessage = (msg, ...rest) => pick(msg, rest);
  w.showWarningMessage = (msg, ...rest) => pick(msg, rest);      // never confirms anything destructive
  w.showErrorMessage = (msg, ...rest) => { prompts.push('ERROR: ' + msg); return Promise.resolve(undefined); };
  w.showQuickPick = async (items) => {
    const list = await items;
    return list.find(i => /pdf/i.test(`${i.label} ${i.description || ''}`)) || list[0];
  };
  w.showInputBox = async () => undefined;
}

const steps = [];
const RESULT = path.join(path.dirname(ROOT || '.'), 'smoke-result.json');
const report = ok => fs.writeFileSync(RESULT, JSON.stringify({ ok, editor: `${vscode.env.appName} ${vscode.version}`, steps, prompts }, null, 1));
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); steps.push(`✓ ${name} (${Date.now() - t0} ms)`); }
  catch (e) {
    steps.push(`✗ ${name}: ${e.message}`);
    report(false);
    throw new Error(`${name}: ${e.message}`);
  }
}

exports.run = async function run_() {
  assert.ok(ROOT && fs.existsSync(ROOT), 'workspace missing');
  const pkg = require('../../package.json');
  const id = `${pkg.publisher}.${pkg.name}`;

  await step('extension activates', async () => {
    const ext = vscode.extensions.getExtension(id);
    assert.ok(ext, `${id} not loaded`);
    await ext.activate();
  });

  await step(`all ${pkg.contributes.commands.length} commands are registered`, async () => {
    const have = new Set(await vscode.commands.getCommands(true));
    const missing = pkg.contributes.commands.map(c => c.command).filter(c => !have.has(c));
    assert.deepStrictEqual(missing, []);
  });

  autoAnswer();

  await step('Connect Project installs config, hook, CLI and chat commands', async () => {
    await run('coderoof.connect');
    assert.ok(fs.existsSync(p('.coderoof', 'config.json')));
    assert.ok(fs.existsSync(p('.coderoof', 'bin', 'hook.js')));
    const hooks = JSON.parse(fs.readFileSync(p('.agents', 'hooks.json'), 'utf8'));
    assert.ok(JSON.stringify(hooks).includes('hook.js'), 'Stop hook not in .agents/hooks.json');
    await waitFor('CLI in .coderoof/bin', () => fs.existsSync(p('.coderoof', 'bin', 'coderoof.js')));
    const skills = await waitFor('16 chat-command skills', () => {
      const d = p('.agents', 'skills');
      const n = fs.existsSync(d) ? fs.readdirSync(d).filter(s => fs.existsSync(path.join(d, s, 'SKILL.md'))) : [];
      return n.length >= 16 && n;
    });
    assert.ok(skills.includes('codebase-understand'));
  });

  await step('Load Demo Data records 13 answers', async () => {
    await run('coderoof.loadDemoData');
    await waitFor('13 answers in ledger.json', () => ledger().turns.length >= 13);
  });

  await step('Dashboard opens', async () => {
    await run('coderoof.openDashboard');
    await waitFor('a CodeRoof tab', () => vscode.window.tabGroups.all.some(g => g.tabs.some(t => t.label === 'CodeRoof')));
  });

  await step('Verify Answer checks an answer and keeps its status', async () => {
    const t = ledger().turns.find(x => !x.verification), before = t.status;
    await run('coderoof.verifyAnswer', t.id);
    const after = ledger().turns.find(x => x.id === t.id);
    assert(after.verification && after.verification.mode === 'offline', 'no result was saved');
    assert(after.status === before, 'the status changed by itself');
  });

  // Uses the real Antigravity account, so only when asked for: CODEROOF_SMOKE_OWN=1 npm run smoke
  if (process.env.CODEROOF_SMOKE_OWN) await step('My own Antigravity reads what is open, in the background', async () => {
    const f = p('.coderoof', 'config.json');
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), autoCheck: false })); // one question less on the way
    const open = t => (t.verification ? t.verification.unknown : 0);
    for (const t of ledger().turns.filter(x => /src\//.test(x.answer)).slice(0, 6)) { ANSWERS.push('After Verify'); await run('coderoof.verifyAnswer', t.id); if (open(ledger().turns.find(x => x.id === t.id)) || JSON.parse(fs.readFileSync(f, 'utf8')).ownAi) break; }
    ANSWERS.splice(ANSWERS.indexOf('After Verify'));
    assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).ownAi, 'verify', 'the choice was not kept');
    await waitFor('a result of the own AI', () => ledger().turns.some(x => x.verification && x.verification.mode === 'ai') || prompts.some(m => /found no more proof/.test(m)), 200000);
    const log = fs.readFileSync(p('.coderoof', 'sent-log.jsonl'), 'utf8');
    assert.ok(/antigravity\.google/.test(log), 'the question is not in the log');
  });

  // Uses the real Antigravity account too: CODEROOF_SMOKE_DEEP=1 npm run smoke
  if (process.env.CODEROOF_SMOKE_DEEP) await step('Deep check plays real situations through the code', async () => {
    // The demo chats also speak about files that this small project does not have.
    const t = ledger().turns.find(x => !x.kind && (x.answer.match(/src\/[\w./-]+\.\w+/g) || []).some(f => fs.existsSync(p(f))));
    assert.ok(t, 'no demo answer about a file of this project');
    ANSWERS.push('Allow for this project');
    const going = Promise.resolve(vscode.commands.executeCommand('coderoof.deepCheck', t.id));
    await waitFor('the page says that it is thinking', () => ledger().turns.find(x => x.id === t.id).deep?.reading === true);
    await Promise.race([going, sleep(300000)]);
    ANSWERS.pop();
    const d = ledger().turns.find(x => x.id === t.id).deep;
    assert.ok(d && !d.reading && d.files.length && d.questions, `no result was kept: ${JSON.stringify(d).slice(0, 200)} ${prompts.slice(-3).join(' | ')}`);
    steps.push(`    deep check: ${d.wishes.length} wishes, ${d.before.length} before, ${d.problems.length} problems, ${d.seconds} s`);
  });

  await step('Repair prompt is copied, suggested code opens next to the file, and the file stays as it is', async () => {
    const f = p('.coderoof', 'ledger.json'), file = 'src/app.js', code = fs.readFileSync(p(file), 'utf8'), old = code.split(/\r?\n/).find(l => l.trim().length > 12 && code.split(l).length === 2);
    const l = ledger(), t = l.turns.find(x => !x.kind);
    t.deep = { at: new Date().toISOString(), wishes: [], before: [], small: [], dropped: 0, more: 0, files: [file], questions: 2, seconds: 1, problems: [{ title: 'smoke problem', when: 'w', then: 't', serious: 'high', steps: [{ place: `${file}:1  x`, text: 'x' }], fix: 'idea', change: { file, line: 1, old, new: `${old} // smoke suggestion` } }] };
    fs.writeFileSync(f, JSON.stringify(l));
    const mine = await vscode.env.clipboard.readText(); // it belongs to the person at this computer
    await vscode.env.clipboard.writeText(''); // the text of an earlier run would count as a success
    await waitFor('the repair prompt in the clipboard', async () => { await run('coderoof.copyRepair', t.id); return /1\. smoke problem\./.test(await vscode.env.clipboard.readText()); });
    await vscode.env.clipboard.writeText(mine);
    await run('coderoof.showSuggestion', t.id);
    await waitFor(`the suggestion next to the file. Last messages: ${prompts.slice(-3).join(' | ')}. Open: ${vscode.workspace.textDocuments.map(d => d.uri.scheme + ':' + d.uri.path.split('/').pop()).join(', ')}`, () => vscode.workspace.textDocuments.some(d => d.uri.scheme === 'coderoof-suggestion' && d.getText().includes('// smoke suggestion')));
    assert.equal(fs.readFileSync(p(file), 'utf8'), code, 'the file was changed');
  });

  // A chat as Antigravity writes it, and the event of our hook. Nobody clicks anything after the switch.
  // With the real Antigravity account, and the deep check: CODEROOF_SMOKE_AUTO=1 npm run smoke
  const withAi = !!process.env.CODEROOF_SMOKE_AUTO;
  await step(`Autopilot: one switch, then it checks by itself and tells what is not true${withAi ? ', with a deep check' : ''}`, async () => {
    const choice = withAi ? 'Switch On' : 'Only Without AI', cfg = p('.coderoof', 'config.json'), mem = p('.coderoof', 'autopilot.json'), before = fs.readFileSync(cfg, 'utf8');
    ANSWERS.push(choice); await run('coderoof.toggleAutopilot'); ANSWERS.splice(ANSWERS.indexOf(choice), 1);
    assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).autopilot, withAi ? 'full' : 'quick');
    const ago = min => new Date(Date.now() - min * 60000).toISOString(), chat = 'smoke-autopilot', log = path.join(path.dirname(ROOT), 'transcript_full.jsonl'), file = p('src', 'login.js');
    fs.writeFileSync(mem, JSON.stringify({ ...JSON.parse(fs.readFileSync(mem, 'utf8')), since: ago(30) }));
    const code = "const tries = new Map();\nfunction login(req, res, users) {\n  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;\n  const n = (tries.get(ip) || 0) + 1;\n  tries.set(ip, n);\n  if (n > 5) return res.status(429).end();\n  const user = users.find(u => u.email === req.body.email);\n  if (user.password !== req.body.password) return res.status(401).end();\n  res.cookie('session', String(user.id));\n  res.json({ ok: true, user });\n}\nmodule.exports = { login };\n";
    fs.writeFileSync(file, code);
    fs.writeFileSync(log, [
      { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: ago(6), content: '<USER_REQUEST>\nadd a login with a limit of 5 tries\n</USER_REQUEST>' },
      { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: ago(5.8), tool_calls: [{ name: 'write_file', args: { Path: file, Content: code } }] },
      { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: ago(5.6), content: 'Created file.' },
      { step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: ago(5.5), content: 'Done! I created `src/login.js` with `login()`, and I installed `bcrypt` for the passwords.' },
    ].map(x => JSON.stringify(x)).join('\n') + '\n');
    const old = new Date(Date.now() - 5 * 60000); fs.utimesSync(log, old, old);
    const from = prompts.length;
    fs.appendFileSync(p('.coderoof', 'inbox.jsonl'), JSON.stringify({ v: 1, event: 'Stop', conversationId: chat, transcriptPath: log, fullyIdle: true, ts: ago(5) }) + '\n');
    await waitFor('the quick check', () => ledger().turns.some(t => t.sessionId === chat && t.verification), 45000);
    await waitFor('the message about bcrypt', () => prompts.slice(from).some(m => /bcrypt.*not true/.test(m)), 5000);
    assert.ok(!prompts.slice(from).some(m => /new AI answer|New answer/i.test(m)), 'the message after every answer is still there');
    await waitFor('the piece of work is done', () => JSON.parse(fs.readFileSync(mem, 'utf8')).marks[chat] === 0, 45000);
    if (withAi) {
      const t = () => ledger().turns.find(x => x.sessionId === chat);
      await waitFor('the result of the deep check', () => t().deep && !t().deep.reading, 300000);
      steps.push(`    autopilot, by itself: ${t().deep.problems.map(x => `${x.serious}: ${x.title}`).join(' | ')} (${t().deep.seconds} s). Said: ${prompts.slice(from).join(' || ')}. ${JSON.parse(fs.readFileSync(mem, 'utf8')).last}`);
    } else assert.equal(ledger().turns.find(x => x.sessionId === chat).deep ?? null, null, 'a deep check without a yes');
    await run('coderoof.toggleAutopilot');
    assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).autopilot, 'off');
    fs.rmSync(file); fs.writeFileSync(cfg, before);
  });

  await step('Explain files offers the own AI and never asks for an account', async () => {
    const from = prompts.length;
    await run('coderoof.explainCodebaseCloud'); // the last question is not answered with yes, so nothing is sent
    const said = prompts.slice(from).join(' | ');
    assert.ok(/Explain \d+ files? with|was not found|enough/.test(said), said);
    assert.ok(!/sign in|account to|CodeRoof AI/i.test(said), said);
    await run('coderoof.account');
    assert.ok(!/sign in to your|CodeRoof account/i.test(prompts.slice(from).join(' | ')));
  });

  await step('Agree / Disagree commands change the ledger', async () => {
    const t = ledger().turns.find(x => x.status === 'OPEN' || x.status === 'NEEDS_REVIEW');
    assert.ok(t, 'no undecided demo answer');
    await run('coderoof.agree', t.id);
    await waitFor('status AGREED', () => ledger().turns.find(x => x.id === t.id).status === 'AGREED');
    await run('coderoof.markOpen', t.id);
    await waitFor('status OPEN', () => ledger().turns.find(x => x.id === t.id).status === 'OPEN');
  });

  await step('Export PDF report (agreed only)', async () => {
    await run('coderoof.exportPdf');
    await waitFor('a PDF in coderoof-reports/', () => fs.existsSync(p('coderoof-reports')) && fs.readdirSync(p('coderoof-reports')).some(f => f.endsWith('.pdf')));
  });

  await step('Export Code Report', async () => {
    const before = fs.readdirSync(p('coderoof-reports')).length;
    await run('coderoof.exportCodeReport');
    await waitFor('a second report file', () => fs.readdirSync(p('coderoof-reports')).length > before);
  });

  await step('Scan Codebase (Pro) writes the index and the map', async () => {
    await run('coderoof.scanCodebase');
    await waitFor('codebase-map.md', () => fs.existsSync(p('.coderoof', 'codebase', 'codebase-map.md')));
    const idx = JSON.parse(fs.readFileSync(p('.coderoof', 'codebase', 'index.json'), 'utf8'));
    assert.ok(idx.files.some(f => f.path === 'src/server.js'));
  });

  await step('Export Codebase Guide (Pro)', async () => {
    await run('coderoof.exportCodebaseGuide');
    await waitFor('CodeRoof-Codebase-Guide.pdf', () => fs.existsSync(p('coderoof-reports', 'CodeRoof-Codebase-Guide.pdf')), 60000);
  });

  await step('Chat-command CLI works in the project (/codebase-security)', async () => {
    const out = execFileSync(process.env.CODEROOF_SMOKE_NODE || 'node', [p('.coderoof', 'bin', 'coderoof.js'), 'codebase', 'security'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    assert.match(out, /^# CodeRoof Pro — codebase security/m);
    assert.match(out, /src\/db\.js:14/);
    assert.ok(!out.includes('Tod0Demo'), 'secret value printed');
  });

  await step('Pause / resume recording, Show Logs', async () => {
    await run('coderoof.toggleRecording');
    await run('coderoof.toggleRecording');
    await run('coderoof.showLogs');
  });

  await step('Send feedback: opens the filled-in form or copies the text, and Escape sends nothing', async () => {
    const w = vscode.window, old = [w.showQuickPick, w.showInputBox, vscode.env.openExternal];
    const opened = [];
    let where = 1, text = 'Search & filter #2 fails';
    let asked = 0;
    try {
      w.showQuickPick = async items => { asked++; const l = await items; return l.length === 2 ? l[where] : l[0]; };
      w.showInputBox = async () => text;
      await run('coderoof.sendFeedback');
      const copied = await vscode.env.clipboard.readText();
      const version = require('../../package.json').version;
      assert.ok(copied.includes(text) && copied.includes(`CodeRoof ${version}`), copied);
      assert.ok(!copied.includes(ROOT) && !copied.includes('todo-api'), 'names the project');
      let real = true;
      try { vscode.env.openExternal = async u => { opened.push(String(u)); return true; }; } catch { real = false; }
      if (real && vscode.env.openExternal !== old[2]) {
        where = 0;
        await run('coderoof.sendFeedback');
        assert.equal(new URL(opened[0]).searchParams.get('title'), `Problem: ${text}`);
        opened.length = 0;
        steps.push('      the form was filled in');
      } else steps.push('      this editor does not let a test catch the browser: the form was not tried here');
      asked = 0; text = undefined;
      await run('coderoof.sendFeedback');
      assert.equal(asked, 1, 'went on after Escape');
      assert.equal(opened.length, 0);
    } finally { [w.showQuickPick, w.showInputBox] = old; try { vscode.env.openExternal = old[2]; } catch { /* read-only */ } }
  });

  await step('Clean up shows the space, Remove takes CodeRoof out and nothing comes back', async () => {
    await run('coderoof.cleanUp');
    const own = fs.readFileSync(p('src', 'app.js'), 'utf8');
    await run('coderoof.removeFromProject');
    assert.ok(fs.existsSync(p('.coderoof', 'ledger.json')), 'removed without a yes');
    ANSWERS.push('Remove');
    await run('coderoof.removeFromProject');
    assert.ok(!fs.existsSync(p('.coderoof')), '.coderoof is still there');
    await sleep(2500); // watchers and timers must not write it again
    await run('coderoof.openDashboard');
    assert.ok(!fs.existsSync(p('.coderoof')), '.coderoof came back');
    assert.ok(!fs.existsSync(p('.agents', 'hooks.json')) || !fs.readFileSync(p('.agents', 'hooks.json'), 'utf8').includes('.coderoof'), 'the hook is still there');
    assert.strictEqual(fs.readFileSync(p('src', 'app.js'), 'utf8'), own);
    await run('coderoof.connect');
    await waitFor('connected again', () => fs.existsSync(p('.coderoof', 'bin', 'hook.js')));
  });

  await step('no error messages were shown', async () => {
    assert.deepStrictEqual(prompts.filter(m => m.startsWith('ERROR')), []);
  });

  report(true);
};
