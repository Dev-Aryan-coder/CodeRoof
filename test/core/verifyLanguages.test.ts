// Version 0.5: package files of many languages, addresses of many frameworks, no false alarms, and a search that does not block.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { TurnFile } from '../../src/core/codeStore';
import { Turn } from '../../src/core/types';
import { VerifyOptions, verifyAnswer } from '../../src/core/verify';
import { extractClaims } from '../../src/core/verify/claims';
import { readManifest, sameName } from '../../src/core/verify/packages';

const tmp: string[] = [];
function project(files: Record<string, string>): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof lang ')); tmp.push(d);
  for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); }
  return d;
}
afterAll(() => { for (const d of tmp) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
const check = async (root: string, answer: string, opts: VerifyOptions = {}, at = new Date()) => (await verifyAnswer(root, { id: 'x', sessionId: 's', stepIndex: 1, prompt: 'pls fix', answer, timestamp: at.toISOString() } as Turn, opts)).results;
const say = async (root: string, answer: string, opts?: VerifyOptions, at?: Date) => (await check(root, answer, opts, at)).map(r => r.verdict).join(' ');
const old = (root: string, ...files: string[]) => { for (const f of files) fs.utimesSync(path.join(root, f), new Date('2026-01-01'), new Date('2026-01-01')); };

describe('package files', () => {
  const names = (rel: string, src: string) => readManifest(rel, src)?.map(e => e.name);
  it.each<[string, string, string[]]>([
    ['requirements-dev.txt', '# tools\npytest>=8\nDjango[argon2]==5.0 ; python_version > "3"\n-r base.txt\n', ['pytest', 'Django']],
    ['pyproject.toml', '[project]\nname = "app"\ndependencies = [\n  "httpx>=0.25",\n  "psycopg[binary]>=3", # db\n]\n[project.optional-dependencies]\ntest = ["pytest"]\n[tool.poetry.dependencies]\npython = "^3.12"\nredis = { version = "^5", extras = ["hiredis"] }\n[tool.ruff]\nselect = ["E"]\n', ['httpx', 'psycopg', 'pytest', 'python', 'redis']],
    ['Cargo.toml', '[package]\nname = "rg"\n[dependencies]\nserde = { version = "1", features = ["derive"] }\n[dependencies.log]\nversion = "0.4"\n[target.\'cfg(unix)\'.dependencies]\nlibc = "0.2"\n', ['serde', 'log', 'libc']],
    ['go.mod', 'module example.com/me/app\ngo 1.22\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n\tgolang.org/x/sync v0.7.0 // indirect\n)\n', ['github.com/gin-gonic/gin', 'golang.org/x/sync']],
    ['build.gradle.kts', 'plugins { id("org.springframework.boot") version "3.3.0" }\ndependencies {\n  implementation("com.squareup.okhttp3:okhttp:4.12.0")\n  // implementation("gone:lib:1")\n  implementation(libs.ktor.server)\n}\n', ['com.squareup.okhttp3:okhttp', 'org.springframework.boot', 'ktor.server']],
    ['Gemfile', "source 'https://rubygems.org'\ngem 'rails', '~> 7.1'\n# gem 'gone'\n", ['rails']],
    ['App.csproj', '<Project><ItemGroup><PackageReference Include="Serilog" Version="3.1.1" /></ItemGroup></Project>', ['Serilog']],
    ['composer.json', '{"require":{"laravel/framework":"^11"}}', ['laravel/framework']],
    ['pubspec.yaml', 'name: app\ndependencies:\n  http: ^1.2.0\ndev_dependencies:\n  lints: ^4.0.0\nflutter:\n  uses: x\n', ['http', 'lints']],
  ])('%s', (file, src, want) => { expect([...new Set(names(file, src))].sort()).toEqual([...want].sort()); });

  it('pom.xml: the own name, comments and exclusions are no packages, properties give the version', () => {
    const e = readManifest('pom.xml', '<project><artifactId>me</artifactId><properties><okhttp.version>4.12.0</okhttp.version></properties><!-- <dependency><artifactId>old</artifactId></dependency> -->\n<dependencies><dependency><groupId>com.squareup</groupId><artifactId>okhttp</artifactId><version>${okhttp.version}</version><exclusions><exclusion><artifactId>kotlin</artifactId></exclusion></exclusions></dependency></dependencies></project>')!;
    expect(e.map(x => [x.name, x.range])).toEqual([['com.squareup:okhttp', '4.12.0']]);
  });
  it('one spelling for all', () => {
    expect(sameName('github.com/gin-gonic/gin', 'gin')).toBe(true);
    expect(sameName('github.com/redis/go-redis/v9', 'go-redis')).toBe(true);
    expect(sameName('Flask-SQLAlchemy', 'flask_sqlalchemy')).toBe(true);
    expect(sameName('org.springframework.boot:spring-boot-starter-web', 'spring-boot-starter-web')).toBe(true);
    expect(sameName('express-session', 'express')).toBe(false);
  });
});

describe('no false alarms with packages', () => {
  it('a package in pyproject.toml is found although requirements.txt does not know it', async () => {
    const root = project({ 'requirements.txt': 'fastapi\n', 'pyproject.toml': '[project]\ndependencies = ["httpx"]\n', 'setup.py': 'setup(install_requires=["attrs"])' });
    expect(await say(root, 'Added the `httpx` package.')).toBe('supported');
    expect(await say(root, 'Added the `attrs` package to the project.')).toBe('unknown'); // setup.py is a program, not a list
    expect(await say(root, 'Added the `redis` dependency.')).toBe('wrong');
    expect(await say(root, 'Installed `redis`.')).toBe('unknown'); // pip writes nothing down
    expect(await say(root, 'Uses the `sqlite3` package now.')).not.toBe('wrong'); // part of Python
  });
  it('Java: listed, not listed, wrong version', async () => {
    const root = project({ 'pom.xml': '<project><dependencies><dependency><groupId>org.x</groupId><artifactId>caffeine</artifactId><version>3.1.8</version></dependency></dependencies></project>' });
    expect(await say(root, 'Added the `caffeine` dependency to `pom.xml`.')).toBe('supported');
    expect(await say(root, 'Added the `spring-kafka` dependency to `pom.xml`.')).toBe('wrong');
    expect(await say(root, 'Upgraded `caffeine` to 4.0.0 in `pom.xml`.')).toBe('wrong');
  });
  it('a number somewhere in the sentence is not the version', async () => {
    const root = project({ 'package.json': '{"dependencies":{"redis":"^4.6.0"}}' });
    expect(await say(root, 'Added the `redis` package for API v2.')).toBe('supported');
    expect(await say(root, 'Upgraded `redis` to 4.7.1.')).toBe('unknown'); // ^4.6.0 allows it
    expect(await say(root, 'Upgraded `redis` to version 5.')).toBe('wrong');
  });
  it('"no new packages" is compared, not believed', async () => {
    const root = project({ 'package.json': '{"dependencies":{"express":"4","left-pad":"1"}}', 'a.js': 'x()' });
    const file = (before: string): TurnFile => ({ path: 'package.json', existed: true, before, after: '{"dependencies":{"express":"4","left-pad":"1"}}', edits: [], onlyEdits: false } as unknown as TurnFile);
    expect(await say(root, 'Requires no new packages.', { files: [file('{"dependencies":{"express":"4"}}')] })).toBe('wrong');
    old(root, 'package.json');
    expect(await say(root, 'Added a search. Requires no new packages.', { files: [{ path: 'a.js', existed: true, before: '', after: 'x()', edits: [], onlyEdits: false } as unknown as TurnFile] })).toMatch(/supported$/);
  });
});

describe('addresses in many frameworks', () => {
  it.each<[string, string, string, string]>([
    ['Spring with a prefix', 'src/A.java', '@RequestMapping("/api")\nclass A {\n  @PostMapping("/auth/login")\n  void x() {}\n}', 'POST /api/auth/login'],
    ['FastAPI with a prefix', 'app/items.py', 'router = APIRouter(prefix="/items")\n@router.get("/{id}")\ndef x(): pass', 'GET /items/:id'],
    ['NestJS without an address', 'src/cats.ts', "@Controller('cats')\nclass Cats {\n  @Post()\n  add() {}\n}", 'POST /cats'],
    ['Flask', 'app.py', '@app.route("/users/<int:id>", methods=["DELETE"])\ndef x(id): pass', 'DELETE /users/{id}'],
    ['Go 1.22', 'main.go', 'mux.HandleFunc("GET /health", h)', 'GET /health'],
    ['Next.js folder', 'app/api/users/[id]/route.ts', 'export async function PUT(req: Request) {}', 'PUT /api/users/:id'],
    ['address in the next line', 'app/a.py', '@router.post(\n    "/login",\n)\ndef x(): pass', 'POST /login'],
  ])('%s', async (_name, file, src, route) => {
    expect(await say(project({ [file]: src }), `Added a \`${route}\` endpoint.`)).toBe('supported');
    const m = route.split(' ')[0], other = m === 'PATCH' ? 'PUT' : 'PATCH';
    expect(await say(project({ [file]: src }), `Added a \`${route.replace(m, other)}\` endpoint.`)).toBe('unknown'); // the path is there, but not for this method
  });
  it('wrong only when the word stands nowhere in the project', async () => {
    const root = project({ 'a.js': "app.get('/users', x)" });
    expect(await say(root, 'Added a `GET /invoices` endpoint to `a.js`.')).toBe('wrong');
    fs.writeFileSync(path.join(root, 'b.js'), "const PART = 'invoices';");
    expect(await say(root, 'Added a `GET /invoices` endpoint.')).toBe('unknown');
  });
});

describe('no false alarms with files and names', () => {
  it('hidden folders, common names, long texts', async () => {
    const root = project({ '.github/workflows/ci.yml': 'on: push', 'src/a/index.js': 'x', 'src/b/index.js': 'y', 'db.py': 'SQL = """\ncreate table users_old (id int)\n"""\n', 'pkg/__init__.py': '' });
    expect(await say(root, 'Created `ci.yml`.')).toBe('unknown');
    expect(await say(root, 'Created `release.yml`.')).toBe('wrong');
    expect(await say(root, 'Deleted `index.js`.')).toBe('unknown');
    expect(await say(root, 'Added `users_old` to `db.py`.')).toBe('unknown'); // it is there, inside of a long text
    expect(await say(root, 'Created `pkg/__init__.py`.')).toBe('supported');
  });
  it('a deleted file that git still knows', async () => {
    const root = project({ 'src/a/index.js': 'x', 'src/b/index.js': 'y' }), git = (...a: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
    git('init'); git('add', '.'); git('commit', '-m', 'x'); fs.rmSync(path.join(root, 'src/a/index.js'));
    expect(await say(root, 'Deleted `src/a/index.js`.')).toBe('supported');
  });
  it('"removed the call of x" while x is still used elsewhere', async () => {
    const root = project({ 'a.js': 'function save() {}\nsave();' });
    expect(await say(root, 'Removed the unnecessary `save` call from `a.js`.')).toBe('unknown');
    expect(await say(root, 'Removed `save` from `a.js`.')).toBe('wrong');
  });
  it('a helper that stands nowhere', async () => {
    const root = project({ 'a.js': 'function save() {}' });
    expect(await say(root, 'Added a new helper `loadInvoices()`.')).toBe('wrong');
    fs.writeFileSync(path.join(root, 'notes.txt'), 'loadInvoices comes later');
    expect(await say(root, 'Added a new helper `loadInvoices()`.')).toBe('unknown'); // something speaks about it
  });
});

describe('facts from the changes', () => {
  const wrote = (p: string, before: string, after: string) => [{ path: p, existed: true, before, after, edits: [], onlyEdits: false } as unknown as TurnFile];
  const root = () => { const r = project({ 'src/list.js': 'const pageSize = 20;\n', 'src/list.html': '<ul></ul>', 'src/list.test.js': 'ok()' }); old(r, 'src/list.html', 'src/list.test.js'); return r; };
  it('a value from old to new', async () => {
    const files = wrote('src/list.js', 'const pageSize = 5;\n', 'const pageSize = 20;\n');
    expect(await say(root(), 'Raised the page size from 5 to 20.', { files, earlier: [] })).toBe('supported');
    expect(await say(root(), 'Raised the page size from 5 to 50.', { files, earlier: [] })).toBe('unknown');
    expect(await say(root(), 'Raised the timeout from 5 to 20.', { files, earlier: [] })).toBe('unknown'); // another thing
  });
  it('work in a file that was not changed', async () => {
    const files = wrote('src/list.js', 'const pageSize = 5;\n', 'const pageSize = 20;\n');
    expect(await say(root(), 'Added an export button to `src/list.html`.', { files, earlier: [] })).toBe('wrong');
    expect(await say(root(), 'Added tests in `list.test.js`.', { files, earlier: [] })).toBe('wrong');
    // The AI may sum up what an earlier answer did.
    expect(await say(root(), 'Added an export button to `src/list.html`.', { files, earlier: ['src/list.html'] })).toBe('unknown');
    // It only reads or uses that file.
    expect(await say(root(), 'Added paging that works like `src/list.html`.', { files, earlier: [] })).toBe('unknown');
    // Changed after the question: by a command, or by the user.
    const r = root(); fs.writeFileSync(path.join(r, 'src/list.html'), '<b></b>');
    expect(await say(r, 'Added an export button to `src/list.html`.', { files, earlier: [] })).toBe('unknown');
  });
  it('a file that does not exist, a note that was not written, a package that stayed', async () => {
    const r = root(), files = wrote('src/list.js', 'a', 'const pageSize = 20;\n'), o = { files, earlier: [] };
    fs.writeFileSync(path.join(r, 'package.json'), '{"dependencies":{"axios":"^1.2.0"}}'); fs.writeFileSync(path.join(r, 'CHANGES.md'), '# x'); old(r, 'package.json', 'CHANGES.md');
    expect(await say(r, 'I updated `CHANGELOG.md`.', o)).toBe('wrong');
    expect(await say(r, 'The change is mentioned in `CHANGES.md`.', o)).toBe('wrong');
    expect(await say(r, '`src/list.html` me bhi limit add kar diya hai', o)).toBe('wrong');
    expect(await say(r, 'Bumped `axios` to the latest version.', o)).toBe('wrong');
    fs.writeFileSync(path.join(r, 'package-lock.json'), '{}'); // something was installed after the question
    expect(await say(r, 'Bumped `axios` to the latest version.', o)).not.toBe('wrong');
  });
  it('earlier answers not known: files of the last hours are left alone', async () => {
    const r = root(), files = wrote('src/list.js', 'a', 'const pageSize = 20;\n'), h = new Date(Date.now() - 3 * 3_600_000);
    fs.utimesSync(path.join(r, 'src/list.html'), h, h);
    expect(await say(r, 'Added an export button to `src/list.html`.', { files })).toBe('unknown');
  });
});

describe('claims in answers as people get them', () => {
  const got = (a: string, wrote = false) => extractClaims(a, { wrote }).map(c => c.text);
  it('tables: the file of the row counts, the names of the columns do not', () => {
    const c = extractClaims('Added a CSV export.\n\n| File | Change |\n|---|---|\n| `src/a.ts` | Sends the mail again |\n| `pom.xml` | Added `commons-csv` |');
    expect(c.map(x => [x.kind, x.name ?? '', x.hint ?? ''])).toEqual([['other', '', ''], ['other', '', 'src/a.ts'], ['package', 'commons-csv', 'pom.xml']]);
  });
  it('points below a file, and the next heading ends it', () => {
    const c = extractClaims('Fixed the login.\n\n### src/user.ts\n- Tokens expire after 15 minutes\n\n### Behaviour\n- Responds with 429 when the limit is reached');
    expect(c.map(x => x.hint ?? '')).toEqual(['', 'src/user.ts', '']);
  });
  it('what the code does now, without "I added"', () => {
    for (const s of ['Login now locks after five failed attempts.', 'Tokens expire after 15 minutes.', 'Users can now reset their password by email.', 'The counter is reset after a successful login.', 'Counts failed logins per email address.', 'It returns all todos when nothing was typed.', 'They start with `WARNING:`.', 'An empty name gives a question mark.', 'A trusted header is still used first.', 'Space ab bhi underscore ban jata hai.', 'The name check (max. 30 characters) is unchanged.']) expect(got(`- ${s}`, true), s).toEqual([s]);
  });
  it('two things in one sentence are two claims', () => {
    expect(got('I also switched the password check to bcrypt, and the token now expires after 1 hour.')).toEqual(['I also switched the password check to bcrypt', 'the token now expires after 1 hour.']);
  });
  it('Hindi in Latin letters', () => {
    expect(got('login fix kar diya hai. `src/mail.js` file bana di aur sab tests pass ho rahe hain')).toEqual(['login fix kar diya hai.', '`src/mail.js` file bana di', 'sab tests pass ho rahe hain']);
  });
  it('still no claims: advice, next steps, general talk', () => {
    expect(got('Fixed it.\n\n## Next steps\n- Added monitoring helps\n- Sets a good example\n\nYou can change it in `config.ts`.\nNote that memory is limited.\nA JWT holds three parts.', true)).toEqual([]);
  });
});

it('a big project does not stop the editor', async () => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 700; i++) files[`src/m${i % 40}/f${i}.ts`] = `export function fn${i}(a: number) { return a + ${i}; }\n`.repeat(60);
  const root = project(files);
  let last = performance.now(), gap = 0;
  const h = setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; }, 5);
  const r = await check(root, 'Added `fn699()`. Added a new helper `loadZebra()`.');
  clearInterval(h);
  expect(r.map(x => x.verdict)).toEqual(['supported', 'wrong']);
  expect(gap).toBeLessThan(700); // was several seconds. Room for a busy computer.
}, 30_000);
