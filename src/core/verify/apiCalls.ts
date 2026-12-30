// @ts-nocheck
// Do the pages that call the API and the API itself agree? No AI. Compares addresses and methods, nothing else.
// Taken from our Antigravity Skill Kit (kit-tools/lib.cjs), which is plain JavaScript. That is why this file has no types.
// It says "missing" only when the project has its own API, and never for an address that is built while the program runs
// or that may belong to another company.

import * as path from 'path';

const slash = p => p.replace(/\\/g, '/');
const lineOf = (text, i) => { let n = 1; for (let k = text.indexOf('\n'); k >= 0 && k < i; k = text.indexOf('\n', k + 1)) n++; return n; };
export const API_EXT = /\.(js|jsx|ts|tsx|mjs|cjs|mts|cts|vue|svelte|java|kt|py|go|rb|php|cs|rs|dart|swift)$/i;
const TEST = /(^|\/)(tests?|__tests__|spec|e2e|cypress)\/|[._-](test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|Tests?\.(java|kt|cs)$|_test\.(go|py|rb|dart)$/;
/** Demo and example folders are not the product, and built files are written by a program. */
export const notProduct = rel => TEST.test(rel) || /^(?:[^/]+\/)?(demos?|examples?|fixtures?|samples?|docs?)\/|(^|\/)(__mocks__|dist|build|out|coverage|vendor|node_modules)\//i.test(rel) || /\.min\.|\.d\.ts$|\.stories\./.test(rel);

// ---- reading code: comments are blanked, strings are collected ----------------------------------------------
function scan(src, ext) {
  const hash = /^(py|rb)$/.test(ext), slashes = !hash, tick = /^(js|jsx|ts|tsx|mjs|cjs|mts|cts|vue|svelte)$/.test(ext);
  const code = src.split(''), masked = src.split(''), strings = [];
  const blank = (arr, a, b) => { for (let k = a; k < b; k++) if (arr[k] !== '\n') arr[k] = ' '; };
  let i = 0;
  const plain = until => {
    let depth = 0;
    while (i < src.length) {
      const c = src[i], d = src[i + 1];
      if (until && c === '}' && depth === 0) return;
      if (c === '{') depth++; else if (c === '}') depth--;
      if (slashes && c === '/' && d === '/' && src[i - 1] !== ':') { let e = src.indexOf('\n', i); if (e < 0) e = src.length; blank(code, i, e); blank(masked, i, e); i = e; continue; }
      if (slashes && c === '/' && d === '*') { let e = src.indexOf('*/', i + 2); e = e < 0 ? src.length : e + 2; blank(code, i, e); blank(masked, i, e); i = e; continue; }
      if (hash && c === '#') { let e = src.indexOf('\n', i); if (e < 0) e = src.length; blank(code, i, e); blank(masked, i, e); i = e; continue; }
      if (hash && (src.startsWith('"""', i) || src.startsWith("'''", i))) { let e = src.indexOf(src.slice(i, i + 3), i + 3); e = e < 0 ? src.length : e + 3; blank(code, i, e); blank(masked, i, e); i = e; continue; }
      if (tick && c === '/') { // a regular expression such as /["'`]/
        const before = src.slice(Math.max(0, i - 12), i).trimEnd();
        const m = /(^|[=(,:!&|?{};[+]|=>|return)$/.test(before) && /^\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/.exec(src.slice(i, i + 2000));
        if (m) { blank(masked, i, i + m[0].length); i += m[0].length; continue; }
      }
      if (c === '"' || c === "'" || (c === '`' && tick)) { str(c); continue; }
      i++;
    }
  };
  const str = q => {
    const start = i; let value = ''; i++;
    while (i < src.length && src[i] !== q && !(q !== '`' && src[i] === '\n')) {
      if (src[i] === '\\') { value += src[i + 1] || ''; i += 2; continue; }
      if (q === '`' && src[i] === '$' && src[i + 1] === '{') { i += 2; plain(true); i++; value += '\u0001'; continue; }
      value += src[i++];
    }
    i++;
    strings.push({ start, end: i, value });
    blank(masked, start + 1, Math.min(i - 1, src.length));
  };
  plain(false);
  return { code: code.join(''), masked: masked.join(''), strings };
}

// ---- addresses ----------------------------------------------------------------------------------------------
const segments = p => p.replace(/[?#].*$/, '').split('/').filter(Boolean).map(s =>
  /^(\*\*|\[\.\.\..*\]|\[\[\.\.\..*\]\]|\{\*.*\}|\{proxy\+\}|\*)$/.test(s) ? '**' : /[\u0001{}<>[\]]|^:|\$/.test(s) ? '*' : s);
const show = segs => '/' + segs.join('/');
const same = (a, b) => { // a call against a route
  for (let k = 0; ; k++) {
    if (b[k] === '**') return true;
    if (k >= a.length || k >= b.length) return a.length === b.length;
    if (a[k] !== b[k] && a[k] !== '*' && b[k] !== '*') return false;
  }
};
const lit = String.raw`(["'\x60])((?:(?!\1).)*)\1`;
const strs = text => [...text.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map(m => m[2]);
const VERB = { get: 'GET', post: 'POST', put: 'PUT', patch: 'PATCH', delete: 'DELETE', del: 'DELETE', head: 'HEAD', options: 'OPTIONS', all: 'ANY', any: 'ANY', request: 'ANY', route: 'ANY' };
const argsAt = (masked, open) => { let d = 0; for (let k = open; k < masked.length; k++) { if (masked[k] === '(') d++; else if (masked[k] === ')' && --d === 0) return k; } return masked.length; };

function routesIn(f) {
  const { ext, code, masked, rel } = f, out = [];
  const add = (method, p, i, extra) => out.push({ method: VERB[method.toLowerCase()] || method.toUpperCase(), raw: p, file: f, line: lineOf(code, i), i, ...extra });
  const annotated = (re, classRe, build) => {
    const bases = [];
    for (const m of code.matchAll(classRe)) {
      const open = m.index + m[0].length - 1, end = code[open] === '(' ? argsAt(masked, open) : m.index + m[0].length;
      const next = /[{;]/.exec(masked.slice(end)); if (next && /\b(class|interface|object)\b/.test(masked.slice(end, end + next.index))) bases.push({ i: m.index, list: strs(code.slice(open, end)) });
    }
    for (const m of code.matchAll(re)) {
      if (bases.some(b => b.i === m.index)) continue;
      const open = m.index + m[0].length - 1, has = code[open] === '(', args = has ? code.slice(open, argsAt(masked, open)) : '';
      const base = bases.filter(b => b.i < m.index).pop();
      build(m, args, base && base.list.length ? base.list : ['']);
    }
  };
  if (/^(java|kt)$/.test(ext) && /Mapping\b/.test(code)) {
    annotated(/@(Get|Post|Put|Patch|Delete|Request)Mapping\b\s*(\()?/g, /@RequestMapping\s*\(/g, (m, args, bases) => {
      const paths = strs(args.replace(/\b(produces|consumes|headers|params|name)\s*=\s*(\{[^}]*\}|"[^"]*"|[\w.]+)/g, ''));
      const verbs = m[1] === 'Request' ? ([...args.matchAll(/RequestMethod\.(\w+)/g)].map(x => x[1])) : [m[1]];
      for (const b of bases) for (const p of paths.length ? paths : ['']) for (const v of verbs.length ? verbs : ['ANY']) add(v, `${b}/${p}`, m.index);
    });
  } else if (/^(ts|js)$/.test(ext) && /@Controller\b/.test(code)) {
    annotated(/@(Get|Post|Put|Patch|Delete|All)\s*(\()/g, /@Controller\s*\(/g, (m, args, bases) => { for (const b of bases) for (const p of strs(args).length ? strs(args) : ['']) add(m[1], `${b}/${p}`, m.index, { nest: true }); });
  } else if (ext === 'cs') {
    const cls = /\[Route\(\s*"([^"]*)"\s*\)\][\s\S]{0,600}?class\s+(\w+?)(?:Controller)?\b/.exec(code);
    const base = cls ? cls[1].replace(/\[controller\]/i, cls[2]) : '';
    for (const m of code.matchAll(/\[Http(Get|Post|Put|Patch|Delete)(?:\(\s*"([^"]*)"[^)]*\))?\s*[\],]/g)) add(m[1], m[2] && m[2].startsWith('/') ? m[2] : `${base}/${m[2] || ''}`, m.index);
    for (const m of code.matchAll(/\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"]*)"/g)) add(m[1], m[2], m.index);
  } else if (ext === 'py') {
    const own = {}; for (const m of code.matchAll(/(\w+)\s*=\s*(?:APIRouter|Blueprint)\(([^)]*)\)/g)) own[m[1]] = (/(?:prefix|url_prefix)\s*=\s*["']([^"']*)/.exec(m[2]) || [])[1] || '';
    for (const m of code.matchAll(/@(\w+)\.(get|post|put|patch|delete|route|api_route)\(\s*["']([^"']*)["']([^\n]*)/g)) {
      const verbs = /route/.test(m[2]) ? (strs((/methods\s*=\s*\[([^\]]*)/.exec(m[4]) || [])[1] || '').length ? strs(/methods\s*=\s*\[([^\]]*)/.exec(m[4])[1]) : ['GET']) : [m[2]];
      for (const v of verbs) add(v, `${own[m[1]] || ''}/${m[3]}`, m.index);
    }
    if (/urls\.py$/.test(rel)) for (const m of code.matchAll(/\bpath\(\s*["']([^"']*)["']\s*,\s*(include\()?/g)) if (!m[2]) add('ANY', m[1], m.index);
  } else if (ext === 'go') {
    for (const m of code.matchAll(/\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete)\(\s*"(\/[^"]*)"\s*,/g)) add(m[1], m[2], m.index);
    for (const m of code.matchAll(/\.Handle(?:Func)?\(\s*"(?:(GET|POST|PUT|PATCH|DELETE) )?(\/[^"]*)"/g)) add(m[1] || 'ANY', m[2], m.index);
  } else if (ext === 'php') {
    const api = /(^|\/)routes\/api\.php$/.test(rel) ? '/api/' : '';
    for (const m of code.matchAll(/Route::(get|post|put|patch|delete|any)\(\s*["']([^"']*)["']/g)) add(m[1], api + m[2], m.index);
  } else if (ext === 'rb' && /config\/routes/.test(rel)) {
    for (const m of code.matchAll(/^\s*(get|post|put|patch|delete)\s+["']([^"']*)["']/gm)) add(m[1], m[2], m.index);
  } else if (/^(js|ts|jsx|tsx|mjs|cjs|mts|cts)$/.test(ext)) {
    const next = /(?:^|\/)app\/((?:.*\/)?)route\.[jt]sx?$/.exec(rel), pages = /(?:^|\/)pages\/(api\/.*?)(?:\/index)?\.[jt]sx?$/.exec(rel);
    if (next) for (const m of code.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) add(m[1], next[1].split('/').filter(s => s && !/^[(@]/.test(s)).join('/'), m.index);
    else if (pages) add('ANY', pages[1], 0);
    const names = new Set([...code.matchAll(/(?:const|let|var)\s+(\w+)\s*(?::[^=\n]+)?=\s*(?:await\s+)?(?:express(?:\.Router)?|Router|new\s+(?:Hono|Elysia|Router|Koa\w*)|[fF]astify)\s*(?:<[^>]*>)?\s*\(/g)].map(m => m[1]));
    if (/["'](express|fastify|hono|@koa\/router|koa-router|elysia|restify)["']/.test(code) || /\b(FastifyInstance|Express\b|express\.)/.test(code)) for (const n of ['app', 'router', 'server', 'fastify']) names.add(n);
    for (const m of code.matchAll(new RegExp(String.raw`\b(\w+)\s*\.\s*(get|post|put|patch|delete|all)\s*(?:<[^()]*>)?\(\s*${lit.replace(/\\1/g, '\\3')}\s*,`, 'g'))) if (names.has(m[1])) add(m[2], m[4], m.index, { on: m[1] });
    for (const m of code.matchAll(/\b(\w+)\s*\.\s*route\(\s*(["'`])([^"'`]*)\2\s*\)((?:\s*\.\s*(?:get|post|put|patch|delete)\()?)/g)) if (names.has(m[1])) {
      let k = m.index + m[0].length - 1, v; const tail = /\s*\.\s*(get|post|put|patch|delete)\(/y;
      tail.lastIndex = m.index + m[0].length - m[4].length;
      while ((v = tail.exec(masked))) { add(v[1], m[3], m.index, { on: m[1] }); k = argsAt(masked, tail.lastIndex - 1); tail.lastIndex = k + 1; }
    }
    f.mounts = [...code.matchAll(/\b\w+\s*\.\s*(?:use|route|register)\(\s*(?:(["'`])(\/[^"'`]*)\1\s*,\s*)?([^;\n]*)/g)].map(m => {
      const prefix = m[2] || (/prefix\s*:\s*["'`]([^"'`]*)/.exec(m[3]) || [])[1]; if (!prefix) return null;
      const last = /([A-Za-z_$][\w$]*)(?:\.\w+)?\s*(?:,\s*\{[^}]*\}\s*)?\)*\s*$/.exec(m[3]), req = /require\(\s*["'`]([^"'`]+)/.exec(m[3]);
      return { prefix, name: last && last[1], spec: req && req[1] };
    }).filter(Boolean);
  }
  return out;
}

const CLIENT = /^(\$?fetch\w*|\w*Fetch\w*|axios|ky|got|superagent|request|http\w*|\$http|api\w*|\w*Api|get|post|put|patch|del|delete|client|\w*Client|url|\w*Url|useSWR|useFetch|EventSource|WebSocket|sendBeacon|ajax|getJSON|uri|requests|httpx)$/;
const SERVER_CLIENT = /^(fetch|axios|got|ky|requests|httpx|uri|getForObject|getForEntity|postForObject|postForEntity|exchange|\w*[cC]lient)$/;
function callsIn(f, apiFirst) {
  const { ext, code, masked, strings } = f, out = [];
  if (/^(sql|prisma)$/.test(ext)) return out;
  if (/^(kt|java)$/.test(ext)) for (const m of code.matchAll(/@(GET|POST|PUT|PATCH|DELETE)\(\s*"([^"]+)"/g)) out.push({ method: m[1], raw: m[2], file: f, line: lineOf(code, m.index) });
  const serverLike = f.routes.length || /^(java|kt|py|go|rb|php|cs|rs)$/.test(ext);
  for (const s of strings) {
    let v = s.value;
    const abs = /^(?:https?|wss?):\/\/([^/\u0001]*)(\/.*)?$/.exec(v);
    if (abs) { if (!/^(localhost|127\.0\.0\.1|10\.0\.2\.2|\[::1\])/.test(abs[1]) || !abs[2]) continue; v = abs[2]; }
    const base = !!abs || /^\u0001(?=\/)/.test(v); v = v.replace(/^\u0001(?=\/)/, '');
    if (!/^\/[\w\u0001:.-]/.test(v) || /\s/.test(v)) continue;
    // walk outwards through the brackets around this string: which functions receive it?
    const names = []; let span = '', depth = 0, k = s.start - 1;
    for (let lvl = 0; k >= 0 && lvl < 3 && s.start - k < 3000; k--) {
      const c = masked[k];
      if (c === ')' || c === '}' || c === ']') depth++;
      else if ((c === '{' || c === '[') && depth === 0) { if (c === '{' && !/[(,:?]\s*$/.test(masked.slice(Math.max(0, k - 20), k))) break; }
      else if (c === '{' || c === '[') depth--;
      else if (c === '(') { if (depth) { depth--; continue; }
        const nm = /([\w$]+)\s*(?:<[^()]*>)?\s*$/.exec(masked.slice(Math.max(0, k - 80), k)); lvl++;
        if (!nm || /^(if|while|for|switch|return|function)$/.test(nm[1])) break;
        names.push(nm[1]); span = code.slice(k, argsAt(masked, k) + 1);
        if (!CLIENT.test(nm[1])) { names.pop(); break; }
      } else if (c === ';' && depth === 0) break;
    }
    const segs = segments(v), known = segs.length && apiFirst.has(segs[0]);
    if (!names.length && !known) continue;
    if (serverLike && !names.some(n => SERVER_CLIENT.test(n))) continue;
    if (/\.(json|txt|csv|xml|png|jpe?g|svg|webp|gif|ico|css|js|html?|pdf|zip|vsix|woff2?|mp[34]|webm|glb|wasm)$/i.test(v.replace(/[?#].*$/, ''))) continue;
    if (/^\s*\+/.test(masked.slice(s.end)) && v.endsWith('/')) segs.push('*');
    const verb = names.map(n => VERB[n.toLowerCase()]).find(x => x && x !== 'ANY');
    const opt = /\b(?:method|type)\s*[:=]\s*["'`](get|post|put|patch|delete|head|options)["'`]/i.exec(span); // type: 'http' is no method
    const method = opt ? opt[1].toUpperCase() : verb || (names.length && names.every(n => /^\$?fetch$|^EventSource$|^useSWR$/.test(n)) && !/\bmethod\b|\.\.\.|,\s*[\w$]+\s*\)$/.test(span) ? 'GET' : '?');
    out.push({ method, raw: show(segs), file: f, line: lineOf(code, s.start), base: base && !abs });
  }
  return out;
}


// ---- which file uses which: only what is needed to find the address in front of a router ----------------------
function link(files) {
  const by = new Map(files.map(f => [f.abs, f]));
  const EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];
  const file = p => { for (const base of [p, p.replace(/\.(m|c)?js$/, '')]) for (const e of EXT) { const hit = by.get(slash(base + e)); if (hit) return hit; } return null; };
  const at = (f, spec) => spec.startsWith('.') ? file(path.posix.join(path.posix.dirname(f.abs), spec))
    : /^[@~]\//.test(spec) ? ['src', '', 'app'].map(d => file(path.posix.join('/', f.part, d, spec.slice(2)))).find(Boolean) || null : null;
  const py = {}; for (const f of files) if (f.ext === 'py') py[f.rel.replace(/(\/__init__)?\.py$/, '').split('/').join('.')] = f;
  for (const f of files) {
    f.imports = {};
    if (/^(js|jsx|ts|tsx|mjs|cjs|mts|cts|vue|svelte)$/.test(f.ext)) for (const m of f.code.matchAll(/(?:import|export)\s+([^'"`;]*?)\s*from\s*["']([^"']+)["']|(?:const|let|var)\s+([^=;]+?)\s*=\s*require\(\s*["']([^"']+)["']/g)) {
      const t = at(f, m[2] || m[4]); if (!t || t === f) continue;
      for (const n of (m[1] || m[3] || '').match(/[A-Za-z_$][\w$]*/g) || []) f.imports[n] = t;
    } else if (f.ext === 'py') for (const m of f.code.matchAll(/^\s*from\s+([\w.]+)\s+import\s+([^\n]+)/gm)) {
      const here = f.rel.split('/').slice(0, -1).join('.'), full = m[1].startsWith('.') ? [here, m[1].replace(/^\.+/, '')].filter(Boolean).join('.') : m[1];
      for (const n of m[2].match(/\w+/g) || []) { const want = `${full}.${n}`, key = Object.keys(py).find(k => k === want || k.endsWith('.' + want)) ?? Object.keys(py).find(k => k === full || k.endsWith('.' + full)); if (key && py[key] !== f) f.imports[n] = py[key]; }
    }
  }
  return at;
}

/** All addresses that the project offers, and all calls with what they fit to. `parts`: folders with their own package.json, pom.xml ... */
export function readApi(input: { path: string; text: string }[], parts: string[] = ['']) {
  const inner = [...parts].sort((a, b) => b.length - a.length);
  const files = input.filter(x => API_EXT.test(x.path)).map(x => {
    const rel = slash(x.path), ext = rel.split('.').pop().toLowerCase(), src = x.text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    return { rel, abs: '/' + rel, ext, part: inner.find(p => !p || rel.startsWith(p + '/')) ?? '', ...scan(src, ext) };
  });
  const at = link(files);
  for (const f of files) f.routes = routesIn(f);
  // A router file does not know its own prefix: app.use('/api/users', usersRouter)
  const prefix = new Map();
  for (const f of files) {
    for (const m of f.mounts || []) { const t = m.spec ? at(f, m.spec) : f.imports[m.name]; if (t && t.routes.concat(t.mounts || []).length) prefix.set(t, { by: f, p: m.prefix }); }
    if (f.ext === 'py') for (const m of f.code.matchAll(/(?:include_router|register_blueprint)\(\s*(\w+)(?:\.(\w+))?([^)]*)\)/g)) { const t = f.imports[m[1]], p = /prefix\s*=\s*["']([^"']*)/.exec(m[3]); if (t && p) prefix.set(t, { by: f, p: p[1] }); }
  }
  const full = (f, seen = new Set()) => { const m = prefix.get(f); if (!m || seen.has(f)) return ''; seen.add(f); return `${full(m.by, seen)}/${m.p}`; };
  const routes = [];
  for (const f of files) {
    const nest = f.routes.some(r => r.nest) && files.filter(x => x.part === f.part).map(x => /setGlobalPrefix\(\s*["'`]([^"'`]*)/.exec(x.code)).find(Boolean);
    f.routes = f.routes.map(r => ({ ...r, segs: segments(`${nest ? nest[1] : ''}/${full(f)}/${r.raw}`) }));
    routes.push(...f.routes);
  }
  const apiFirst = new Set(['api', ...routes.map(r => r.segs[0]).filter(s => s && /^(api|v\d+|rest|graphql|trpc)$/i.test(s))]);
  const calls = files.flatMap(f => callsIn(f, apiFirst)).map(c => ({ ...c, segs: segments(c.raw) }));
  const allApi = routes.length > 0 && routes.every(r => apiFirst.has(r.segs[0]));
  for (const c of calls) {
    // Built while the program runs, or perhaps the address of another company's service: say so, do not guess.
    c.open = c.segs.every(s => /^\*/.test(s)); if (c.open) { c.path = c.to = []; continue; }
    c.unsure = !apiFirst.has(c.segs[0]) && (c.base || allApi);
    // Only the end of the address fits: at least one real word must be the same, not only {id} parts.
    const tail = (a, b) => { const n = Math.min(a.length, b.length), x = a.slice(-n), y = b.slice(-n); return a.length !== b.length && same(x, y) && x.some((s, k) => s === y[k] && !/^\*/.test(s)); };
    let hit = routes.filter(r => same(c.segs, r.segs));
    const exact = hit.filter(r => r.segs.join('/') === c.segs.join('/')); if (exact.length) hit = exact;
    if (!hit.length) hit = routes.filter(r => tail(c.segs, r.segs));
    c.path = hit; c.to = hit.filter(r => c.method === '?' || r.method === 'ANY' || r.method === c.method || (c.method === 'HEAD' && r.method === 'GET'));
  }
  return { routes, calls, byHand: files.some(f => BY_HAND.test(f.code) && SERVES.test(f.code)) };
}

/** if (method === 'POST' && pathname === '/login'): a router written by hand can do anything, so nobody may say that an address is missing. */
const BY_HAND = /\b(?:pathname|url|path|route)\s*(?:===?|\.(?:startsWith|match|includes)\()\s*(?:["'`]\/|\/)|\.(?:match|exec|test)\(\s*(?:pathname|url|path|req\.url)\b/, SERVES = /\bcreateServer\s*\(|\breq(?:uest)?\.(?:url|method)\b|\bBun\.serve\s*\(|\bDeno\.serve\s*\(|\bexport\s+default\s*\{\s*(?:async\s+)?fetch\b/;

/** Calls that no address answers: "missing", or "method" when only the method is another one. */
export function brokenCalls(api: ReturnType<typeof readApi>): { file: string; line: number; call: string; kind: 'missing' | 'method'; offers: string; at: string }[] {
  if (!api.routes.length || api.byHand) return [];
  return api.calls.flatMap(c => c.open || c.to.length || (!c.path.length && c.unsure) ? [] : [{
    file: c.file.rel, line: c.line, call: `${c.method === '?' ? '' : c.method + ' '}${show(c.segs).replace(/\*/g, '{…}')}`, kind: c.path.length ? 'method' as const : 'missing' as const,
    offers: [...new Set(c.path.map(r => r.method))].join(', '), at: c.path.length ? `${c.path[0].file.rel}:${c.path[0].line}` : '' }]);
}
