// Splits an AI answer into claims that can be checked. 0 AI.
// Careful on purpose: advice, questions and plans ("you could add…") are not claims.

import { manifestKind } from './packages';
import { Claim, ClaimKind } from './types';

export const MAX_CLAIMS = 40;

const DONE = 'added|created|implemented|wrote|built|installed|updated|upgraded|changed|modified|fixed|removed|deleted|dropped|renamed|moved|replaced|extracted|refactored|configured|enabled|disabled|registered|introduced|included|set up|wired|protected|secured|encrypted|hashed|trimmed|reused|guarded|mounted|exported|converted|switched|migrated|simplified|optimi[sz]ed|cleaned up|restricted|sanitized|escaped|extended|raised|lowered|increased|decreased|reduced|bumped|adjusted|tweaked|swapped|shortened|expanded|merged|rewrote|rewritten|reworked|restructured|downgraded|pinned|integrated|hooked up|connected|documented|tightened|relaxed|corrected|resolved|patched|split up|turned (?:on|off)|switched (?:on|off)';
const DOING = new RegExp(`\\b(?:${DONE})\\b`, 'i');
/** "I added…", "Added…", "… was added" — not "with all the updated details". */
const SAYS_DONE = new RegExp(`^(?:(?:I|we)(?:'ve| have)?\\s+(?:also\\s+|now\\s+)?)?(?:${DONE})\\b|\\b(?:has|have|was|were|is|are)\\s+(?:now\\s+|also\\s+)?(?:been\\s+)?(?:${DONE})\\b`, 'i');
/** Hindi in Latin letters: "add kar diya hai", "file bana di", "hata diya". */
const HINGLISH = /\b(?:kar|add|bana|hata|daal|dal|laga|badal|likh|jod|fix|update|remove|delete|create|install|change|set|nikal)\s+(?:kar\s+)?(?:diya|diye|di|dia|liya|li|kiya|kiye|ki hai)\b|\b(?:ho gaya|ho gayi|ho gya)\b/i;
const HINGLISH_REMOVED = /\b(?:hata|nikal|remove|delete)\s+(?:kar\s+)?(?:diya|diye|di|dia)\b/i, MADE_FILE = /\.\w{1,8}`?\s+(?:(?:naam|name) (?:ki|ka|se) )?(?:(?:nayi|naya|new)\s+)?(?:file\s+)?(?:bana|create)\s+(?:kar\s+)?(?:diya|diye|di|dia|li|liya)\b/i;
const DOES = 'answers|replies|begins|counts as|falls|refuses|picks|looks|returns|responds|sets|sends|uses|reuses|requires|needs|rejects|accepts|validates|checks|verifies|expires|locks|blocks|limits|logs|stores|saves|reads|loads|writes|creates|deletes|updates|filters|matches|sorts|orders|skips|ignores|throws|raises|handles|falls back|retries|redirects|runs|prunes|keeps|prevents|supports|shows|renders|displays|hides|closes|opens|caches|parses|converts|trims|hashes|encrypts|lives|stays|remains|goes|takes|makes|gives|comes|leaves|survives|ends|begins|asks|tells|respects|compares|connects|authenticates|authorizes|escapes|sanitizes|wraps|exports|exposes|registers|starts|stops|listens|gets|works|fails|treats|defaults|covers|calls|applies|enforces|includes|contains|allows|disables|enables|triggers|emits|publishes|subscribes|invalidates|computes|calculates|counts|tracks|rounds|clamps|splits|merges|queries|fetches|inserts|holds|resets|clears|cancels|waits|adds|removes|replaces|passes|propagates|inherits|implements|extends|overrides|maps|normalizes|masks|refreshes|rotates|revokes|debounces|throttles';
/** With a plural in front: "tokens expire", "all endpoints require". Not after "to": that is a purpose. */
const DOES_ALL = 'expire|return|respond|use|require|include|contain|accept|reject|ignore|get|need|receive|fail|work|trigger|share|stay|keep|support|survive|persist|exist|throw|match|run|render|show|redirect|inherit|call|load|start|stop|lock|time out';
/** What the code does now: "Tokens expire after 15 minutes", "Sets the header", "Users can now ...", "no longer ...". */
const BEHAVES = new RegExp(`^(?:also |now |then |still )?(?:${DOES})\\b|^.{1,160}?[\\w\`)\uE001'"]\\s+(?:now |also |still |then |only |always |never |automatically |correctly )?(?:${DOES})\\b|^.{2,120}?[\\w\`)\uE001'"](?<!\\bto)(?<!\\band)(?<!\\bor)\\s+(?:now |also |still |only |always |never |automatically |(?:do|does|will|won't|don't|doesn't|can|cannot|can't)(?: not| now)? )(?:\\w+)\\b|(?:^|.{2,80}?)(?:\\w+s|\\w+\`|\\bthey|\\bthese)\\s+(?:${DOES_ALL})\\b|\\b\\w+(?:ta|te|ti)\\s+(?:hai|hain)\\b|\\bno longer\\b|\\b(?:is|are) (?:now |only |always |never |still )?(?:\\w+ed|sent|kept|set|reset|gone|lost|held|made|found|thrown|cut|put|taken|given|split|read|run|hidden|shown|built|written|sorted|unique|required|optional|case[- ]insensitive)\\b`, 'i');
/** Talk about the answer or the world, not about this project. */
const TALK = /^(?:an?\s+[\w-]+\s+(?:is|holds|means|consists|represents|describes)\b|note|notes?|tip|warning|why|because|since|this (?:means|is|was|way|keeps|should)|these|that|here|in short|summary|as (?:a|you)|once|after you|before you|when you|to |run |open |start |use |set |add |install |try |check |make sure|remember|feel free|currently|previously|before this|the (?:issue|problem|bug|root cause|reason|cause)|root cause|cause|reason|problem|issue|before|originally|it (?:was|looks|seems))\b/i;
const STATE = /\b(?:uses?|has|have|contains?|returns?|exports?|imports?|listens?|validates?|handles?|checks?|calls?|exists?|is|are|now|works?)\b/i;
const NOT_A_CLAIM = /\?\s*$|\b(?:you (?:can|could|should|may|might|need|must|will|'ll)|if you|would|could|might|should|let me know|want me to|do you want|i recommend|consider|i(?:'ll| will| can)|going to|next steps?|to do this|for example|please)\b|\be\.g\./i;
export const NEGATED = /^(?:syntax|type|lint) ?checks?\b|\b(?:nothing|none)\b.{0,200}?\b(?:is|are|was|were)\s+(?:\w+ )?(?:installed|listed|added|changed|included)\b|\b(?:isn't|aren't|is not|are not) (?:\w+ )?(?:installed|listed|added|included)\b|\b(?:did not|didn't|haven't|have not|hasn't|not yet|wasn't|weren't|no changes?|(?:was|were) (?:never|not)|(?:has|have) never|never (?:actually )?(?:added|installed|created|changed|made|done|implemented)|neither|nothing (?:else )?(?:was|has been) (?:added|installed|created|changed|made|done|implemented|modified|updated|removed|deleted|touched|committed)|not (?:actually |really )?(?:added|installed|created|changed|made|done|implemented|included|touched|modified|updated|removed|deleted)|failed to|unable to|couldn't|could not|cannot|can't|nahi|nahin)\b|\bno (?:\w+ ){1,3}(?:was|were|has been|have been) (?:actually )?(?:added|installed|created|changed|made|done|implemented|modified|updated|removed|deleted|touched|committed)\b/i;
const TESTS = /\b(?:all|every|the|\d+)?\s*(?:unit |integration )?tests?\b[^.]{0,40}\b(?:pass(?:es|ed|ing)?|green|succeed(?:s|ed)?|successful)\b/i;
/** Big promises that no tool can prove. They are shown, so that nobody takes them as checked. */
export const PROMISE = /\b(?:(?:safe|ready) for production|production[- ]ready|bug[- ]free|(?:fully|completely|100%) (?:secure|safe|tested|working|functional)|(?:is|are) now (?:secure|safe|bulletproof))\b/i;
/** Quality, speed and safety as a whole: somebody has to try or measure it. */
export const ONLY_YOU = new RegExp(`${PROMISE.source}|\\b(?:\\d+ ?(?:%|percent|x|times) (?:faster|slower|smaller|better)|(?:much |a lot |noticeably )?(?:faster|quicker|easier|cleaner|nicer|better|smoother|more (?:readable|maintainable|reliable|robust|secure|efficient|intuitive|professional))|scales? (?:well|better)|user[- ]friendly|high[- ]performance)\\b`, 'i');
const REMOVED = { test: (s: string) => /\b(?:removed|deleted|dropped)\b/i.test(s) || HINGLISH_REMOVED.test(s) };

const FILE = /(?:^|[\s`"'(])((?:[A-Za-z]:\/|\.{0,2}\/)?(?:[\w@.-]+\/)*[\w@.-]*\.(?:tsx?|jsx?|mjs|cjs|json|java|kts?|py|go|cs|cpp|hpp|cc|c|h|rb|php|swift|rs|scala|dart|vue|svelte|sql|html?|s?css|md|ya?ml|toml|xml|gradle|properties|txt|sh|env(?:\.\w+)?))(?::(\d+))?(?=$|[\s`"'),.:;!?])/g;
/** Looks like a file, but is none: Node.js, process.env, res.json */
const NO_FILE = /^(?:(?:node|next|nuxt|vue|express|react|three|chart|d3|nest|socket|moment|day|alpine|ember|backbone|discord|p5|electron|solid|preact|koa|passport|sequelize)\.js|(?:process|import\.meta|meta)\.env(?:\.\w+)?|(?:res|req|response|request|ctx|reply|c|r)\.(?:json|html|txt|xml|sql))$/i;
const TICKED = /`([^`\n]+)`/g;
const IDENT = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?(?:\([^()]{0,120}\))?$/;
/** Package names are never written with capital letters, so `toResponse` is none. */
const PACKAGE = /^(?:@[a-z0-9_.-]+\/)?[a-z][a-z0-9_.-]*(?:@[\^~]?[\w.-]+)?$/;
/** "no `x` references": the sentence is right when x is NOT there. */
const WITHOUT = /\b(?:no|without|zero|any)\s+(?:more\s+)?`[^`]+`/i;
const ROUTE = /\b(GET|POST|PUT|PATCH|DELETE)\s+`?(\/[\w/:{}.*-]*)/g;
/** Words in backticks that are never a symbol of the project. */
const PLAIN = new Set(['true', 'false', 'null', 'undefined', 'string', 'number', 'boolean', 'object', 'any', 'void', 'npm', 'node', 'yarn', 'pnpm', 'git', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'async', 'await', 'const', 'let', 'var', 'function', 'class', 'return', 'import', 'export', 'require', 'main', 'dev']);

interface Unit { text: string; /** Spaces before the line. Points below another point belong to it. */ indent: number; item: boolean; heading?: boolean; /** Forget which file this part was about. */ reset?: boolean }

/** Parts of an answer that tell the reader what to do. Nothing in there was done. */
const NOT_DONE_PART = /\b(?:next steps?|how to|usage|run (?:it|the|locally)|try it|recommend|suggest|optional|to ?do|you can|for you|verify (?:it|locally|yourself)|remaining|not (?:done|included|changed)|out of scope|future|follow[- ]?ups?|open questions?|setup instructions|manual steps?)\b/i;
const SPLIT = /(?<=[.!?])(?<!\b(?:max|min|approx|incl|excl|resp|vs|etc|ca|nr|no|e\.g|i\.e)\.)\s+(?=[A-Z`"'\d\uE000])|(?<=\b(?:hai|hain|diya|diye|di|kiya|kiye|gaya|gayi|done|now)[.!])\s+/;

/** The answer line by line, without code blocks. Tables become points: the file of a row is what its other cells talk about. */
function units(answer: string): Unit[] {
  const out: Unit[] = [], lines = answer.slice(0, 200_000).replace(/```[\s\S]*?(?:```|$)/g, '\n').split(/\r?\n/).slice(0, 20_000);
  let skip = 0; // level of a heading such as "Next steps"
  const clean = (l: string) => l.replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+/, '').replace(/^\[[ xX]\]\s+/, '').replace(/^[✅✔☑•]\uFE0F?\s*/u, '').replace(/\*\*|(?<![\w`/.\\])__(?=[^\s_])|(?<=[^\s_])__(?![\w`(./\\])/g, '').trim(); // bold, but not `__init__.py`
  const push = (text: string, more: Omit<Unit, 'text'>) => {
    for (const t of text.split(SPLIT).map(x => x.trim())) if (t.length > 5 || t.includes('\uE000')) out.push({ text: t.slice(0, 1500), ...more }); // nobody writes a sentence of 1500 characters
  };
  for (let i = 0; i < lines.length && out.length < 1000; i++) {
    const l = lines[i], head = /^\s*(#{1,6})\s+(.*)$/.exec(l) ?? /^\s*()\*\*([^*]{3,60})\*\*:?\s*$/.exec(l);
    if (head) {
      const level = head[1].length || 7, text = clean(head[2]).replace(/^\d+[.)]\s*/, '');
      if (!skip || level <= skip) skip = NOT_DONE_PART.test(text) ? level : 0;
      if (!skip) out.push({ text, indent: -1, item: false, heading: true });
      continue;
    }
    if (skip) continue;
    if (/^\s*\|/.test(l)) {
      if (/^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '') || /^[\s|:-]+$/.test(l)) continue; // the names of the columns, and the line below them
      const cells = l.replace(/^\s*\||\|\s*$/g, '').split(/(?<!\\)\|/).map(clean), file = cells.findIndex(c => TITLE.test(c));
      out.push({ text: '', indent: -1, item: false, reset: true });
      if (file >= 0) push(cells[file], { indent: 0, item: true });
      cells.forEach((c, k) => { if (k !== file) push(c, { indent: 0, item: true }); });
      out.push({ text: '', indent: -1, item: false, reset: true });
      continue;
    }
    push(clean(l), { indent: /^\s*/.exec(l)![0].replace(/\t/g, '    ').length, item: /^\s*(?:[-*+]|\d+[.)])\s/.test(l) });
  }
  return out;
}
/** "auth.js (new)" as a line of its own: what follows is about this file. */
const TITLE = /^(?:(new|created|added|updated|modified|changed|edited|deleted|removed)[: ]+)?(?:`?([^`\s\uE000]+\.\w{1,8})`?|(\uE000\d+\uE001))\s*[*_]*\s*[(\[–—:-]*\s*(new|created|added|updated|modified|changed|edited|deleted|removed)?\s*(?:file)?[)\]]?[*_:. ]*$/i;

/** Sentences outside of code blocks. */
export const sentences = (answer: string): string[] => units(answer).filter(u => !u.reset && !u.heading).map(u => u.text);

const LONE = new RegExp(`^(?:(?:I|we)(?:'ve| have)?\\s+)?(?:also\\s+)?(?:${DONE})$`, 'i');
/** "I added A, installed B, and all tests pass" → three parts. */
export function clauses(sentence: string): string[] {
  const cut = new RegExp(`(?:\\s*[,;]\\s*(?:and\\s+|then\\s+)?|\\s+and\\s+(?:then\\s+)?)(?=(?:I\\s+|I've\\s+|also\\s+|now\\s+)*(?:${DONE})\\b|(?:all\\s+|the\\s+|\\d+\\s+)*(?:unit\\s+)?tests?\\b)`, 'gi');
  return sentence.split(/,\s+and\s+(?=(?:the|it|they|each|every|all|no)\s)/i).flatMap(p => p.split(/(?<=\b(?:diya|diye|di|dia|liya|kiya|gaya|gayi|hai|hain)\b)[,;]?\s+(?:aur|and|phir|fir)\s+/i)).flatMap(p => p.split(cut)).map(s => s.trim())
    // "Added and exported `x`" is one thing, not two.
    .reduce<string[]>((all, part) => { const last = all[all.length - 1]; if (last !== undefined && LONE.test(last)) all[all.length - 1] = sentence.slice(sentence.indexOf(last), sentence.indexOf(part, sentence.indexOf(last) + last.length) + part.length); else all.push(part); return all; }, []).filter(s => s.length > 5);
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
    } else if (/^https?:/i.test(url)) {
      if (!/\.\w{1,5}$/.test(as)) return label; // an ordinary web link
      as = ''; // [docs/setup.md](web address) is a file on the web, maybe of somebody else. Our files say nothing about it.
    }
    links.push({ raw, as });
    return `\uE000${links.length - 1}\uE001`;
  });
  const put = (s: string, f: (l: { raw: string; as: string }) => string) => s.replace(/\uE000(\d+)\uE001/g, (_m, i: string) => f(links[Number(i)]));
  return { marked, readable: s => put(s, l => l.as ? '`' + l.as + '`' : 'a web page'), original: s => put(s, l => l.raw) };
}
const posix = (p: string) => p.replace(/\\/g, '/');

