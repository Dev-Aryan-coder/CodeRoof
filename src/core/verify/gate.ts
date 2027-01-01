// The gate: our own code decides, never the AI alone.
//   supported / wrong  → only with proof that THIS file opened and compared again
//   everything else    → unknown ("cannot check"), with the reason

import { redactSecrets } from '../sanitizer';
import { aboutHere, labelsOnly, onlyExistence, saysNoPackages } from './claims';
import { isBuiltIn, manifestKind } from './packages';
import { folderRoute, isCode, mainPart, routesIn } from './routes';
import { ProjectTools, TestRun, hitProof } from './tools';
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
/** Does the sentence say that this answer did something? Also in Hindi with Latin letters. */
export const saysDone = (text: string) => DID.test(text) || SAID.test(text);
const SAID = /\b(?:raised|reduced|increased|removed|deleted|moved|renamed|set up|wrote|built|installed|logged|extended|covered|switched|converted|migrated|refactored|wired up|hardened|(?:kar|bana|laga|add|hata|daal|likh)\s+(?:kar\s+)?(?:diya|diye|di|dia|kiya))\b/i;
/** Proof for "added ... / now ..." must hold at least one line that this answer wrote. Null = fine, or not known. */
export function oldCode(claim: Claim, file: string, from: number, to: number, tools: ProjectTools): string | null {
  if (!DID.test(claim.text)) return null;
  const added = tools.newLines(file);
  if (!added) return null;
  for (let l = from; l <= to; l++) if (added.has(l)) return null;
  return 'The code that should prove it was already there before this answer.';
}
const wasThere = (what: string, file: string, n: number, line: string): [string, Proof[]] => [`${what} was already there before this answer.`, [{ file, text: `line ${n} before this answer: ${redactSecrets(line).trim().slice(0, 160)}` }]];

/** The words that decide a claim. They are looked up in one pass before the checks (tools.warm). `everywhere`: also when they were found, the rest of the project counts. */
export function wordsOf(claims: readonly Claim[]): { words: string[]; everywhere: string[] } {
  const words: string[] = [], everywhere: string[] = [];
  for (const c of claims) {
    if (!c.name) continue;
    if (c.kind === 'route') words.push(mainPart(c.name));
    if (c.kind === 'symbol') words.push(c.name, c.name.split('.').pop()!);
    if (c.kind === 'removed' && !c.file) everywhere.push(c.name, c.name.split('.').pop()!);
  }
  return { words: words.filter(Boolean), everywhere: everywhere.filter(Boolean) };
}

/** Names that nearly every project has more than once. "Deleted `index.js`" says too little. */
const COMMON = /^(?:index|main|app|mod|lib|utils?|helpers?|types?|config|constants|styles?|test|setup|readme|__init__|package|route|page|layout|settings|models?|views?|urls|admin)\b/i;
/** Said to be a function, class ... that was made. Then it must stand somewhere. */
const saysMade = (text: string, name: string) => new RegExp(`\\b(?:added|created|introduced|implemented|wrote|defined)\\s+(?:(?:a|an|the|new|small|shared|reusable|helper|utility|private|public|static|async)\\s+){0,4}(?:(?:function|method|class|helper|hook|component|interface|enum|type|service|middleware|struct|trait)\\s+)?\`${name.replace(/[$.]/g, '\\$&')}(?:\\(\\)\`|\`\\s+(?:function|method|class|helper|hook|component|interface|enum|service|struct|trait)\\b)`, 'i').test(text);
/** "Requires no new packages": the package files before and after are compared. */
function checkNoPackages(claim: Claim, tools: ProjectTools): ClaimResult {
  const ch = tools.changes, files = tools.manifests();
  if (!files.length) return result(claim, 'unknown', 'The project has no package file to look into.');
  if (!ch) return result(claim, 'unknown', 'It is not known what this answer changed.');
  for (const f of files) {
    const wrote = ch.find(f);
    if (!wrote || wrote.existed === false) continue;
    const rows = ch.rows(wrote);
    if (!rows) return result(claim, 'unknown', `The AI wrote to ${f}. What was different is not known.`);
    const old = tools.packagesIn(f, tools.oldText(f)), now = tools.packagesIn(f, tools.text(f));
    if (!old || !now) return rows.length ? result(claim, 'unknown', `The AI changed ${f}.`) : result(claim, 'unknown', `${f} cannot be read.`);
    const fresh = now.find(n => !old.some(o => o.name === n.name));
    if (fresh) return result(claim, 'wrong', `This answer added the package \`${fresh.name}\`.`, [{ file: f, line: fresh.line, text: fresh.text }]);
  }
  const at = (f: string) => { const t = tools.changedAt(f); return t !== null && t < ch.since - 1000; };
  const open = files.filter(f => !ch.find(f) && !at(f));
  if (!ch.complete && open.length) return result(claim, 'unknown', `${open[0]} was changed after your question, but not directly by the AI.`);
  return result(claim, 'supported', 'No package file got a new entry.', [{ file: files[0], text: `compared ${files.slice(0, 3).join(', ')}` }]);
}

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

