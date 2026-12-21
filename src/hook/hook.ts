// Entry point run by Antigravity: `node "<project>/.coderoof/bin/hook.js"` on the Stop event.
import { handleHookPayload, HookPayload, logHookError } from './hookCore';

let input = '';
let done = false;

function finish() {
  if (done) return;
  done = true;
  let payload: HookPayload | null = null;
  try {
    payload = JSON.parse(input) as HookPayload;
    handleHookPayload(payload);
  } catch (err) {
    logHookError(payload, err);
  }
  process.exit(0);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', finish);
process.stdin.on('error', finish);
setTimeout(finish, 3000).unref();
