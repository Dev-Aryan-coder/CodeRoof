// Reads the package files of many languages. Facts for the gate, no AI, nothing is started.
// The rule: "listed" needs a real entry. "Not listed" is only said when no package file mentions the name in any form.

export interface Entry { name: string; line: number; text: string; range: string }

const base = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1);
const KINDS: [string, RegExp][] = [
  ['npm', /^package\.json$/], ['pip', /^(?:requirements|constraints)[\w.-]*\.(?:txt|in)$/i], ['toml', /^(?:pyproject|Cargo|Pipfile|libs\.versions|[\w.-]+\.versions)(?:\.toml)?$/],
  ['maven', /^pom\.xml$/], ['gradle', /^[\w.-]+\.gradle(?:\.kts)?$/], ['go', /^go\.mod$/], ['ruby', /^(?:Gemfile|[\w.-]+\.gemspec)$/], ['composer', /^composer\.json$/],
  ['nuget', /^(?:[\w.-]+\.(?:cs|fs|vb)proj|Directory\.(?:Packages|Build)\.props|packages\.config)$/i], ['dart', /^pubspec\.ya?ml$/],
  // Read only as text: a mention is enough to stay silent, but never a proof.
  ['text', /^(?:setup\.(?:py|cfg)|environment\.ya?ml|Package\.swift|mix\.exs|deno\.jsonc?|build\.sbt|conanfile\.\w+|CMakeLists\.txt|vcpkg\.json|Podfile|WORKSPACE|MODULE\.bazel|flake\.nix|Dockerfile)$/],
];
export const manifestKind = (rel: string): string | null => (/(?:^|\/)requirements\/[\w.-]+\.(?:txt|in)$/i.test(rel) ? 'pip' : KINDS.find(([, re]) => re.test(base(rel)))?.[0] ?? null);
const LOCKS = /^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|uv\.lock|Pipfile\.lock|pdm\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock|gradle\.lockfile|packages\.lock\.json|pubspec\.lock)$/;
export const isLock = (rel: string) => LOCKS.test(base(rel));

/** Built into the language: nobody installs these, so a package file says nothing about them. */
const BUILT_IN = new Set(('assert async_hooks buffer child_process cluster console crypto dgram dns events fs http http2 https inspector module net os path perf_hooks process querystring readline repl stream string_decoder timers tls tty url util v8 vm wasi worker_threads zlib test sqlite ' +
  'abc argparse asyncio base64 bisect calendar collections contextlib copy csv dataclasses datetime decimal difflib enum functools glob hashlib heapq hmac inspect io itertools json logging math multiprocessing operator pathlib pickle platform pprint queue random re secrets shutil signal smtplib socket sqlite3 ssl statistics string struct subprocess sys tempfile threading time traceback types typing unittest urllib uuid venv warnings weakref xml zipfile zoneinfo').split(' '));
export const isBuiltIn = (name: string) => BUILT_IN.has(name.replace(/^node:/, ''));

/** One spelling for all: Flask_SQLAlchemy = flask-sqlalchemy. */
const plain = (s: string) => s.toLowerCase().replace(/[-_.]+/g, '-');
/** All names under which people talk about an entry: "github.com/gin-gonic/gin/v2" is also "gin-gonic/gin" and "gin". */
function names(full: string): string[] {
  const s = full.replace(/\/v\d+$/, ''), out = [s], cut = s.split(/[/:]/);
  if (s.startsWith('@')) return out;
  if (cut.length > 1) out.push(cut[cut.length - 1]);
  if (cut.length > 2) out.push(cut.slice(-2).join('/'));
  return out;
}
export const sameName = (entry: string, asked: string) => names(entry).some(n => plain(n) === plain(asked.replace(/^node:/, '').replace(/\/v\d+$/, ''))) || plain(entry) === plain(asked);

