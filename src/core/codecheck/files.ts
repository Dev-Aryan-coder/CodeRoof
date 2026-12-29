// Which files a code command looks at. 0 AI, no network. Never reads secret files.

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

/** Folders never walked. */
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', 'target', 'bin', 'obj', '.next', '.nuxt',
  'coverage', '.coderoof', '.agents', '.agent', 'coderoof-reports', '.venv', 'venv', '__pycache__', '.gradle',
  '.idea', '.vscode', 'vendor',
]);

export const CODE_EXT = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.java', '.kt', '.kts', '.py', '.go', '.cs', '.c', '.h', '.cpp', '.hpp',
  '.cc', '.rb', '.php', '.swift', '.rs', '.scala', '.dart', '.vue', '.svelte', '.sql', '.html', '.css', '.scss',
]);

/** Biggest file we read. */
export const MAX_BYTES = 500 * 1024;
const MAX_WALK = 5000;
const DEFAULT_PICK = 15;

/** Secret files: never read, even when named explicitly. */
export function isSecretFile(rel: string): boolean {
  // Windows opens "server.key::$DATA" and "credentials.json." as the same file.
  const b = path.basename(rel.replace(/\\/g, '/')).toLowerCase().replace(/(?!^):.*$/, '').replace(/[. ]+$/, '');
  return b.startsWith('.env') || /\.(pem|key|p12|pfx|jks|keystore|crt|cer|der)$/.test(b) ||
    /^id_(rsa|dsa|ecdsa|ed25519)/.test(b) || b === 'credentials.json' || b.endsWith('.secrets') || b === '.npmrc';
}

export const isCodeFile = (rel: string) => CODE_EXT.has(path.extname(rel).toLowerCase()) && !isSecretFile(rel);

const toRel = (root: string, abs: string) => path.relative(root, abs).split(path.sep).join('/');

/** All code files in the project (relative, forward slashes), skipping build/vendor folders. */
export function walkProject(root: string, limit = MAX_WALK, accept: (rel: string) => boolean = isCodeFile): string[] {
  const out: string[] = [];
  const stack = [root];
  while (stack.length && out.length < limit) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) stack.push(path.join(dir, e.name));
      } else if (e.isFile()) {
        const rel = toRel(root, path.join(dir, e.name));
        if (accept(rel)) out.push(rel);
        if (out.length >= limit) break;
      }
    }
  }
  return out.sort();
}

/** The same walk in small steps, so that the editor stays usable meanwhile. */
export async function walkProjectSoft(root: string, limit: number, accept: (rel: string) => boolean, deadline = Infinity): Promise<{ files: string[]; complete: boolean }> {
  const out: string[] = [], stack = [root];
  while (stack.length && out.length < limit) {
    if (Date.now() > deadline) return { files: out.sort(), complete: false };
    // 16 folders at once: the disk works, the editor does not wait.
    const dirs = stack.splice(-16);
    const lists = await Promise.all(dirs.map(d => fs.promises.readdir(d, { withFileTypes: true }).catch(() => [] as fs.Dirent[])));
    lists.forEach((entries, i) => {
      for (const e of entries) {
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) stack.push(path.join(dirs[i], e.name)); } else if (e.isFile()) {
          const rel = toRel(root, path.join(dirs[i], e.name));
          if (accept(rel)) out.push(rel);
        }
      }
    });
  }
  return { files: out.sort().slice(0, limit), complete: !stack.length && out.length <= limit };
}

/** File names (small letters) → place, also in folders that are normally left out (.github, dist, vendor ...), but not in node_modules or .git. */
export async function allNames(root: string, limit = 60_000, deadline = Infinity): Promise<{ names: Map<string, string>; complete: boolean }> {
  const stack = [root], names = new Map<string, string>();
  while (stack.length) {
    if (names.size > limit || Date.now() > deadline) return { names, complete: false };
    const dirs = stack.splice(-16), lists = await Promise.all(dirs.map(d => fs.promises.readdir(d, { withFileTypes: true }).catch(() => [] as fs.Dirent[])));
    lists.forEach((entries, i) => {
      for (const e of entries) {
        if (e.isDirectory()) { if (!/^(?:node_modules|\.git|\.coderoof|__pycache__|site-packages)$/.test(e.name)) stack.push(path.join(dirs[i], e.name)); } else { const n = e.name.toLowerCase(); if (!names.has(n)) names.set(n, toRel(root, path.join(dirs[i], e.name))); }
      }
    });
  }
  return { names, complete: true };
}

