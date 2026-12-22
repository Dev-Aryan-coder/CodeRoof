// Phase 9 — Code-as-Evidence.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyVerdict, findCandidates } from '../../src/core/classifier/chain';
import { applyEvidence, checkProject, codeLines, evidenceCandidates, EVIDENCE, evidenceFile, findEvidence, readCheckedFile } from '../../src/core/evidence';
import { setManualStatus } from '../../src/core/ledgerOps';
import { LedgerStore } from '../../src/core/store';
import { Turn, TurnStatus } from '../../src/core/types';

const NOW = Date.UTC(2026, 11, 21, 12, 0);
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

const CODE = [
  '```js',
  "const express = require('express');",
  'const app = express();',
  'app.use(express.json());',
  '',
  "app.get('/health', (req, res) => res.json({ ok: true }));",
  '}',
  '```',
].join('\n');

function turn(n: number, extra: Partial<Turn> = {}): Turn {
  const ts = ago(10 - n);
  return {
    id: `s:${n}`, sessionId: 's', stepIndex: n * 2, answerStepIndex: n * 2 + 1, timestamp: ts, prompt: `question ${n}`,
    answer: `Here you go:\n\n${CODE}\n\nRun it.`, model: 'm', inputTokens: 1, outputTokens: 1, toolCalls: 0, status: 'OPEN',
    source: 'pending', confidence: null, reason: null, topic: null, supersededById: null, supersedeSuggestion: null, note: null,
    capturedAt: ts, updatedAt: ts, ...extra,
  };
}

const file = (rel: string, text: string | null, minAgo = 1) => ({ rel, text, mtimeMs: NOW - minAgo * 60_000 });
const APP = "const express = require('express');\nconst app = express();\n  app.use(express.json());\napp.get('/health', (req, res) => res.json({ ok: true }));\napp.listen(3000);\n";

describe('code lines from an answer', () => {
  it('keeps meaningful lines, ignores braces/blank lines, shell blocks; diff → added lines only', () => {
    expect(codeLines(CODE)).toEqual([
      "const express = require('express');", 'const app = express();', 'app.use(express.json());',
      "app.get('/health', (req, res) => res.json({ ok: true }));",
    ]);
    expect(codeLines('```bash\nnpm install express --save\nnode src/app.js\n```')).toEqual([]);
    expect(codeLines('```diff\n--- a/x.js\n+++ b/x.js\n-const old = 1;\n+const fresh = 2;\n context line here\n```')).toEqual(['const fresh = 2;']);
    expect(codeLines('no code here')).toEqual([]);
  });
});

describe('finding the code in a file', () => {
  it('code in a file changed after the question → Agreed by evidence (indentation ignored)', () => {
    const changes = findEvidence([turn(1)], [file('src/app.js', APP)], NOW);
    expect(changes).toEqual([{ id: 's:1', kind: 'found', file: 'src/app.js', matched: 4, total: 4 }]);
    const t = turn(1);
    expect(applyEvidence([t], changes, new Date(NOW))).toBe(1);
    expect(t).toMatchObject({ status: 'AGREED', source: 'evidence', reason: 'Its code is in src/app.js (4 of 4 lines)', suggestion: null });
    expect(t.evidence).toMatchObject({ file: 'src/app.js', awaitingReply: true, removedAt: null });
  });

  it('needs ≥ 60 % of the lines in ONE file', () => {
    const half = "const express = require('express');\nconst app = express();\n";
    expect(findEvidence([turn(1)], [file('a.js', half), file('b.js', 'app.use(express.json());\n')], NOW)).toEqual([]);
  });

  it('ignores files not changed since the question (the code was already there)', () => {
    expect(findEvidence([turn(1)], [file('src/app.js', APP, 60)], NOW)).toEqual([]);
  });

  it('never touches decided, code-command, "leaning disagree", old, or tiny answers', () => {
    const skip = [
      turn(1, { status: 'AGREED', source: 'manual' }),
      turn(2, { status: 'DISAGREED', source: 'rules' }),
      turn(3, { status: 'OPEN', source: 'manual' }),
      turn(4, { kind: 'codeunderstand', files: ['src/app.js'] }),
      turn(5, { status: 'NEEDS_REVIEW', source: 'local', suggestion: 'DISAGREED' }),
      turn(6, { timestamp: new Date(NOW - EVIDENCE.recentMs - 60_000).toISOString() }),
      turn(7, { answer: '```js\nconst a = 1;\n```' }),
    ];
    expect(evidenceCandidates(skip, NOW)).toEqual([]);
    expect(evidenceCandidates([turn(8, { status: 'NEEDS_REVIEW', source: 'cloud', suggestion: 'AGREED' })], NOW)).toHaveLength(1);
  });
});