const lineOf = (src: string, at: number) => src.slice(0, at).split('\n').length;
const DEP_TABLE = /(?:^|\.)(?:(?:dev-|build-)?dependencies|dev-packages|packages|libraries|plugins|dependency-groups|optional-dependencies|group\.[\w-]+\.dependencies|require|requires)$/;

/** Every package that this file lists, or null when it cannot be read safely. */
export function readManifest(rel: string, src: string): Entry[] | null {
  const kind = manifestKind(rel), out: Entry[] = [], lines = src.split(/\r?\n/);
  const add = (name: string, line: number, range = '') => { if (name) out.push({ name, line, text: (lines[line - 1] ?? '').trim().slice(0, 200), range: range.trim() }); };
  if (kind === 'npm' || kind === 'composer') {
    let o: Record<string, unknown>;
    try { o = JSON.parse(src.replace(/^\uFEFF/, '')); } catch { return null; }
    if (!o || typeof o !== 'object') return null;
    for (const g of kind === 'npm' ? ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] : ['require', 'require-dev']) {
      const deps = o[g] as Record<string, unknown> | undefined;
      if (!deps || typeof deps !== 'object') continue;
      const start = lines.findIndex(l => l.includes(`"${g}"`));
      for (const n of Object.keys(deps)) {
        const i = lines.findIndex((l, k) => k >= start && l.includes(`"${n}"`));
        out.push({ name: n, line: i + 1, text: `${g}: "${n}": "${deps[n]}"`, range: String(deps[n]) });
      }
    }
    return out;
  }
  if (kind === 'pip') {
    lines.forEach((l, i) => { const m = /^\s*(?:-e\s+)?([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*([=<>~!]=?[^;#]*)?(?:$|[;#@\s\\])/.exec(l); if (m && !/^\s*[#-]/.test(l)) add(m[1], i + 1, m[2]); });
    return out;
  }
  if (kind === 'toml') {
    let table = '', open = false; // inside of a list of names
    lines.forEach((raw, i) => {
      const l = raw.replace(/(^|\s)#(?=(?:[^"']|"[^"]*"|'[^']*')*$).*$/, '$1');
      const head = /^\s*\[\[?([^\]]+)\]\]?\s*$/.exec(l);
      if (head && !open) {
        table = head[1].replace(/["'\s]/g, '');
        const one = /(?:^|\.)(?:dev-|build-)?dependencies\.([\w-]+)$/.exec(table); // [dependencies.serde]
        if (one) { add(one[1], i + 1); table = 'one'; }
        return;
      }
      const kv = /^\s*["']?([\w.@/-]+)["']?\s*=\s*(.*)$/.exec(l), listed = (s: string) => { for (const m of s.matchAll(/["']([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*([^"']*)["']/g)) add(m[1], i + 1, m[2]); };
      if (open) { listed(l); if (/\]/.test(l.replace(/\[[^\]]*\]/g, '').replace(/["'][^"']*["']/g, ''))) open = false; return; }
      if (!kv) return;
      const isList = /^\[/.test(kv[2]), here = DEP_TABLE.test(table);
      if (isList && (/^(?:dev-|optional-)?(?:dependencies|requires)$/.test(kv[1]) || here)) { listed(kv[2]); open = !/\]\s*,?\s*$/.test(kv[2].trim()); return; }
      if (!here) return;
      const module = /(?:module|id)\s*=\s*["']([^"']+)["']/.exec(kv[2]), group = /group\s*=\s*["']([^"']+)["'].*?name\s*=\s*["']([^"']+)["']/.exec(kv[2]); // gradle version catalog
      add(module?.[1] ?? (group ? `${group[1]}:${group[2]}` : kv[1]), i + 1, /version\s*=\s*["']([^"']+)["']/.exec(kv[2])?.[1] ?? /^["']([^"']+)["']/.exec(kv[2])?.[1] ?? '');
      if (module || group) add(kv[1], i + 1);
    });
    return out;
  }
  if (kind === 'maven') {
    const clean = src.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' ')).replace(/<exclusions>[\s\S]*?<\/exclusions>/g, m => m.replace(/[^\n]/g, ' '));
    const props = new Map([...clean.matchAll(/<([\w.-]+)>([^<>\s]+)<\/\1>/g)].map(m => [m[1], m[2]] as const));
    for (const m of clean.matchAll(/<(dependency|plugin|parent|extension|path|annotationProcessorPath)>([\s\S]*?)<\/\1>/g)) {
      const own = m[2].replace(/<dependencies>[\s\S]*?<\/dependencies>/g, ''), a = /<artifactId>\s*([^<]+?)\s*<\/artifactId>/.exec(own)?.[1], g = /<groupId>\s*([^<]+?)\s*<\/groupId>/.exec(own)?.[1], v = /<version>\s*([^<]+?)\s*<\/version>/.exec(own)?.[1] ?? '';
      if (a) add(g ? `${g}:${a}` : a, lineOf(clean, m.index + m[0].indexOf(a)), v.replace(/^\$\{(.+)\}$/, (all, k: string) => props.get(k) ?? all));
      if (m[1] === 'plugin') for (const d of m[2].matchAll(/<dependency>[\s\S]*?<artifactId>\s*([^<]+?)\s*<\/artifactId>/g)) add(d[1], lineOf(clean, m.index));
    }
    return out;
  }
  if (kind === 'gradle') {
    lines.forEach((l, i) => {
      if (/^\s*(?:\/\/|\*)/.test(l)) return;
      for (const m of l.matchAll(/["']([\w.-]+:[\w.-]+)(?::([\w.$\{\}+-]+))?["']/g)) add(m[1], i + 1, m[2]);
      for (const m of l.matchAll(/\b(?:id|kotlin)\s*\(?\s*["']([\w.-]+)["']\)?(?:\s*version\s*["']([^"']+)["'])?/g)) add(m[1], i + 1, m[2]);
      for (const m of l.matchAll(/\blibs\.([\w.]+)/g)) add(m[1].replace(/^(?:plugins|bundles)\./, ''), i + 1);
    });
    return out;
  }
  if (kind === 'go') { lines.forEach((l, i) => { const m = /^\s*(?:require\s+)?([\w.-]+\.[a-z]+\/[\w./~-]+)\s+(v[\w.+-]+)/.exec(l); if (m) add(m[1], i + 1, m[2]); }); return out; }
  if (kind === 'ruby') { lines.forEach((l, i) => { const m = /^\s*(?:gem|\w+\.add(?:_\w+)?_dependency)\s*\(?\s*["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?/.exec(l); if (m) add(m[1], i + 1, m[2]); }); return out; }
  if (kind === 'nuget') { for (const m of src.matchAll(/<(?:PackageReference|PackageVersion|package|GlobalPackageReference)\s[^>]*?(?:Include|Update|id)\s*=\s*"([^"]+)"([^>]*)/g)) add(m[1], lineOf(src, m.index), /[Vv]ersion\s*=\s*"([^"]+)"/.exec(m[2])?.[1]); return out; }
  if (kind === 'dart') {
    let on = false;
    lines.forEach((l, i) => { if (/^\S/.test(l)) on = /^(?:dev_)?dependenc(?:ies|y_overrides):/.test(l); else { const m = /^ {2}([\w]+)\s*:\s*(.*)$/.exec(l); if (on && m) add(m[1], i + 1, m[2]); } });
    return out;
  }
  return null; // only text
}

/** Does this text speak about the name at all, in any spelling? Then nobody may say "it is not there". */
export function mentions(src: string, name: string): boolean {
  const parts = name.replace(/^node:/, '').replace(/\/v\d+$/, '').split(/[-_.]+/).filter(Boolean).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\w])${parts.join('[-_.]+')}(?![\\w])`, 'i').test(src);
}
