// Parses Antigravity's transcript_full.jsonl (format verified in Phase 0 — see CODEROOF.md §13 Phase 0 Results).

import { CODE_COMMANDS, CodeKind, CODEROOF_COMMANDS } from './types';

export interface TranscriptStep {
  step_index: number;
  source: string;              // USER_EXPLICIT | MODEL | ...
  type: string;                // USER_INPUT | PLANNER_RESPONSE | GENERIC | ...
  status?: string;
  created_at?: string;
  content?: string;
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  tool_calls?: unknown[];
}

/** A completed user → AI exchange extracted from the transcript. */
export interface RawTurn {
  stepIndex: number;
  answerStepIndex: number;
  timestamp: string;
  prompt: string;
  answer: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  /** True when this is a CodeRoof slash command (should not become a Turn). */
  isCoderoofCommand: boolean;
  /** Set for /codereview, /codeunderstand, /codetest, /codereport — recorded, but tagged. */
  codeKind: CodeKind | null;
  /** Files the code command was about. */
  files: string[];
  /** Files the AI wrote or edited with its tools, as written in the tool call (absolute paths). */
  wrote: string[];
}

export function parseTranscript(text: string): TranscriptStep[] {
  const steps: TranscriptStep[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj.step_index === 'number' && typeof obj.type === 'string') steps.push(obj);
    } catch {
      // A half-written last line while Antigravity is still writing — skip it.
    }
  }
  return steps.sort((a, b) => a.step_index - b.step_index);
}

/** Removes Antigravity's wrapper tags and keeps only what the user typed. */
export function cleanUserText(content: string): string {
  const m = content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  if (m) return m[1].trim();
  return content
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '')
    .trim();
}

export function isCoderoofCommand(prompt: string): boolean {
  const first = prompt.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return CODEROOF_COMMANDS.includes(first);
}

export function codeCommandKind(prompt: string): CodeKind | null {
  const first = prompt.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return CODE_COMMANDS[first] ?? null;
}

/** Paths typed after the command plus the answer's "**Files:** a.ts, b.ts" line (our skills ask for it). */
export function codeFiles(prompt: string, answer: string): string[] {
  const looksLikePath = (s: string) => /[\\/.]/.test(s) && !/^https?:/i.test(s) && s.length < 200;
  const fromPrompt = prompt.trim().split(/\s+/).slice(1).map(s => s.replace(/^[`'"]|[`'",;]$/g, '')).filter(looksLikePath);
  const line = answer.match(/^\s*\**Files:?\**:?\s*(.+)$/im)?.[1] ?? '';
  const fromAnswer = line.split(/[,;]\s*/).map(s => s.replace(/[`*]/g, '').trim()).filter(s => s && looksLikePath(s));
  return [...new Set([...fromPrompt, ...fromAnswer].map(f => f.replace(/\\/g, '/').replace(/^\.\//, '')))].slice(0, 30);
}

/** Antigravity's tools that write a file (newer and older names). Files made by a terminal command are not seen. */
export const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content']);

export interface ToolCall { index: number; name: string; args: Record<string, unknown>; result?: TranscriptStep }

/** Tool calls that worked, in order, each with its result (if that is certain). */
export function okCalls(steps: readonly TranscriptStep[]): ToolCall[] {
  const out: ToolCall[] = [];
  steps.forEach((s, index) => {
    if (s.source !== 'MODEL' || !Array.isArray(s.tool_calls)) return;
    const results: TranscriptStep[] = [];
    for (let j = index + 1; j < steps.length && steps[j].type !== 'PLANNER_RESPONSE'; j++) if (steps[j].source === 'MODEL') results.push(steps[j]);
    const failed = (x: TranscriptStep) => x.status === 'ERROR';
    // Results come in the order of the calls. When one is missing, an error could belong to any call: count none.
    const paired = results.length === s.tool_calls.length;
    if (!paired && (results.length === 0 || results.some(failed))) return;
    s.tool_calls.forEach((c, k) => {
      const call = c as { name?: unknown; args?: unknown } | null;
      if (!call || typeof call.name !== 'string' || !call.args || typeof call.args !== 'object') return;
      if (paired && failed(results[k])) return;
      out.push({ index, name: call.name, args: call.args as Record<string, unknown>, result: paired ? results[k] : undefined });
    });
  });
  return out;
}

/** Files written in one turn. A failed write does not count. */
export function writtenFiles(group: readonly TranscriptStep[]): string[] {
  const out = new Map<string, string>();
  for (const { name, args } of okCalls(group)) {
    const raw = args.Path ?? args.TargetFile;
    if (!WRITE_TOOLS.has(name) || typeof raw !== 'string') continue;
    const file = raw.trim().replace(/^"|"$/g, '');
    if (file) out.set(file.replace(/\\/g, '/').toLowerCase(), file);
  }
  return [...out.values()];
}

const isUserInput = (s: TranscriptStep) => s.type === 'USER_INPUT' && s.source === 'USER_EXPLICIT';
const isAnswer = (s: TranscriptStep) =>
  s.source === 'MODEL' && s.type === 'PLANNER_RESPONSE' && typeof s.content === 'string' && s.content.trim() !== '';

/**
 * Groups steps into turns. A turn = one USER_INPUT + every step until the next USER_INPUT.
 * The answer is the LAST planner response with text in that group (earlier ones are tool-loop chatter).
 * Turns with no answer yet (AI still working) are not returned.
 * Only turns whose user step_index >= fromStepIndex are returned.
 */
export function extractTurns(steps: TranscriptStep[], fromStepIndex = 0): RawTurn[] {
  const turns: RawTurn[] = [];
  const userIdx = steps.map((s, i) => (isUserInput(s) ? i : -1)).filter(i => i >= 0);

  userIdx.forEach((start, n) => {
    const user = steps[start];
    if (user.step_index < fromStepIndex) return;
    const end = n + 1 < userIdx.length ? userIdx[n + 1] : steps.length;
    const group = steps.slice(start + 1, end);

    const answers = group.filter(isAnswer);
    if (answers.length === 0) return;
    const final = answers[answers.length - 1];

    const modelSteps = group.filter(s => s.source === 'MODEL');
    const prompt = cleanUserText(user.content ?? '');

    turns.push({
      stepIndex: user.step_index,
      answerStepIndex: final.step_index,
      timestamp: user.created_at ?? final.created_at ?? new Date().toISOString(),
      prompt,
      answer: final.content!.trim(),
      model: final.model ?? null,
      inputTokens: modelSteps.reduce((t, s) => t + (s.input_tokens ?? 0), 0),
      outputTokens: modelSteps.reduce((t, s) => t + (s.output_tokens ?? 0), 0),
      toolCalls: modelSteps.reduce((t, s) => t + (Array.isArray(s.tool_calls) ? s.tool_calls.length : 0), 0),
      isCoderoofCommand: isCoderoofCommand(prompt),
      codeKind: codeCommandKind(prompt),
      files: codeCommandKind(prompt) ? codeFiles(prompt, final.content!) : [],
      wrote: writtenFiles(group),
    });
  });

  return turns;
}
