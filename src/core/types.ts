// Shared data model. No `vscode` imports anywhere in src/core.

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
}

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
}

export const DEFAULT_CONFIG: ProjectConfig = { version: 1, recording: true, mode: 'dev' };

/** User messages starting with these are CodeRoof's own commands and never become turns. */
export const CODEROOF_COMMANDS = [
  '/connect_coderoof',
  '/report',
  '/report_pdf',
  '/report_word',
  '/agree',
  '/reject',
  '/open',
];
