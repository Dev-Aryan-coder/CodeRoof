// The gate: our own code decides, never the AI alone.
//   supported / wrong  → only with proof that THIS file opened and compared again
//   everything else    → unknown ("cannot check"), with the reason

import { redactSecrets } from '../sanitizer';
import { onlyExistence } from './claims';
import { Hit, ProjectTools, TestRun, hitProof } from './tools';
import { Claim, ClaimResult, Proof, VerdictKind } from './types';

const result = (claim: Claim, verdict: VerdictKind, reason: string, proof: Proof[] = [], by: ClaimResult['by'] = 'program'): ClaimResult => ({ claim, verdict, reason, proof, by });

/** Does this line create the name (not only use it)? */
function defines(name: string, line: string): boolean {
  const n = name.replace(/[$]/g, '\\$&');
  return new RegExp(`\\b(?:function\\*?|class|interface|type|enum|def|func|fun|fn|struct|trait|const|let|var|val)\\s+(?:\\([^)]*\\)\\s*)?${n}(?![\\w$])`).test(line) ||
    new RegExp(`(?:^|[\\s.])${n}\\s*[:=]\\s*(?:async\\s*)?(?:function|\\(|[\\w$]+\\s*=>)`).test(line) ||
    new RegExp(`^\\s*(?:(?:public|private|protected|static|final|async|override|export|get|set)\\s+)*(?:[\\w<>\\[\\],.?]+\\s+)?${n}\\s*\\([^;]*\\)\\s*(?::[^{]+)?(?:throws\\s+[\\w., ]+)?\\{`).test(line);
}

const versionMatches = (claimed: string, real: string) => {
  const c = claimed.replace(/^[\^~=v]+/, '').split('.'), r = real.replace(/^[\^~=v><]+/, '').split('.');
  return c.every((x, i) => x === r[i] || x === 'x');
};

