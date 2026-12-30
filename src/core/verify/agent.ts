// The agent: for claims that our own code cannot decide, an AI reads the project with tools.
//   plan   the program reads the most likely places first
//   think  one request: the AI finds claims that our rules missed, gives verdicts, or asks for tools
//   tools  at most 8 calls and a time limit. All of them only read. Then it thinks again, at most 3 times
//   gate   every ✅ and ❌ must point to a real place that was read (gate.ts), and a second, separate question must agree
// Anything that goes wrong ends in "cannot check", never in a guess.

import { redactSecrets, stripCodeBlocks } from '../sanitizer';
import { AiError, Asker } from './ai';
import { NEGATED, PROMISE, extractClaims, labelsOnly } from './claims';
import { AiAnswer, aiResult, checkClaim, confirmPlace, oldCode, saysDone, wordsOf } from './gate';
import { CHECK_SYSTEM, JUDGE_SYSTEM, checkPrompt, judgePrompt } from './prompt';
import { MAX_LINES, ProjectTools } from './tools';
import { Claim, ClaimResult, Proof, Step, VerdictKind } from './types';

/** Small enough for free plans: about 100 requests a day and 8000 tokens a minute for each model. */
export const LIMITS = { toolCalls: 8, rounds: 3, batch: 10, batches: 3, claims: 50, seenChars: 13_000, answerChars: 5000, judgeChars: 11_000, files: 5, whole: 4 };
/** For an AI without such small limits. It can read whole files, so it has to guess less. */
const ROOMY: typeof LIMITS = { toolCalls: 12, rounds: 3, batch: 20, batches: 3, claims: 60, seenChars: 120_000, answerChars: 12_000, judgeChars: 90_000, files: 12, whole: 30 };

export type RunStep = <T>(name: string, kind: 'CHAIN' | 'TOOL' | 'GUARDRAIL' | 'LLM', fn: (content: (input?: string, output?: string) => void) => Promise<{ value: T; info: Step['info'] }>) => Promise<T>;

export interface AgentInput { answer: string; results: ClaimResult[]; tools: ProjectTools; ai: Asker; step: RunStep }
export interface AgentOutput { results: ClaimResult[]; toolCalls: number; stopped: string | null }

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 1 ? Math.floor(Number(v)) : undefined);
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
/** Same words? Models often change the kind of quotation marks. */
const flat = (s: string) => labelsOnly(s).replace(/[`'"‘’“”*_\s]+/g, ' ').trim().toLowerCase();

/** What stands in the request right now. A line that was pushed out for length counts as NOT read. */
export class Reading {
  private parts: { text: string; lines: string[] }[] = [];
  constructor(private readonly tools: ProjectTools, private readonly max: number = LIMITS.seenChars) {}
  get full() { return this.size > this.max * .7; }
  get shown(): ReadonlySet<string> { return new Set(this.parts.flatMap(p => p.lines)); }
  get size() { return this.parts.reduce((n, p) => n + p.text.length + 2, 0); }
  read(file: string, from?: number, to?: number): boolean {
    const r = this.tools.readLines(file, from, to);
    if ('why' in r) { this.note(`### ${file}: ${r.why}`); return false; }
    this.note(`### ${r.file} (${r.total} lines)\n${r.lines.map((l, i) => `${r.from + i}: ${l}`).join('\n')}`, r.lines.flatMap((l, i) => (l.trim() ? [`${r.file}:${r.from + i}`] : [])));
    return true;
  }
  note(text: string, lines: string[] = []): void {
    if (this.parts.some(p => p.text === text)) return;
    this.parts.push({ text, lines });
    while (this.parts.length > 1 && this.size > this.max) this.parts.shift();
  }
  /** Which lines are new and which are gone. */
  change(file: string): boolean {
    const c = this.tools.changeNote(file);
    if (c) this.note(c.text, c.gone.map(n => `old:${this.tools.changes!.find(file)!.path}:${n}`));
    return !!c;
  }
  hits(q: string): boolean {
    const h = this.tools.search(q);
    this.note(`### search "${q}"\n${h.length ? h.map(x => `${x.file}:${x.line}: ${x.text}`).join('\n') : 'nothing found (comments are not searched)'}`, h.map(x => `${x.file}:${x.line}`));
    return h.length > 0;
  }
  text() { return this.parts.map(p => p.text).join('\n\n'); }
}

