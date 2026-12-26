// "Connect Project": sets up .coderoof/ and registers our hooks in .agents/hooks.json.

import * as fs from 'fs';
import * as path from 'path';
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

/** Stop: the command stands directly in the list (verified in Phase 0). PreToolUse: with a matcher on the tool name. */
const hookGroup = (script: string, enabled = true) => ({
  enabled,
  Stop: [{ type: 'command', command: hookCommand(script), timeout: 10 }],
  PreToolUse: [{ matcher: 'write_file|edit_file', hooks: [{ type: 'command', command: hookCommand(script), timeout: 5 }] }],
});

/** Projects connected by an older version get the new hook too. Only our own group, and never when it is missing or broken. */
export function updateHooks(projectRoot: string): boolean {
  const p = coderoofPaths(projectRoot);
  let hooks: Record<string, unknown>;
  try { hooks = JSON.parse(fs.readFileSync(p.hooksJson, 'utf8')); } catch { return false; }
  const own = hooks?.[HOOK_GROUP] as { enabled?: boolean; PreToolUse?: unknown } | undefined;
  if (!own || typeof own !== 'object' || own.PreToolUse) return false;
  hooks[HOOK_GROUP] = hookGroup(p.hookScript, own.enabled !== false);
  fs.writeFileSync(p.hooksJson, JSON.stringify(hooks, null, 2) + '\n');
  return true;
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
  hooks[HOOK_GROUP] = hookGroup(p.hookScript);
  fs.writeFileSync(p.hooksJson, JSON.stringify(hooks, null, 2) + '\n');

  return { configCreated, hooksJsonCreated, hookScript: p.hookScript };
}

/**
 * Copies the hook and the command-line tool from the extension's dist/ into <project>/.coderoof/bin/.
 * Run on connect and on every start, so an updated extension also updates the project's copies.
 * The CLI needs pdfkit's font-metric files next to it (bin/data/).
 */
export function installTools(projectRoot: string, distDir: string): { cli: boolean; skills: SkillsResult } {
  const p = coderoofPaths(projectRoot);
  fs.mkdirSync(p.binDir, { recursive: true });
  fs.copyFileSync(path.join(distDir, 'hook.js'), p.hookScript);
  // The extension ships skills/ next to dist/.
  const skills = installSkills(projectRoot, path.join(distDir, '..', 'skills'));
  const cli = path.join(distDir, 'cli.js');
  const data = path.join(distDir, 'data');
  if (!fs.existsSync(cli) || !fs.existsSync(data)) return { cli: false, skills };
  fs.copyFileSync(cli, p.cliScript);
  const trace = path.join(distDir, 'trace.js');
  if (fs.existsSync(trace)) fs.copyFileSync(trace, path.join(p.binDir, 'trace.js'));
  fs.mkdirSync(p.cliDataDir, { recursive: true });
  for (const f of fs.readdirSync(data)) fs.copyFileSync(path.join(data, f), path.join(p.cliDataDir, f));
  return { cli: true, skills };
}

export interface SkillsResult {
  /** Written or updated (CodeRoof's own). */
  installed: string[];
  /** Left alone because the user already has a different skill with that name. */
  skipped: string[];
}

/** Our SKILL.md files carry `publisher: coderoof`, so we can update ours and never touch the user's. */
export function isCoderoofSkill(skillMd: string): boolean {
  return /^\s*publisher:\s*coderoof\s*$/m.test(skillMd);
}

/** Copies each skills/<name>/SKILL.md into <project>/.agents/skills/<name>/ — merge, never overwrite the user's own skills. */
export function installSkills(projectRoot: string, sourceDir: string): SkillsResult {
  const res: SkillsResult = { installed: [], skipped: [] };
  if (!fs.existsSync(sourceDir)) return res;
  const target = coderoofPaths(projectRoot).skillsDir;
  for (const name of fs.readdirSync(sourceDir)) {
    const src = path.join(sourceDir, name, 'SKILL.md');
    if (!fs.existsSync(src)) continue;
    const dest = path.join(target, name, 'SKILL.md');
    const content = fs.readFileSync(src, 'utf8');
    if (fs.existsSync(dest)) {
      const existing = fs.readFileSync(dest, 'utf8');
      if (!isCoderoofSkill(existing)) { res.skipped.push(name); continue; }
      if (existing === content) { res.installed.push(name); continue; }
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
    res.installed.push(name);
  }
  return res;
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