export interface PickedFiles {
  files: string[];
  /** How they were chosen — shown to the user. */
  how: 'named' | 'git' | 'recent' | 'none';
  /** Named or found but left out (outside the project, secret, missing, not code, too big). */
  skipped: { file: string; why: string }[];
  /** Files over the default limit that were not checked. */
  more: number;
}

/** The settings of a project may name programs that git starts by itself. We only want to read. */
export const SAFE_GIT = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.untrackedCache=false'];

/** Files changed according to git (modified + new), or null when git/repo is not available. */
function gitChanged(root: string): string[] | null {
  try {
    const out = execFileSync('git', [...SAFE_GIT, '-C', root, 'status', '--porcelain', '--untracked-files=all'], {
      encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    });
    const top = execFileSync('git', [...SAFE_GIT, '-C', root, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    }).trim();
    return out.split(/\r?\n/).filter(l => l.length > 3 && l[0] !== 'D' && l[1] !== 'D').map(l => {
      let p = l.slice(3);
      if (p.includes(' -> ')) p = p.split(' -> ')[1];
      p = p.replace(/^"|"$/g, '');
      return toRel(root, path.resolve(top, p));
    }).filter(rel => !rel.startsWith('..'));
  } catch {
    return null;
  }
}

/** True when the file sits in node_modules, dist, .git … (git lists those too when there is no .gitignore). */
export function inSkippedDir(rel: string): boolean {
  return rel.split('/').slice(0, -1).some(d => SKIP_DIRS.has(d) || d.startsWith('.'));
}

export function usable(root: string, rel: string): string | null {
  const abs = path.resolve(root, rel);
  const r = toRel(root, abs);
  if (r.startsWith('..') || path.isAbsolute(r)) return 'outside the project';
  if (isSecretFile(r)) return 'secret file — never read';
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return 'not found';
  if (!isCodeFile(r)) return 'not a code file';
  if (fs.statSync(abs).size > MAX_BYTES) return 'bigger than 500 KB';
  return null;
}

/**
 * Named files → those (folders expand to the code files inside).
 * Nothing named → files changed in git; no git → files saved in the last 24 hours. Newest first, at most 15.
 */
export function pickFiles(root: string, named: string[], now = Date.now(), limit = DEFAULT_PICK): PickedFiles {
  const skipped: PickedFiles['skipped'] = [];
  if (named.length) {
    const files: string[] = [];
    for (const n of named) {
      const abs = path.resolve(root, n);
      if (fs.existsSync(abs) && fs.statSync(abs).isDirectory() && !toRel(root, abs).startsWith('..')) {
        const prefix = toRel(root, abs);
        files.push(...walkProject(root).filter(f => prefix === '' || f.startsWith(prefix + '/')));
        continue;
      }
      const why = usable(root, n);
      if (why) skipped.push({ file: n, why });
      else files.push(toRel(root, abs));
    }
    const uniq = [...new Set(files)];
    return { files: uniq.slice(0, limit * 2), how: 'named', skipped, more: Math.max(0, uniq.length - limit * 2) };
  }

  const fromGit = gitChanged(root);
  let candidates: string[];
  let how: PickedFiles['how'];
  if (fromGit && fromGit.length) {
    candidates = fromGit;
    how = 'git';
  } else {
    const dayAgo = now - 24 * 3600 * 1000;
    candidates = walkProject(root).filter(f => {
      try { return fs.statSync(path.join(root, f)).mtimeMs >= dayAgo; } catch { return false; }
    });
    how = 'recent';
  }
  const ok = candidates.filter(f => !inSkippedDir(f) && usable(root, f) === null);
  const mtime = (f: string) => { try { return fs.statSync(path.join(root, f)).mtimeMs; } catch { return 0; } };
  ok.sort((a, b) => mtime(b) - mtime(a));
  if (ok.length === 0) return { files: [], how: 'none', skipped, more: 0 };
  return { files: ok.slice(0, limit), how, skipped, more: Math.max(0, ok.length - limit) };
}
