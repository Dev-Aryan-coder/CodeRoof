// The old and new code of files that the AI changed. Kept in .coderoof/history/ on this computer, never sent.
//   objects/<sha256>.gz   one text, stored once however often it is used
//   before/<chat>.jsonl   what a file held right BEFORE the AI wrote to it (from the PreToolUse hook)
//   answers/<answer>.json which files an answer changed, from which text to which
//   seen/<answer>.json    the files that a code answer explains, as they were at that time
// Only Node built-ins: the hook uses this file too.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { isSecretFile, MAX_BYTES } from './codecheck/files';

/** All stored code together. The oldest answers go first. */
export const MAX_STORE_BYTES = 50 * 1024 * 1024;
const BEFORE_DAYS = 7;
const FRESH_MS = 10 * 60_000;
const HASH = /^[a-f0-9]{64}$/;

export interface Edit { from: string; to: string; all: boolean; line: number | null }
/** One file of one answer. `before`/`after` null = not known, or (with existed false) not there. */
export interface TurnFile { path: string; existed: boolean | null; before: string | null; after: string | null; edits: Edit[]; onlyEdits: boolean }
interface StoredFile { path: string; existed: boolean | null; before: string | null; after: string | null; edits: Edit[]; onlyEdits: boolean }
export interface BeforeNote { file: string; hash: string | null; existed: boolean; ts: string }

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const dirOf = (root: string, ...p: string[]) => path.join(root, '.coderoof', 'history', ...p);
const answerFile = (root: string, id: string) => dirOf(root, 'answers', `${sha(id)}.json`);

/** Makes the folder. It ignores itself for git, so stored code never lands in a repository. */
function open(root: string, sub: string): string {
  const dir = dirOf(root, sub), ignore = dirOf(root, '.gitignore');
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n');
  return dir;
}

function writeWhole(file: string, data: string | Buffer): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  try { fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); if (!fs.existsSync(file)) throw e; }
}

function putText(root: string, text: string): string | null {
  if (Buffer.byteLength(text) > MAX_BYTES) return null;
  const hash = sha(text), file = path.join(open(root, 'objects'), `${hash}.gz`);
  if (fs.existsSync(file)) { const now = new Date(); try { fs.utimesSync(file, now, now); } catch { /* only its age */ } } else writeWhole(file, zlib.gzipSync(text));
  return hash;
}

function getText(root: string, hash: string | null): string | null {
  if (!hash || !HASH.test(hash)) return null;
  try {
    const text = zlib.gunzipSync(fs.readFileSync(dirOf(root, 'objects', `${hash}.gz`)), { maxOutputLength: MAX_BYTES * 2 }).toString('utf8');
    return sha(text) === hash ? text : null; // a damaged copy is no proof
  } catch { return null; }
}

// ---- before the AI writes (hook)