const STOP = new Set('added adds using with from that this into when which their there were have been also only now the and for every all new file files function code return returns sets set todos todo project claim updated created mounted test tests'.split(' '));
/** Words of a claim that may stand in the code. Names in backticks first. */
export function keywords(text: string): string[] {
  const clean = labelsOnly(text);
  const ticks = [...clean.matchAll(/`([^`\n]+)`/g)].flatMap(m => m[1].match(/[A-Za-z_$][\w$-]{2,}/g) ?? []);
  const words = clean.replace(/`[^`]*`/g, ' ').match(/[A-Za-z][A-Za-z-]{4,}|\b\d{3,}\b/g) ?? [];
  return [...new Set([...ticks, ...words])].filter(w => !STOP.has(w.toLowerCase())).slice(0, 6);
}

/** The program looks first: small files completely, big ones around the words of the claim. Often this is already enough. */
function firstLook(claims: Claim[], answer: string, tools: ProjectTools, reading: Reading, lim: typeof LIMITS): string[] {
  const looked: string[] = [];
  const wrote = tools.changes?.files.filter(f => !('why' in tools.safe(f.path))) ?? [];
  if (wrote.length) reading.note(`### Files that this answer wrote\n${wrote.slice(0, 25).map(f => `${f.path} (${f.existed === false ? 'new' : f.existed ? 'changed' : 'written'})`).join('\n')}`);
  // The lines that this answer wrote come first, with a little code around them. Most claims are about them.
  for (const f of wrote.slice(0, lim.files + 1)) {
    if (reading.size > lim.seenChars * .6) break;
    const total = tools.codeLines(f.path)?.length ?? 0, fresh = f.existed === false ? [1] : [...(tools.newLines(f.path) ?? [])].sort((a, b) => a - b);
    if (!total) continue;
    reading.change(f.path);
    let end = 0;
    for (const l of fresh.slice(0, 200)) if (l > end) { const from = Math.max(end + 1, l - 6); end = Math.min(total, from + MAX_LINES - 1); reading.read(f.path, from, end); if (reading.size > lim.seenChars * .6) break; }
  }
  const place = (c: Claim) => { const f = tools.findFile(c.file ?? c.hint ?? ''); return f.length === 1 ? f[0] : null; };
  const open = (file: string, words: string[]) => {
    if (looked.includes(file) || looked.length >= lim.files) return;
    const total = tools.codeLines(file)?.length;
    // Never push out what was read before: the best places come first.
    if (!total || reading.full) return;
    looked.push(file);
    reading.change(file);
    if (total <= MAX_LINES * lim.whole && (lim.whole > 4 || new Set(claims.map(place)).size <= 2) || total <= MAX_LINES * 2) { for (let l = 1; l <= total; l += MAX_LINES) reading.read(file, l, l + MAX_LINES - 1); return; }
    const at = [...new Set(words.flatMap(w => tools.search(w, { file, limit: 2 })).map(h => Math.floor(h.line / 30)))].slice(0, 3);
    for (const block of at.length ? at : [0]) reading.read(file, block * 30 - 4, block * 30 + 35);
  };
  // Files that the answer names come first, also when no rule found a claim about them.
  const named = [...answer.matchAll(/[\w@./-]+\.[a-z]{1,5}\b/gi)].map(m => tools.findFile(m[0].replace(/^.*?((?:[\w@.-]+\/)*[\w@.-]+)$/, '$1'))).filter(f => f.length === 1).map(f => f[0]);
  // All words of the claims about one file together, so that the right parts of a long file are read.
  // A link names the exact file. With a small AI there is no room for all of them.
  if (lim.whole > 4) for (const c of claims) for (const l of c.links ?? []) { const f = tools.findFile(l); if (f.length === 1) open(f[0], keywords(c.text)); }
  for (const c of claims) { const f = place(c); if (f) open(f, claims.filter(x => place(x) === f).flatMap(x => (x.name ? [x.name.split('.').pop()!] : []).concat(keywords(x.text).slice(0, 2)))); }
  for (const c of claims) if (!place(c)) for (const w of keywords(c.text).slice(0, 4)) { const h = tools.search(w, { limit: 3 })[0]; if (h) { open(h.file, keywords(c.text)); break; } }
  for (const f of named) if (/\.(?:[cm]?[jt]sx?|py|java|kt|go|cs|rb|php|rs|vue|svelte|sql|html?|s?css|json)$/.test(f)) open(f, keywords(answer));
  return looked;
}

