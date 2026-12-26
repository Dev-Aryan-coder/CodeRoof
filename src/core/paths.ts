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
    summary: path.join(dir, 'summary.md'),
    /** Old and new code of the answers (codeStore.ts). */
    history: path.join(dir, 'history'),
    /** Written while the extension is in use. */
    active: path.join(dir, 'active'),
    binDir: path.join(dir, 'bin'),
    hookScript: path.join(dir, 'bin', 'hook.js'),
    /** `node .coderoof/bin/coderoof.js pdf|docx|md|summary|status` */
    cliScript: path.join(dir, 'bin', 'coderoof.js'),
    cliDataDir: path.join(dir, 'bin', 'data'),
    agentsDir: path.join(projectRoot, '.agents'),
    hooksJson: path.join(projectRoot, '.agents', 'hooks.json'),
    /** Chat slash commands: .agents/skills/<name>/SKILL.md → `/<name>` in Antigravity chat. */
    skillsDir: path.join(projectRoot, '.agents', 'skills'),
  };
}