/** "Added `x()`", "created a new GET /x route": x itself is said to be new. Not "added `x` validation": there something else is new. */
const saysNew = (text: string, what: string) => new RegExp(`\\b(?:added|created|introduced)\\s+(?:(?:a|an|the|new|function|method|helper|route|endpoint|handler)\\s+){0,4}\`?${what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+`?')}(?:\\(\\))?\`?(?=\\s*(?:$|[.,;:(]|(?:in|to|that|which|with|for|and|handler|route|endpoint|function|method|helper)\\b))`, 'i').test(text);
/** The claim says that this answer did something, so old code cannot prove it. */
const DID = /\b(?:add(?:ed|s)|created|introduced|implemented|new|now|changed|updated|replaced|fixed|rewrote|rewritten|extended|improved)\b/i;
/** Proof for "added ... / now ..." must hold at least one line that this answer wrote. Null = fine, or not known. */
export function oldCode(claim: Claim, file: string, from: number, to: number, tools: ProjectTools): string | null {
  if (!DID.test(claim.text)) return null;
  const added = tools.newLines(file);
  if (!added) return null;
  for (let l = from; l <= to; l++) if (added.has(l)) return null;
  return 'The code that should prove it was already there before this answer.';
}
const wasThere = (what: string, file: string, n: number, line: string): [string, Proof[]] => [`${what} was already there before this answer.`, [{ file, text: `line ${n} before this answer: ${redactSecrets(line).trim().slice(0, 160)}` }]];

/** "I did not touch x.js" and "I only changed x.js": compared with what the AI really wrote. */
function checkUntouched(claim: Claim, tools: ProjectTools): ClaimResult {
  const ch = tools.changes, since = ch?.since ?? NaN;
  const older = (rel: string) => { const at = tools.changedAt(rel); return at !== null && at < since - 1000; };
  const size = (rows: readonly unknown[][]) => `${rows.filter(r => r[0] === '+').length} lines in, ${rows.filter(r => r[0] === '-').length} lines out`;
  if (claim.kind === 'untouched') {
    const wrote = ch?.find(claim.file!);
    if (wrote && wrote.existed !== false) {
      const rows = ch!.rows(wrote);
      if (rows?.length) {
        const r = rows[0];
        return result(claim, 'wrong', `The AI changed this file in this answer (${size(rows)}).`, [{ file: wrote.path, text: `${r[0] === '+' ? 'new line' : 'line that is gone'}: ${redactSecrets(r[3]).trim().slice(0, 160)}` }]);
      }
      if (rows) return result(claim, 'supported', 'The file was written again, but no line is different.', [{ file: wrote.path, text: 'old and new text are the same' }]);
      return result(claim, 'unknown', 'The AI wrote to this file in this answer. What was different is not known.');
    }
    if (wrote) return result(claim, 'unknown', 'The AI made this file in this answer.');
    const found = tools.findFile(claim.file!);
    if (found.length !== 1) return result(claim, 'unknown', found.length ? `Several files have this name: ${found.slice(0, 4).join(', ')}.` : `${claim.file} was not found.`);
    if (ch?.complete) return result(claim, 'supported', 'The file is the same as before.', [{ file: found[0], text: 'compared with the project before the answer' }]);
    if (older(found[0])) return result(claim, 'supported', 'The file is older than your question, so this answer did not change it.', [{ file: found[0], text: `last changed ${new Date(tools.changedAt(found[0])!).toISOString().slice(0, 16).replace('T', ' ')} UTC` }]);
    return result(claim, 'unknown', ch ? 'The AI did not write to it directly, but the file was changed after your question.' : 'It is not known what this answer changed.');
  }
  if (!ch) return result(claim, 'unknown', 'It is not known what this answer changed.');
  const named = (p: string) => (claim.named ?? []).some(n => { const a = n.replace(/\\/g, '/').toLowerCase(), b = p.toLowerCase(); return a === b || b.endsWith('/' + a) || a.endsWith('/' + b); });
  const others = ch.files.filter(f => !named(f.path) && (f.existed === false || (ch.rows(f)?.length ?? 0) > 0));
  if (others.length) return result(claim, 'wrong', `The AI also wrote ${others.length === 1 ? 'a file' : `${others.length} files`} that the answer does not name.`, others.slice(0, 2).map(f => ({ file: f.path, text: f.existed === false ? 'new file, made by this answer' : `changed by this answer (${size(ch.rows(f)!)})` })));
  if (ch.complete && ch.files.length) return result(claim, 'supported', 'Nothing else was changed.', [{ text: `changed: ${ch.files.map(f => f.path).slice(0, 5).join(', ')}` }]);
  const { files, complete } = tools.list(), late = files.filter(f => !older(f) && !named(f));
  if (!ch.files.length || !complete || late.length || Number.isNaN(since)) return result(claim, 'unknown', late.length ? `The AI wrote no other file directly, but ${late[0]} was also changed after your question. That can be a command, or you.` : 'It cannot be shown that nothing else was changed.');
  return result(claim, 'supported', 'No other file is newer than your question.', [{ text: `the answer wrote: ${ch.files.map(f => f.path).slice(0, 5).join(', ')}` }]);
}

/** Everything that can be decided without AI. */
export function checkClaim(claim: Claim, tools: ProjectTools, tests?: TestRun): ClaimResult {
  const { kind } = claim;
  if (kind === 'untouched' || kind === 'only') return checkUntouched(claim, tools);

  if (kind === 'tests') {
    if (!tests) return result(claim, 'unknown', 'The tests were not run.');
    if (!tests.ran) return result(claim, 'unknown', `Not run: ${tests.why}.`);
    if (tests.notReady) return result(claim, 'unknown', 'The tests could not start. Install the packages of the project first.');
    if (tests.timedOut) return result(claim, 'unknown', 'The tests did not finish in time and were stopped.');
    return result(claim, tests.ok ? 'supported' : 'wrong', tests.ok ? 'The tests ran now and passed.' : 'The tests ran now and failed.', [{ text: `${tests.command}: ${tests.summary}` }]);
  }

  // Which file does the claim talk about?
  let file: string | undefined;
  if (claim.file) {
    const allowed = tools.safe(claim.file);
    if ('why' in allowed && !allowed.missing) return result(claim, 'unknown', `${claim.file}: ${allowed.why}.`);
    const found = tools.findFile(claim.file);
    if (kind === 'removed' && !claim.name) {
      return found.length ? result(claim, 'wrong', 'The file is still there.', [{ file: found[0], text: 'file exists' }])
        : tools.list().complete ? result(claim, 'supported', 'The file is not in the project.', [{ text: `${claim.file} does not exist` }]) : result(claim, 'unknown', 'The project is too big to be sure.');
    }
    if (!found.length && kind !== 'file' && !claim.file.includes('/')) return result(claim, 'unknown', `No file with the name ${claim.file} was found. Maybe it is not a file.`);
    if (!found.length) {
      return tools.list().complete ? result(claim, 'wrong', 'There is no such file in the project.', [{ text: `${claim.file} does not exist` }]) : result(claim, 'unknown', 'File not found, but the project is too big to be sure.');
    }
    if (found.length > 1) return result(claim, 'unknown', `Several files have this name: ${found.slice(0, 4).join(', ')}.`);
    file = found[0];
    if (kind === 'file' && tools.changes?.find(file)?.existed && /\b(?:created|new)\b/i.test(claim.text)) return result(claim, 'unknown', 'The file exists, but it was already there before this answer.', [{ file, text: 'changed by this answer, not new' }]);
    if (kind === 'file') return result(claim, 'supported', 'The file exists. Its content was not judged.', [{ file, line: 1, text: 'file exists' }]);
  }

  if (kind === 'package') {
    const { manifests, unreadable, found } = tools.checkPackage(claim.name!);
    const gone = claim.method === 'removed';
    if (!manifests.length) return result(claim, 'unknown', 'No package.json or requirements.txt to look into.');
    if (!found.length && unreadable.length) return result(claim, 'unknown', `${unreadable[0]} cannot be read.`);
    if (!found.length) return result(claim, gone ? 'supported' : 'wrong', gone ? 'The package is not listed any more.' : 'The package is not listed.', [{ file: manifests[0], text: `"${claim.name}" is not in ${manifests.slice(0, 3).join(', ')}` }]);
    const f = found[0], proof = [{ file: f.file, line: f.line, text: f.text + (f.installed ? ` (installed: ${f.installed})` : '') }];
    if (gone) return result(claim, 'wrong', 'The package is still listed.', proof);
    if (claim.version) {
      const real = f.installed ?? f.range;
      if (!/\d/.test(real)) return result(claim, 'unknown', `The package is listed, but its version is not clear ("${real}").`, proof);
      if (!versionMatches(claim.version, real)) return result(claim, 'wrong', `The version is ${real}, not ${claim.version}.`, proof);
    }
    return result(claim, 'supported', 'The package is listed.', proof);
  }

  if (kind === 'route') {
    const quoted = (l: string) => ['"', "'", '`'].some(q => l.includes(q + claim.name + q));
    const at = tools.search(claim.name!, { file, limit: 60 }).filter(h => quoted(h.text));
    const m = claim.method!.toLowerCase(), hit = at.find(h => new RegExp(`\\.${m}\\s*\\(|\\b${m}(?:Mapping)?\\s*\\(|["'\`]${m}["'\`]`, 'i').test(h.text));
    if (hit && saysNew(claim.text, `${claim.method} ${claim.name}`)) {
      const old = tools.oldLines(hit.file) ?? [], n = old.findIndex(l => quoted(l) && new RegExp(`\\.${m}\\s*\\(`, 'i').test(l));
      if (n >= 0) return result(claim, 'wrong', ...wasThere('The address', hit.file, n + 1, old[n]));
    }
    if (hit && !onlyExistence(claim.text)) return result(claim, 'unknown', 'The address is registered, but somebody has to read whether it does this.', [hitProof(hit)]);
    if (hit) return result(claim, 'supported', 'The address is registered. What it does was not judged.', [hitProof(hit)]);
    return result(claim, 'unknown', at.length ? `The path exists, but not clearly for ${claim.method}.` : 'The address was not found. It may be put together from parts.', at.slice(0, 1).map(hitProof));
  }

  if (kind === 'symbol' || kind === 'removed') {
    const name = claim.name!, parts = name.split('.'), last = parts[parts.length - 1];
    if (last.length < 2) return result(claim, 'unknown', `The name \`${name}\` is too short to look for.`);
    const what = parts.length > 1 ? name : last, here = tools.search(what, { file, limit: 60, bare: true });
    if (kind === 'removed') {
      if (here.length) return result(claim, 'wrong', `\`${name}\` is still in the code.`, here.slice(0, 2).map(hitProof));
      const word = new RegExp(`(?<![\\w$])${what.replace(/[$.]/g, '\\$&')}(?![\\w$])`);
      for (const f of file ? [file] : tools.changes?.files.map(x => x.path) ?? []) {
        const old = tools.oldLines(f), n = old?.findIndex(l => word.test(l)) ?? -1;
        if (n >= 0) return result(claim, 'supported', `\`${name}\` is gone.`, [{ file: f, text: `line ${n + 1} before this answer: ${redactSecrets(old![n]).trim().slice(0, 160)}` }]);
        if (file && old) return result(claim, 'unknown', `\`${name}\` is not in ${file}, but it was not there before this answer either.`);
      }
      return file || tools.list().complete ? result(claim, 'supported', `\`${name}\` is not in ${file ?? 'the code'} any more.`, [{ file, text: `searched ${file ?? tools.list().files.length + ' files'}, no match` }]) : result(claim, 'unknown', 'The project is too big to be sure.');
    }
    const def = here.find(h => defines(last, h.text)) ?? here[0];
    if (def && saysNew(claim.text, name) && defines(last, def.text)) {
      const old = tools.oldLines(def.file) ?? [], n = old.findIndex(l => defines(last, l));
      if (n >= 0) return result(claim, 'wrong', ...wasThere(`\`${name}\``, def.file, n + 1, old[n]));
    }
    if (def && !onlyExistence(claim.text)) return result(claim, 'unknown', `\`${name}\` exists, but somebody has to read whether it does this.`, [hitProof(def)]);
    if (def) return result(claim, 'supported', defines(last, def.text) ? `\`${name}\` is defined here. What it does was not judged.` : `\`${name}\` is used here. What it does was not judged.`, [hitProof(def)]);
    const inText = tools.search(what, { file, limit: 1 })[0];
    if (inText) return result(claim, 'unknown', `\`${name}\` stands only in a text in quotation marks.`, [hitProof(inText)]);
    // "`a` reuses `b` in x.js": the sentence does not say that `a` was put there.
    if (file && !onlyExistence(claim.text)) return result(claim, 'unknown', `\`${name}\` is not in ${file}. The sentence may mean something else.`);
    if (file) {
      const other = tools.search(last, { limit: 1, bare: true })[0];
      return result(claim, 'wrong', other ? `\`${name}\` is not in ${file}. It is somewhere else.` : `\`${name}\` is not in ${file}.`, [{ file, text: `read ${tools.codeLines(file)?.length ?? 0} lines, no match` }, ...(other ? [hitProof(other)] : [])]);
    }
    return result(claim, 'unknown', `\`${name}\` was not found in the code. It may have another form.`);
  }

  if (kind === 'code' && file) return result(claim, 'unknown', 'The file exists, but somebody has to read whether the code really does this.', [{ file, text: 'file exists' }]);
  return result(claim, 'unknown', 'No tool can prove this sentence.');
}

// ---- answers of an AI

const squeeze = (s: string) => s.replace(/\s+/g, '').toLowerCase();

export interface AiAnswer { verdict: VerdictKind; file?: string; line?: number; quote?: string; absent?: boolean; /** The quote is a line that this answer took out. */ old?: boolean; why?: string }
/** Lines that were shown to the AI in this run, as "src/app.js:12". */
export type Shown = ReadonlySet<string>;

/**
 * An AI says "supported, src/app.js:12, quote". We open the file again.
 * The place must have been shown to the AI in this run, the quote must really be there, and it must not be a comment.
 */
export function confirmPlace(a: AiAnswer, tools: ProjectTools, shown: Shown): { proof: Proof; /** Last line of the quote. */ to?: number } | { why: string } {
  if (!a.file) return { why: 'The AI gave no exact place.' };
  const s = tools.safe(a.file);
  if ('why' in s) return { why: `The AI named ${a.file}: ${s.why}.` };
  const lines = tools.codeLines(s.rel);
  if (!lines) return { why: `The AI named ${a.file}, which cannot be read.` };

  if (a.old) {
    const quote = squeeze(a.quote ?? ''), before = tools.oldLines(s.rel);
    if (!before || quote.replace(/[^\p{L}\p{N}]/gu, '').length < 6) return { why: 'The old line that the AI named cannot be checked.' };
    const n = before.findIndex((l, i) => shown.has(`old:${s.rel}:${i + 1}`) && squeeze(redactSecrets(l)).includes(quote));
    if (n < 0) return { why: `The AI named an old line that was not in ${s.rel}.` };
    if (squeeze(redactSecrets(lines.join('\n'))).includes(quote)) return { why: `The AI says that a line is gone, but it is still in ${s.rel}.` };
    return { proof: { file: s.rel, text: `line ${n + 1} before this answer, now gone: ${redactSecrets(before[n]).trim().slice(0, 160)}` } };
  }

  // "It is not in this file" is proof only when the AI has seen every line of it.
  if (a.absent) {
    const unseen = lines.findIndex((l, i) => l.trim() && !shown.has(`${s.rel}:${i + 1}`));
    if (unseen >= 0) return { why: `The AI says it is missing in ${s.rel}, but did not read line ${unseen + 1}.` };
    return { proof: { file: s.rel, text: `all ${lines.length} lines were read, no code does this` } };
  }
  if (!a.quote || !a.line) return { why: 'The AI gave no exact place.' };
  // Models quote one line, several lines, or several lines written as one. All of it must be real.
  const quote = squeeze(a.quote);
  if (quote.replace(/[^\p{L}\p{N}]/gu, '').length < 6) return { why: 'The quoted code is too short to prove anything.' };
  const rows = Math.min(8, a.quote.split(/\r?\n/).filter(l => l.trim()).length + 3), line = a.line;
  const code = lines.map((l, i) => (shown.has(`${s.rel}:${i + 1}`) ? squeeze(redactSecrets(l)) : null));
  // The named line first, then the nearest ones: models often count wrongly, but the code itself must match exactly.
  const near = lines.map((_l, i) => i).filter(i => code[i]).sort((x, y) => Math.abs(x + 1 - line) - Math.abs(y + 1 - line));
  for (const i of near) {
    const part = code.slice(i, i + rows).map(x => x ?? '\u0000').join('');
    const at = part.indexOf(quote);
    if (at >= 0 && at < code[i]!.length) { let to = i, size = code[i]!.length; while (size < at + quote.length) size += code[++to]!.length; return { to: to + 1, proof: { file: s.rel, line: i + 1, text: redactSecrets(lines[i]).trim().slice(0, 200) } }; }
  }
  return { why: `The quoted code is not at ${s.rel}:${a.line}, or it is only a comment.` };
}

export const aiResult = (claim: Claim, verdict: VerdictKind, reason: string, proof: Proof[] = []) => result(claim, verdict, reason, proof, 'ai');