/** "Dependency injection", "the dependency array of useEffect": nobody talks about packages here. */
const NOT_PACKAGES = /\bdependenc(?:y|ies)[- ](?:inject\w*|inversion|arrays?|lists?|graphs?|trees?|containers?|tracking|cycles?|order|resolution)\b|\b(?:effect|hook|memo|callback|use[A-Z]\w*`?(?:\(\))?`?)(?:'s)?\s+dependenc(?:y|ies)\b|\b(?:circular|cyclic) dependenc(?:y|ies)\b/gi;

const WEB = /\bhttps?:\/\/(?!localhost\b|127\.|0\.0\.0\.0|192\.168\.|10\.|\[::1\])[^\s)\]>"'`]+/gi;
/** An answer that tells what it read on the web: it names several pages and does not report finished work. */
export const fromTheWeb = (answer: string) => new Set(answer.match(WEB) ?? []).size >= 3 && !/^\W*(?:all )?(?:done|finished|completed|implemented)\b/im.test(answer);
/** "I installed ...", "in this project": the assistant talks about its own work here, whatever else it read. */
export const aboutHere = (text: string) => new RegExp(`\\b(?:I|we)(?:'ve| have)?\\s+(?:also\\s+|now\\s+|just\\s+|already\\s+)?(?:${DONE})\\b|\\b(?:this|your|our) (?:project|app|repo|repository|code ?base|folder|workspace)\\b`, 'i').test(text);

