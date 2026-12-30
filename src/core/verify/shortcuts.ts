// "No shortcuts": half-finished pieces in the code that THIS answer wrote. No AI. The same list as in the Antigravity Skill Kit.
// Only lines that are new, and that still stand in the file now.

import * as fs from 'fs';
import * as path from 'path';
import { CODE_EXT, MAX_BYTES } from '../codecheck/files';
import { redactSecrets } from '../sanitizer';
import { API_EXT, brokenCalls, notProduct, readApi } from './apiCalls';
import { ProjectTools } from './tools';

/** Something that our own program saw in the new code, although no sentence of the answer is about it. */
export interface Found { kind: 'shortcut' | 'api'; what: string; file: string; line: number; code: string; /** For an address: what the project offers instead. */ note?: string }

const TEST = /(?:^|\/)(?:tests?|__tests__|spec|e2e|mocks?|__mocks__|fixtures?|examples?)\/|[._-](?:test|spec|stories)\.\w+$|(?:Test|Tests|Spec)\.\w+$|(?:^|\/)test_\w+\.py$/i;
const COMMENT = String.raw`(?:\/\/|\/\*|\*|#|<!--|\{\/\*|--)`;
/** What it is, the pattern for one line, and whether tests may do it. */
const LOOK: [string, RegExp, boolean?][] = [
  ['the code was cut off', new RegExp(`${COMMENT}\\s*(?:\\.{3}|…)\\s*(?:$|\\*\\/|-->|\\(?(?:the |your )?(?:rest|existing|other|more|same|remaining|previous|unchanged|keep|add)\\b)|${COMMENT}.*\\b(?:rest of (?:the |your )?(?:code|file|component|function|logic|imports?|styles?)|(?:existing|other|remaining|previous) (?:code|imports?|styles?|functions?|methods?|routes?)(?: (?:here|stays?|remains?|unchanged|goes here))|(?:same|unchanged) as (?:before|above)|omitted for (?:brevity|clarity))\\b`, 'i')],
  ['left for later', new RegExp(`${COMMENT}.*(?:\\b(?:TODO|FIXME|XXX|HACK)\\b|\\b(?:[Ii]mplement|[Aa]dd|[Dd]o|[Hh]andle|[Rr]eplace) (?:this|it|me|the \\w+|your \\w+|real \\w+)? ?(?:later|here|yourself)\\b|\\b(?:not yet implemented|not implemented yet|coming soon)\\b)`)],
  ['not implemented', /\b(?:throw new \w*(?:Error|Exception)\(\s*["'`][^"'`]*not (?:yet )?(?:implemented|supported yet)|raise NotImplementedError(?!\(|\w)|raise NotImplementedError\((?!.*(?:subclass|must))[^)]*\)|throw new NotImplementedException\(|UnsupportedOperationException\(\s*\)|todo!\(|unimplemented!\()/i, true],
  ['it only pretends', new RegExp(`${COMMENT}.*\\b(?:in a real (?:app|application|project|world|scenario|implementation)|in production,? (?:you|we|this) (?:would|should)|for now,? (?:just|we|return|use|this)|(?:mock|dummy|fake|sample|hard-?coded|placeholder) (?:data|values?|response|implementation|logic|user|login)|simulat(?:e|ed|ing|es) (?:an? |the )?(?:api|server|network|request|response|login|payment|delay)|simplified (?:version|for)|stub(?:bed)? (?:function|method|implementation|for now|out)\\b)`, 'i'), true],
  ['an empty function', /(?:\bfunction\s+(?!no_?op\b)\w+\s*\([^)]*\)\s*(?::\s*[\w<>[\]| ]+)?\{\s*\}|\bon[A-Z]\w+=\{\s*\(\w*\)\s*=>\s*\{\s*\}\s*\}|^\s*(?:async\s+)?def\s+\w+\([^)]*\)[^:]*:\s*(?:pass|\.\.\.)\s*$)/, true],
  ['an error is swallowed, nobody sees it', /(?:\bcatch\s*(?:\(\s*\w*\s*(?::\s*\w+)?\s*\))?\s*\{\s*\}|\bexcept(?:\s+(?:Base)?Exception(?:\s+as\s+\w+)?)?\s*:\s*pass\s*$)/, true],
  ['a test is switched off or proves nothing', /(?:\b(?:it|test|describe|context)\.(?:skip|only|todo)\s*\(|\bx(?:it|describe|test)\s*\(|@pytest\.mark\.skip|@unittest\.skip|^\s*@(?:Disabled|Ignore)\b|\bt\.Skip\(\s*\)|expect\(\s*true\s*\)\.(?:toBe\(\s*true|toBeTruthy)|\bassert\s+True\s*$)/],
  ['a button or link that does nothing', /(?:^(?!\s*(?:\/\/|\*)).*<a\s(?![^>]*(?:role=|data-|onclick|@click))[^>]*\bhref=["']#["'][^>]*>(?!\s*(?:top|back to top|nach oben))|\balert\(\s*["'`][^"'`]*(?:coming soon|not (?:yet )?(?:implemented|available)|todo)|\b(?:onclick|onClick)=["']["'])/i, true],
];
const MORE_EXT = /\.(?:html?|css|scss|sql|vue|svelte|astro|sh|ps1)$/i;

export function findShortcuts(tools: ProjectTools, max = 10): Found[] {
  const out: Found[] = [], c = tools.changes;
  for (const f of c?.files ?? []) {
    if (out.length >= max || !(CODE_EXT.has(path.extname(f.path).toLowerCase()) || MORE_EXT.test(f.path))) continue;
    const now = tools.whole(f.path)?.split(/\r?\n/); // with comments: that is where a TODO stands
    if (!now) continue;
    const rows = c!.rows(f), fresh = new Set((rows ? rows.filter(r => r[0] === '+').map(r => r[3]) : f.existed === false || f.after !== null && f.before === null && f.existed !== true ? (f.after ?? '').split('\n') : []).map(l => l.trim()).filter(Boolean));
    now.forEach((l, i) => {
      if (out.length >= max || l.length > 600 || !fresh.has(l.trim())) return;
      // "catch (e) {" and "}" in the next line are one empty block.
      const next = now[i + 1] ?? '', both = /[{:]\s*$/.test(l) && /^\s*(?:\}|pass\s*$|\.\.\.\s*$)/.test(next) ? `${l.trimEnd()} ${next.trim()}` : l;
      const hit = LOOK.find(([, re, notInTests]) => (re.test(l) || re.test(both)) && !(notInTests && TEST.test(f.path)));
      if (hit) out.push({ kind: 'shortcut', what: hit[0], file: f.path, line: i + 1, code: redactSecrets(l.trim()).slice(0, 160) });
    });
  }
  return out;
}

const API_FILES = 4000, API_BYTES = 25e6, MANIFEST = /(?:^|\/)(?:package\.json|pom\.xml|build\.gradle(?:\.kts)?|pyproject\.toml|requirements\.txt|manage\.py|go\.mod|composer\.json|Gemfile|[^/]+\.csproj)$/;
/**
 * Pages that call an address which this project does not offer. Only calls that this answer wrote, and calls to
 * addresses that this answer took away. Null when it was not checked: no own API here, or the project is too big.
 */
export function findBrokenCalls(tools: ProjectTools, max = 10): Found[] | null {
  const c = tools.changes, all = tools.list();
  if (!c?.files.length || !c.files.some(f => API_EXT.test(f.path) && !notProduct(f.path))) return null;
  const use = all.files.filter(f => API_EXT.test(f) && !notProduct(f));
  if (!all.complete || use.length > API_FILES) return null;
  const input: { path: string; text: string }[] = [];
  let size = 0;
  for (const f of use) {
    const s = tools.safe(f);
    if ('why' in s) continue;
    try { const n = fs.statSync(s.abs).size; if (n > MAX_BYTES) continue; if ((size += n) > API_BYTES) return null; input.push({ path: f, text: fs.readFileSync(s.abs, 'utf8') }); } catch { /* gone meanwhile */ }
  }
  const parts = ['', ...new Set(all.files.filter(f => MANIFEST.test(f)).map(f => path.posix.dirname(f)).filter(d => d !== '.'))], api = readApi(input, parts), broken = brokenCalls(api);
  if (!api.routes.length || !api.calls.length || api.byHand) return null;
  if (!broken.length) return [];
  const old = new Map(c.files.filter(f => f.before !== null).map(f => [f.path, f.before!])), was = old.size ? new Set(brokenCalls(readApi(input.map(x => ({ ...x, text: old.get(x.path) ?? x.text })), parts)).map(b => `${b.file} ${b.call}`)) : null;
  const out: Found[] = [];
  for (const b of broken) {
    const f = c.files.find(x => x.path === b.file), text = input.find(x => x.path === b.file)!.text.split(/\r?\n/)[b.line - 1]?.trim() ?? '', rows = f && c.rows(f), wrote = !!f && (rows ? rows.some(r => r[0] === '+' && r[3].trim() === text) : f.existed === false);
    // An older mistake of somebody else is not the work of this answer.
    if (!wrote && !(was && !was.has(`${b.file} ${b.call}`))) continue;
    out.push({ kind: 'api', what: b.kind === 'missing' ? `calls ${b.call}, but the project has no such address` : `calls ${b.call}, but there the API only offers ${b.offers}`, file: b.file, line: b.line, code: redactSecrets(text).slice(0, 160), ...(b.at ? { note: b.at } : {}) });
    if (out.length >= max) break;
  }
  return out;
}
