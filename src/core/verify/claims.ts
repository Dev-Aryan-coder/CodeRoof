// Splits an AI answer into claims that can be checked. 0 AI.
// Careful on purpose: advice, questions and plans ("you could add…") are not claims.

import { Claim, ClaimKind } from './types';

export const MAX_CLAIMS = 40;

const DONE = 'added|created|implemented|wrote|built|installed|updated|upgraded|changed|modified|fixed|removed|deleted|dropped|renamed|moved|replaced|extracted|refactored|configured|enabled|disabled|registered|introduced|included|set up|wired|protected|secured|encrypted|hashed|trimmed|reused|guarded|mounted|exported|converted|switched|migrated|simplified|optimi[sz]ed|cleaned up|restricted|sanitized|escaped|extended';
const DOING = new RegExp(`\\b(?:${DONE})\\b`, 'i');
/** "I added…", "Added…", "… was added" — not "with all the updated details". */
const SAYS_DONE = new RegExp(`^(?:(?:I|we)(?:'ve| have)?\\s+(?:also\\s+|now\\s+)?)?(?:${DONE})\\b|\\b(?:has|have|was|were|is|are)\\s+(?:now\\s+|also\\s+)?(?:been\\s+)?(?:${DONE})\\b`, 'i');
const STATE = /\b(?:uses?|has|have|contains?|returns?|exports?|imports?|listens?|validates?|handles?|checks?|calls?|exists?|is|are|now|works?)\b/i;
const NOT_A_CLAIM = /\?\s*$|\b(?:you (?:can|could|should|may|might|need|must|will|'ll)|if you|would|could|might|should|let me know|want me to|do you want|i recommend|consider|i(?:'ll| will| can)|going to|next steps?|to do this|for example|please)\b|\be\.g\./i;
export const NEGATED = /^(?:syntax|type|lint) ?checks?\b|\b(?:did not|didn't|haven't|have not|hasn't|not yet|wasn't|weren't|no changes?)\b/i;
const TESTS = /\b(?:all|every|the|\d+)?\s*(?:unit |integration )?tests?\b[^.]{0,40}\b(?:pass(?:es|ed|ing)?|green|succeed(?:s|ed)?|successful)\b/i;
/** Big promises that no tool can prove. They are shown, so that nobody takes them as checked. */
export const PROMISE = /\b(?:(?:safe|ready) for production|production[- ]ready|bug[- ]free|(?:fully|completely|100%) (?:secure|safe|tested|working|functional)|(?:is|are) now (?:secure|safe|bulletproof))\b/i;
const REMOVED = /\b(?:removed|deleted|dropped)\b/i;

const FILE = /(?:^|[\s`"'(])((?:[A-Za-z]:\/|\.{0,2}\/)?(?:[\w@.-]+\/)*[\w@.-]*\.(?:tsx?|jsx?|mjs|cjs|json|java|kts?|py|go|cs|cpp|hpp|cc|c|h|rb|php|swift|rs|scala|dart|vue|svelte|sql|html?|s?css|md|ya?ml|toml|xml|gradle|properties|txt|sh|env(?:\.\w+)?))(?::(\d+))?(?=$|[\s`"'),.:;!?])/g;
/** Looks like a file, but is none: Node.js, process.env, res.json */
const NO_FILE = /^(?:(?:node|next|nuxt|vue|express|react|three|chart|d3|nest|socket|moment|day|alpine|ember|backbone|discord|p5|electron|solid|preact|koa|passport|sequelize)\.js|(?:process|import\.meta|meta)\.env(?:\.\w+)?|(?:res|req|response|request|ctx|reply|c|r)\.(?:json|html|txt|xml|sql))$/i;
const TICKED = /`([^`\n]+)`/g;
const IDENT = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?(?:\(\))?$/;
/** Package names are never written with capital letters, so `toResponse` is none. */
const PACKAGE = /^(?:@[a-z0-9_.-]+\/)?[a-z][a-z0-9_.-]*(?:@[\^~]?[\w.-]+)?$/;
/** "no `x` references": the sentence is right when x is NOT there. */
const WITHOUT = /\b(?:no|without|zero|any)\s+(?:more\s+)?`[^`]+`/i;
const ROUTE = /\b(GET|POST|PUT|PATCH|DELETE)\s+`?(\/[\w/:{}.*-]*)/g;
/** Words in backticks that are never a symbol of the project. */
const PLAIN = new Set(['true', 'false', 'null', 'undefined', 'string', 'number', 'boolean', 'object', 'any', 'void', 'npm', 'node', 'yarn', 'pnpm', 'git', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'async', 'await', 'const', 'let', 'var', 'function', 'class', 'return', 'import', 'export', 'require', 'main', 'dev']);

/** Sentences outside of code blocks, headings and tables, without list marks. */
export function sentences(answer: string): string[] {
  return answer.slice(0, 200_000)
    .replace(/```[\s\S]*?(?:```|$)/g, '\n')
    .split(/\r?\n/)
    .filter(l => !/^\s*(?:#|\|)/.test(l))
    .map(l => l.replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+/, '').replace(/^\[[ xX]\]\s+/, '').replace(/^[✅✔☑•]\uFE0F?\s*/u, '').replace(/\*\*|__/g, '').trim())
    .flatMap(l => l.split(/(?<=[.!?])\s+(?=[A-Z`"'\d])/))
    .map(s => s.trim())
    // Nobody writes a sentence of 1500 characters. Longer ones only cost time.
    .filter(s => s.length > 5).map(s => s.slice(0, 1500)).slice(0, 1000);
}

/** "I added A, installed B, and all tests pass" → three parts. */
export function clauses(sentence: string): string[] {
  const cut = new RegExp(`(?:\\s*[,;]\\s*(?:and\\s+|then\\s+)?|\\s+and\\s+(?:then\\s+)?)(?=(?:I\\s+|I've\\s+|also\\s+|now\\s+)*(?:${DONE})\\b|(?:all\\s+|the\\s+|\\d+\\s+)*(?:unit\\s+)?tests?\\b)`, 'gi');
  return sentence.split(cut).map(s => s.trim()).filter(s => s.length > 5);
}

const SAME = '(?:intact|unchanged|untouched)';
/** "did not touch …", "no changes to …" — not "did not change the port in a.js": that is about a part. */
const NO_TOUCH = /\b(?:(?:did not|didn't|have not|haven't|without) (?:touch|chang|modif|edit|alter)[a-z]*|no changes? (?:(?:were |was )?made )?(?:to|in)) (?:(?:the|any|existing|files?) ){0,3}/i;
/** "left …" + files + "unchanged", and "left intact: …" */
const LEFT = /\b(?:left|kept|keeps?) (?:the )?(?:files? )?/i, LEFT_LIST = new RegExp(`\\b(?:left|kept|remain(?:s|ed)?|stay(?:s|ed)?) (?:fully |completely )?${SAME} ?: ?`, 'i');
const AFTER_LEFT = new RegExp(`^ ?(?:${SAME}|as (?:is|it was|they were))\\b`, 'i');
const AFTER_START = new RegExp(`^ ?(?:is|are|was|were|remains?|remained|stays?|stayed) (?:left )?(?:${SAME}|not (?:changed|touched|modified|edited))\\b`, 'i');
const A_PART = /^ ?(?:\w{1,30} )?(?:route|function|port|test|part|api)s?\b/i;

/** The file names that stand in a row from here: "`a.js`, `b.js` and c.js". One step at a time, so no text can make it slow. */
function namesFrom(text: string, at: number): { files: string[]; rest: string } {
  const files: string[] = [], one = /`?([\w@./:-]{1,200})`?/y, gap = / ?(?:, ?(?:and )?|and |& ?)/y;
  let end = at;
  for (let pos = at; files.length < 30;) {
    one.lastIndex = pos;
    const m = one.exec(text), name = m?.[1].replace(/[.:]+$/, '');
    if (!m || !name || !/\.\w{1,10}$/.test(name) || NO_FILE.test(name)) break;
    files.push(name.replace(/^\.\//, '')); end = one.lastIndex;
    gap.lastIndex = end;
    if (!gap.exec(text)) break;
    pos = gap.lastIndex;
  }
  return { files, rest: text.slice(end) };
}

function untouchedFiles(text: string): string[] {
  const from = (re: RegExp) => { const m = re.exec(text); return m ? namesFrom(text, m.index + m[0].length) : null; };
  const no = from(NO_TOUCH), list = from(LEFT_LIST), left = from(LEFT), start = namesFrom(text, 0);
  if (no?.files.length && !A_PART.test(no.rest)) return no.files;
  if (list?.files.length) return list.files;
  if (left?.files.length && AFTER_LEFT.test(left.rest)) return left.files;
  return start.files.length && AFTER_START.test(start.rest) ? start.files : [];
}
const ONLY = /\bno other files? (?:(?:was|were|has been|have been) )?(?:changed|touched|modified|edited)\b|\b(?:did not|didn't) (?:touch|change|modify|edit) (?:any other files?|anything else)\b|^(?:I(?:'ve| have)? )?only (?:changed|modified|touched|edited|updated)\b(?=.{0,300}\.\w{1,10}\b)/i;

/** A Markdown link. Folder names may hold spaces and brackets: [app.js](file:///C:/My Files (x86)/app.js). */
const URL_PART = '(?:file:(?:[^()\\n]|\\([^()\\n]*\\)){1,600}|[^()\\s]{1,600})';
/** Only the label. The address holds the folders (and the name) of the user, so it is never sent or saved. */
export const labelsOnly = (s: string) => s.replace(new RegExp(`\\[([^\\]\\n]{1,200})\\]\\(${URL_PART}\\)`, 'gi'), '$1');

/**
 * Antigravity writes files as links: [app.js](file:///C:/project/src/app.js#L9-L13).
 * `readable` turns them into `src/app.js` for our rules; `original` puts the author's words back.
 */
function linkReader(answer: string, root?: string): { marked: string; readable(s: string): string; original(s: string): string } {
  const links: { raw: string; as: string }[] = [];
  const base = root ? posix(root).replace(/\/$/, '') + '/' : null;
  const marked = answer.replace(/[\uE000\uE001]/g, '').replace(new RegExp(`\`?\\[([^\\]\\n]{1,200})\\]\\((${URL_PART})\\)\`?`, 'gi'), (raw, label: string, url: string) => {
    let as = label.replace(/`/g, '');
    if (/^file:/i.test(url)) {
      let p = url.replace(/^file:\/*/i, '/').replace(/[#?].*$/, '');
      try { p = decodeURIComponent(p); } catch { /* keep as written */ }
      p = p.replace(/^\/([a-z]:)/i, '$1');
      // Outside the project: keep the full path, the tools will refuse to read it.
      as = base && p.toLowerCase().startsWith(base.toLowerCase()) ? p.slice(base.length) : p;
    } else if (/^https?:/i.test(url) && !/\.\w{1,5}$/.test(as)) return label; // an ordinary web link
    links.push({ raw, as });
    return `\uE000${links.length - 1}\uE001`;
  });
  const put = (s: string, f: (l: { raw: string; as: string }) => string) => s.replace(/\uE000(\d+)\uE001/g, (_m, i: string) => f(links[Number(i)]));
  return { marked, readable: s => put(s, l => '`' + l.as + '`'), original: s => put(s, l => l.raw) };
}
const posix = (p: string) => p.replace(/\\/g, '/');

/** Does the sentence only say "this now exists"? If it says what the code DOES, a name proves nothing. */
const MAKES = /\b(?:added|created|implemented|wrote|built|introduced|included|registered|extracted|moved|renamed|defined|exported)\b/i;
const DESCRIBES = /\b(?:that|which|so|because|when|if|now|correctly|properly|fully)\b|\bto\s+(?!`|(?:the\s+)?(?:file|project|code|module|class)\b|[\w./-]+\.\w+)[a-z]+/i;
export const onlyExistence = (text: string) => MAKES.test(text) && !DESCRIBES.test(text.replace(/`[^`]*`/g, '`x`'));

export function extractClaims(answer: string, opts: { max?: number; root?: string } = {}): Claim[] {
  const max = opts.max ?? MAX_CLAIMS, links = linkReader(answer, opts.root);
  const out: Claim[] = [];
  const seen = new Set<string>();
  let source = '', hint: string | undefined;
  const add = (found: Omit<Claim, 'id' | 'foundBy'>) => {
    const c = { ...found, text: links.original(source), ...(hint && !found.file && found.kind !== 'tests' && found.kind !== 'package' ? { hint } : {}) };
    const key = [c.kind, c.file ?? '', c.name ?? '', c.method ?? '', c.kind === 'code' || c.kind === 'other' ? c.text.toLowerCase() : ''].join('|');
    if (seen.has(key) || out.length >= max) return;
    seen.add(key);
    out.push({ id: `C${out.length + 1}`, foundBy: 'rules', ...c });
  };

  for (const sentence of sentences(links.marked)) {
    if (out.length >= max) break;
    // "auth.js (new)" as a line of its own: what follows is about this file.
    const title = /^`?([^`\s]+\.\w{1,6})`?\s*[*_]*\s*[(–—:-]*\s*(new|created|added|updated|modified|changed|edited)?\s*(?:file)?\)?[*_:. ]*$/i.exec(links.readable(sentence));
    if (title && !NO_FILE.test(title[1])) {
      hint = title[1].replace(/^\.\//, ''); source = sentence;
      if (/^(?:new|created|added)$/i.test(title[2] ?? '')) add({ kind: 'file', text: sentence, file: hint });
      continue;
    }
    if (!/\?\s*$|\b(?:you|if|will|would|could|should|might)\b/i.test(sentence)) {
      const text = links.readable(sentence).slice(0, 600).replace(/\s+/g, ' ');
      const names = (s: string) => [...s.matchAll(FILE)].filter(m => !NO_FILE.test(m[1])).map(m => m[1].replace(/^\.\//, ''));
      const left = untouchedFiles(text), only = ONLY.test(text);
      source = sentence;
      for (const file of left) add({ kind: 'untouched', text, file });
      if (only) add({ kind: 'only', text, named: [...new Set(names(links.readable(links.marked).slice(0, 200_000)))].slice(0, 300) });
      if ((left.length && !/\bwithout\b/i.test(text)) || (only && !names(text).length)) continue;
    }
    if (NOT_A_CLAIM.test(sentence) || NEGATED.test(sentence)) continue;
    for (const part of clauses(sentence)) {
      source = part;
      const text = links.readable(part);
      if (TESTS.test(text)) { add({ kind: 'tests', text }); continue; }

      // "reuses `x` from `format.js`" says where x comes from, not where the new code is.
      const files = [...text.matchAll(FILE)].filter(m => !NO_FILE.test(m[1]) && (REMOVED.test(text) || !/\b(?:from|using|via|like|matching|see|uses)\s+(?:the\s+)?[\s`"'(]*$/i.test(text.slice(0, m.index) + m[0].slice(0, m[0].indexOf(m[1]))))).map(m => m[1].replace(/^\.\//, ''));
      const manifest = files.find(f => /(?:^|\/)(?:package\.json|requirements\.txt)$/.test(f));
      const file = files.find(f => f !== manifest);
      const ticks = [...text.matchAll(TICKED)].map(m => m[1].trim()).filter(t => !files.includes(t.replace(/^\.\//, '').replace(/:\d+$/, '')));
      const doing = DOING.test(text);
      if (!doing && !file && !ticks.length && PROMISE.test(text)) { add({ kind: 'other', text }); continue; }
      // Under the title of a file every point says something about it: "Password hashing with `scrypt`".
      if (!doing && !(STATE.test(text) && (file || ticks.length)) && !(hint && ticks.length && !TESTS.test(text))) continue;

      // "renamed `a` to `b`" = `a` is gone and `b` exists
      const rename = /\brenamed\s+`([^`]+)`\s+(?:to|as|into)\s+`([^`]+)`/i.exec(text);
      if (rename) {
        for (const [i, raw] of [rename[1], rename[2]].entries()) {
          const isFile = /\.\w{1,5}$/.test(raw) && !raw.endsWith(')');
          const kind: ClaimKind = i === 0 ? 'removed' : isFile ? 'file' : 'symbol';
          add({ kind, text, ...(isFile ? { file: raw } : { name: raw.replace(/\(\)$/, ''), file }) });
        }
        continue;
      }

      if (WITHOUT.test(text)) { add({ kind: 'code', text, file }); continue; }
      const routes = doing || file ? [...text.matchAll(ROUTE)] : [];
      const removed = REMOVED.test(text);
      const pkgTalk = /\b(?:install(?:ed)?|packages?|dependenc(?:y|ies)|librar(?:y|ies)|upgraded|versions?\s*v?\d)\b/i.test(text) || !!manifest;
      let found = false;

      // A list of addresses with more words around it ("protected routes: ... with ...") is one claim about behaviour.
      for (const r of routes.length > 1 && !onlyExistence(text) ? routes.slice(0, 1) : routes) { add({ kind: 'route', text, method: r[1], name: r[2].replace(/[.,]$/, ''), file }); found = true; }

      const bare = pkgTalk && !ticks.length ? /\binstalled\s+(?:the\s+)?((?:@[\w.-]+\/)?[a-z][\w.-]*[a-z0-9])\b/.exec(text)?.[1] : undefined;
      for (const t of bare ? [bare] : ticks) {
        if (/\s/.test(t) || t.startsWith('/') || PLAIN.has(t)) continue;
        const sym = IDENT.test(t);
        // Only when the sentence talks about packages. `no-referrer` or `todo-theme` look the same, but are values.
        if (PACKAGE.test(t) && !t.endsWith('()') && pkgTalk) {
          const at = t.lastIndexOf('@');
          const version = at > 0 ? t.slice(at + 1) : /\b(?:version|v)\s*(\d+(?:\.\d+)*)/i.exec(text)?.[1];
          add({ kind: 'package', text, name: at > 0 ? t.slice(0, at) : t, version, ...(removed ? { method: 'removed' } : {}) });
          found = true;
        } else if (sym) {
          // "exports `a`, which reads `b.c` and returns `d`" is one claim about behaviour, not four.
          if (found && !removed && !onlyExistence(text)) continue;
          add({ kind: removed ? 'removed' : 'symbol', text, name: t.replace(/\(\)$/, ''), file });
          found = true;
        }
      }
      if (found) continue;
      if (file && removed && files.length === 1 && !/\b(?:from|in|inside)\s+`?[\w./-]+$/i.test(text.slice(0, text.indexOf(file)).trimEnd() + ' x')) {
        // "deleted src/old.js" — but "removed the check from src/app.js" is about the code inside.
        const before = text.slice(0, text.indexOf(file));
        if (!/\b(?:from|in|inside|of)\b[^.]*$/i.test(before)) { add({ kind: 'removed', text, file }); continue; }
      }
      if (file && /\b(?:created|wrote)\b/i.test(text) && !/\b(?:in|inside|to|into)\s+(?:the\s+)?(?:file\s+)?`?$/i.test(text.slice(0, text.indexOf(file)))) { add({ kind: 'file', text, file }); continue; }
      if (file) { add({ kind: 'code', text, file }); continue; }
      if (SAYS_DONE.test(text) || hint) add({ kind: 'other', text });
    }
  }
  return out;
}
