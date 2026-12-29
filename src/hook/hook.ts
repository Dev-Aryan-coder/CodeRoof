// Entry point run by Antigravity: `node "<project>/.coderoof/bin/hook.js"` on the Stop and PreToolUse events.
import * as fs from 'fs';
import { checkByItself, handleHookPayload, HookPayload, logHookError } from './hookCore';

let input = '';
let done = false;

function finish() {
  if (done) return;
  done = true;
  let payload: HookPayload | null = null, answer: string | null = null;
  try {
    payload = JSON.parse(input) as HookPayload;
    if (handleHookPayload(payload) === 'appended') answer = checkByItself(payload);
  } catch (err) {
    logHookError(payload, err);
  }
  // An empty answer: "no opinion". The AI goes on and Antigravity's own questions stay as they are.
  if (payload?.hookEventName === 'PreToolUse') { try { fs.writeSync(1, '{}'); } catch { /* nobody listens */ } }
  if (answer) { try { fs.writeSync(1, answer); } catch { /* nobody listens */ } }
  process.exit(0);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', finish);
process.stdin.on('error', finish);
setTimeout(finish, 3000).unref();
