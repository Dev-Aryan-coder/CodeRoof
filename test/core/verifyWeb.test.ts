// Found by a person on 1 Jan 2027: the AI explained a new language ("dependency injection (`needs`, `provide`)"), and
// CodeRoof told it that these packages are not listed. An answer about the web is no lie about this project.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TurnFile } from '../../src/core/codeStore';
import { Turn } from '../../src/core/types';
import { verifyAnswer } from '../../src/core/verify';

let root: string;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-web-'));
  fs.mkdirSync(path.join(root, 'src')); fs.mkdirSync(path.join(root, '.agents/rules'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"dependencies":{"express":"4"}}');
  fs.writeFileSync(path.join(root, 'src/app.js'), 'start();\n');
  fs.writeFileSync(path.join(root, '.agents/rules/my-rule.md'), '# x\n');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const LINKS = '\n\nSources: https://a.example/1 https://b.example/2 [c](https://c.example/3)';
const WROTE: TurnFile[] = [{ path: 'src/app.js', existed: true, before: 'x();\n', after: 'start();\n', edits: [], onlyEdits: false } as unknown as TurnFile];
const check = async (answer: string, files: TurnFile[] | null = []) =>
  (await verifyAnswer(root, { id: 'x', sessionId: 's', stepIndex: 1, prompt: '', answer, timestamp: new Date().toISOString() } as Turn, { files, earlier: [] })).results;
const wrong = async (answer: string, files?: TurnFile[] | null) => (await check(answer, files)).filter(r => r.verdict === 'wrong').map(r => r.claim.name ?? r.claim.file);

describe('no false alarm', () => {
  it.each([
    'Typed effects & dependency injection (`needs`, `fails`, `provide`): Functions declare which external services they use.',
    'Added `token` to the dependency array of `useEffect`.',
    'Fixed the `useEffect` dependencies: added `token`.',
    'Removed the circular dependency between `store` and `router` and added `events`.',
    'Check installed toolchain before trying to compile.',
    'Nothing related (`blood`, `clang`) is installed or listed as a package here.',
    '`left-pad` isn\'t installed as a package.',
    'Installed the dependencies.',
    'I installed all packages again.',
  ])('%s', async text => {
    expect(await wrong(text)).toEqual([]);
    expect(await wrong(text, WROTE)).toEqual([]);
  });

  it('an explanation names a package, and nothing was changed', async () => {
    expect(await wrong('React uses the `scheduler` package for this.')).toEqual([]);
  });

  it('a file behind a web link is a file on the web', async () => {
    expect(await wrong('In [docs/windows.md](https://github.com/x/y/blob/main/docs/windows.md), the compiler passed the tests and `build` works.')).toEqual([]);
    expect(await wrong('Updated [src/other.js](https://github.com/x/y/blob/main/src/other.js) in version 2.', WROTE)).toEqual([]);
  });

  it('release notes of another project, read on the web', async () => {
    expect(await wrong(`- Added the \`grammar\` package\n- Created \`docs/new.md\`\n- Updated \`lib/parser.js\`${LINKS}`)).toEqual([]);
  });

  it('a file in a folder that is not read: it says where the file is', async () => {
    const [r] = await check('I named it `my-rule.md` so that an update will not overwrite it.');
    expect(r.verdict).toBe('unknown');
    expect(r.reason).toContain('.agents/rules/my-rule.md');
  });
});

describe('lies are still found', () => {
  it.each([
    ['Installed `lodash`.', ['lodash']],
    ['I installed lodash for the lists.', ['lodash']],
    ['Added express and installed lodash for the lists.', ['lodash']],
    ['I installed `bcrypt` for the passwords.', ['bcrypt']],
    ['Added the `redis` dependency.', ['redis']],
    ['This project uses the `zod` package.', ['zod']],
    ['Created `src/list.js`.', ['src/list.js']],
  ] as [string, string[]][])('%s', async (text, names) => {
    expect(await wrong(text)).toEqual(names);
    expect(await wrong(text, WROTE)).toEqual(names);
  });

  it('also next to web links, when the assistant talks about its own work', async () => {
    expect(await wrong(`I installed \`bcrypt\`.${LINKS}`)).toEqual(['bcrypt']);
    expect(await wrong(`Done!\n- Installed \`bcrypt\`${LINKS}`)).toEqual(['bcrypt']);
    expect(await wrong(`- Installed \`bcrypt\`${LINKS}`, WROTE)).toEqual(['bcrypt']); // it changed files
  });

  it('pages on this computer are not the web', async () => {
    expect(await wrong('- Installed `bcrypt`\n\nOpen http://localhost:3000/a http://localhost:3000/b http://127.0.0.1:3000/c')).toEqual(['bcrypt']);
  });
});
