import * as path from 'path';

/** All CodeRoof files for a project live under <projectRoot>/.coderoof/ */
export function coderoofPaths(projectRoot: string) {
  const dir = path.join(projectRoot, '.coderoof');
  return {
    dir,
    config: path.join(dir, 'config.json'),
    inbox: path.join(dir, 'inbox.jsonl'),
    pending: path.join(dir, 'pending.jsonl'),
    ledger: path.join(dir, 'ledger.json'),
    hookLog: path.join(dir, 'hook.log'),
    sentLog: path.join(dir, 'sent-log.jsonl'),
    binDir: path.join(dir, 'bin'),
    hookScript: path.join(dir, 'bin', 'hook.js'),
    agentsDir: path.join(projectRoot, '.agents'),
    hooksJson: path.join(projectRoot, '.agents', 'hooks.json'),
  };
}
