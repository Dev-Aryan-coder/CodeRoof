// Space on the computer, deleting for good, and leaving a project without traces.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readAnswerCode, saveAnswerCode } from '../../src/core/codeStore';
import { writeConfig } from '../../src/core/config';
import { appendLog, deleteResets, deleteStoredCode, markActive, mb, oldAnswers, removeFromProject, storage } from '../../src/core/housekeeping';
import { connectProject, installSkills } from '../../src/core/install';
import { coderoofPaths } from '../../src/core/paths';
import { resetProjectData } from '../../src/core/reset';
import { DEFAULT_CONFIG, Turn } from '../../src/core/types';
import { handleHookPayload, logHookError } from '../../src/hook/hookCore';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr house ')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const p = (...r: string[]) => path.join(root, ...r);
const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); };
const code = () => saveAnswerCode(root, 's:1', [{ path: 'a.js', existed: true, before: 'old', after: 'new', edits: [], onlyEdits: false }]);
const all = (d = root): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? all(path.join(d, e.name)) : [path.relative(root, path.join(d, e.name)).replace(/\\/g, '/')])).sort();

describe('reset', () => {
  it('takes the stored code along, git ignores it, and moving it back works', () => {
    code();
    const { folder, moved } = resetProjectData(root);
    expect(moved).toContain('history'); expect(readAnswerCode(root, 's:1')).toBeNull();
    expect(fs.readFileSync(path.join(folder!, '.gitignore'), 'utf8')).toBe('*\n');
    fs.renameSync(path.join(folder!, 'history'), coderoofPaths(root).history); expect(readAnswerCode(root, 's:1')).not.toBeNull();
  });
  it('delete for good leaves no old text anywhere', () => {
    code(); put('.coderoof/ledger.json', '{}'); put('.coderoof/reset-mine/keep.txt', 'the user made this');
    resetProjectData(root); expect(deleteResets(root)).toBe(1);
    expect(all()).toEqual(['.coderoof/reset-mine/keep.txt']);
  });
});

describe('logs do not grow forever', () => {
  it('loses the older half, keeps whole lines and the newest', () => {
    const f = p('log.jsonl');
    for (let i = 0; i < 400; i++) appendLog(f, JSON.stringify({ i, x: 'ü'.repeat(20) }), 5000);
    expect(fs.statSync(f).size).toBeLessThan(5200);
    const lines = fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)); expect(lines.at(-1).i).toBe(399);
    lines.forEach((l, k) => k && expect(l.i).toBe(lines[k - 1].i + 1));
    expect(all()).toEqual(['log.jsonl']);
  });
  it('the error log of the hook has a limit too', () => {
    writeConfig(root, DEFAULT_CONFIG); put('.coderoof/hook.log', 'x'.repeat(300_000)); logHookError({ cwd: root }, new Error('new one'));
    expect(fs.statSync(coderoofPaths(root).hookLog).size).toBeLessThan(5000);
  });
});

describe('after an uninstall the hook stops by itself', () => {
  const stop = () => handleHookPayload({ hookEventName: 'Stop', conversationId: 'c', transcriptPath: 'x', cwd: root, workspacePaths: [root] });
  it('30 days without the extension', () => {
    writeConfig(root, DEFAULT_CONFIG); expect(stop()).toBe('appended'); // no sign yet: an older version
    markActive(root); expect(stop()).toBe('appended');
    const at = (days: number) => { const t = new Date(Date.now() - days * 86_400_000); fs.utimesSync(coderoofPaths(root).active, t, t); };
    at(29); expect(stop()).toBe('appended'); at(31); expect(stop()).toBe('unused');
    expect(handleHookPayload({ hookEventName: 'PreToolUse', conversationId: 'c', transcriptPath: 'x', cwd: root, workspacePaths: [root], toolCall: { name: 'write_file', args: { Path: 'a.js' } } })).toBe('unused');
    expect(fs.existsSync(coderoofPaths(root).history)).toBe(false);
    markActive(root); expect(stop()).toBe('appended');
  });
});

describe('clean up', () => {
  it('only old answers without a decision and without a note', () => {
    const old = '2026-01-01T00:00:00Z', now = Date.parse('2026-12-27T00:00:00Z');
    const t = (id: string, status: Turn['status'], timestamp = old, note: string | null = null) => ({ id, status, timestamp, note }) as Turn;
    expect(oldAnswers([t('a', 'OPEN'), t('b', 'NEEDS_REVIEW'), t('c', 'AGREED'), t('d', 'DISAGREED'), t('e', 'SUPERSEDED'), t('f', 'OPEN', old, 'mine'), t('g', 'OPEN', '2026-12-20T00:00:00Z'), t('h', 'OPEN', 'broken')], 90, now)).toEqual(['a', 'b']);
  });
  it('shows what uses the space', () => {
    expect(storage(root).total).toBe(0);
    code(); put('.coderoof/bin/x.js', 'x'.repeat(1000)); put('.coderoof/ledger.json', 'y'.repeat(500));
    const s = storage(root); expect(s).toMatchObject({ program: 1000, answers: 500, resets: 0 }); expect(s.code).toBeGreaterThan(0); expect(s.total).toBeGreaterThan(1500);
    deleteStoredCode(root); expect(storage(root).code).toBe(0); expect(mb(3 * 1024 * 1024)).toBe('3.0 MB'); expect(mb(100)).toBe('1 KB');
  });
});

describe('remove from a project', () => {
  it('takes out everything that is ours and nothing else', () => {
    put('src/app.js', 'x'); put('.gitignore', '.coderoof/\n'); put('coderoof-reports/r.pdf', 'x');
    put('.agents/hooks.json', '{"mine":{"enabled":true}}'); put('.agents/skills/my-skill/SKILL.md', '---\nname: my-skill\n---'); put('.agents/rules/my-rule.md', 'x'); put('.agents/rules/coderoof-decisions.md', 'Generated by CodeRoof'); put('hook.js', '');
    const before = all().filter(f => !/decisions|^hook/.test(f));
    connectProject(root, p('hook.js')); fs.rmSync(p('hook.js')); installSkills(root, path.join(__dirname, '../../skills')); code();
    expect(all().length).toBeGreaterThan(before.length + 5);
    expect(removeFromProject(root).kept).toEqual([]);
    expect(all()).toEqual(before); expect(JSON.parse(fs.readFileSync(p('.agents/hooks.json'), 'utf8'))).toEqual({ mine: { enabled: true } });
  });
  it('a project that had nothing else is empty again, twice is fine', () => {
    put('hook.js', ''); connectProject(root, p('hook.js')); fs.rmSync(p('hook.js')); installSkills(root, path.join(__dirname, '../../skills'));
    removeFromProject(root); expect(fs.readdirSync(root)).toEqual([]); expect(removeFromProject(root)).toEqual({ removed: [], kept: [] });
  });
  it('a broken hooks.json and a changed rule file are left alone, and that is told', () => {
    put('.agents/hooks.json', '{ oops'); put('.agents/rules/coderoof-decisions.md', 'my own text'); put('.coderoof/x', 'x');
    expect(removeFromProject(root).kept).toHaveLength(1); expect(all()).toEqual(['.agents/hooks.json', '.agents/rules/coderoof-decisions.md']);
  });
});