/** Keeps the text that a file holds now. False = nothing kept (outside the project, key file, too big, not text). */
export function noteBefore(root: string, chat: string, file: string, now = new Date()): boolean {
  const abs = path.resolve(root, file), rel = path.relative(root, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.replace(/^[A-Za-z]:/, '').includes(':')) return false;
  if (rel.split('/').some(p => /^(?:\.git|\.coderoof|node_modules)$/i.test(p)) || isSecretFile(rel)) return false;
  let hash: string | null = null, existed = true;
  try {
    const real = fs.realpathSync.native(abs), inside = path.relative(fs.realpathSync.native(root), real);
    if (inside.startsWith('..') || path.isAbsolute(inside) || isSecretFile(inside)) return false;
    const st = fs.statSync(real);
    if (!st.isFile()) return false;
    if (st.size <= MAX_BYTES) {
      const text = fs.readFileSync(real, 'utf8');
      if (!text.includes('\0')) hash = putText(root, text);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return false;
    existed = false;
  }
  const note: BeforeNote = { file: rel, hash, existed, ts: now.toISOString() };
  fs.appendFileSync(path.join(open(root, 'before'), `${sha(chat)}.jsonl`), JSON.stringify(note) + '\n');
  return true;
}

export function beforeNotes(root: string, chat: string): BeforeNote[] {
  let text: string;
  try { text = fs.readFileSync(dirOf(root, 'before', `${sha(chat)}.jsonl`), 'utf8'); } catch { return []; }
  const out: BeforeNote[] = [];
  for (const line of text.split('\n')) {
    try { const n = JSON.parse(line) as BeforeNote; if (typeof n.file === 'string' && typeof n.ts === 'string') out.push(n); } catch { /* half a line */ }
  }
  return out;
}
export const beforeText = (root: string, n: BeforeNote) => getText(root, n.hash);

// ---- after an answer

export const hasAnswerCode = (root: string, id: string) => fs.existsSync(answerFile(root, id));

export function saveAnswerCode(root: string, id: string, files: readonly TurnFile[]): void {
  const stored: StoredFile[] = files.map(f => {
    if (isSecretFile(f.path)) return { path: f.path, existed: f.existed, before: null, after: null, edits: [], onlyEdits: f.onlyEdits };
    const before = f.before === null ? null : putText(root, f.before), after = f.after === null ? null : putText(root, f.after);
    // With both texts the single edits are not needed.
    return { path: f.path, existed: f.existed, before, after, edits: before && after ? [] : f.edits, onlyEdits: f.onlyEdits };
  });
  open(root, 'answers');
  writeWhole(answerFile(root, id), JSON.stringify({ v: 1, id, files: stored }));
}

export function readAnswerCode(root: string, id: string): TurnFile[] | null {
  try {
    const o = JSON.parse(fs.readFileSync(answerFile(root, id), 'utf8')) as { id: string; files: StoredFile[] };
    if (o.id !== id || !Array.isArray(o.files)) return null;
    const files = o.files.map(f => ({ ...f, before: getText(root, f.before), after: getText(root, f.after), edits: Array.isArray(f.edits) ? f.edits : [] }));
    // A copy that is gone: better the chat log than half the truth.
    return files.some((f, i) => (o.files[i].before && f.before === null) || (o.files[i].after && f.after === null)) ? null : files;
  } catch { return null; }
}

export const hasSeenCode = (root: string, id: string) => fs.existsSync(dirOf(root, 'seen', `${sha(id)}.json`));
/** Keeps the files that an explanation or a review is about, so that its line numbers stay right when the code changes later. */
export function saveSeenCode(root: string, id: string, files: readonly { path: string; text: string }[]): void {
  const stored = files.filter(f => !isSecretFile(f.path)).map(f => ({ path: f.path, hash: putText(root, f.text) })).filter(f => f.hash);
  if (stored.length) { open(root, 'seen'); writeWhole(dirOf(root, 'seen', `${sha(id)}.json`), JSON.stringify({ v: 1, id, files: stored })); }
}
export function readSeenCode(root: string, id: string): { path: string; text: string }[] | null {
  try {
    const o = JSON.parse(fs.readFileSync(dirOf(root, 'seen', `${sha(id)}.json`), 'utf8')) as { id: string; files: { path: string; hash: string }[] };
    if (o.id !== id) return null;
    return o.files.flatMap(f => { const text = getText(root, f.hash); return text === null ? [] : [{ path: String(f.path), text }]; });
  } catch { return null; }
}

/** The user deleted the answer: its code goes too. */
export function forgetAnswerCode(root: string, id: string, tidy = true): void {
  fs.rmSync(answerFile(root, id), { force: true });
  fs.rmSync(dirOf(root, 'seen', `${sha(id)}.json`), { force: true });
  if (tidy) tidyCode(root, MAX_STORE_BYTES, true);
}

/** Deletes old notes, then the oldest answers until all fits, then texts that nobody needs. */
export function tidyCode(root: string, max = MAX_STORE_BYTES, always = false): void {
  const list = (sub: string) => {
    try { return fs.readdirSync(dirOf(root, sub)).map(n => { const p = dirOf(root, sub, n), s = fs.statSync(p); return { n, p, size: s.size, at: s.mtimeMs }; }); } catch { return []; }
  };
  const now = Date.now();
  let changed = always;
  const notes = list('before').filter(f => { const old = now - f.at > BEFORE_DAYS * 86_400_000; if (old) { fs.rmSync(f.p, { force: true }); changed = true; } return !old; });
  const objects = list('objects'), size = new Map(objects.map(o => [o.n.slice(0, 64), o.size]));
  let total = objects.reduce((n, o) => n + o.size, 0);
  if (total <= max && !changed) return;

  const used = new Map<string, number>(); // how many need this text
  const use = (h: unknown, d: number) => { if (typeof h === 'string') used.set(h, (used.get(h) ?? 0) + d); };
  for (const f of notes) for (const line of fs.readFileSync(f.p, 'utf8').split('\n')) { try { use(JSON.parse(line).hash, 1); } catch { /* half a line */ } }
  const answers = [...list('answers'), ...list('seen')].sort((a, b) => a.at - b.at).map(a => {
    let hashes: unknown[] = [];
    try { hashes = (JSON.parse(fs.readFileSync(a.p, 'utf8')).files as (StoredFile & { hash?: string })[]).flatMap(f => [f.before, f.after, f.hash]); } catch { /* damaged */ }
    hashes.forEach(h => use(h, 1));
    return { ...a, hashes };
  });
  for (const o of objects) if (!used.get(o.n.slice(0, 64))) total -= o.size;
  const evicted = new Set<unknown>();
  for (const a of answers) {
    if (total <= max) break;
    fs.rmSync(a.p, { force: true });
    for (const h of a.hashes) { evicted.add(h); use(h, -1); if (typeof h === 'string' && used.get(h) === 0) total -= size.get(h) ?? 0; }
  }
  // A text written just now may belong to a note or an answer that another window is still writing.
  for (const o of objects) if (!used.get(o.n.slice(0, 64)) && (always || now - o.at > FRESH_MS || evicted.has(o.n.slice(0, 64)))) fs.rmSync(o.p, { force: true });
}
