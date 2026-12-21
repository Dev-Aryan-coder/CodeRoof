import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeConfig } from '../../src/core/config';
import { connectProject, hookCommand } from '../../src/core/install';
import { coderoofPaths } from '../../src/core/paths';
import { DEFAULT_CONFIG } from '../../src/core/types';
import { handleHookPayload } from '../../src/hook/hookCore';

const realStop = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/antigravity/hook-Stop.json'), 'utf8'));
const realPre = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/antigravity/hook-PreInvocation.json'), 'utf8'));

let root: string;
const payload = (base: object) => ({ ...base, cwd: root, workspacePaths: [root] });
const inbox = () => (fs.existsSync(coderoofPaths(root).inbox) ? fs.readFileSync(coderoofPaths(root).inbox, 'utf8') : '');

beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-hook-')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('handleHookPayload', () => {
  it('does nothing when the project is not connected', () => {
    expect(handleHookPayload(payload(realStop))).toBe('not-connected');
  });

  it('appends one inbox line for a real Stop payload (no answer text stored in the inbox)', () => {
    writeConfig(root, DEFAULT_CONFIG);
    expect(handleHookPayload(payload(realStop))).toBe('appended');
    const lines = inbox().trim().split('\n');
    expect(lines).toHaveLength(1);
    const e = JSON.parse(lines[0]);
    expect(e.conversationId).toBe(realStop.conversationId);
    expect(e.transcriptPath).toBe(realStop.transcriptPath);
    expect(e.fullyIdle).toBe(true);
    expect(lines[0]).not.toContain('REST API');
  });

  it('ignores PreInvocation (fires per model call)', () => {
    writeConfig(root, DEFAULT_CONFIG);
    expect(handleHookPayload(payload(realPre))).toBe('ignored-event');
    expect(inbox()).toBe('');
  });

  it('respects recording: false', () => {
    writeConfig(root, { ...DEFAULT_CONFIG, recording: false });
    expect(handleHookPayload(payload(realStop))).toBe('recording-off');
    expect(inbox()).toBe('');
  });
});

describe('connectProject', () => {
  it('creates config + hook, keeps other hooks, removes the old spike hook', () => {
    const hooksJson = coderoofPaths(root).hooksJson;
    fs.mkdirSync(path.dirname(hooksJson), { recursive: true });
    fs.writeFileSync(hooksJson, JSON.stringify({ 'my-linter': { enabled: true }, 'coderoof-spike': { enabled: false } }));
    const fakeHook = path.join(root, 'fake-hook.js');
    fs.writeFileSync(fakeHook, '// hook');

    const res = connectProject(root, fakeHook);
    expect(res.configCreated).toBe(true);
    const hooks = JSON.parse(fs.readFileSync(hooksJson, 'utf8'));
    expect(hooks['my-linter']).toEqual({ enabled: true });
    expect(hooks['coderoof-spike']).toBeUndefined();
    expect(hooks.coderoof.Stop[0]).toEqual({ type: 'command', command: hookCommand(res.hookScript), timeout: 10 });
    expect(hooks.coderoof.Stop[0].command).not.toContain('\\');
    expect(fs.existsSync(res.hookScript)).toBe(true);
  });

  it('refuses to overwrite an invalid hooks.json', () => {
    const hooksJson = coderoofPaths(root).hooksJson;
    fs.mkdirSync(path.dirname(hooksJson), { recursive: true });
    fs.writeFileSync(hooksJson, '{ oops');
    const fakeHook = path.join(root, 'fake-hook.js');
    fs.writeFileSync(fakeHook, '');
    expect(() => connectProject(root, fakeHook)).toThrow(/not valid JSON/);
    expect(fs.readFileSync(hooksJson, 'utf8')).toBe('{ oops');
  });
});

describe('built dist/hook.js (end-to-end, run like Antigravity does)', () => {
  const built = path.join(__dirname, '../../dist/hook.js');
  it.skipIf(!fs.existsSync(built))('reads stdin, appends to inbox, exits 0 quickly', () => {
    writeConfig(root, DEFAULT_CONFIG);
    const started = Date.now();
    execFileSync(process.execPath, [built], {
      input: JSON.stringify(payload(realStop)),
      cwd: path.join(root),
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(inbox().trim().split('\n')).toHaveLength(1);
  });

  it.skipIf(!fs.existsSync(built))('exits 0 on garbage input', () => {
    execFileSync(process.execPath, [built], { input: 'garbage' });
  });
});