function useTool(o: Record<string, unknown>, tools: ProjectTools, reading: Reading): { tool: string; found: boolean } | null {
  switch (o.tool) {
    case 'read_lines': { const f = tools.findFile(str(o.file))[0] ?? str(o.file); return { tool: 'read_lines', found: reading.read(f, num(o.from), num(o.to)) }; }
    case 'search_code': { const q = str(o.text ?? o.query, 80); return { tool: 'search_code', found: reading.hits(q) }; }
    case 'find_file': { const f = tools.findFile(str(o.name ?? o.file)); reading.note(`### find_file "${str(o.name ?? o.file)}"\n${f.join('\n') || 'no such file'}`); return { tool: 'find_file', found: f.length > 0 }; }
    case 'check_package': { const p = tools.checkPackage(str(o.name)); reading.note(`### package "${str(o.name)}"\n${p.found.map(x => `${x.file}:${x.line} ${x.text}`).join('\n') || 'not listed'}`); return { tool: 'check_package', found: p.found.length > 0 }; }
    case 'git_changes': { const g = tools.gitChanges(); reading.note(`### changed since the last commit\n${g ? g.join('\n') || 'nothing' : 'no git here'}`); return { tool: 'git_changes', found: !!g?.length }; }
    case 'read_changes': { const f = tools.findFile(str(o.file))[0] ?? str(o.file), found = reading.change(f); if (!found) reading.note(`### ${f}: not changed by this answer, or not known`); return { tool: 'read_changes', found }; }
    default: return null;
  }
}

/** A claim that the AI found. It may only point at words that really stand in the answer. */
function takeClaim(x: Record<string, unknown>, whole: string, results: readonly ClaimResult[], tools: ProjectTools): Claim | null {
  const quote = str(x.quote, 300), q = flat(quote);
  if (q.length < 12 || !whole.includes(q) || NEGATED.test(quote)) return null; // invented, changed, or "I did not run the tests"
  if (results.some(r => { const k = flat(r.claim.text); return k.includes(q) || (q.includes(k) && k.length > q.length * .6); })) return null;
  if (results.length >= LIMITS.claims) return null;
  const own = extractClaims(quote, { root: tools.root })[0], named = tools.findFile(str(x.file));
  const file = own?.file ?? (named.length === 1 ? named[0] : undefined);
  return { ...(own ?? { kind: file ? 'code' : 'other' }), ...(file ? { file } : {}), id: `C${results.length + 1}`, text: quote, foundBy: 'ai' };
}

/** Test runs, files that may not be read, and big promises that no code can prove: never a question for the AI. */
const forAi = (r: ClaimResult, tools: ProjectTools) => r.verdict === 'unknown' && !['tests', 'untouched', 'only'].includes(r.claim.kind) && !PROMISE.test(r.claim.text) && !(r.claim.file && 'why' in tools.safe(r.claim.file) && !tools.findFile(r.claim.file).length);