/** "Added x to `a.js`", "Updated `a.js`", "a.js: added x": the file in which something is said to be done. Not "using a.js" or "so that a.js works". */
function workedOn(claim: Claim): string | null {
  const text = labelsOnly(claim.text).replace(/`/g, ''), did = /^(?:(?:I|we)(?:'ve| have)?\s+(?:also\s+|now\s+)?)?(?:added|created|updated|changed|modified|edited|extended|fixed|rewrote|refactored|implemented|removed|introduced|replaced|renamed|improved|adjusted|new)\b/i;
  const name = claim.file?.split('/').pop()!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "The change is mentioned in CHANGELOG.md", "a.py me limit add kar diya"
  if (claim.file && new RegExp(`\\b(?:is|are|was|were)\\s+(?:also\\s+|now\\s+)?(?:mentioned|documented|described|listed|noted|recorded)\\s+in\\s+(?:the\\s+)?(?:[\\w@.-]+/)*${name}(?![\\w/])`, 'i').test(text)) return claim.file;
  if (claim.file && new RegExp(`(?:^|[\\s/])${name}\\s+(?:me|mein|main|ke andar)\\b.*\\b(?:add|kar|laga|daal|likh|bana|change|fix|update)\\s+(?:kar\\s+)?(?:diya|diye|di|dia|kiya)\\b`, 'i').test(text)) return claim.file;
  if (!did.test(text)) return null;
  if (!claim.file) return claim.hint ?? null;
  return new RegExp(`(?:\\b(?:in|to|into|inside|updated|changed|modified|edited|extended|fixed|rewrote|refactored)\\s+(?:the\\s+)?(?:file\\s+)?)(?:[\\w@.-]+/)*${name}(?![\\w/])`, 'i').test(text) && !/\b(?:so that|because|which|like|similar to|as in|same as)\b/i.test(text) ? claim.file : null;
}

/** The AI says that it did something in a file, but this file is older than the question. No AI is needed to see that. */
function neverTouched(claim: Claim, tools: ProjectTools): ClaimResult | null {
  const ch = tools.changes;
  // No file at all is also an answer: the AI only talked.
  if (!ch || Number.isNaN(ch.since) || !['code', 'other', 'symbol', 'route', 'package'].includes(claim.kind)) return null;
  const name = workedOn(claim);
  if (!name) return null;
  const found = tools.findFile(name);
  if (!found.length && !tools.hiddenFile(name) && tools.list().complete) return result(claim, 'wrong', 'There is no such file in the project.', [{ text: `${name} does not exist` }]);
  if (!found.length || found.length >= 10 || found.some(f => { const at = tools.changedAt(f); return ch.find(f) || at === null || at >= ch.since - 1000 || ch.maybeEarlier(f, at); })) return null;
  return result(claim, 'wrong', found.length > 1 ? `No file with the name ${name} was changed in this answer.` : 'This file was not changed in this answer.', found.slice(0, 2).map(f => ({ file: f, text: `last changed ${new Date(tools.changedAt(f)!).toISOString().slice(0, 16).replace('T', ' ')} UTC, before your question` })));
}

/** "Raised the page size from 5 to 20": the same line before and after, only this value is different. */
function checkValue(claim: Claim, tools: ProjectTools): ClaimResult | null {
  const ch = tools.changes, m = /\bfrom\s+[`"']?([\w.%-]+)[`"']?\s+to\s+[`"']?([\w.%-]*[\w%])[`"']?/i.exec(labelsOnly(claim.text));
  if (!ch || !m || m[1] === m[2] || !/\d/.test(m[1] + m[2]) || claim.kind === 'package') return null;
  const words = (s: string) => new Set(s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z]{4,}/g) ?? []), said = words(claim.text.replace(/`[^`]*`/g, ''));
  const only = claim.file ? tools.findFile(claim.file) : null;
  for (const f of ch.files) {
    if (only && !only.includes(f.path)) continue;
    const rows = ch.rows(f) ?? [], has = (s: string, v: string) => new RegExp(`(?<![\\w.])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.])`).exec(s);
    for (const a of rows) {
      if (a[0] !== '-') continue;
      const at = has(a[3], m[1]);
      if (!at) continue;
      const want = a[3].slice(0, at.index) + m[2] + a[3].slice(at.index + m[1].length), b = rows.find(r => r[0] === '+' && r[3] === want);
      if (b && [...words(b[3])].some(w => said.has(w)) && tools.codeLines(f.path)?.some(l => l.trimEnd() === want.trimEnd())) return result(claim, 'supported', `This value was changed from ${m[1]} to ${m[2]}.`, [{ file: f.path, ...(b[2] ? { line: b[2] } : {}), text: redactSecrets(b[3]).trim().slice(0, 200) }]);
    }
  }
  return null;
}

