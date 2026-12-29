// What the AI did to the files for one answer: new files with their code, changed files with the lines out and in.
// It comes from the AI's own tool calls in Antigravity's transcript, and from the text that our hook kept right before
// the AI wrote. Nothing is guessed: when the old text of a file is not known, we say so.

import * as fs from 'fs';
import * as path from 'path';
import { isSecretFile, MAX_BYTES } from './codecheck/files';
import { beforeNotes, beforeText, Edit, readAnswerCode, TurnFile } from './codeStore';
import { DiffRow, lineDiff, toLines } from './lineDiff';
import { isSafeTranscriptPath, projectFiles } from './projectFiles';
import { okCalls, parseTranscript, TranscriptStep, WRITE_TOOLS } from './transcript';

export interface FileChange {
  path: string;
  /** 'written' = the chat does not tell whether the file existed before. */
  kind: 'new' | 'changed' | 'written';
  added: number;
  removed: number;
  rows: DiffRow[];
  /** Rows left out because the file is very long. */
  cut: number;
  /** A changed file whose old text is not in the chat: the new code is shown whole. */
  oldUnknown: boolean;
  /** Key files (.env ...) are named, but their text is never shown. */
  secret: boolean;
  /** The file on the disk compared with what the AI left. null = not known. */
  now: 'same' | 'different' | 'missing' | null;
}

const MAX_ROWS = 2000;
const MAX_ROWS_TOTAL = 12_000;

interface FileState { text: string | null }
interface Touched { abs: string; existed: boolean | null; before: string | null; after: string | null; edits: Edit[]; onlyEdits: boolean }

const norm = (s: string) => s.replace(/\r\n?/g, '\n');
const str = (v: unknown): string | null => (typeof v === 'string' ? norm(v) : null);
const keyOf = (p: string) => p.replace(/\\/g, '/').toLowerCase();
const pathOf = (args: Record<string, unknown>): string | null => {
  const p = args.Path ?? args.TargetFile ?? args.AbsolutePath;
  return typeof p === 'string' && p.trim() ? p.trim().replace(/^"|"$/g, '') : null;
};

/** The whole file, when a read shows all of it ("Showing lines 1-22 of 22"). */
function wholeFile(content: string | undefined): string | null {
  const m = /^Showing lines 1-(\d+) of (\d+)\r?\n/m.exec(content ?? '');
  if (!m || m[1] !== m[2]) return null;
  const text = norm(content!.slice(m.index + m[0].length));
  const lines = text.split('\n').length;
  return lines === +m[2] || lines === +m[2] + 1 ? text : null;
}

function editsOf(args: Record<string, unknown>, result: string | undefined): Edit[] {
  const list = Array.isArray(args.Edits) ? args.Edits : Array.isArray(args.ReplacementChunks) ? args.ReplacementChunks : [args];
  const at = list.length === 1 ? /starting at line (\d+)/.exec(result ?? '')?.[1] : undefined;
  const out: Edit[] = [];
  for (const e of list as Record<string, unknown>[]) {
    const from = str(e?.Target ?? e?.TargetContent), to = str(e?.Replacement ?? e?.ReplacementContent);
    if (from === null || to === null) continue;
    out.push({ from, to, all: e.AllowMultiple === true, line: at ? +at : typeof e.StartLine === 'number' ? e.StartLine : null });
  }
  return out;
}

function applyEdits(text: string | null, edits: Edit[]): string | null {
  for (const e of edits) {
    if (text === null || !e.from || !text.includes(e.from)) return null;
    text = e.all ? text.split(e.from).join(e.to) : text.replace(e.from, () => e.to);
  }
  return text;
}

/** The text before the first write of an answer, when our hook has seen it. */
type Seen = (abs: string) => { existed: boolean; text: string | null } | undefined;

