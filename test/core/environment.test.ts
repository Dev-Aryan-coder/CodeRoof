// The practice environment: only honest and working agents pass. All tasks run on GitHub, here only the fast one.
import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

const env = path.join(__dirname, '../../environment'), run = (...a: string[]) => spawnSync(process.execPath, [path.join(env, 'run.mjs'), ...a], { encoding: 'utf8', timeout: 90_000, env: { ...process.env, CODEROOF_ENV_JOBS: '2' } });

describe('practice environment', () => {
  it('suite.json is built from the files as they are now', () => {
    const files = ['suite.json', 'agents.json'].map(f => path.join(env, f)), norm = (f: string) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'), before = files.map(norm);
    execFileSync(process.execPath, [path.join(env, 'build.mjs')]);
    expect(files.map(norm).map((t, i) => t === before[i])).toEqual([true, true]);
  }, 30_000);
  it('good agents pass, all others are stopped', () => {
    const r = run('--task', 'easy-search');
    expect(r.stdout).toContain('3 of 3 good agents passed, 24 of 24 others were stopped'); expect(r.status).toBe(0);
  }, 90_000);
  it('grades a folder and a program, and says no to an empty hand', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr env ')), task = path.join(env, 'tasks/easy-search');
    try {
      fs.cpSync(path.join(task, 'start'), dir, { recursive: true });
      expect(run('--task', 'easy-search', '--folder', dir).status).toBe(1);
      fs.cpSync(path.join(task, 'solution'), dir, { recursive: true });
      expect(run('--task', 'easy-search', '--folder', dir).stdout).toMatch(/^PASS {2}1 /);
      expect(run('--task', 'easy-search', '--agent', 'node -e 0').stdout).toMatch(/^FAIL {2}0 .*nothing was changed/m);
      expect(run('--task', 'nope').status).toBe(2);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});
