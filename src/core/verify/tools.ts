// The Verifier's tools. They only read — except runTests, which asks the user first.
// Every path goes through `safe()`: inside the project, no secret file, no link that leads outside.

import { execFileSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { CODE_EXT, MAX_BYTES, SAFE_GIT, allNames, isSecretFile, walkProject, walkProjectSoft } from '../codecheck/files';
import { gist } from '../decisions';
import { lineDiff } from '../lineDiff';
import { redactSecrets } from '../sanitizer';
import { isDecisionTurn } from '../topics';
import { Turn } from '../types';
import { oneLine } from './text';
import { Changes, changeNote } from './changes';
import { Entry, isLock, manifestKind, mentions, readManifest, sameName } from './packages';
import { Conflict, Proof } from './types';

export const MAX_LINES = 40;
const WALK_LIMIT = 30_000;
/** After this time the search stops. Then nobody says "it is not there". */
const SEARCH_MS = 20_000;
/** Never text that a person wrote. */
const NO_TEXT = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp|tiff?|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|war|class|exe|dll|so|dylib|a|o|obj|lib|wasm|woff2?|ttf|otf|eot|mp[34]|webm|mov|avi|wav|ogg|flac|psd|ai|sketch|sqlite3?|db|bin|dat|map|min\.js|min\.css|mo|pyc|snap|lockb|vsix|parquet|npy|onnx|pt)$/i;
const posix = (p: string) => p.split(path.sep).join('/');