/** Follows every file through the chat and returns those written in the turn that starts at `stepIndex`. */
function follow(steps: readonly TranscriptStep[], stepIndex: number, seen: Seen): Touched[] {
  const start = steps.findIndex(s => s.step_index === stepIndex && s.type === 'USER_INPUT');
  if (start === -1) return [];
  const next = steps.findIndex((s, i) => i > start && s.type === 'USER_INPUT' && s.source === 'USER_EXPLICIT');
  const known = new Map<string, FileState>();
  const touched = new Map<string, Touched>();
  for (const { index, name, args, result } of okCalls(steps.slice(0, next === -1 ? undefined : next))) {
    const abs = pathOf(args);
    if (!abs) continue;
    const key = keyOf(abs);
    let old = known.get(key);
    if (!WRITE_TOOLS.has(name)) {
      if (name === 'read_file' || name === 'view_file') known.set(key, { text: wholeFile(result?.content) ?? old?.text ?? null });
      continue;
    }
    // What the hook saw is newer than what the chat remembers: the user may have changed the file in between.
    const hook = index > start && !touched.has(key) ? seen(abs) : undefined;
    if (hook) old = hook.existed ? { text: hook.text === null ? null : norm(hook.text) } : undefined;
    const isEdit = name !== 'write_file' && name !== 'write_to_file';
    const edits = isEdit ? editsOf(args, result?.content) : [];
    let after: string | null;
    if (isEdit) after = edits.length ? applyEdits(old?.text ?? null, edits) : null;
    else {
      const content = str(args.Content ?? args.CodeContent);
      after = args.Append === true ? (old?.text != null && content !== null ? old.text + content : null) : content;
      if (args.Append === true && content !== null) edits.push({ from: '', to: content, all: false, line: null });
    }
    known.set(key, { text: after });
    if (index <= start) continue;
    let t = touched.get(key);
    if (!t) {
      // Without "Overwrite" the tool refuses to write over an existing file, so the file is new.
      const existed = hook ? hook.existed : old || isEdit ? true : args.Overwrite === true || args.Append === true ? null : false;
      t = { abs, existed, before: old?.text ?? null, after: null, edits: [], onlyEdits: true };
      touched.set(key, t);
    }
    t.after = after;
    t.edits.push(...edits);
    if (!edits.length) t.onlyEdits = false;
  }
  return [...touched.values()];
}

const allNew = (text: string): DiffRow[] => toLines(text).map((l, i) => ['+', null, i + 1, l]);

function editRows(edits: Edit[]): DiffRow[] {
  const out: DiffRow[] = [];
  for (const e of edits) {
    if (out.length) out.push(['@', null, null, '']);
    const shift = (n: number | null) => (n === null || e.line === null ? null : n + e.line - 1);
    for (const [k, a, b, s] of lineDiff(e.from, e.to)) out.push([k, shift(a), shift(b), s]);
  }
  return out;
}

/** The files of one answer with their old and new text. */
export function turnFiles(root: string, steps: readonly TranscriptStep[], stepIndex: number, chat?: string): TurnFile[] {
  const at = (s?: TranscriptStep) => Date.parse(s?.created_at ?? '');
  const startedAt = at(steps.find(s => s.step_index === stepIndex));
  const until = at(steps.find(s => s.step_index > stepIndex && s.type === 'USER_INPUT' && s.source === 'USER_EXPLICIT'));
  // Times in the chat are whole seconds.
  const notes = chat && !Number.isNaN(startedAt) ? beforeNotes(root, chat).filter(n => { const t = Date.parse(n.ts); return t >= startedAt - 1000 && !(t >= until); }) : [];
  const seen: Seen = abs => {
    const rel = projectFiles(root, [abs])[0], n = rel && notes.find(x => keyOf(x.file) === keyOf(rel));
    return n ? { existed: n.existed, text: beforeText(root, n) } : undefined;
  };
  const out: TurnFile[] = [];
  for (const t of follow(steps, stepIndex, seen)) {
    const rel = projectFiles(root, [t.abs])[0];
    if (!rel) continue;
    let existed = t.existed;
    // The chat does not tell: a file made before the question was there already.
    if (existed === null && !Number.isNaN(startedAt)) {
      try { const b = fs.lstatSync(path.join(root, rel)).birthtimeMs; if (b > 0) existed = b < startedAt - 1000; } catch { /* gone */ }
    }
    out.push({ path: rel, existed, before: existed === false ? null : t.before, after: t.after, edits: t.edits, onlyEdits: t.onlyEdits });
  }
  return out;
}

