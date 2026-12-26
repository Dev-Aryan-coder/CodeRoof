// Which AI may get pieces of this project? Asked once for each project and each server, kept in .coderoof/verify.json.
// Every request is written to .coderoof/sent-log.jsonl before it leaves the computer.

import * as fs from 'fs';
import * as path from 'path';
import { coderoofPaths } from '../paths';
import { oneLine } from './text';
import { AiConfig, AiSent, hostOf, isLocalHost, services } from './ai';

const file = (root: string) => path.join(coderoofPaths(root).dir, 'verify.json');
function read(root: string): Record<string, string> {
  try { const o = JSON.parse(fs.readFileSync(file(root), 'utf8')).allowed; return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}

/** Every service that could get something must have been allowed, also a backup. */
export const maySend = (root: string, cfg: AiConfig) => services(cfg).every(s => isLocalHost(hostOf(s)) || Object.prototype.hasOwnProperty.call(read(root), hostOf(s)));

export function allowSend(root: string, cfg: AiConfig): void {
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  fs.writeFileSync(file(root), JSON.stringify({ allowed: { ...read(root), ...Object.fromEntries(services(cfg).map(s => [hostOf(s), new Date().toISOString()])) } }, null, 2) + '\n');
}

export const consentText = (cfg: AiConfig) =>
  `To check more claims, CodeRoof sends this answer and small pieces of your code (at most 40 lines each) to ${services(cfg).map(s => `${oneLine(hostOf(s))} (${oneLine(s.model || 'its model', 80)})`).join(', and if that is used up, to ')}. ` +
  'Passwords, keys and emails are masked. .env and key files are never read. Every request is listed in .coderoof/sent-log.jsonl.';

export function logSent(root: string, s: AiSent): void {
  if (isLocalHost(s.host)) return; // it did not leave the computer
  fs.appendFileSync(coderoofPaths(root).sentLog, JSON.stringify({ ts: new Date().toISOString(), payload: { what: `Verifier (${s.what}) to ${s.host}, ${s.model}`, text: s.text } }) + '\n');
}