export async function runAgent(input: AgentInput): Promise<AgentOutput> {
  const { tools, ai, step } = input, lim = ai.roomy ? ROOMY : LIMITS;
  const results = [...input.results], asked = new Set<string>();
  // Links hold the full path on this computer (with the user's name). Only the label is sent.
  const text = redactSecrets(labelsOnly(stripCodeBlocks(input.answer))).slice(0, lim.answerChars), whole = flat(text);
  let toolCalls = 0, stopped: string | null = null;
  const put = (r: ClaimResult) => { results[results.findIndex(x => x.claim.id === r.claim.id)] = r; };
  // Claims about the same file together, so that the AI can read this file completely. The file with the most claims first.
  const next = () => {
    const todo = results.filter(r => forAi(r, tools) && !asked.has(r.claim.id)).map(r => r.claim), size = new Map<string, number>(), key = (c: Claim) => c.file ?? c.hint ?? '';
    for (const c of todo) size.set(key(c), (size.get(key(c)) ?? 0) + 1);
    const order = [...size.keys()].filter(Boolean).sort((a, b) => size.get(b)! - size.get(a)!);
    const first = order.slice(0, 2), rest = !order.length || todo.filter(c => first.includes(key(c))).length < lim.batch / 2;
    return [...first.flatMap(f => todo.filter(c => key(c) === f)), ...(rest ? todo.filter(c => !first.includes(key(c))) : [])].slice(0, lim.batch);
  };

  for (let b = 1; b <= lim.batches && !stopped; b++) {
    const claims = next();
    // The AI looks for more claims only when our rules found few. Long answers have enough.
    const search = b === 1 && results.length < lim.batch;
    if (!claims.length && !search) break;
    for (const c of claims) asked.add(c.id);
    const batch = [...claims], answers = new Map<string, Record<string, unknown>>(), reading = new Reading(tools, lim.seenChars - (search ? Math.min(text.length, 5000) : 0));
    const only = await tools.nothingElse();
    try {
      await step('verify.plan', 'CHAIN', async () => { await tools.warm([...new Set(batch.flatMap(c => [...(c.name ? [c.name.split('.').pop()!] : []), ...keywords(c.text)]))]); const looked = firstLook(batch, search ? text : '', tools, reading, lim); return { value: null, info: { claims: batch.length, files: looked.length } }; });
      for (let round = 1; round <= lim.rounds; round++) {
        const todo = batch.filter(c => !answers.has(c.id)), find = search && round === 1, last = round === lim.rounds || toolCalls >= lim.toolCalls;
        if (!todo.length && !find) break;
        const o = await step('verify.think', 'LLM', async content => {
          const q = checkPrompt({ answer: find ? text : null, claims: todo.map(c => ({ id: c.id, text: labelsOnly(c.text).slice(0, 300), file: c.file ?? c.hint })), files: tools.list().files.slice(0, ai.roomy ? 400 : 60), seen: reading.text(), last, changes: !!tools.changes?.files.length, only });
          const value = await ai.ask('check claims', CHECK_SYSTEM, q, { maxTokens: 2400 });
          content(q, JSON.stringify(value));
          return { value, info: { ...ai.last, batch: b, round, more: find ? list(value.more).length : 0, answers: list(value.answers).length, tools: last ? 0 : list(value.tools).length } };
        });

        const ids = new Map<string, string>(); // N1 of the AI → C9 of ours
        if (find) for (const x of list(o.more).slice(0, 8)) {
          const claim = takeClaim(x, whole, results, tools);
          if (!claim) continue;
          const need = wordsOf([claim]);
          await tools.warm(need.words, need.everywhere); await tools.learnNames();
          const own = checkClaim(claim, tools); // our own check first: where it can decide, the AI has no say
          ids.set(str(x.id), claim.id); results.push(own); asked.add(claim.id);
          if (forAi(own, tools)) batch.push(claim);
        }
        for (const a of list(o.answers)) { const id = ids.get(str(a.id)) ?? str(a.id); if (!answers.has(id) || answers.get(id)!.verdict === 'unknown') answers.set(id, a); }

        const wanted = last ? [] : list(o.tools).slice(0, Math.min(4, lim.toolCalls - toolCalls));
        if (!wanted.length) break;
        // It wants to read on: what it did not know may be open again.
        for (const [id, a] of answers) if (a.verdict === 'unknown') answers.delete(id);
        for (const w of wanted) await step('verify.tool', 'TOOL', async () => {
          toolCalls++;
          if (w.tool === 'search_code') await tools.warm([str(w.text ?? w.query, 80)]);
          const used = useTool(w, tools, reading);
          if (!used) reading.note('### That was no known tool.');
          return { value: null, info: { tool: used?.tool ?? 'unknown', found: used?.found ?? false } };
        });
      }
    } catch (e) {
      if (!(e instanceof AiError)) throw e;
      stopped = e.message;
    }
    // What was answered before a stop still goes through the gate.
    try {
      const open = await decide(batch, answers, reading, input, put, only);
      // One more question costs too much with a free plan. With the own AI it is worth it.
      if (ai.roomy && open.length && !stopped) await settle(open, reading, input, put, only);
    } catch (e) {
      if (!(e instanceof AiError)) throw e;
      stopped ??= e.message;
    }
  }
  if (!stopped) for (const c of results.filter(r => forAi(r, tools) && !asked.has(r.claim.id))) put({ ...c, reason: `${c.reason} (The answer is long. The AI did not look at this one.)` });
  return { results, toolCalls, stopped };
}

interface Waiting { claim: Claim; verdict: 'supported' | 'wrong'; why: string; proof: Proof; /** Proof is that no changed line does it. */ notDone?: boolean }

