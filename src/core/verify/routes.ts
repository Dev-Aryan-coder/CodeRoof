// Finds a web address in the code of many frameworks: Express, Fastify, NestJS, FastAPI, Flask, Spring, Gin, ASP.NET, Rails, Next.js ...
// The address may be put together from two parts of one file: @RequestMapping("/api") + @GetMapping("/users").

import { CODE_EXT } from '../codecheck/files';
import * as path from 'path';
import { Hit, ProjectTools } from './tools';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** :id, {id}, {id:int}, <int:id>, [id] and * are the same thing. */
const norm = (p: string) => '/' + p.replace(/[?#].*$/, '').replace(/\[\.{0,3}[^\]/]*\]|\{[^}/]*\}|<[^>/]*>|:[A-Za-z_]\w*|\*\w*/g, '{}').split('/').filter(Boolean).join('/');
const quoted = (l: string) => [...l.matchAll(/(["'`])((?:(?!\1).){0,200})\1/g)].map(m => m[2]);

export const methodOn = (m: string) => new RegExp(`\\.${m}\\s*[(<]|\\b${m}(?:Mapping)?\\s*\\(|["'\`]${m}["'\`]|["'\`]${m}\\s+/|\\bHttp${m}\\b|\\bMap${m}\\s*\\(|\\bRequestMethod\\.${m}\\b|\\bMethod(?:\\.|::)?${m}\\b|^\\s*${m}\\s+["']`, 'i');

/** The part of the address that says most: "invoices" in /api/v1/invoices/:id. */
export const mainPart = (name: string) => norm(name).split('/').filter(s => s && s !== '{}').sort((a, b) => b.length - a.length)[0] ?? '';

export interface RouteHit { hit: Hit; /** Built from a prefix in the same file. */ joined: boolean }

/** Every place in these lines that registers METHOD path. */
export function routesIn(file: string, lines: readonly string[], method: string, name: string): RouteHit[] {
  const want = norm(name), segs = want.split('/').filter(Boolean), on = methodOn(method), out: RouteHit[] = [];
  let prefixes: Set<string> | null = null;
  const withMethod = (i: number) => on.test(lines[i]) || (/^\s*["'`]/.test(lines[i]) && (on.test(lines[i - 1] ?? '') || (/^\s*["'`(]?\s*$/.test(lines[i - 1] ?? '') && on.test(lines[i - 2] ?? ''))))
    || (method.toUpperCase() === 'GET' && /@[\w.]+\.route\s*\(/.test(lines[i]) && !/methods\s*=/.test(lines[i]));
  for (let i = 0; i < lines.length; i++) {
    // @Post() and [HttpGet] without an address: only the prefix of the class counts.
    const empty = new RegExp(`@${method}(?:Mapping)?\\s*(?:\\(\\s*\\)|$)|\\[Http${method}\\]`, 'i').test(lines[i]);
    if (!empty && !/["'`]/.test(lines[i])) continue;
    for (const q of empty ? [''] : quoted(lines[i])) {
      const text = q.replace(new RegExp(`^${method}\\s+(?=/)`, 'i'), '');
      if (/\s/.test(text) || (text && !/^[\w/:{}[\].<>*?=&-]+$/.test(text))) continue;
      const have = norm(text);
      if (!withMethod(i)) continue;
      const hit = { file, line: i + 1, text: lines[i].trim().slice(0, 200) };
      if (have === want) { out.push({ hit, joined: false }); continue; }
      const tail = have === '/' ? [] : have.slice(1).split('/');
      if (tail.length >= segs.length || segs.slice(segs.length - tail.length).join('/') !== tail.join('/')) continue;
      prefixes ??= new Set(lines.filter(l => /prefix|RequestMapping|Controller|Route|route|group|Blueprint|use\s*\(|namespace|scope|APIRouter|path/i.test(l)).flatMap(quoted).filter(s => s && !/\s/.test(s)).map(norm));
      const front = '/' + segs.slice(0, segs.length - tail.length).join('/');
      if (prefixes.has(front)) out.push({ hit, joined: true });
    }
  }
  return out;
}

/** Next.js: the folder is the address. app/api/users/route.ts with `export async function POST`. */
export function folderRoute(tools: ProjectTools, method: string, name: string): Hit | null {
  const want = norm(name);
  for (const f of tools.list().files) {
    const m = /(?:^|\/)app\/(.*)\/route\.[cm]?[jt]sx?$/.exec(f);
    if (!m || norm(m[1].replace(/(?:^|\/)\([^)]*\)/g, '')) !== want) continue;
    const lines = tools.codeLines(f) ?? [], i = lines.findIndex(l => new RegExp(`\\bexport\\s+(?:(?:async\\s+)?function|const)\\s+${esc(method.toUpperCase())}\\b`).test(l));
    if (i >= 0) return { file: f, line: i + 1, text: lines[i].trim().slice(0, 200) };
  }
  return null;
}
export const isCode = (f: string) => CODE_EXT.has(path.extname(f).toLowerCase());
