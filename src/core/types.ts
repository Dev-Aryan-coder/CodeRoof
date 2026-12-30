// Shared data model. No `vscode` imports anywhere in src/core.

import type { Verification } from './verify/types';
import type { DeepCheck } from './verify/deep';

export type TurnStatus = 'AGREED' | 'DISAGREED' | 'OPEN' | 'NEEDS_REVIEW' | 'SUPERSEDED';
// 'groq' = labelled by the old user-key Groq option (kept so older ledgers still load); 'cloud' = CodeRoof AI.
export type Source = 'rules' | 'local' | 'cloud' | 'groq' | 'manual' | 'evidence' | 'pending';

export interface Turn {
  /** `${sessionId}:${stepIndex}` — stable, so re-ingesting the same transcript never duplicates. */
  id: string;
  /** Antigravity conversationId. */
  sessionId: string;
  /** step_index of the user's message in the transcript. */
  stepIndex: number;
  /** step_index of the AI step that holds the final answer. */
  answerStepIndex: number;
  /** ISO time of the user's message. */
  timestamp: string;
  /** User message, verbatim (Antigravity metadata blocks removed). */
  prompt: string;
  /** Final AI answer, verbatim — never rewritten. */
  answer: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
  status: TurnStatus;
  source: Source;
  confidence: number | null;
  reason: string | null;
  topic: string | null;
  supersededById: string | null;
  supersedeSuggestion: string | null;
  note: string | null;
  capturedAt: string;
  updatedAt: string;
  /** Set when the message was a code command (/codereview …). These go in the Code Report, not the main one. */
  kind?: CodeKind | null;
  /** Files the code command was about (from the command or the answer's "**Files:**" line). */
  files?: string[];
  /** Project files the AI wrote or edited while it answered (from its own tool calls in the transcript). */
  wrote?: string[];
  /** NEEDS_REVIEW only: which way the AI leaned (not sure enough to decide). The user can accept it in one click. */
  suggestion?: 'AGREED' | 'DISAGREED' | null;
  /** The user set (or cleared) the topic by hand — the AI and the guesser never change it again. */
  topicByUser?: boolean;
  /** Older answers the user said this one does NOT replace ("keep both") — never suggested again. */
  keptWith?: string[];
  /** Phase 9: the answer's code was found in a project file (Code-as-Evidence). */
  evidence?: Evidence | null;
  /** Phase 13: /codebase-understand answers — the user's ✓/✗ for single file summaries (wins over the answer's status). */
  fileVerdicts?: Record<string, 'AGREED' | 'DISAGREED'> | null;
  /** CodeRoof Verifier: the last check of this answer's claims. Never changes the status, the user decides. */
  verification?: Verification | null;
  /** "Deep check": what the user asked for, and what happens in real use. */
  deep?: DeepCheck | null;
}

export interface Evidence {
  /** Project file (relative, forward slashes) that contains the answer's code. */
  file: string;
  /** Answer code lines found in the file / significant code lines in the answer. */
  matched: number;
  total: number;
  /** When the code was found. */
  at: string;
  /** The answer had no follow-up message yet: the classifier still reads the user's next message (which wins). */
  awaitingReply: boolean;
  /** Set when the code was taken out of the file again within 30 minutes. */
  removedAt?: string | null;
}

export type CodeKind = 'codereview' | 'codeunderstand' | 'codetest' | 'codereport'
  // Phase 13 (Pro): whole-codebase commands. Recorded too, but they go in the Codebase Guide, not the Code Report.
  | 'codebase-understand' | 'codebase-review' | 'codebase-test' | 'codebase-security';

/** Phase 13: the four whole-codebase kinds (kept out of the Code Report and its "newest answer" logic). */
export const isCodebaseKind = (k: CodeKind | null | undefined): boolean => !!k && k.startsWith('codebase-');
/** Phase 12 file-level code answers only (Code Report). */
export const isFileCodeKind = (k: CodeKind | null | undefined): boolean => !!k && !k.startsWith('codebase-');

/** Code commands that ARE recorded (the AI's explanation/review can be agreed and exported). */
export const CODE_COMMANDS: Record<string, CodeKind> = {
  '/codereview': 'codereview',
  '/codeunderstand': 'codeunderstand',
  '/codetest': 'codetest',
  '/codereport': 'codereport',
  '/codebase-understand': 'codebase-understand',
  '/codebase-helper': 'codebase-understand',
  '/codebase-review': 'codebase-review',
  '/codebase-test': 'codebase-test',
  '/codebase-security': 'codebase-security',
  '/codebase_understand': 'codebase-understand',
  '/codebase_helper': 'codebase-understand',
  '/codebase_review': 'codebase-review',
  '/codebase_test': 'codebase-test',
  '/codebase_security': 'codebase-security',
};

export interface LedgerFile {
  version: 1;
  /** Bytes of .coderoof/inbox.jsonl already processed. */
  inboxOffset: number;
  /** Per conversation: step_index of the last user message already turned into a Turn. */
  cursors: Record<string, number>;
  /** Transcript path per conversation (for catch-up). */
  transcripts: Record<string, string>;
  /** Ids of turns the user deleted (never re-imported). */
  deleted: string[];
  /** Periods when recording was paused. Messages sent inside one are never recorded. `to: null` = still paused. */
  pauses: { from: string; to: string | null }[];
  turns: Turn[];
}

/** One line in .coderoof/inbox.jsonl, written by the Stop hook. */
export interface InboxEvent {
  v: 1;
  event: string;
  conversationId: string;
  transcriptPath: string;
  fullyIdle: boolean | null;
  ts: string;
}

export interface ProjectConfig {
  version: 1;
  recording: boolean;
  mode: 'dev' | 'study';
  /** Check every answer by itself and send clear lies back to the AI once. Not set: the user was not asked yet. */
  autoCheck?: boolean;
  /** The user's own Antigravity reads what we cannot check: after "Verify", or after every answer that changed files. Not set: not asked yet. */
  ownAi?: 'off' | 'verify' | 'always';
  /** Everything by itself: quick checks after each answer, a deep check for risky work. 'quick' = without the own AI. Not set: not asked yet. */
  autopilot?: 'off' | 'quick' | 'full';
}

export const DEFAULT_CONFIG: ProjectConfig = { version: 1, recording: true, mode: 'dev' };

/** User messages starting with these are CodeRoof's own commands and never become turns. */
export const CODEROOF_COMMANDS = [
  // Installed as Antigravity skills (skills/<name>/SKILL.md).
  '/connect-coderoof',
  '/report',
  '/report-pdf',
  '/report-word',
  // Older spellings from the plan, still filtered in case someone types them.
  '/connect_coderoof',
  '/report_pdf',
  '/report_word',
  // Code Report files (Phase 12) — the CLI builds them, nothing to record.
  '/codereport-pdf',
  '/codereport-word',
  // Codebase Guide files (Phase 13) — built by the CLI.
  '/codebase-report-pdf',
  '/codebase-report-word',
  '/codebase_reportpdf',
  '/codebase_reportword',
  '/agree',
  '/reject',
  '/open',
];
