import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findings, renderCodecheck, runCodecheck } from '../../src/core/codecheck';
import { renderCodeReportFacts } from '../../src/core/codecheck/codeReport';
import { isSecretFile, pickFiles, walkProject } from '../../src/core/codecheck/files';
import { analyzeFile, findDuplicates, findTest, stripNoise } from '../../src/core/codecheck/metrics';
import { buildReportModel, renderMarkdownReport } from '../../src/core/reports/model';
import { exportReport } from '../../src/core/reports/export';
import { codeCommandKind, codeFiles, isCoderoofCommand } from '../../src/core/transcript';
import { Turn } from '../../src/core/types';

const longBody = Array.from({ length: 55 }, (_, i) => `  total += ${i};`).join('\n');
const TS = `import { x } from './x';

// TODO: handle errors
export function bigOne(items: number[]): number {
  let total = 0;
${longBody}
  return total;
}

export const deep = ({ a, b }: { a: number; b: number }) => {
  if (a) {
    for (const i of [1]) {
      while (b) {
        if (i) {
          if (a > b) {
            return "{ not a brace }";
          }
        }
      }
    }
  }
  return 0;
};

export function unusedHelper() { return 1; }

const apiKey = "sk-abcdefghijklmnopqrstuvwxyz123456";
`;

describe('metrics', () => {
  const f = analyzeFile('src/calc.ts', TS, { allFiles: ['src/calc.ts', 'src/use.ts'], readOther: () => 'bigOne(); deep({a:1,b:2})' });

  it('finds functions with their length and nesting', () => {
    const big = f.functions.find(x => x.name === 'bigOne')!;
    expect(big.lines).toBe(59); // L4–62
    const deep = f.functions.find(x => x.name === 'deep')!;
    expect(deep.nesting).toBe(5); // braces in the parameter and in the string are ignored
    expect(f.functions.map(x => x.name)).toContain('unusedHelper');
  });

  it('TODOs, secrets (line only), unused exports, test file', () => {
    expect(f.todos).toEqual([3]);
    expect(f.secrets).toEqual([TS.split('\n').findIndex(l => l.includes('apiKey')) + 1]);
    expect(f.unusedExports).toEqual(['unusedHelper']);
    expect(f.test).toBe('');
  });

  it('key NAMES are not secrets, real-looking values are', () => {
    const src = "const TOKEN_SECRET = 'coderoof.accountToken';\nconst password = 'hunter2hunter';\nexport function activate() {}\n";
    const r = analyzeFile('src/ext.ts', src, { allFiles: ['src/ext.ts'], readOther: () => '' });
    expect(r.secrets).toEqual([2]);
    expect(r.unusedExports).toEqual([]); // activate is called by the editor
  });

  it('strings and comments are not code', () => {
    expect(stripNoise('a = "}{" // }\n/* { */ b', false)).toEqual(['a = "" ', ' b']);
    expect(stripNoise("x = '#' # c", true)).toEqual(["x = '' "]);
  });

  it('repeated blocks', () => {
    const block = ['a = load();', 'b = parse(a);', 'c = check(b);', 'd = save(c);', 'log(d);', 'notify(d);'];
    const code = [...block, 'other();', 'more();', ...block, 'end();'];
    expect(findDuplicates(code)).toEqual([{ first: 1, again: 9, lines: 6 }]);
    expect(findDuplicates(['x();', 'x();', 'x();', 'x();', 'x();', 'x();', 'x();'])).toEqual([]);
  });

  it('Python and Java', () => {
    const py = analyzeFile('a.py', 'def f(x):\n    if x:\n        for i in x:\n            print(i)\n    return 1\n\nprint(2)\n');
    expect(py.functions).toEqual([{ name: 'f', start: 1, end: 5, lines: 5, nesting: 2, nestingLine: 4 }]);
    const java = analyzeFile('A.java', 'class A {\n  public static int add(int a, int b)\n  {\n    return a + b;\n  }\n}\n');
    expect(java.functions.find(x => x.name === 'add')).toMatchObject({ start: 2, end: 5 });
  });

  it('test file matching', () => {
    expect(findTest('src/user.ts', ['src/user.ts', 'test/user.test.ts'])).toBe('test/user.test.ts');
    expect(findTest('src/main/User.java', ['src/test/UserTest.java'])).toBe('src/test/UserTest.java');
    expect(findTest('test/user.test.ts', [])).toBeNull();
  });

  it('findings are ordered worst first', () => {
    const list = findings([f]);
    expect(list[0].text).toMatch(/hard-coded secret/);
    expect(list[0].text).not.toContain('sk-abc'); // never print the value
    expect(list.some(x => /`bigOne` is 59 lines/.test(x.text))).toBe(true);
    expect(list.some(x => /`deep` nests 5 levels/.test(x.text))).toBe(true);
  });
});

