// Full-editor smoke test: starts a real editor (Antigravity IDE by default, or VS Code with CODEROOF_SMOKE_EDITOR=vscode)
// with a throw-away profile, on a fresh copy of demo/todo-api, loads this extension from source (dist/) and runs
// test/smoke/suite.cjs inside it. Nothing is installed into your normal editor profile.
//   npm run smoke
//   CODEROOF_SMOKE_EDITOR="C:\path\to\Editor.exe" npm run smoke
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runTests } = require('@vscode/test-electron');

function editorOptions() {
  const choice = process.env.CODEROOF_SMOKE_EDITOR || 'antigravity';
  const antigravity = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe');
  if (choice === 'vscode') return { version: '1.107.0' };              // downloads VS Code into .vscode-test/
  if (choice !== 'antigravity') return { vscodeExecutablePath: choice };
  if (!fs.existsSync(antigravity)) throw new Error(`Antigravity IDE not found at ${antigravity} — set CODEROOF_SMOKE_EDITOR`);
  return { vscodeExecutablePath: antigravity };
}

/** One editor launch on a fresh workspace + profile. Returns the suite's result, or null if the suite never ran. */
async function attempt(ext, opts) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-smoke-'));
  const workspace = path.join(tmp, 'todo-api');
  fs.cpSync(path.join(ext, 'demo', 'todo-api'), workspace, { recursive: true });
  fs.appendFileSync(path.join(workspace, '.gitignore'), '.coderoof/\n'); // so Connect does not ask about .gitignore
  try {
    await runTests({
      ...opts,
      extensionDevelopmentPath: ext,
      extensionTestsPath: path.join(__dirname, 'suite.cjs'),
      extensionTestsEnv: { CODEROOF_SMOKE_WORKSPACE: workspace },
      launchArgs: [
        workspace,
        '--disable-extensions',            // only CodeRoof (+ the editor's built-ins)
        '--disable-workspace-trust',
        '--skip-welcome', '--skip-release-notes',
        `--user-data-dir=${path.join(tmp, 'profile')}`,
        `--extensions-dir=${path.join(tmp, 'extensions')}`,
      ],
    }).catch(() => undefined);           // the result file below is what counts
    const f = path.join(tmp, 'smoke-result.json');
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  } finally {
    if (process.env.CODEROOF_SMOKE_KEEP) console.log(`Kept: ${tmp}`);
    else fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function main() {
  const ext = path.resolve(__dirname, '..', '..');
  const opts = editorOptions();
  console.log(`Smoke test in ${opts.vscodeExecutablePath || 'VS Code ' + opts.version}`);
  let r = await attempt(ext, opts);
  if (!r) {
    // A brand-new editor profile sometimes closes before running the tests — try once more (a failed step is never retried).
    console.log('The editor closed before the tests ran — trying once more.');
    r = await attempt(ext, opts);
  }
  if (!r) throw new Error('the test suite did not run inside the editor (no result file)');
  console.log(`\nCodeRoof smoke test in ${r.editor}\n${r.steps.map(s => '  ' + s).join('\n')}`);
  if (!r.ok) throw new Error('a step failed (see above)');
  console.log('Smoke test passed.');
}

main().catch(err => { console.error('Smoke test FAILED:', err && err.message ? err.message : err); process.exit(1); });
