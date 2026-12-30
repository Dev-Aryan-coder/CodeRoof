// The user's own Antigravity as reader: its command line program `agy` gets one question at a time and answers with JSON.
//
//  - It runs in an EMPTY folder, in plan mode. It gets the code from us as text, so it neither sees nor changes the project.
//  - We never skip its permission questions. In this mode, everything that needs a permission is refused.
//  - It gets the same questions as any other AI, and the same gate checks its answers: a real line, then a second, neutral question.
//  - The question goes in through standard input. Nothing is put together as a shell command.

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { coderoofPaths } from '../paths';
import { redactSecrets } from '../sanitizer';
import { AiConfig, AiError, AiSent, Asker, firstObject, hostOf } from './ai';

export const OWN_AI = 'your Antigravity AI';
/** Our keys are not its business. */
const NOT_FOR_IT = /^(?:GROQ_|OPENROUTER_|FI_|CODEROOF_)/;
const ONE_CALL_MS = 120_000;
/** Long texts: 200 lines of code explained took 68 seconds. A deep check of 16 changed files took more than 120. */
const LONG_CALL_MS = 220_000;

/** Where `agy` is installed, or null. Only a real program, never a script: a script would need a shell. */
export function findAgy(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = p => { try { return fs.statSync(p).isFile(); } catch { return false; } }): string | null {
  const win = process.platform === 'win32', name = win ? 'agy.exe' : 'agy', home = os.homedir();
  const dirs = [...(env.PATH ?? env.Path ?? '').split(path.delimiter), ...(win ? [path.join(env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), 'agy', 'bin')] : [path.join(home, '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin'])];
  // A relative folder in PATH could point into the project.
  return dirs.filter(d => d && path.isAbsolute(d)).map(d => path.join(d, name)).find(exists) ?? null;
}

export function ownAi(cli = findAgy()): AiConfig | null {
  return cli ? { baseUrl: 'https://antigravity.google', model: OWN_AI, cli } : null;
}

interface Result { status?: string; response?: string; error?: string; usage?: { input_tokens?: number; output_tokens?: number } }

/** An empty place to work in. Always the same one, so that Antigravity does not collect a new project for every question. */
function emptyFolder(): string {
  const dir = path.join(os.tmpdir(), 'coderoof-reader');
  try { fs.mkdirSync(dir, { recursive: true }); if (!fs.lstatSync(dir).isSymbolicLink() && !fs.readdirSync(dir).length) return dir; } catch { /* make another one */ }
  return fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-reader-'));
}

const running = new Set<{ kill(): boolean }>();
/** The editor closes: our questions end too. Only programs that we started. */
export function stopOwnAi(): void { for (const p of running) p.kill(); }

/** In the background nobody sees how much is used, so there is an end for each day. About 170 questions used up a real account on 30 December. */
export const CHECKS_A_DAY = 15;
export function countOwnAi(root: string, add = false, now = new Date()): number {
  const file = path.join(coderoofPaths(root).dir, 'own-ai.json'), day = now.toISOString().slice(0, 10);
  let n = 0;
  try { const o = JSON.parse(fs.readFileSync(file, 'utf8')) as { day?: string; checks?: number }; if (o.day === day) n = Number(o.checks) || 0; } catch { /* the first one */ }
  if (add) fs.writeFileSync(file, JSON.stringify({ day, checks: ++n }) + '\n');
  return n;
}

export class OwnAiClient implements Asker {
  requests = 0;
  last = { model: '', tokensIn: 0, tokensOut: 0 };
  readonly used = new Set<string>();
  /** No small limit for each request, as free services have it. */
  readonly roomy = true;
  readonly model = OWN_AI;
  constructor(private readonly cfg: AiConfig, private readonly deadline: number, private readonly onSend: (s: AiSent) => void = () => {}, private readonly start: typeof spawn = spawn) {}

  async ask(what: string, system: string, user: string, opts: { maxTokens?: number } = {}): Promise<Record<string, unknown>> {
    this.last = { model: this.model, tokensIn: 0, tokensOut: 0 };
    const text = `${system}\n\nEverything that you need is in this message. Do not use tools, do not read or write files, do not run commands.\n\n${redactSecrets(user)}`;
    for (let attempt = 0; ; attempt++) {
      const left = this.deadline - Date.now();
      if (left < 5000) throw new AiError('The time was over.');
      this.requests++;
      this.onSend({ model: this.model, host: hostOf(this.cfg), text, what });
      const o = firstObject(await this.run(text, Math.min(left, (opts.maxTokens ?? 0) >= 4000 ? LONG_CALL_MS : ONE_CALL_MS)));
      if (o) { this.used.add(this.model); return o; }
      if (attempt >= 1) throw new AiError('Antigravity gave no usable answer.');
    }
  }

  private run(text: string, ms: number): Promise<string> {
    return new Promise((done, fail) => {
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !NOT_FOR_IT.test(k)));
      const p = this.start(this.cfg.cli!, ['--no-server', '--mode', 'plan', '--input-format', 'stream-json', '--output-format', 'stream-json', '-p', ''], { cwd: emptyFolder(), env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
      running.add(p);
      let out = '', err = '', over = false;
      const timer = setTimeout(() => { over = true; p.kill(); }, ms);
      p.stdout!.setEncoding('utf8').on('data', (d: string) => { if (out.length < 5_000_000) out += d; });
      p.stderr!.setEncoding('utf8').on('data', (d: string) => { if (err.length < 4000) err += d; });
      p.stdin!.on('error', () => { /* it ended before it read all: 'close' tells more */ });
      p.on('error', () => { clearTimeout(timer); running.delete(p); fail(new AiError('Antigravity could not be started.')); });
      p.on('close', () => {
        clearTimeout(timer); running.delete(p);
        if (over) { fail(new AiError('Antigravity did not answer in time.')); return; }
        const result = out.split('\n').map(l => { try { const e = JSON.parse(l) as { event?: string; result?: Result }; return e.event === 'result' ? e.result : undefined; } catch { return undefined; /* half a line */ } }).filter(Boolean).pop();
        this.last.tokensIn += Number(result?.usage?.input_tokens) || 0; this.last.tokensOut += Number(result?.usage?.output_tokens) || 0;
        const why = `${result?.error ?? ''} ${err}`;
        if (/quota|rate.?limit|resource.?exhausted|\b429\b/i.test(why)) { const back = /resets? in ((?:\d+\s*[dhm]\s*)+)/i.exec(`${why} ${out.slice(-4000)}`)?.[1].trim().replace(/([dhm])(?=\d)/g, '$1 '); fail(new AiError(`The limit of your Antigravity AI is used up${back ? `. It comes back in ${back}.` : ' for now.'}`)); return; }
        if (/log ?in|sign ?in|unauthenticated|credential/i.test(why) && result?.status !== 'SUCCESS') { fail(new AiError('Antigravity is not signed in. Run `agy login` in a terminal.')); return; }
        if (!result || result.status !== 'SUCCESS') { fail(new AiError('Antigravity gave no answer.')); return; }
        done(String(result.response ?? ''));
      });
      p.stdin!.end(JSON.stringify({ event: 'user', message: { role: 'user', content: text } }) + '\n');
    });
  }
}