describe('code taken out again', () => {
  const agreed = () => {
    const t = turn(1);
    applyEvidence([t], findEvidence([t], [file('src/app.js', APP)], NOW), new Date(NOW));
    return t;
  };

  it('removed within 30 minutes → "Disagreed?" in To decide (not automatic)', () => {
    const t = agreed();
    const changes = findEvidence([t], [file('src/app.js', 'app.listen(3000);\n')], NOW + 5 * 60_000);
    expect(changes).toEqual([{ id: 's:1', kind: 'removed', file: 'src/app.js', matched: 0, total: 4 }]);
    applyEvidence([t], changes, new Date(NOW + 5 * 60_000));
    expect(t).toMatchObject({ status: 'NEEDS_REVIEW', suggestion: 'DISAGREED', source: 'evidence' });
    expect(t.evidence!.removedAt).toBeTruthy();
    expect(findEvidence([t], [file('src/app.js', '')], NOW + 6 * 60_000)).toEqual([]); // reported once
  });

  it('deleted file counts as removed; small edits do not; after 30 minutes nothing is watched', () => {
    expect(findEvidence([agreed()], [file('src/app.js', null)], NOW + 60_000)[0]?.kind).toBe('removed');
    const edited = APP.replace("const app = express();", 'const server = express();');
    expect(findEvidence([agreed()], [file('src/app.js', edited)], NOW + 60_000)).toEqual([]);
    expect(findEvidence([agreed()], [file('src/app.js', '')], NOW + EVIDENCE.watchMs + 60_000)).toEqual([]);
  });

  it('a decision the user makes afterwards is never changed', () => {
    const t = agreed();
    const store = { get: () => t } as unknown as LedgerStore;
    setManualStatus(store, 's:1', 'AGREED');
    expect(findEvidence([t], [file('src/app.js', '')], NOW + 60_000)).toEqual([]);
  });
});

describe('the user\'s next message still wins', () => {
  const setup = (verdict: Parameters<typeof applyVerdict>[2]) => {
    const t1 = turn(1);
    const t2 = turn(2, { prompt: 'next message' });
    applyEvidence([t1], findEvidence([t1], [file('src/app.js', APP)], NOW), new Date(NOW));
    expect(findCandidates([t1, t2]).map(c => c.turn.id)).toEqual(['s:1']);
    const store = { get: (id: string) => [t1, t2].find(t => t.id === id) } as unknown as LedgerStore;
    applyVerdict(store, 's:1', verdict, 0.8);
    expect(findCandidates([t1, t2]).map(c => c.turn.id)).toEqual([]); // read once
    return t1;
  };

  it('"that broke everything" → Disagreed', () => {
    expect(setup({ status: 'DISAGREED', confidence: 0.95, reason: 'Reports an error', topic: null, source: 'rules' }))
      .toMatchObject({ status: 'DISAGREED', source: 'rules' });
  });
  it('no clear reaction → the evidence stands', () => {
    expect(setup({ status: 'OPEN', confidence: 0.5, reason: '', topic: null, source: 'rules' })).toMatchObject({ status: 'AGREED', source: 'evidence' });
    expect(setup(null)).toMatchObject({ status: 'AGREED', source: 'evidence' });
  });
  it('an answer already judged OPEN by the classifier is not sent to it again', () => {
    const t1 = turn(1, { source: 'rules', status: 'OPEN' });
    applyEvidence([t1], findEvidence([t1], [file('src/app.js', APP)], NOW), new Date(NOW));
    expect(t1.status).toBe('AGREED');
    expect(t1.evidence!.awaitingReply).toBe(false);
    expect(findCandidates([t1, turn(2)])).toEqual([]);
  });
});

describe('real project files', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'coderoof-ev-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('which files are read: code + config, never secrets, vendor folders, lock files or > 500 KB', () => {
    expect(evidenceFile('src/app.js')).toBe(true);
    expect(evidenceFile('docker-compose.yml')).toBe(true);
    expect(evidenceFile('Dockerfile')).toBe(true);
    for (const f of ['.env', 'config/.env.local', 'node_modules/x/index.js', 'dist/app.js', '.git/config', 'package-lock.json', 'yarn.lock', 'img.png', 'a.min.js']) {
      expect(evidenceFile(f), f).toBe(false);
    }
    fs.writeFileSync(path.join(root, 'big.js'), 'x'.repeat(EVIDENCE.maxFileBytes + 1));
    expect(readCheckedFile(root, 'big.js')).toBeUndefined();
    expect(readCheckedFile(root, '../outside.js')).toBeUndefined();
    expect(readCheckedFile(root, 'gone.js')).toMatchObject({ text: null });
  });

  it('end to end: the agent writes the file after the answer → Agreed; the user deletes the code → Disagreed?', () => {
    const asked = Date.now() - 60_000;
    const t = turn(1, { timestamp: new Date(asked).toISOString() });
    fs.mkdirSync(path.join(root, 'src'));
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.writeFileSync(path.join(root, 'node_modules', 'copy.js'), APP);   // never looked at
    fs.writeFileSync(path.join(root, 'src', 'app.js'), APP);
    const found = checkProject(root, [t]);
    expect(found).toEqual([{ id: 's:1', kind: 'found', file: 'src/app.js', matched: 4, total: 4 }]);
    applyEvidence([t], found);
    fs.writeFileSync(path.join(root, 'src', 'app.js'), 'app.listen(3000);\n');
    const removed = checkProject(root, [t], ['src/app.js']);
    expect(removed[0]).toMatchObject({ kind: 'removed', file: 'src/app.js' });
  });

  it('nothing to check → no file is read', () => {
    expect(checkProject(path.join(root, 'does-not-exist'), [turn(1, { status: 'AGREED', source: 'manual' })])).toEqual([]);
  });
});