describe('picking files', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-cc-'));
    fs.mkdirSync(path.join(root, 'src'));
    fs.mkdirSync(path.join(root, 'node_modules', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'calc.ts'), TS);
    fs.writeFileSync(path.join(root, 'src', 'use.ts'), "import { bigOne, deep } from './calc';\nbigOne([]); deep({ a: 1, b: 2 });\n");
    fs.writeFileSync(path.join(root, 'node_modules', 'lib', 'x.js'), 'x');
    fs.writeFileSync(path.join(root, '.env'), 'KEY=secret');
    fs.writeFileSync(path.join(root, 'notes.txt'), 'hi');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('walk skips node_modules and secrets', () => {
    expect(walkProject(root)).toEqual(['src/calc.ts', 'src/use.ts']);
    expect(isSecretFile('config/.env.local')).toBe(true);
    expect(isSecretFile('certs/server.pem')).toBe(true);
  });

  it('named files: secrets, outside paths and non-code are refused; folders expand', () => {
    const p = pickFiles(root, ['src/calc.ts', '.env', '../etc/passwd', 'notes.txt', 'missing.ts']);
    expect(p.files).toEqual(['src/calc.ts']);
    expect(p.skipped.map(s => s.why)).toEqual(['secret file — never read', 'outside the project', 'not a code file', 'not found']);
    expect(pickFiles(root, ['src']).files).toEqual(['src/calc.ts', 'src/use.ts']);
  });

  it('nothing named, no git → files saved in the last 24 h', () => {
    const p = pickFiles(root, []);
    expect(p.how).toBe('recent');
    expect(p.files.sort()).toEqual(['src/calc.ts', 'src/use.ts']);
    expect(pickFiles(root, [], Date.now() + 3 * 24 * 3600 * 1000).how).toBe('none');
  });

  it('nothing named, git repo → changed and new files', () => {
    try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { return; }
    const git = (...a: string[]) => execFileSync('git', ['-C', root, ...a], { stdio: 'ignore' });
    git('init', '-q');
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', 'src/use.ts');
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'x');
    const p = pickFiles(root, []);
    expect(p.how).toBe('git');
    expect(p.files).toEqual(['src/calc.ts']); // use.ts is committed and unchanged; .env never
  }, 30000);

  it('runCodecheck + markdown output', () => {
    const r = runCodecheck(root, ['src/calc.ts']);
    expect(r.facts[0].unusedExports).toEqual(['unusedHelper']); // use.ts uses the others
    const md = renderCodecheck(r);
    expect(md).toContain(`| src/calc.ts | ${TS.split('\n').length} | 3 | bigOne (59) ⚠ | 5 ⚠ |`);
    expect(md).toContain('## Findings (worst first)');
    expect(renderCodecheck(runCodecheck(root, ['nope.ts']))).toContain('no files');
  });
});

describe('code commands in the ledger', () => {
  it('kind + files; recorded, not filtered', () => {
    expect(codeCommandKind('/codereview src/a.ts')).toBe('codereview');
    expect(codeCommandKind('/CodeUnderstand')).toBe('codeunderstand');
    expect(codeCommandKind('/report')).toBeNull();
    expect(isCoderoofCommand('/codereview')).toBe(false);
    expect(isCoderoofCommand('/codereport-pdf')).toBe(true);
    expect(codeFiles('/codereview src\\api\\user.ts ./b.py', '**Files:** `src/api/user.ts`, src/my_util.ts\n\n## Summary'))
      .toEqual(['src/api/user.ts', 'b.py', 'src/my_util.ts']);
    expect(codeFiles('/codetest', 'no files line')).toEqual([]);
  });
});