/** "It was not done" needs that every change of this answer is known and stands in the request. Returns what is missing. */
function notDone(claim: Claim, reading: Reading, tools: ProjectTools, only: boolean): string | null {
  if (!saysDone(claim.text)) return 'the sentence does not say that something was done now.';
  if (/\b(?:removed|deleted|dropped|took out|(?:hata|nikal)\s+(?:diya|diye|di))\b/i.test(claim.text)) return 'something that was taken out cannot be seen in new lines.';
  if (!only) return 'it is not known whether something else was changed.';
  for (const f of tools.changes!.files) {
    const lines = tools.codeLines(f.path), fresh = f.existed === false ? lines?.map((_l, i) => i + 1) : [...(tools.newLines(f.path) ?? [])];
    if (!lines || !fresh) return `the changes in ${f.path} cannot be read.`;
    const unseen = fresh.find(n => lines[n - 1]?.trim() && !reading.shown.has(`${f.path}:${n}`));
    if (unseen) return `the AI did not see line ${unseen} of ${f.path}.`;
  }
  return null;
}
/** For the second reader: all changed lines, with nothing else around that could hide them. */
function changesFor(tools: ProjectTools): string {
  return `This answer changed ONLY what stands here, nothing else in the whole project:\n` + tools.changes!.files.map(f => { const lines = tools.codeLines(f.path) ?? [], fresh = f.existed === false ? lines.map((_l, i) => i + 1) : [...(tools.newLines(f.path) ?? [])]; return `### ${f.path} (${f.existed === false ? 'new file' : 'new lines only'})\n${fresh.filter(n => lines[n - 1]?.trim()).map(n => `${n}: ${lines[n - 1].trimEnd()}`).join('\n') || 'only lines were taken out'}`; }).join('\n\n');
}

/** The code for the second reader, each line only once: all that the first one saw of these files, or (when that is too long) the parts around the places. */
function codeFor(waiting: Waiting[], tools: ProjectTools, shown?: ReadonlySet<string>): string {
  const want = new Map<string, Set<number>>();
  for (const w of waiting) {
    const lines = tools.codeLines(w.proof.file!)!, set = want.get(w.proof.file!) ?? new Set<number>(), at = w.proof.line;
    if (shown) lines.forEach((l, i) => { if (l.trim() && shown.has(`${w.proof.file}:${i + 1}`)) set.add(i); });
    for (let i = at ? Math.max(0, at - 16) : 0; i < Math.min(lines.length, at ? at + 15 : 240); i++) if (lines[i].trim()) set.add(i);
    want.set(w.proof.file!, set);
  }
  const all = (file: string, set: Set<number>) => tools.codeLines(file)!.every((l, i) => !l.trim() || set.has(i));
  return [...want].map(([file, set]) => `### ${file}${all(file, set) ? ' (complete file)' : ' (only a part)'}\n${redactSecrets([...set].sort((a, b) => a - b).map(i => `${i + 1}: ${tools.codeLines(file)![i].trimEnd()}`).join('\n'))}`).join('\n\n');
}

