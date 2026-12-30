// Which AI may get pieces of this project? Asked once for each project and each server, kept in .coderoof/verify.json.
// Every request is written to .coderoof/sent-log.jsonl before it leaves the computer.

import * as fs from 'fs';
import * as path from 'path';
import { appendLog } from '../housekeeping';
import { coderoofPaths } from '../paths';
import { oneLine } from './text';
import { AiConfig, AiSent, hostOf, isLocalHost, services } from './ai';

const file = (root: string) => path.join(coderoofPaths(root).dir, 'verify.json');
function read(root: string): Record<string, string> {
  // v 2: old code is sent too. A yes from before that is asked again.
  try { const f = JSON.parse(fs.readFileSync(file(root), 'utf8')), o = f.v === 2 && f.allowed; return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}

/** Every service that could get something must have been allowed, also a backup. */
export const maySend = (root: string, cfg: AiConfig) => services(cfg).every(s => isLocalHost(hostOf(s)) || Object.prototype.hasOwnProperty.call(read(root), hostOf(s)));

export function allowSend(root: string, cfg: AiConfig): void {
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  fs.writeFileSync(file(root), JSON.stringify({ v: 2, allowed: { ...read(root), ...Object.fromEntries(services(cfg).map(s => [hostOf(s), new Date().toISOString()])) } }, null, 2) + '\n');
}

const OWN_TEXT = 'CodeRoof asks your own Antigravity AI in the background, with your account. It gets this answer and the parts of your code that the open points are about, as text (for a deep check up to 14 whole files). It works in an empty folder and cannot change your project.\n\nIt uses your Antigravity limit: usually 2 to 5 questions for one check, and at most 15 checks a day. When your limit is used up, your normal chat has to wait as well. They also show up in the chat history of Antigravity.\n\nPasswords, keys and emails are masked. .env and key files are never read. Every question is listed in .coderoof/sent-log.jsonl.';
export const consentText = (cfg: AiConfig) => cfg.cli ? OWN_TEXT :
  `To check more claims, CodeRoof sends this answer and small pieces of your code (at most 40 lines each, also old lines that the answer took out) to ${services(cfg).map(s => `${oneLine(hostOf(s))} (${oneLine(s.model || 'its model', 80)})`).join(', and if that is used up, to ')}. ` +
  'Passwords, keys and emails are masked. .env and key files are never read. Every request is listed in .coderoof/sent-log.jsonl.';

export function logSent(root: string, s: AiSent): void {
  if (isLocalHost(s.host)) return; // it did not leave the computer
  appendLog(coderoofPaths(root).sentLog, JSON.stringify({ ts: new Date().toISOString(), payload: { what: `Verifier (${s.what}) to ${s.host}, ${s.model}`, text: s.text } }));
}
