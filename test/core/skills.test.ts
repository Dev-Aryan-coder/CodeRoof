import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installSkills, isCoderoofSkill } from '../../src/core/install';
import { coderoofPaths } from '../../src/core/paths';
import { codeCommandKind, isCoderoofCommand } from '../../src/core/transcript';

const SKILLS = path.join(__dirname, '../../skills');
const names = fs.readdirSync(SKILLS).filter(n => fs.existsSync(path.join(SKILLS, n, 'SKILL.md')));
const read = (n: string) => fs.readFileSync(path.join(SKILLS, n, 'SKILL.md'), 'utf8');

describe('shipped chat-command skills', () => {
  it('has the Phase 8, 12 and 13 commands', () => {
    expect(names.sort()).toEqual([
      'codebase-report-pdf', 'codebase-report-word', 'codebase-review', 'codebase-security', 'codebase-test', 'codebase-understand',
      'codereport', 'codereport-pdf', 'codereport-word', 'codereview', 'codetest', 'codeunderstand',
      'connect-coderoof', 'report', 'report-pdf', 'report-word',
    ]);
  });

  it.each(names)('%s: valid frontmatter, ours, filtered or tagged in the ledger, calls the CLI', name => {
    const md = read(name);
    const fm = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    expect(fm).not.toBeNull();
    expect(fm![1]).toMatch(new RegExp(`^name: ${name}$`, 'm'));
    expect(name).toMatch(/^[a-z0-9-]+$/); // Antigravity: lowercase + hyphens
    const desc = fm![1].match(/^description: (.+)$/m)?.[1] ?? '';
    expect(desc.length).toBeGreaterThan(20);
    expect(desc.length).toBeLessThan(300); // only name + description load in every chat — keep them specific but short
    expect(desc).toContain(`/${name}`);
    expect(desc).not.toMatch(/: |^["'[{>|*&!%@`]/); // must stay a plain YAML scalar
    expect(isCoderoofSkill(md)).toBe(true);
    // Code answers (/codereview …) are recorded and tagged; everything else is filtered out.
    expect(isCoderoofCommand(`/${name}`) !== (codeCommandKind(`/${name}`) !== null)).toBe(true);
    expect(md).toMatch(/node \.coderoof\/bin\/coderoof\.js (summary|status|pdf|docx|codecheck|codereport|codebase)/);
    if (codeCommandKind(`/${name}`)) expect(md).toContain('Do not');
  });
});

describe('installSkills', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-skills-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const dest = (n: string) => path.join(coderoofPaths(root).skillsDir, n, 'SKILL.md');

  it('copies every skill into .agents/skills/<name>/', () => {
    const res = installSkills(root, SKILLS);
    expect(res.installed.sort()).toEqual(names.sort());
    for (const n of names) expect(fs.readFileSync(dest(n), 'utf8')).toBe(read(n));
  });

  it("keeps the user's other skills and a user skill with the same name", () => {
    fs.mkdirSync(path.dirname(dest('my-skill')), { recursive: true });
    fs.writeFileSync(dest('my-skill'), '---\nname: my-skill\ndescription: mine\n---\n');
    fs.mkdirSync(path.dirname(dest('report')), { recursive: true });
    const mine = '---\nname: report\ndescription: my own weekly report\n---\nDo my thing.\n';
    fs.writeFileSync(dest('report'), mine);

    const res = installSkills(root, SKILLS);
    expect(res.skipped).toEqual(['report']);
    expect(fs.readFileSync(dest('report'), 'utf8')).toBe(mine);
    expect(fs.readFileSync(dest('my-skill'), 'utf8')).toContain('mine');
    expect(fs.existsSync(dest('report-pdf'))).toBe(true);
  });

  it('updates its own older copy', () => {
    fs.mkdirSync(path.dirname(dest('report-pdf')), { recursive: true });
    fs.writeFileSync(dest('report-pdf'), '---\nname: report-pdf\nmetadata:\n  publisher: coderoof\n---\nold\n');
    installSkills(root, SKILLS);
    expect(fs.readFileSync(dest('report-pdf'), 'utf8')).toBe(read('report-pdf'));
  });

  it('missing source folder → nothing, no error', () => {
    expect(installSkills(root, path.join(root, 'nope'))).toEqual({ installed: [], skipped: [] });
  });
});