/** The gate: real place first, then the second reader. Only then ✅ or ❌. */
async function decide(claims: Claim[], answers: ReadonlyMap<string, Record<string, unknown>>, reading: Reading, { tools, ai, step }: AgentInput, put: (r: ClaimResult) => void, only = false): Promise<Open[]> {
  const open: Open[] = [], said2 = new Map<string, string>();
  const waiting: Waiting[] = [], lim = ai.roomy ? ROOMY : LIMITS;
  await step('verify.gate', 'GUARDRAIL', async () => {
    let refused = 0;
    for (const claim of claims) {
      const o = answers.get(claim.id);
      if (!o) continue;
      const why = redactSecrets(str(o.why, 160)).replace(/\s+/g, ' '), verdict = String(o.verdict ?? '') as VerdictKind;
      if (verdict !== 'supported' && verdict !== 'wrong') { put(aiResult(claim, 'unknown', `The AI read the code and could not decide${why ? `: ${why}` : '.'}`)); open.push({ claim, why, votes: [] }); continue; }
      if (verdict === 'wrong' && o.not_done === true) {
        const missing = notDone(claim, reading, tools, only);
        if (missing) { refused++; open.push({ claim, why, votes: ['wrong'], missing: undefined }); put({ ...aiResult(claim, 'unknown', `Not accepted: ${missing}`), lean: 'wrong' }); } else waiting.push({ claim, verdict, why: why || 'No changed line does this.', proof: { text: `all changes of this answer were read (${tools.changes!.files.map(f => f.path).slice(0, 4).join(', ')}), none does this` }, notDone: true });
        continue;
      }
      const a: AiAnswer = { verdict, file: str(o.file) || claim.file || claim.hint, line: num(o.line), quote: str(o.quote, 400), absent: verdict === 'wrong' && o.absent === true, old: o.old === true };
      const place = verdict === 'wrong' && a.absent && UNTOUCHED.test(labelsOnly(claim.text)) ? { why: 'missing code does not prove this.' } : confirmPlace(a, tools, reading.shown);
      const line = 'proof' in place ? place.proof.line : undefined, stale = verdict === 'supported' && 'proof' in place && line ? oldCode(claim, place.proof.file!, line, place.to ?? line, tools) : null;
      if ('why' in place || stale) { refused++; open.push({ claim, why, votes: [verdict], proof: 'proof' in place ? place.proof : undefined, missing: a.file }); put({ ...aiResult(claim, 'unknown', `Not accepted: ${stale ?? ('why' in place ? place.why : '')}`, 'proof' in place ? [place.proof] : []), lean: verdict }); } else waiting.push({ claim, verdict, why, proof: place.proof });
    }
    return { value: null, info: { confirmed: waiting.length, refused } };
  });

  // Usually one request for all. Only when the code is too long, more.
  const groups: Waiting[][] = [], undone = waiting.filter(w => w.notDone);
  const placed = waiting.filter(w => !w.notDone);
  const notes = (g: Waiting[], room: number) => {
    let out = '';
    for (const f of new Set(g.map(w => w.proof.file!))) { const c = tools.changeNote(f)?.text; if (c && out.length + c.length + 2 <= room) out += `${c}\n\n`; }
    return out;
  };
  const code = (g: Waiting[]) => { if (g[0].notDone) return redactSecrets(changesFor(tools)).slice(0, lim.judgeChars); const c = codeOf(g); return notes(g, lim.judgeChars - c.length) + c; };
  const codeOf = (g: Waiting[]) => { const all = codeFor(g, tools, reading.shown); return all.length <= lim.judgeChars ? all : codeFor(g, tools).slice(0, lim.judgeChars); };
  for (const w of placed) { const g = groups[groups.length - 1]; if (g && codeFor([...g, w], tools).length <= lim.judgeChars) g.push(w); else groups.push([w]); }
  // Too much to show means that nobody can say "it is not there".
  if (undone.length && changesFor(tools).length <= lim.judgeChars) groups.push(undone);
  const agreed = new Set<string>();
  try {
    for (const g of groups) {
      let ask = g;
      // A claim that it says nothing about was forgotten, not refused. It is asked once more.
      for (let round = 1; ask.length && round <= 2; round++) await step('verify.second', 'LLM', async content => {
        const q = judgePrompt(ask.map(w => ({ id: w.claim.id, claim: labelsOnly(w.claim.text).slice(0, 300) + (w.claim.file ? `   (file: ${w.claim.file})` : ''), place: w.proof.line ? `${w.proof.file}:${w.proof.line}` : null })), code(ask), !!tools.changes?.files.length, !!ask[0].notDone), o = await ai.ask('second reader', JUDGE_SYSTEM, q, { maxTokens: 2000, second: true });
        content(q, JSON.stringify(o));
        // Usually {"answers":[{"id","is"}]}, but models also write {"C1":"true"} or use another name for the list.
        const pairs = [...Object.values(o).flatMap(v => list(v).map(a => [a.id ?? a.statement, a.is ?? a.answer ?? a.verdict])), ...Object.entries(o)];
        const said = new Map(pairs.map(([id, is]) => [(/C\d+/.exec(String(id)) ?? [''])[0], String(is).toLowerCase()] as const).filter(([id, is]) => id && ['true', 'false', 'unclear'].includes(is)));
        const yes = ask.filter(w => said.get(w.claim.id) === (w.verdict === 'supported' ? 'true' : 'false'));
        for (const [id, is] of said) said2.set(id, is);
        for (const w of yes) agreed.add(w.claim.id);
        const silent = ask.filter(w => !said.has(w.claim.id)), asked = ask.length;
        ask = silent;
        return { value: null, info: { ...ai.last, asked, agreed: yes.length, silent: silent.length } };
      });
    }
  } finally {
    // Also when the second reader does not answer: without a second yes there is no verdict.
    for (const w of waiting) put(agreed.has(w.claim.id)
      ? aiResult(w.claim, w.verdict, w.why || (w.verdict === 'supported' ? 'The code does this.' : 'The code does something else.'), [w.proof])
      : { ...aiResult(w.claim, 'unknown', 'The AI had an answer, but the second check did not agree.', [w.proof]), ...(said2.get(w.claim.id) === 'unclear' ? { lean: w.verdict } : {}) });
  }
  for (const w of waiting) if (!agreed.has(w.claim.id)) open.push({ claim: w.claim, why: w.why, votes: [w.verdict, ...second(said2.get(w.claim.id))], asked: true, proof: w.proof.line ? w.proof : undefined });
  return open;
}

