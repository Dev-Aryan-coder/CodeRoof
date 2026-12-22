import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { cleanUserText, extractTurns, isCoderoofCommand, parseTranscript } from '../../src/core/transcript';

const fixture = fs.readFileSync(path.join(__dirname, '../fixtures/antigravity/transcript_full.jsonl'), 'utf8');

describe('parseTranscript (real Antigravity fixture)', () => {
  it('reads every step', () => {
    expect(parseTranscript(fixture)).toHaveLength(14);
  });

  it('skips a half-written last line', () => {
    expect(parseTranscript(fixture + '{"step_index":14,"sou')).toHaveLength(14);
  });
});

describe('extractTurns', () => {
  const turns = extractTurns(parseTranscript(fixture));

  it('finds one turn per user message', () => {
    expect(turns.map(t => t.stepIndex)).toEqual([0, 2, 4, 6, 8, 12]);
  });

  it('strips Antigravity metadata from the prompt', () => {
    expect(turns[0].prompt).toBe('What is a REST API? Answer in 2 lines.');
    expect(turns[0].prompt).not.toContain('ADDITIONAL_METADATA');
  });

  it('keeps the answer verbatim, including code blocks', () => {
    expect(turns[1].answer.startsWith('```java\npublic static String reverse(String str) {')).toBe(true);
  });

  it('uses the final text answer after a tool loop and sums its tokens', () => {
    const toolTurn = turns[4];
    expect(toolTurn.answer).toContain('Created [hello.txt]');
    expect(toolTurn.answerStepIndex).toBe(11);
    expect(toolTurn.toolCalls).toBe(1);
    expect(toolTurn.outputTokens).toBe(87 + 45);
  });

  it('respects fromStepIndex', () => {
    expect(extractTurns(parseTranscript(fixture), 8).map(t => t.stepIndex)).toEqual([8, 12]);
  });

  it('skips a turn the AI has not answered yet', () => {
    const extra = '\n{"step_index":14,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"<USER_REQUEST>\\nnext\\n</USER_REQUEST>"}';
    expect(extractTurns(parseTranscript(fixture + extra)).map(t => t.stepIndex)).toEqual([0, 2, 4, 6, 8, 12]);
  });
});

describe('helpers', () => {
  it('cleanUserText falls back to stripping blocks without USER_REQUEST', () => {
    expect(cleanUserText('hello\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>')).toBe('hello');
  });

  it('detects CodeRoof commands', () => {
    expect(isCoderoofCommand('/report_pdf')).toBe(true);
    expect(isCoderoofCommand('/report-pdf')).toBe(true);
    expect(isCoderoofCommand('/Report')).toBe(true);
    expect(isCoderoofCommand('/report-pdfs')).toBe(false);
    expect(isCoderoofCommand('  /connect_coderoof please')).toBe(true);
    expect(isCoderoofCommand('/reporting is a word')).toBe(false);
    expect(isCoderoofCommand('what is /report?')).toBe(false);
  });
});