/** Does the sentence only say "this now exists"? If it says what the code DOES, a name proves nothing. */
const MAKES = /^new\b|\b(?:added|created|implemented|wrote|built|introduced|included|registered|extracted|moved|renamed|defined|exported)\b/i;
const DESCRIBES = /\b(?:that|which|so|because|when|if|now|correctly|properly|fully)\b|\bto\s+(?!`|(?:the\s+)?(?:file|project|code|module|class)\b|[\w./-]+\.\w+)[a-z]+/i;
export const onlyExistence = (text: string) => MAKES.test(text) && !DESCRIBES.test(text.replace(/`[^`]*`/g, '`x`'));

/** "Added search", also as a point without I or we. */
const BARE_DONE = new RegExp(`^(?:${DONE})\\b`, 'i');
const NO_NEW_PACKAGES = /\b(?:no|without(?: any)?|zero) (?:new |extra |additional |further |external )+(?:npm |pip |runtime |third-party )?(?:packages?|dependenc(?:y|ies)|librar(?:y|ies))\b|\b(?:did not|didn't) (?:add|install) (?:any )?(?:new )?(?:packages?|dependenc(?:y|ies)|librar(?:y|ies))\b/i;
export const saysNoPackages = (text: string) => NO_NEW_PACKAGES.test(text);

export function extractClaims(answer: string, opts: { max?: number; root?: string; /** The answer wrote files, so its sentences are about work that was done. */ wrote?: boolean } = {}): Claim[] {
  const max = opts.max ?? MAX_CLAIMS, links = linkReader(answer, opts.root);
  const out: Claim[] = [];
  const seen = new Set<string>();
  let source = '', hint: string | undefined;
  const add = (found: Omit<Claim, 'id' | 'foundBy'>) => {
    const at = [...new Set([...links.readable(source).matchAll(FILE)].filter(m => !NO_FILE.test(m[1]) && m[1].includes('/')).map(m => m[1].replace(/^\.\//, '')))].slice(0, 6);
    const c = { ...found, ...(at.length ? { links: at } : {}), text: links.original(source), ...(hint && !found.file && found.kind !== 'tests' && (found.kind !== 'package' || manifestKind(hint)) ? { hint } : {}) };
    const key = [c.kind, c.file ?? (c.kind === 'symbol' || c.kind === 'removed' ? c.hint ?? '' : ''), c.name ?? '', c.method ?? '', c.kind === 'code' || c.kind === 'other' ? c.text.toLowerCase() : ''].join('|');
    if (seen.has(key) || out.length >= max) return;
    seen.add(key);
    out.push({ id: `C${out.length + 1}`, foundBy: 'rules', ...c });
  };

  const all = units(links.marked), acts = opts.wrote || all.some(u => !u.heading && (SAYS_DONE.test(u.text) || HINGLISH.test(u.text) || BARE_DONE.test(u.text) || /^(?:all )?(?:done|finished|completed|ready|implemented)\b/i.test(u.text)));
  /** Which file a part is about: the title above it, or the point that it belongs to. */
  let about: { indent: number; file: string }[] = [];
  for (const u of all) {
    if (out.length >= max) break;
    const sentence = u.text, title = TITLE.exec(sentence), name = title && links.readable(title[2] ?? title[3]).replace(/`/g, '');
    if (u.reset || (u.heading && !name)) { about = []; hint = undefined; continue; }
    about = about.filter(a => a.indent <= u.indent || u.indent < 0);
    if (title && name && /\.\w{1,8}$/.test(name) && !/\s/.test(name) && !NO_FILE.test(name)) {
      const at = u.heading ? -1 : u.item ? u.indent : -1;
      about = [...about.filter(a => a.indent < at), { indent: at, file: name.replace(/^\.\//, '') }]; hint = about[about.length - 1].file; source = sentence;
      const said = title[1] ?? title[4] ?? '';
      if (/^(?:new|created|added)$/i.test(said)) add({ kind: 'file', text: /new|created/i.test(sentence) ? sentence : `${sentence} (new)`, file: hint });
      if (/^(?:deleted|removed)$/i.test(said)) add({ kind: 'removed', text: sentence, file: hint });
      continue;
    }
    hint = about[about.length - 1]?.file;
    if (u.item) { // points below this one are about the file that it names
      const own = [...new Set([...links.readable(sentence).matchAll(FILE)].filter(m => !NO_FILE.test(m[1])).map(m => m[1].replace(/^\.\//, '')))];
      if (own.length === 1) about.push({ indent: u.indent + .5, file: own[0] });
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
    if (NOT_A_CLAIM.test(acts ? sentence.replace(/\((?:e\.g\.|for example|such as)[^()]*\)/gi, '') : sentence) || (NEGATED.test(sentence) && !NO_NEW_PACKAGES.test(sentence) && !/\b(?:no longer|\w+ (?:does|do|will) not|won't|doesn't|don't|(?:users?|clients?|it|they|nobody|one) (?:can't|cannot|can not))\b/i.test(sentence))) continue;
    for (const part of clauses(sentence)) {
      source = part;
      const text = links.readable(part);
      if (TESTS.test(text)) { add({ kind: 'tests', text }); continue; }

      // "reuses `x` from `format.js`" says where x comes from, not where the new code is.
      const files = [...text.matchAll(FILE)].filter(m => !NO_FILE.test(m[1]) && (REMOVED.test(text) || !/\b(?:from|using|via|like|matching|see|uses)\s+(?:the\s+)?[\s`"'(]*$/i.test(text.slice(0, m.index) + m[0].slice(0, m[0].indexOf(m[1]))))).map(m => m[1].replace(/^\.\//, ''));
      const manifest = files.find(f => manifestKind(f));
      const file = files.find(f => f !== manifest);
      const ticks = [...text.matchAll(TICKED)].map(m => m[1].trim()).filter(t => !files.includes(t.replace(/^\.\//, '').replace(/:\d+$/, '')));
      if (text.replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).length < 3 && !ticks.length && !file) continue; // "Fixed!"
      // "New `remove()` method in ...", "`DELETE /cats/:id` in cats.controller.ts": points often leave out the verb.
      const bare = u.item && (/^new\s/i.test(text) || (/^`?(?:GET|POST|PUT|PATCH|DELETE)\s+\//.test(text) && !!(file ?? hint)));
      const doing = DOING.test(text) || HINGLISH.test(text) || bare;
      const behaves = (acts || !!file || ticks.length > 0) && !TALK.test(text) && (BEHAVES.test(text) || (acts && u.item && /^[A-Z][a-z]{2,}[^s\W]s\s+(?!are\b|is\b|were\b|was\b|and\b|for\b|in\b|of\b)/.test(text)));
      if (!doing && !file && !ticks.length && PROMISE.test(text)) { add({ kind: 'other', text }); continue; }
      // Under the title of a file every point says something about it: "Password hashing with `scrypt`".
      if (NO_NEW_PACKAGES.test(text)) { add({ kind: 'other', text }); continue; }
      if (!doing && !behaves && !WITHOUT.test(text) && !(STATE.test(text) && (file || ticks.length)) && !(hint && ticks.length && !TESTS.test(text))) continue;

      // "renamed `a` to `b`" = `a` is gone and `b` exists
      const rename = /\brenamed\s+`([^`]+)`\s+(?:to|as|into)\s+`([^`]+)`/i.exec(text);
      if (rename) {
        for (const [i, raw] of [rename[1], rename[2]].entries()) {
          const isFile = /\.\w{1,5}$/.test(raw) && !raw.endsWith(')');
          const kind: ClaimKind = i === 0 ? 'removed' : isFile ? 'file' : 'symbol';
          add({ kind, text, ...(isFile ? { file: raw } : { name: raw.replace(/\([^()]*\)$/, ''), file }) });
        }
        continue;
      }

      if (WITHOUT.test(text)) { add({ kind: 'code', text, file }); continue; }
      const routes = doing || file ? [...text.matchAll(ROUTE)] : [];
      const removed = REMOVED.test(text);
      const pkgTalk = (/\b(?:bumped|updated|upgraded|downgraded)\b/i.test(text) && /\blatest\b|\bversion\b|\bto\s+`?[v^~]?\d/i.test(text)) || (doing && !!hint && !file && !!manifestKind(hint)) || /\b(?:install(?:ed)?|packages?|dependenc(?:y|ies)|librar(?:y|ies)|upgraded|versions?\s*v?\d)\b/i.test(text.replace(NOT_PACKAGES, ' ')) || !!manifest;
      let found = false;

      // A list of addresses with more words around it ("protected routes: ... with ...") is one claim about behaviour.
      for (const r of routes.length > 1 && !onlyExistence(text) ? routes.slice(0, 1) : routes) { add({ kind: 'route', text, method: r[1], name: r[2].replace(/[.,]$/, ''), file }); found = true; }

      const plainName = pkgTalk && !ticks.length ? /(?:^|[,;:(]|\b(?:I|we|have|has|also|and|then|now|just|successfully)|['’]ve)\s*installed\s+(?:the\s+)?(?!(?:the|a|an|all|any|some|it|them|this|that|these|those|new|missing|required|needed|project|tools?|toolchains?|packages?|dependenc(?:y|ies)|librar(?:y|ies)|modules?|plugins?|extensions?|versions?|everything|and|or|in|on|with|via|from|for|by|locally|globally)\b)((?:@[\w.-]+\/)?[a-z][\w.-]*[a-z0-9])\b/.exec(text)?.[1] : undefined;
      for (const t of plainName ? [plainName] : ticks) {
        if (/\s/.test(t) || t.startsWith('/') || PLAIN.has(t)) continue;
        const sym = IDENT.test(t);
        // Only when the sentence talks about packages. `no-referrer` or `todo-theme` look the same, but are values.
        if (PACKAGE.test(t) && !t.endsWith('()') && pkgTalk) {
          const at = t.lastIndexOf('@');
          const after = text.slice(text.indexOf(t) + t.length);
          // The number right behind the name: "`x` version 5", "`x` from 4 to 5.1", "`x` (v5)". Not "for API v2".
          const version = at > 0 ? t.slice(at + 1) : /^`?\s*(?:package\s+)?(?:from\s+`?[v^~]?\d[\w.]*`?\s+)?(?:to\s+)?\(?(?:version|v(?=\d)|[\^~](?=\d)|(?<=\bto\s)|(?<=\())\s*`?[v^~]?(\d+(?:\.\d+)*)/i.exec(after)?.[1];
          add({ kind: 'package', text, name: at > 0 ? t.slice(0, at) : t, version, ...(removed ? { method: 'removed' } : {}) });
          found = true;
        } else if (sym) {
          // "exports `a`, which reads `b.c` and returns `d`" is one claim about behaviour, not four.
          if (found && !removed && !onlyExistence(text)) continue;
          add({ kind: removed ? 'removed' : 'symbol', text, name: t.replace(/\([^()]*\)$/, ''), file });
          found = true;
        }
      }
      if (found) continue;
      if (file && removed && files.length === 1 && !/\b(?:from|in|inside)\s+`?[\w./-]+$/i.test(text.slice(0, text.indexOf(file)).trimEnd() + ' x')) {
        // "deleted src/old.js" — but "removed the check from src/app.js" is about the code inside.
        const before = text.slice(0, text.indexOf(file));
        if (!/\b(?:from|in|inside|of)\b[^.]*$/i.test(before)) { add({ kind: 'removed', text, file }); continue; }
      }
      if (file && (/\b(?:created|wrote)\b/i.test(text) || MADE_FILE.test(text)) && !/\b(?:in|inside|to|into)\s+(?:the\s+)?(?:file\s+)?`?$/i.test(text.slice(0, text.indexOf(file)))) { add({ kind: 'file', text, file }); continue; }
      // "`pyproject.toml` now requires Python 3.13" is about that file itself.
      if (file ?? manifest) { add({ kind: 'code', text, file: file ?? manifest }); continue; }
      if (SAYS_DONE.test(text) || hint || behaves || HINGLISH.test(text)) add({ kind: 'other', text });
    }
  }
  return out;
}