function turn(id: number, status: Turn['status'], prompt: string, extra: Partial<Turn> = {}): Turn {
  const ts = new Date(Date.UTC(2026, 11, 21, 10, id)).toISOString();
  return {
    id: `s:${id}`, sessionId: 's', stepIndex: id, answerStepIndex: id + 1, timestamp: ts, prompt, answer: `ANSWER_${id}`,
    model: 'gemini', inputTokens: 1, outputTokens: 1, toolCalls: 0, status, source: 'manual', confidence: 1, reason: null,
    topic: null, supersededById: null, supersedeSuggestion: null, note: null, capturedAt: ts, updatedAt: ts, ...extra,
  };
}

describe('Code Report', () => {
  const turns = [
    turn(1, 'AGREED', 'use postgres'),
    turn(2, 'AGREED', '/codeunderstand src/a.ts', { kind: 'codeunderstand', files: ['src/a.ts'] }),
    turn(3, 'DISAGREED', '/codereview src/a.ts', { kind: 'codereview', files: ['src/a.ts'] }),
    turn(4, 'AGREED', '/codereview', { kind: 'codereview', files: [] }),
    turn(5, 'OPEN', '/codetest src/b.ts', { kind: 'codetest', files: ['src/b.ts'] }),
    turn(6, 'NEEDS_REVIEW', '/codeunderstand src/b.ts', { kind: 'codeunderstand', files: ['src/b.ts'] }),
    turn(7, 'SUPERSEDED', '/codereview src/c.ts', { kind: 'codereview', files: ['src/c.ts'] }),
  ];

  it('code report = EVERY code answer discussed (agreed, open, to decide) with its status, grouped by file, verbatim', () => {
    const m = buildReportModel(turns, 'demo', new Date(), 'code');
    expect(m.itemCount).toBe(4);
    expect(m.agreedCount).toBe(2);
    const md = renderMarkdownReport(m);
    expect(md).toContain('# CodeRoof Code Report — demo');
    expect(md).toContain('## src/a.ts');
    expect(md).toContain('### Explanation: /codeunderstand src/a.ts');
    expect(md).toContain('## Changed files');
    expect(md).toContain('ANSWER_2');
    expect(md).toContain('ANSWER_4');
    expect(md).toContain('ANSWER_5'); // open → in the report
    expect(md).toContain('ANSWER_6'); // to decide → in the report
    expect(md).toContain('**Open — not decided yet**');
    expect(md).toContain('**To decide**');
    expect(md).toContain('**Agreed**');
    expect(md).toContain('## src/b.ts');
    expect(md).not.toContain('ANSWER_1'); // normal chat answer → main report
    expect(md).not.toContain('ANSWER_3'); // disagreed → left out, title only
    expect(md).toContain('## Left out — you disagreed\n\n- ✗ /codereview src/a.ts');
    expect(md).not.toContain('ANSWER_7'); // replaced → history only
    expect(md).not.toContain('Not in this report yet');
  });

  it('main report leaves code answers out and points to the Code Report', () => {
    const m = buildReportModel(turns, 'demo');
    expect(m.counts.AGREED).toBe(1);
    const md = renderMarkdownReport(m);
    expect(md).toContain('ANSWER_1');
    expect(md).not.toContain('ANSWER_2');
    expect(md).toContain('4 code explanations / reviews are in the Code Report');
  });

  it('codereport facts (0 AI)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-cr-'));
    try {
      const s = renderCodeReportFacts(root, turns);
      expect(s).toContain('## Files touched');
      expect(s).toContain('- src/a.ts (deleted)');
      expect(s).toContain('## Code answers in the Code Report (4 · 2 agreed)');
      expect(s).toContain('- ○ /codetest src/b.ts');
      expect(s).toContain('## Left out — you disagreed (1)');
      expect(s).not.toContain('use postgres');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Code Report — newest answer only + "file changed since"', () => {
  const at = (min: number) => new Date(Date.UTC(2026, 11, 21, 10, min)).toISOString();
  const code = (id: number, min: number, prompt: string, files: string[], status: Turn['status'] = 'OPEN', kind: Turn['kind'] = 'codeunderstand') =>
    turn(id, status, prompt, { kind, files, timestamp: at(min), capturedAt: at(min), answer: `ANSWER_${id}` });

  it('the same command on the same files keeps only the newest answer; others are titles', () => {
    const turns = [
      code(1, 0, '/codeunderstand src/app.js', ['src/app.js'], 'AGREED'),
      code(2, 10, '/codeunderstand ./src/app.js', ['./src/app.js']),           // same file, newer
      code(3, 20, '/codereview src/app.js', ['src/app.js'], 'OPEN', 'codereview'), // other command → kept
      code(4, 30, '/codeunderstand src/db.js', ['src/db.js']),                  // other file → kept
      code(5, 40, '/codeunderstand src/app.js', ['src/app.js'], 'DISAGREED'),   // rejected → not "newest"
    ];
    const m = buildReportModel(turns, 'p', new Date(), 'code');
    expect(m.itemCount).toBe(3);
    const md = renderMarkdownReport(m);
    expect(md).toContain('ANSWER_2');
    expect(md).not.toContain('ANSWER_1');
    expect(md).toContain('## Earlier answers (a newer one on the same files is above)');
    expect(m.olderTitles[0]).toContain('/codeunderstand src/app.js');
    expect(m.agreedCount).toBe(0); // the agreed one was replaced by a newer, undecided answer
    expect(m.counts.AGREED).toBe(0); // the count box matches what is printed
    expect(m.counts.OPEN).toBe(3);
    expect(buildReportModel(turns, 'p').codeCount).toBe(3);
  });

  it('flags answers whose files changed afterwards or were deleted (2-minute grace)', () => {
    const turns = [
      code(1, 0, '/codeunderstand a.js', ['a.js']),
      code(2, 0, '/codeunderstand b.js', ['b.js']),
      code(3, 0, '/codeunderstand c.js', ['c.js']),
    ];
    const t0 = Date.parse(at(0));
    const times: Record<string, number | null> = { 'a.js': t0 + 60_000, 'b.js': t0 + 10 * 60_000, 'c.js': null };
    const m = buildReportModel(turns, 'p', new Date(), 'code', { fileModified: f => times[f] });
    const items = m.sections.flatMap(s => s.items);
    expect(items.find(i => i.files![0] === 'a.js')!.changedFiles).toEqual([]);
    expect(items.find(i => i.files![0] === 'b.js')!.changedFiles).toEqual(['b.js']);
    expect(items.find(i => i.files![0] === 'c.js')!.deletedFiles).toEqual(['c.js']);
    const md = renderMarkdownReport(m);
    expect(md).toContain('> ⚠ b.js changed after this answer — it may describe older code.');
    expect(md).toContain('> ⚠ c.js no longer exists.');
  });

  it('end to end: a real file edited after the answer is flagged in the exported report and /codereport', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-stale-'));
    try {
      fs.writeFileSync(path.join(root, 'app.js'), 'x');
      fs.writeFileSync(path.join(root, 'old.js'), 'y');
      const past = new Date(Date.parse(at(0)) - 3_600_000);
      fs.utimesSync(path.join(root, 'old.js'), past, past);          // untouched since the answer
      const turns = [code(1, 0, '/codeunderstand app.js', ['app.js']), code(2, 0, '/codeunderstand old.js', ['old.js'])];
      const res = await exportReport(turns, root, 'md', 'out', 'code');
      const md = fs.readFileSync(res.file, 'utf8');
      expect(res.included).toBe(2);
      expect(md).toContain('app.js changed after this answer');
      expect(md).not.toContain('old.js changed');
      expect(renderCodeReportFacts(root, turns)).toContain('/codeunderstand app.js — app.js (');
      expect(renderCodeReportFacts(root, turns)).toMatch(/app\.js \(.*\) · ⚠ file changed since/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