type Vote = 'supported' | 'wrong';
/** A claim without a verdict: who said what so far. */
interface Open { claim: Claim; why: string; votes: Vote[]; /** The neutral question was asked already. */ asked?: boolean; proof?: Proof; /** A file that the AI named and that was not found. */ missing?: string }
const second = (is: string | undefined): Vote[] => (is === 'true' ? ['supported'] : is === 'false' ? ['wrong'] : []);
/** What most readers think. A draw is no opinion. */
const most = (v: readonly Vote[]): Vote | undefined => { const n = v.filter(x => x === 'supported').length * 2 - v.length; return n > 0 ? 'supported' : n < 0 ? 'wrong' : undefined; };
/** "Requires no new packages", "without touching x": a missing file says nothing about such a sentence. */
const UNTOUCHED = /\b(?:unchanged|untouched|not (?:changed|touched|modified)|(?:left|kept|stays?|remains?) .{0,60}\b(?:as (?:is|it was|before)|alone|the same))\b/i;
const LEAVES_OUT = /\b(?:no|not|never|without|nothing|unchanged|untouched|left|kept|only|n't)\b/i;

/**
 * The readers did not agree, or their proof was refused. Now there is more code on the table, everybody has said something, and a third reader decides.
 * A verdict still needs two things: no reader with the other opinion, and a place that our own program confirms.
 */
async function settle(open: Open[], reading: Reading, { tools, ai, step }: AgentInput, put: (r: ClaimResult) => void, only: boolean): Promise<void> {
  const gone = new Set<string>();
  await step('verify.more', 'CHAIN', async () => {
    const words = new Map(open.map(o => [o.claim.id, keywords(o.claim.text)]));
    await tools.warm([...new Set([...words.values()].flat())]); await tools.learnNames();
    let files = 0;
    const whole = (f: string) => {
      const total = tools.codeLines(f)?.length ?? 0;
      if (!total || total > MAX_LINES * ROOMY.whole || files >= ROOMY.files || reading.full || tools.codeLines(f)!.every((l, i) => !l.trim() || reading.shown.has(`${f}:${i + 1}`))) return;
      files++; reading.change(f);
      for (let l = 1; l <= total; l += MAX_LINES) reading.read(f, l, l + MAX_LINES - 1);
    };
    for (const f of tools.changes?.files ?? []) if (!('why' in tools.safe(f.path))) whole(f.path);
    for (const o of open) {
      for (const n of new Set([o.claim.file, ...(o.claim.links ?? []), o.claim.hint, o.missing])) {
        if (!n) continue;
        const at = tools.findFile(n);
        if (at.length === 1) whole(at[0]); else if (!at.length && tools.sure && !tools.hiddenFile(n) && /\.\w{1,8}$/.test(n)) gone.add(n);
      }
      for (const w of words.get(o.claim.id)!.slice(0, 3)) for (const h of tools.search(w, { limit: 3 })) whole(h.file);
    }
    for (const n of gone) reading.note(`### ${n}\nTHIS FILE DOES NOT EXIST in the project.`);
    return { value: null, info: { claims: open.length, files, missing: gone.size } };
  });

  // Whose proof was refused never got the neutral question. It comes first, without the opinion of the first reader.
  const alone = open.filter(o => !o.asked);
  if (alone.length) await step('verify.second', 'LLM', async content => {
    const q = judgePrompt(alone.map(o => ({ id: o.claim.id, claim: labelsOnly(o.claim.text).slice(0, 300) + (o.claim.file ?? o.claim.hint ? `   (file: ${o.claim.file ?? o.claim.hint})` : ''), place: null })), redactSecrets(reading.text()), !!tools.changes?.files.length), v = await ai.ask('second reader', JUDGE_SYSTEM, q, { second: true });
    content(q, JSON.stringify(v));
    for (const a of list(v.answers)) { const o = alone.find(x => x.claim.id === str(a.id)); if (o && !o.asked) { o.asked = true; o.votes.push(...second(String(a.is).toLowerCase())); } }
    return { value: null, info: { ...ai.last, asked: alone.length } };
  });

  const said = { supported: 'the claim is true', wrong: 'the claim is not true' };
  const answers = await step('verify.third', 'LLM', async content => {
    const q = checkPrompt({ answer: null, claims: open.map(o => ({ id: o.claim.id, text: labelsOnly(o.claim.text).slice(0, 300), file: o.claim.file ?? o.claim.hint })), files: tools.list().files.slice(0, 400), seen: reading.text(), last: true, changes: !!tools.changes?.files.length, only,
      doubts: open.map(o => `${o.claim.id}: ${o.votes.length ? o.votes.map((v, i) => `${i ? 'another reader' : 'one reader'}: ${said[v]}${i ? '' : o.why ? ` (${o.why})` : ''}`).join('; ') : 'nobody could decide'}`).join('\n') });
    const value = await ai.ask('third reader', CHECK_SYSTEM, q);
    content(q, JSON.stringify(value));
    return { value: list(value.answers), info: { ...ai.last, asked: open.length, answers: list(value.answers).length } };
  });

  await step('verify.gate', 'GUARDRAIL', async () => {
    let decided = 0;
    for (const o of open) {
      const x = answers.find(a => str(a.id) === o.claim.id), v = String(x?.verdict ?? '') as VerdictKind, why = redactSecrets(str(x?.why, 160)).replace(/\s+/g, ' ') || o.why;
      let proof: Proof | undefined, refused = '';
      if (x && (v === 'supported' || v === 'wrong')) {
        const missing = str(x.missing_file);
        if (v === 'wrong' && missing) {
          // The program checks this alone: the sentence is about that file, and the file is nowhere.
          const about = [o.claim.file, o.claim.hint].includes(missing) || o.claim.text.includes(missing);
          if (gone.has(missing) && about && !LEAVES_OUT.test(labelsOnly(o.claim.text))) proof = { file: missing, text: 'this file does not exist' }; else refused = 'a missing file does not prove this.';
        } else if (v === 'wrong' && x.not_done === true) {
          refused = notDone(o.claim, reading, tools, only) ?? '';
          if (!refused) proof = { text: `all changes of this answer were read (${tools.changes!.files.map(f => f.path).slice(0, 4).join(', ')}), none does this` };
        } else {
          const place = confirmPlace({ verdict: v, file: str(x.file) || o.claim.file || o.claim.hint, line: num(x.line), quote: str(x.quote, 400), absent: v === 'wrong' && x.absent === true, old: x.old === true }, tools, reading.shown);
          const line = 'proof' in place ? place.proof.line : undefined;
          refused = 'why' in place ? place.why : (v === 'supported' && line ? oldCode(o.claim, place.proof.file!, line, place.to ?? line, tools) : null) ?? '';
          if ('proof' in place) { if (!refused) proof = place.proof; o.proof ??= place.proof; }
        }
      }
      // "It is not there" says nothing about "left x unchanged" or "needs no new package".
      if (proof && !proof.line && v === 'wrong' && LEAVES_OUT.test(labelsOnly(o.claim.text))) { proof = undefined; refused = 'missing code does not prove this.'; }
      // All readers must say the same, and there must have been one before. A single no is enough to stop it.
      const agrees = o.votes.length > 0 && o.votes.every(x => x === v);
      if (v === 'supported' || v === 'wrong') o.votes.push(v);
      const votes = o.votes.join('/');
      if (proof && agrees) { decided++; put({ ...aiResult(o.claim, v, why || (v === 'supported' ? 'The code does this.' : 'The code does something else.'), [proof]), votes }); continue; }
      const lean = most(o.votes);
      put({ ...aiResult(o.claim, 'unknown', lean ? `${why || 'No reader found an exact proof.'}` : `The readers do not agree.${why ? ` ${why}` : ''}`, o.proof ? [o.proof] : []), ...(lean ? { lean } : {}), votes: votes + (refused ? ` (${refused})` : '') });
    }
    return { value: null, info: { asked: open.length, decided } };
  });
}
