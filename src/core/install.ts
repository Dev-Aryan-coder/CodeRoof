// "Connect Project": sets up .coderoof/ and registers the Stop hook in .agents/hooks.json.

import * as fs from 'fs';
import { readConfig, writeConfig } from './config';
import { coderoofPaths } from './paths';

export const HOOK_GROUP = 'coderoof';
/** Names of our own earlier test hooks, removed on connect. */
const LEGACY_GROUPS = ['coderoof-spike'];

export interface ConnectResult {
  configCreated: boolean;
  hooksJsonCreated: boolean;
  hookScript: string;
}

/** Command Antigravity runs. Absolute path + forward slashes, because the hook's cwd is .agents/. */
export function hookCommand(hookScriptPath: string): string {
  return `node "${hookScriptPath.replace(/\\/g, '/')}"`;
}

export function connectProject(projectRoot: string, bundledHookJs: string): ConnectResult {
  const p = coderoofPaths(projectRoot);

  // 1. Config (keep existing settings if already connected).
  const configCreated = !fs.existsSync(p.config);
  writeConfig(projectRoot, readConfig(projectRoot));

  // 2. Hook script.
  fs.mkdirSync(p.binDir, { recursive: true });
  fs.copyFileSync(bundledHookJs, p.hookScript);

  // 3. Merge .agents/hooks.json — never drop the user's other hooks.
  fs.mkdirSync(p.agentsDir, { recursive: true });
  const hooksJsonCreated = !fs.existsSync(p.hooksJson);
  let hooks: Record<string, unknown> = {};
  if (!hooksJsonCreated) {
    const raw = fs.readFileSync(p.hooksJson, 'utf8');
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      hooks = parsed;
    } catch (err) {
      throw new Error(`.agents/hooks.json is not valid JSON (${String(err)}). Fix or remove it, then connect again.`);
    }
  }
  for (const g of LEGACY_GROUPS) delete hooks[g];
  // Format verified in Phase 0: the command goes directly on each event entry.
  hooks[HOOK_GROUP] = {
    enabled: true,
    Stop: [{ type: 'command', command: hookCommand(p.hookScript), timeout: 10 }],
  };
  fs.writeFileSync(p.hooksJson, JSON.stringify(hooks, null, 2) + '\n');

  return { configCreated, hooksJsonCreated, hookScript: p.hookScript };
}

/** True if .gitignore exists and doesn't already ignore .coderoof/ */
export function gitignoreNeedsEntry(projectRoot: string): boolean {
  const gi = `${projectRoot}/.gitignore`;
  if (!fs.existsSync(gi)) return false;
  return !fs.readFileSync(gi, 'utf8').split(/\r?\n/).some(l => /^\/?\.coderoof\/?$/.test(l.trim()));
}

export function addGitignoreEntry(projectRoot: string): void {
  const gi = `${projectRoot}/.gitignore`;
  const text = fs.readFileSync(gi, 'utf8');
  fs.appendFileSync(gi, `${text.endsWith('\n') || text === '' ? '' : '\n'}.coderoof/\n`);
}