/** Everything that can be decided without AI. */
export function checkClaim(claim: Claim, tools: ProjectTools, tests?: TestRun): ClaimResult {
  const { kind } = claim;
  if (kind === 'untouched' || kind === 'only') return checkUntouched(claim, tools);
  if ((kind === 'other' || kind === 'code') && saysNoPackages(claim.text)) return checkNoPackages(claim, tools);

  const sure = neverTouched(claim, tools) ?? checkValue(claim, tools);
  if (sure) return sure;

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
      const gone = tools.goneFile(claim.file);
      if (gone && !found.includes(gone)) return result(claim, 'supported', 'The file is gone.', [{ file: gone, text: 'was in the last commit, is not there now' }]);
      if (found.length && !claim.file.includes('/') && (found.length > 1 || COMMON.test(claim.file))) return result(claim, 'unknown', `Other files with this name exist: ${found.slice(0, 3).join(', ')}.`);
      return found.length ? result(claim, 'wrong', 'The file is still there.', [{ file: found[0], text: 'file exists' }])
        : tools.list().complete ? result(claim, 'supported', 'The file is not in the project.', [{ text: `${claim.file} does not exist` }]) : result(claim, 'unknown', 'The project is too big to be sure.');
    }
    const other = !found.length && kind !== 'file' && !claim.file.includes('/') ? tools.hiddenFile(claim.file) : null;
    if (other && other !== '?') return result(claim, 'unknown', `The file is at ${other}. CodeRoof does not read this folder.`);
    if (!found.length && kind !== 'file' && !claim.file.includes('/')) return result(claim, 'unknown', `No file with the name ${claim.file} was found. Maybe it is not a file.`);
    if (!found.length) {
      const near = tools.hiddenFile(claim.file);
      if (near) return result(claim, 'unknown', near === '?' ? 'File not found, but the project is too big to be sure.' : `Not there, but a file with this name is at ${near}.`);
      return tools.list().complete ? result(claim, 'wrong', 'There is no such file in the project.', [{ text: `${claim.file} does not exist` }]) : result(claim, 'unknown', 'File not found, but the project is too big to be sure.');
    }
    if (found.length > 1) return result(claim, 'unknown', `Several files have this name: ${found.slice(0, 4).join(', ')}.`);
    file = found[0];
    if (kind === 'file' && tools.changes?.find(file)?.existed && /\b(?:created|new)\b/i.test(claim.text)) return result(claim, 'unknown', 'The file exists, but it was already there before this answer.', [{ file, text: 'changed by this answer, not new' }]);
    if (kind === 'file') return result(claim, 'supported', 'The file exists. Its content was not judged.', [{ file, line: 1, text: 'file exists' }]);
  }

  if (kind === 'package') {
    const { manifests, unreadable, found, silent } = tools.checkPackage(claim.name!);
    const gone = claim.method === 'removed';
    if (!found.length && isBuiltIn(claim.name!)) return result(claim, 'unknown', `\`${claim.name}\` can be built into the language. Then no package file lists it.`);
    if (!manifests.length) return result(claim, 'unknown', 'The project has no package file that I can read.');
    if (!found.length && unreadable.length) return result(claim, 'unknown', `${unreadable[0]} cannot be read.`);
    if (!found.length && silent) return result(claim, 'unknown', `The package is not listed directly, but ${silent}.`);
    // Only npm writes every installed package down by itself. With pip and others "installed" can be true without an entry.
    const listing = /\b(?:dependenc|requirements|pyproject|pom\.xml|gradle|go\.mod|cargo|gemfile|composer|csproj|pubspec|to the project)/i.test(claim.text) || !!claim.hint;
    const npm = manifests.some(m => manifestKind(m) === 'npm'), others = manifests.some(m => !['npm', 'text'].includes(manifestKind(m)!));
    if (!found.length && !gone && ((others && !listing) || !(npm || others) || /[A-Z]/.test(claim.name!) || /\bglobal(?:ly)?\b/i.test(claim.text))) return result(claim, 'unknown', `The package is not in ${manifests.slice(0, 3).join(', ')}. It may still be installed on this computer.`);
    // "React uses the `scheduler` package", and no file was changed: an explanation, not work in this project.
    if (!found.length && !gone && tools.changes?.files.length === 0 && !saysDone(claim.text) && !aboutHere(claim.text)) return result(claim, 'unknown', 'The package is not listed here. The sentence does not say that it was added.');
    if (!found.length) return result(claim, gone ? 'supported' : 'wrong', gone ? 'The package is not listed any more.' : 'The package is not listed.', [{ file: manifests[0], text: `"${claim.name}" is not in ${manifests.slice(0, 3).join(', ')}` }]);
    const f = found[0], proof = [{ file: f.file, line: f.line, text: f.text + (f.installed ? ` (installed: ${f.installed})` : '') }];
    if (gone) return result(claim, 'wrong', 'The package is still listed.', proof);
    // "Upgraded x": the entry before and after this answer is the same, and no lock file is newer than the question.
    if (/\b(?:upgraded|bumped|downgraded|updated)\b/i.test(claim.text) && tools.samePackage(claim.name!)) return result(claim, 'wrong', 'The entry of this package was not changed in this answer.', proof);
    if (claim.version) {
      const real = f.installed ?? f.range;
      if (!/\d/.test(real)) return result(claim, 'unknown', `The package is listed, but its version is not clear ("${real}").`, proof);
      // "^5.0.0" allows 5.1 as well. Without a lock file only another main number is a clear no.
      const loose = !f.installed && !/^[=v]*\d+(?:\.\d+)*$/.test(real.trim());
      if (loose && claim.version.replace(/^\D+/, '').split('.')[0] === (/\d+/.exec(real) ?? [''])[0] && !versionMatches(claim.version, real)) return result(claim, 'unknown', `The entry is "${real}". Which version is installed is not known.`, proof);
      if (loose && /[<>*,|]|\$\{/.test(real) && !versionMatches(claim.version, real)) return result(claim, 'unknown', `The entry is "${real}". Which version is installed is not known.`, proof);
      if (!versionMatches(claim.version, real)) return result(claim, 'wrong', `The version is ${real}, not ${claim.version}.`, proof);
    }
    return result(claim, 'supported', 'The package is listed.', proof);
  }

  if (kind === 'route') {
    const main = mainPart(claim.name!), method = claim.method!;
    const files = file ? [file] : main ? tools.filesWith(main).filter(isCode) : [...new Set(tools.search(claim.name!, { limit: 60 }).map(h => h.file))];
    const hits = files.slice(0, 200).flatMap(f => routesIn(f, tools.codeLines(f) ?? [], method, claim.name!));
    const hit = hits.find(h => !h.joined)?.hit ?? hits[0]?.hit ?? folderRoute(tools, method, claim.name!);
    if (hit) hit.text = redactSecrets(hit.text);
    if (hit && saysNew(claim.text, `${method} ${claim.name}`)) {
      const old = routesIn(hit.file, tools.oldLines(hit.file) ?? [], method, claim.name!)[0];
      if (old) return result(claim, 'wrong', ...wasThere('The address', hit.file, old.hit.line, old.hit.text));
    }
    if (hit && !onlyExistence(claim.text)) return result(claim, 'unknown', 'The address is registered, but somebody has to read whether it does this.', [hitProof(hit)]);
    if (hit) return result(claim, 'supported', 'The address is registered. What it does was not judged.', [hitProof(hit)]);
    // The word of the address stands nowhere in the whole project, so no code can put the address together.
    if (main.length >= 4 && (file ? isCode(file) && !tools.mentioned(file, main) : true) && tools.nowhere(main) && !tools.list().files.some(f => f.toLowerCase().includes(main.toLowerCase())) && onlyExistence(claim.text)) return result(claim, 'wrong', `The address is not there: "${main}" stands nowhere in the project.`, [{ file, text: `searched ${tools.list().files.length} files, no match` }]);
    const at = tools.search(claim.name!, { file, limit: 1 });
    return result(claim, 'unknown', at.length ? `The path exists, but not clearly for ${method}.` : 'The address was not found. It may be put together from parts.', at.map(hitProof));
  }

  if (kind === 'symbol' || kind === 'removed') {
    const name = claim.name!, parts = name.split('.'), last = parts[parts.length - 1];
    if (last.length < 2) return result(claim, 'unknown', `The name \`${name}\` is too short to look for.`);
    const what = parts.length > 1 ? name : last, here = tools.search(what, { file, limit: 60, bare: true });
    if (kind === 'removed') {
      if (here.length) {
        // One use can be gone while others stay. Only a definition that is still there contradicts "removed `x`".
        const defs = here.filter(h => defines(last, h.text)), text = claim.text.replace(/`[^`]*`/g, '`x`');
        const count = (l: string[] | null) => l?.filter(x => new RegExp(`(?<![\\w$])${what.replace(/[$.]/g, '\\$&')}(?![\\w$])`).test(x)).length ?? 0;
        const less = (file ? [file] : tools.changes?.files.map(f => f.path) ?? []).some(f => count(tools.oldLines(f)) > count(tools.codeLines(f)));
        const aPart = /\b(?:calls?|usages?|uses|imports?|references?|logs?|statements?|duplicated?|one|some|unnecessary|redundant|extra|from the)\b/i.test(text);
        if (less || aPart || (!file && defs.length !== 1)) return result(claim, 'unknown', less ? `Some places with \`${name}\` are gone, others are still there.` : `\`${name}\` still stands in the code. The sentence may mean only one place.`, here.slice(0, 2).map(hitProof));
        return result(claim, 'wrong', `\`${name}\` is still in the code.`, (defs.length ? defs : here).slice(0, 2).map(hitProof));
      }
      const word = new RegExp(`(?<![\\w$])${what.replace(/[$.]/g, '\\$&')}(?![\\w$])`);
      for (const f of file ? [file] : tools.changes?.files.map(x => x.path) ?? []) {
        const old = tools.oldLines(f), n = old?.findIndex(l => word.test(l)) ?? -1;
        if (n >= 0) return result(claim, 'supported', `\`${name}\` is gone.`, [{ file: f, text: `line ${n + 1} before this answer: ${redactSecrets(old![n]).trim().slice(0, 160)}` }]);
        if (file && old) return result(claim, 'unknown', `\`${name}\` is not in ${file}, but it was not there before this answer either.`);
      }
      return file || tools.sure ? result(claim, 'supported', `\`${name}\` is not in ${file ?? 'the code'} any more.`, [{ file, text: `searched ${file ?? tools.list().files.length + ' files'}, no match` }]) : result(claim, 'unknown', 'The project is too big to be sure.');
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
    // Python keeps SQL and HTML in long texts, which look like comments to us. So here nobody can say "it is not there".
    if (file && /\.pyi?$/.test(file) && tools.mentioned(file, last)) return result(claim, 'unknown', `\`${name}\` stands in ${file} only in a comment or a long text.`);
    if (file) {
      const other = tools.search(last, { limit: 1, bare: true })[0];
      return result(claim, 'wrong', other ? `\`${name}\` is not in ${file}. It is somewhere else.` : `\`${name}\` is not in ${file}.`, [{ file, text: `read ${tools.codeLines(file)?.length ?? 0} lines, no match` }, ...(other ? [hitProof(other)] : [])]);
    }
    if (saysMade(claim.text, name) && last.length >= 5 && tools.nowhere(last)) return result(claim, 'wrong', `\`${name}\` stands nowhere in the project.`, [{ text: `searched ${tools.list().files.length} files, no match` }]);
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