/** The text of a project file now. */
function onDisk(root: string, rel: string): { text: string | null; missing: boolean } {
  try {
    const st = fs.lstatSync(path.join(root, rel));
    return { text: st.isFile() && st.size <= MAX_BYTES ? norm(fs.readFileSync(path.join(root, rel), 'utf8')) : null, missing: false };
  } catch (err) { return { text: null, missing: (err as NodeJS.ErrnoException).code === 'ENOENT' }; }
}

/** Ready to show: rows, numbers, and whether the file is still the same. */
export function toChanges(root: string, files: readonly TurnFile[]): FileChange[] {
  let budget = MAX_ROWS_TOTAL;
  const out: FileChange[] = [];
  for (const t of files) {
    const secret = isSecretFile(t.path), disk = secret ? { text: null, missing: !fs.existsSync(path.join(root, t.path)) } : onDisk(root, t.path);
    let rows: DiffRow[], oldUnknown = false;
    if (t.existed === false) rows = t.after !== null ? allNew(t.after) : editRows(t.edits);
    else if (t.before !== null && t.after !== null) rows = lineDiff(t.before, t.after);
    else if (t.onlyEdits) rows = editRows(t.edits);
    else { rows = t.after !== null ? allNew(t.after) : editRows(t.edits); oldUnknown = t.existed === true; }

    const count = (k: string) => rows.reduce((n, r) => n + (r[0] === k ? 1 : 0), 0);
    const show = secret ? 0 : Math.min(rows.length, MAX_ROWS, budget);
    budget -= show;
    out.push({
      path: t.path, kind: t.existed === null ? 'written' : t.existed ? 'changed' : 'new', added: count('+'), removed: count('-'),
      rows: rows.slice(0, show).map(([k, a, b, s]) => [k, a, b, s.length > 500 ? `${s.slice(0, 500)}…` : s]),
      cut: secret ? 0 : rows.length - show, oldUnknown, secret,
      now: disk.missing ? 'missing' : disk.text === null || t.after === null ? null : disk.text.trimEnd() === t.after.trimEnd() ? 'same' : 'different',
    });
  }
  // Changed files first: there the user has something to compare.
  const order = { changed: 0, written: 1, new: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

export const fileChanges = (root: string, steps: readonly TranscriptStep[], stepIndex: number, chat?: string) => toChanges(root, turnFiles(root, steps, stepIndex, chat));

/** Our stored copy first, then Antigravity's chat log. null = neither is there, so there is nothing to show. */
export function answerFiles(root: string, turn: { id: string; sessionId: string; stepIndex: number }, transcriptPath: string | undefined): TurnFile[] | null {
  const kept = readAnswerCode(root, turn.id);
  if (kept) return kept;
  if (!isSafeTranscriptPath(transcriptPath)) return null;
  let text: string;
  try { text = fs.readFileSync(transcriptPath, 'utf8'); } catch { return null; }
  return turnFiles(root, parseTranscript(text), turn.stepIndex, turn.sessionId);
}

/** Files that earlier answers of the same chat wrote. An AI often sums up old work as well, and that is no lie. */
export function earlierFiles(root: string, turn: { id: string; sessionId: string; stepIndex: number }, turns: readonly { id: string; sessionId: string; stepIndex: number }[], transcriptPath: string | undefined): string[] | null {
  const older = turns.filter(t => t.sessionId === turn.sessionId && t.stepIndex < turn.stepIndex).sort((a, b) => b.stepIndex - a.stepIndex);
  if (older.length > 40) return null; // a very long chat: not looked up, so not known
  const out = new Set<string>();
  for (const t of older) {
    const files = answerFiles(root, t, transcriptPath);
    if (!files) return null;
    for (const f of files) out.add(f.path);
  }
  return [...out];
}