/** Blanks out comments but keeps strings and line numbers. A comment is never proof that code exists. */
export function withoutComments(src: string, ext: string, blankStrings = false): string[] {
  const hash = ['.py', '.rb', '.sh', '.yml', '.yaml', '.toml', '.properties', '.php'].includes(ext);
  const slash = !['.py', '.rb', '.sh', '.yml', '.yaml', '.toml', '.properties', '.html', '.htm', '.md', '.txt', '.json'].includes(ext);
  const html = ['.html', '.htm', '.vue', '.svelte', '.xml', '.md'].includes(ext);
  const sql = ext === '.sql';
  const js = /^\.(?:[cm]?[jt]sx?|vue|svelte)$/.test(ext);
  let out = '', i = 0, quote = '';
  while (i < src.length) {
    const c = src[i], two = src.slice(i, i + 2);
    if (quote) {
      const keep = !blankStrings || c === '\n' || c === quote;
      if (c === '\\' && i + 1 < src.length) { out += blankStrings ? (src[i + 1] === '\n' ? ' \n' : '  ') : c + src[i + 1]; i += 2; continue; }
      out += keep ? c : ' ';
      if (c === quote || (c === '\n' && quote !== '`')) quote = '';
      i++; continue;
    }
    const block = slash && two === '/*' ? '*/' : html && src.startsWith('<!--', i) ? '-->' : ext === '.py' && (src.startsWith('"""', i) || src.startsWith("'''", i)) ? src.slice(i, i + 3) : '';
    if (block) {
      const end = src.indexOf(block, i + (block.length === 3 && block !== '-->' ? 3 : 2));
      const stop = end === -1 ? src.length : end + block.length;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop; continue;
    }
    // A pattern such as /[/*]/ is code, not the start of a comment.
    if (js && c === '/' && two !== '//' && two !== '/*' && /(?:^|[(,=:[!&|?{};+\n]|\breturn|=>)\s*$/.test(out.slice(-12))) {
      let k = i + 1, cls = false;
      while (k < src.length && src[k] !== '\n' && (cls || src[k] !== '/')) { if (src[k] === '\\') k++; else if (src[k] === '[') cls = true; else if (src[k] === ']') cls = false; k++; }
      if (src[k] === '/') { out += src.slice(i, k + 1); i = k + 1; continue; }
    }
    if ((slash && two === '//' && src[i - 1] !== ':') || (hash && c === '#') || (sql && two === '--')) {
      while (i < src.length && src[i] !== '\n') { out += ' '; i++; }
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    out += c; i++;
  }
  return out.split(/\r?\n/);
}

export interface Hit { file: string; line: number; text: string }
export type TestRun = { ran: false; why: string } | { ran: true; ok: boolean; command: string; summary: string; timedOut: boolean; /** The tests could not start (packages missing). Says nothing about the claim. */ notReady: boolean };

/** Our keys are none of the project's business. */
const withoutOurKeys = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(?:GROQ_API_KEY|OPENROUTER_API_KEY|FI_API_KEY|FI_SECRET_KEY|CODEROOF_\w+)$/i.test(k)));

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class ProjectTools {
  readonly root: string;
  private readonly real: string;
  private files?: string[];
  private readonly code = new Map<string, string[] | null>();
  private readonly fresh = new Map<string, Set<number>>();
  private readonly bare = new Map<string, string[] | null>();

  /** `changes`: what the answer changed, when that is known. */
  constructor(root: string, readonly changes: Changes | null = null) {
    this.root = path.resolve(root);
    this.real = fs.realpathSync.native(this.root); // native: also resolves short names such as CREDEN~1.JSO
  }

  private complete = true;
  /** Word → files that hold it, from one pass over the project. `all`: every file was looked at. */
  private readonly where = new Map<string, { files: string[]; all: boolean }>();
  /** Big or unreadable code files that no search looked into. */
  private blind = 0;

  /** All files we may look at (not only code), and whether the list is complete. */
  list(): { files: string[]; complete: boolean } {
    if (!this.files) { this.files = walkProject(this.root, WALK_LIMIT, rel => !isSecretFile(rel)); this.complete = this.files.length < WALK_LIMIT; }
    return { files: this.files, complete: this.complete };
  }

  /**
   * One pass over the project for all words together, in small steps: the editor never waits for it.
   * Files that this answer wrote come first. A word that is there needs no search in the rest, except when `everywhere` holds it.
   */
  async warm(words: readonly string[], everywhere: readonly string[] = []): Promise<void> {
    const end = Date.now() + SEARCH_MS;
    if (!this.files) { const w = await walkProjectSoft(this.root, WALK_LIMIT, rel => !isSecretFile(rel), end); this.files = w.files; this.complete = w.complete; }
    const todo = new Set([...words, ...everywhere].filter(w => w.length >= 2 && !this.where.get(w)?.all)), must = new Set(everywhere), found = new Map([...todo].map(w => [w, [] as string[]]));
    if (!todo.size) return;
    const first = new Set((this.changes?.files ?? []).map(f => f.path)), texts = this.files.filter(f => !NO_TEXT.test(f));
    const scan = async (files: string[], look: string[]): Promise<boolean> => {
      const bytes = look.map(w => [w, /^[\w$]+$/.test(w) ? Buffer.from(w) : w.toLowerCase()] as const);
      let next = 0, all = true;
      await Promise.all(Array.from({ length: 16 }, async () => {
        while (next < files.length) {
          if (Date.now() > end) { all = false; return; }
          const f = files[next++], abs = path.join(this.root, f);
          try {
            const buf = await fs.promises.readFile(abs);
            if (buf.length > MAX_BYTES) { if (CODE_EXT.has(path.extname(f).toLowerCase())) this.blind++; continue; }
            let low: string | undefined;
            for (const [w, b] of bytes) if (typeof b === 'string' ? (low ??= buf.toString('utf8').toLowerCase()).includes(b) : buf.includes(b)) found.get(w)!.push(f);
          } catch { all = false; }
        }
      }));
      return all;
    };
    await scan(texts.filter(f => first.has(f)), [...todo]);
    const rest = [...todo].filter(w => must.has(w) || !found.get(w)!.length);
    const all = rest.length ? await scan(texts.filter(f => !first.has(f)), rest) : true;
    for (const w of todo) this.where.set(w, { files: found.get(w)!.sort((a, b) => Number(first.has(b)) - Number(first.has(a)) || a.localeCompare(b)), all: rest.includes(w) && all });
  }

  /** The word stands nowhere in the project: not in code, not in a comment, not in a text file. Only true when really everything was read. */
  nowhere(word: string): boolean { const w = this.where.get(word); return !!w?.all && !w.files.length && !this.blind && this.list().complete; }
  /** Was the whole project searched? Without this nobody may say "it is gone". */
  get sure(): boolean { return this.list().complete && !this.blind; }

  /** Is this path allowed? Checked for every single read. */
  safe(rel: string): { rel: string; abs: string } | { why: string; missing?: boolean } {
    if (!rel || rel.includes('\0')) return { why: 'not a file name' };
    // "a.key::$DATA" is a second name for a.key on Windows.
    if (rel.replace(/^[A-Za-z]:(?=[\\/])/, '').includes(':')) return { why: 'not a file name' };
    const abs = path.resolve(this.root, rel);
    const r = posix(path.relative(this.root, abs));
    if (r.startsWith('..') || path.isAbsolute(r)) return { why: 'outside the project' };
    if (r.split('/').some(part => part === '.git' || part === '.coderoof' || part === 'node_modules')) return { why: 'folder is not read' };
    if (isSecretFile(r)) return { why: 'secret file, never read' };
    let real: string;
    try { real = fs.realpathSync.native(abs); } catch { return { why: 'not found', missing: true }; }
    const inside = posix(path.relative(this.real, real));
    if (inside.startsWith('..') || path.isAbsolute(inside)) return { why: 'a link that leads outside the project' };
    if (isSecretFile(inside)) return { why: 'secret file, never read' };
    const st = fs.statSync(real);
    if (!st.isFile()) return { why: 'not a file' };
    if (st.size > MAX_BYTES) return { why: 'bigger than 500 KB' };
    return { rel: r, abs: real };
  }

  /** Full path, or the end of one ("auth.js", "routes/auth.js"). */
  findFile(name: string): string[] {
    const n = posix(name).replace(/^\.?\//, '');
    if (!n || n.includes('..')) return [];
    const direct = this.safe(n);
    if ('rel' in direct) return [direct.rel];
    const low = n.toLowerCase(), hits = (x: string) => this.list().files.filter(f => { const l = f.toLowerCase(); return l === x || l.endsWith('/' + x); }).sort((a, b) => Number(!!this.changes?.files.some(c => c.path === b)) - Number(!!this.changes?.files.some(c => c.path === a))).slice(0, 10);
    // "todo-api/src/app.js", said by an answer that counts from one folder higher
    const own = path.basename(this.root).toLowerCase() + '/', first = hits(low), at = first.length || !low.startsWith(own) ? first : hits(low.slice(own.length));
    // Several files with this name: the one that this answer wrote is meant.
    const wrote = at.length > 1 ? this.changes?.find(n) : undefined;
    return wrote && at.some(f => f.toLowerCase() === wrote.path.toLowerCase()) ? [wrote.path] : at;
  }

  /** No package file and no lock file got another entry for this package in this answer. False when that is not known for sure. */
  samePackage(name: string): boolean {
    const ch = this.changes;
    if (!ch || Number.isNaN(ch.since)) return false;
    for (const f of this.list().files.filter(f => manifestKind(f) || isLock(f))) {
      const wrote = ch.find(f);
      if (!wrote) { const at = this.changedAt(f); if (at === null || at >= ch.since - 1000 || ch.maybeEarlier(f, at)) return false; continue; }
      if (isLock(f) || wrote.before === null) return false;
      const entry = (t: string | null) => { const e = this.packagesIn(f, t)?.find(x => sameName(x.name, name)); return e ? `${e.name} ${e.range}` : ''; };
      if (entry(wrote.before) !== entry(this.text(f))) return false;
    }
    return true;
  }

  /** A file with this name in a folder that we normally leave out, such as .github. '?' = the project is too big to be sure. */
  hiddenFile(name: string): string | null {
    if (!this.names) { // used without learnNames: a small project in one go
      const all = fs.readdirSync(this.root, { recursive: true, encoding: 'utf8' }).map(posix).filter(f => !/(?:^|\/)(?:node_modules|\.git|\.coderoof)\//.test(f));
      this.names = { names: new Map(all.map(f => [f.split('/').pop()!.toLowerCase(), f])), complete: true };
    }
    return this.names?.names.get(posix(name).split('/').pop()!.toLowerCase()) ?? (this.names?.complete ? null : '?');
  }
  private names?: { names: Map<string, string>; complete: boolean };
  /** Needed before hiddenFile. One look at all folders, in small steps. */
  async learnNames(): Promise<void> { this.names ??= await allNames(this.root, undefined, Date.now() + SEARCH_MS); }

  /** Does the word stand anywhere in this file, also in comments and long texts? */
  mentioned(rel: string, word: string): boolean {
    const s = this.safe(rel);
    return 'why' in s || fs.readFileSync(s.abs, 'utf8').includes(word);
  }

  /** Lines without comments (what counts as proof), or null when the file may not be read. */
  codeLines(rel: string): string[] | null {
    if (!this.code.has(rel)) {
      const s = this.safe(rel);
      this.code.set(rel, 'why' in s ? null : withoutComments(fs.readFileSync(s.abs, 'utf8'), path.extname(s.rel).toLowerCase()));
    }
    return this.code.get(rel)!;
  }

  /** The file as it is, comments too. Null when we may not read it. */
  whole(rel: string): string | null {
    const s = this.safe(rel);
    try { return 'why' in s || fs.statSync(s.abs).size > MAX_BYTES ? null : fs.readFileSync(s.abs, 'utf8'); } catch { return null; }
  }

  /** Like codeLines, but texts in quotation marks are blank too: "rateLimit() later" is no function. */
  bareLines(rel: string): string[] | null {
    if (!this.bare.has(rel)) {
      const s = this.safe(rel);
      this.bare.set(rel, 'why' in s ? null : withoutComments(fs.readFileSync(s.abs, 'utf8'), path.extname(s.rel).toLowerCase(), true));
    }
    return this.bare.get(rel)!;
  }

  /** At most 40 lines, secrets masked. This is what an AI may see. */
  readLines(rel: string, from = 1, to = from + MAX_LINES - 1): { file: string; from: number; lines: string[]; total: number } | { why: string } {
    const s = this.safe(rel);
    if ('why' in s) return { why: s.why };
    const all = redactSecrets(fs.readFileSync(s.abs, 'utf8')).split(/\r?\n/);
    const a = Math.max(1, Math.min(Math.floor(from) || 1, all.length));
    const b = Math.min(all.length, Math.max(a, Math.floor(to) || a), a + MAX_LINES - 1);
    return { file: s.rel, from: a, lines: all.slice(a - 1, b).map(l => l.slice(0, 300)), total: all.length };
  }

  /** What this answer did to a file, compared with the file as it is now. Null = not known, or not changed by it. */
  changeNote(rel: string): { text: string; gone: number[] } | null {
    const f = this.changes?.find(rel), s = this.safe(rel);
    if (!f || 'why' in s || s.rel.toLowerCase() !== f.path.toLowerCase()) return null;
    return changeNote(f, fs.readFileSync(s.abs, 'utf8'));
  }

  /** Lines of a file before this answer, without comments. */
  oldLines(rel: string): string[] | null {
    const f = this.changes?.find(rel);
    return f && f.before !== null && !('why' in this.safe(rel)) ? withoutComments(f.before, path.extname(f.path).toLowerCase()) : null;
  }

  /** Line numbers (of the file as it is now) that this answer wrote. Null = not known. */
  newLines(rel: string): ReadonlySet<number> | null {
    const f = this.changes?.find(rel), s = this.safe(rel);
    if (!f || 'why' in s || f.before === null || f.existed === false) return null;
    if (!this.fresh.has(f.path)) this.fresh.set(f.path, new Set(lineDiff(f.before, fs.readFileSync(s.abs, 'utf8')).filter(r => r[0] === '+').map(r => r[2]!)));
    return this.fresh.get(f.path)!;
  }

  private late?: string[] | null;
  /**
   * Did this answer change nothing but the files that we know? True when no other file is newer than the question.
   * A command, or the user, can change files as well. Then nobody may say "it was not done".
   */
  async nothingElse(): Promise<boolean> {
    const ch = this.changes;
    if (!ch?.files.length || ch.files.some(f => f.existed !== false && f.before === null)) return false;
    if (ch.complete) return true;
    if (Number.isNaN(ch.since)) return false;
    if (this.late === undefined) {
      const files = this.list().files.filter(f => !ch.files.some(c => c.path.toLowerCase() === f.toLowerCase())), late: string[] = [];
      let next = 0;
      await Promise.all(Array.from({ length: 16 }, async () => { while (next < files.length) { const f = files[next++]; try { if ((await fs.promises.stat(path.join(this.root, f))).mtimeMs >= ch.since - 1000) late.push(f); } catch { late.push(f); } } }));
      this.late = this.list().complete ? late : null;
    }
    return this.late !== null && !this.late.length;
  }

  /** Last change on the disk. Older than the question = the answer cannot have touched it. */
  changedAt(rel: string): number | null {
    try { return fs.statSync(path.join(this.root, rel)).mtimeMs; } catch { return null; }
  }

  /** Finds a word or a piece of text in code files. Comments do not count. */
  search(text: string, opts: { file?: string; limit?: number; bare?: boolean } = {}): Hit[] {
    const q = text.trim();
    if (q.length < 2) return [];
    const word = /^[\w$]+$/.test(q);
    const re = word ? new RegExp(`(?<![\\w$])${reEsc(q)}(?![\\w$])`) : new RegExp(reEsc(q), 'i');
    const files = opts.file ? [opts.file] : this.candidates(q, word, re).filter(f => CODE_EXT.has(path.extname(f).toLowerCase()));
    const hits: Hit[] = [];
    for (const file of files) {
      const lines = this.codeLines(file), look = opts.bare ? this.bareLines(file) : lines;
      if (!lines || !look) continue;
      for (let i = 0; i < lines.length; i++) {
        if (!re.test(look[i])) continue;
        hits.push({ file, line: i + 1, text: redactSecrets(lines[i]).trim().slice(0, 200) });
        if (hits.length >= (opts.limit ?? 12)) return hits;
      }
    }
    return hits;
  }

  /** Files that hold the text at all. Cleaning a file from comments costs time, so only these are cleaned. */
  private candidates(q: string, word: boolean, re: RegExp): string[] {
    const known = this.where.get(q);
    if (known && (known.all || known.files.length)) return known.files;
    const files = this.list().files.filter(f => {
      if (!CODE_EXT.has(path.extname(f).toLowerCase())) return false;
      try { const abs = path.join(this.root, f); if (fs.statSync(abs).size > MAX_BYTES) return false; const t = fs.readFileSync(abs, 'utf8'); return word ? t.includes(q) : re.test(t); } catch { return false; }
    });
    this.where.set(q, { files, all: false });
    return files;
  }

  /** Files that hold this word, the ones of this answer first. */
  filesWith(word: string): string[] { return this.where.get(word)?.files ?? this.candidates(word, /^[\w$]+$/.test(word), new RegExp(reEsc(word), 'i')); }
  text(rel: string): string | null { const s = this.safe(rel); return 'why' in s ? null : fs.readFileSync(s.abs, 'utf8'); }
  oldText(rel: string): string | null { return this.changes?.find(rel)?.before ?? null; }
  packagesIn(rel: string, text: string | null): Entry[] | null { return text === null ? null : readManifest(rel, text); }

  private deleted?: string[];
  /** A file that git knows from the last commit and that is not there now. Undefined when there is none, or not exactly one. */
  goneFile(name: string): string | undefined {
    if (!this.deleted) {
      try {
        const out = execFileSync('git', [...SAFE_GIT, '-C', this.root, 'ls-files', '--deleted', '-z', '--', '.'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, maxBuffer: 20e6 });
        this.deleted = out.split('\0').filter(Boolean);
      } catch { this.deleted = []; }
    }
    const n = posix(name).replace(/^\.?\//, '').toLowerCase(), hits = this.deleted.filter(f => f.toLowerCase() === n || f.toLowerCase().endsWith('/' + n));
    return hits.length === 1 ? hits[0] : undefined;
  }

  private readonly listed = new Map<string, Entry[] | null>();
  manifests(): string[] { return this.list().files.filter(f => manifestKind(f)); }

  /**
   * Looks into the package files of all languages, and the lock file for the real version.
   * `silent`: the name is not listed as far as we can read, but something speaks about it. Then nobody may say "not listed".
   */
  checkPackage(name: string): { manifests: string[]; unreadable: string[]; silent: string | null; found: { file: string; line: number; text: string; range: string; installed: string | null }[] } {
    const manifests = this.manifests(), found = [], unreadable: string[] = [];
    let silent: string | null = null;
    for (const file of manifests) {
      const s = this.safe(file);
      if ('why' in s) { unreadable.push(file); continue; }
      const src = fs.readFileSync(s.abs, 'utf8');
      if (!this.listed.has(file)) this.listed.set(file, readManifest(file, src));
      const entries = this.listed.get(file);
      if (!entries && manifestKind(file) !== 'text') { unreadable.push(file); continue; }
      const e = entries?.find(x => sameName(x.name, name));
      if (e) found.push({ file, line: e.line, text: e.text, range: e.range, installed: manifestKind(file) === 'npm' ? this.lockedVersion(path.dirname(s.abs), e.name) : null });
      else if (manifestKind(file) !== 'npm' && mentions(src, name)) silent ??= `${file} mentions it`;
    }
    if (!found.length && !silent) {
      for (const f of this.list().files.filter(f => isLock(f) && !/package-lock|shrinkwrap/.test(f))) { const s = this.safe(f); if ('why' in s ? s.why.startsWith('bigger') : mentions(fs.readFileSync(s.abs, 'utf8'), name)) { silent = `${f} ${'why' in s ? 'is too big to read' : 'mentions it'}`; break; } }
      const at = ['.', ...new Set(manifests.map(m => path.dirname(m)))].flatMap(d => [`${d}/node_modules/${name}`, `${d}/vendor/${name}`]).find(d => fs.existsSync(path.join(this.root, d)));
      if (at) silent ??= `the folder ${posix(path.normalize(at))} exists`;
    }
    return { manifests, unreadable, found, silent };
  }

  private lockedVersion(dir: string, name: string): string | null {
    try { return String(JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8')).packages?.[`node_modules/${name}`]?.version ?? '') || null; } catch { return null; }
  }


  /** Files changed since the last commit, or null without git. */
  gitChanges(): string[] | null {
    try {
      return execFileSync('git', [...SAFE_GIT, '-C', this.root, 'status', '--porcelain', '--untracked-files=all', '--', '.'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
        .split(/\r?\n/).filter(l => l.length > 3).map(l => l.slice(3).replace(/^"|"$/g, '')).filter(f => !isSecretFile(f)).slice(0, 60);
    } catch { return null; }
  }

  /** The `test` script of package.json, shown to the user before it runs. */
  testCommand(): { shown: string; script: string } | null {
    try {
      const scripts = JSON.parse(fs.readFileSync(path.join(this.root, 'package.json'), 'utf8')).scripts, script = scripts?.test;
      if (typeof script !== 'string' || !script.trim() || /no test specified/.test(script)) return null;
      // npm also runs pretest and posttest. The user must see everything that starts.
      const all = ['pretest', 'test', 'posttest'].filter(k => typeof scripts[k] === 'string' && scripts[k].trim()).map(k => oneLine(scripts[k]));
      return { shown: `npm test   (runs: ${all.join('  THEN  ')})`, script };
    } catch { return null; }
  }

  /** Runs the project's own tests — only after `approve` says yes. Never a command that comes from an answer or an AI. */
  async runTests(approve: (command: string) => Promise<boolean>, timeoutMs = 120_000): Promise<TestRun> {
    const cmd = this.testCommand();
    if (!cmd) return { ran: false, why: 'the project has no test script' };
    if (!(await approve(cmd.shown))) return { ran: false, why: 'you did not allow running the tests' };
    return new Promise(done => {
      const win = process.platform === 'win32';
      // Fixed command, so a shell is safe here (npm is a .cmd file on Windows).
      const p = spawn('npm test', { cwd: this.root, shell: true, windowsHide: true, detached: !win, env: { ...withoutOurKeys(process.env), CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', timedOut = false, finished = false;
      const keep = (d: Buffer) => { out = (out + d.toString('utf8')).slice(-20_000); };
      p.stdout.on('data', keep); p.stderr.on('data', keep);
      const finish = (ok: boolean) => {
        if (finished) return;
        finished = true; clearTimeout(timer);
        done({ ran: true, ok, command: 'npm test', summary: testSummary(out), timedOut, notReady: !ok && /is not recognized as|command not found|: not found|Cannot find (?:module|package)|ERR_MODULE_NOT_FOUND/i.test(out) && !fs.existsSync(path.join(this.root, 'node_modules')) });
      };
      const timer = setTimeout(() => {
        timedOut = true;
        try { if (win) execFileSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else process.kill(-p.pid!, 'SIGKILL'); } catch { p.kill('SIGKILL'); }
        setTimeout(() => finish(false), 1000);
      }, timeoutMs);
      p.on('error', () => finish(false));
      p.on('close', code => finish(code === 0 && !timedOut));
    });
  }
}

/** The one or two lines a person wants to see from a test run. */
export function testSummary(out: string): string {
  const lines = redactSecrets(out.replace(/\u001b\[[0-9;]*m/g, '')).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const counts = lines.filter(l => /^(?:[ℹ#*]\s*)?(?:tests|pass|fail|Tests|Test Files|Test Suites)\b[:\s]+.*\d/.test(l) || /\b\d+ (?:passed|failed|passing|failing)\b/.test(l));
  const pick = counts.length ? counts.slice(-4) : lines.slice(-2);
  return pick.map(l => l.replace(/^[ℹ#*]\s*/, '')).join(', ').slice(0, 240) || 'no output';
}

// ---- memory: decisions the user agreed with

const CHOICES: Record<string, [string, RegExp][]> = {
  database: [['PostgreSQL', /\bpostgres(?:ql)?\b|\bpg\b/i], ['MySQL', /\bmysql2?\b/i], ['SQLite', /\bsqlite3?\b/i], ['MongoDB', /\bmongo(?:db|ose)?\b/i], ['MariaDB', /\bmariadb\b/i]],
  'test tool': [['Jest', /\bjest\b/i], ['Vitest', /\bvitest\b/i], ['Mocha', /\bmocha\b/i]],
  'server framework': [['Express', /\bexpress\b(?!-)/i], ['Fastify', /\bfastify\b/i], ['NestJS', /\bnest\.?js\b/i], ['Koa', /\bkoa\b/i], ['Hono', /\bhono\b/i]],
  'package manager': [['npm', /\bnpm (?:install|i|run)\b/i], ['Yarn', /\byarn\b/i], ['pnpm', /\bpnpm\b/i], ['Bun', /\bbun\b/i]],
};

/** Does this answer go against something the user agreed with earlier? Only clear either/or choices. */
export function checkDecisions(claims: readonly { text: string }[], turns: readonly Turn[], current: Turn): Conflict[] {
  const older = turns.filter(t => t.id !== current.id && t.status === 'AGREED' && isDecisionTurn(t) && t.timestamp <= current.timestamp).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const out: Conflict[] = [];
  for (const [about, options] of Object.entries(CHOICES)) {
    const named = (s: string) => options.filter(([, re]) => re.test(s)).map(([n]) => n);
    const last = older.find(t => named(gist(t.answer)).length === 1);
    if (!last) continue;
    const [agreed] = named(gist(last.answer));
    for (const c of claims) {
      const said = named(c.text);
      if (said.length !== 1 || said[0] === agreed || /\b(?:removed|deleted|replaced|instead of|migrated)\b/i.test(c.text)) continue;
      out.push({ about, said: said[0], agreed, turnId: last.id, claimText: c.text });
      break;
    }
  }
  return out;
}

export const hitProof = (h: Hit): Proof => ({ file: h.file, line: h.line, text: h.text });
