// CodeRoof Verifier — checks whether the claims in an AI answer are true in the real project.
// No vscode imports, no network here.

import type { Found } from './shortcuts';

export type ClaimKind = 'file' | 'symbol' | 'package' | 'route' | 'removed' | 'tests' | 'code' | 'other'
  /** "I did not touch x.js", "I only changed x.js" */
  | 'untouched' | 'only';

export interface Claim {
  id: string;
  /** The sentence (or part of one) from the answer, word for word. */
  text: string;
  kind: ClaimKind;
  file?: string;
  /** The file that this part of the answer is about (from a line such as "auth.js (new)"). Only a hint where to look, never proof. */
  hint?: string;
  /** Symbol, package or route path. */
  name?: string;
  /** HTTP method of a route. */
  method?: string;
  version?: string;
  /** Files that the sentence links to, with their folder. Two files can have the same name. */
  links?: string[];
  /** 'only': all files that the answer names anywhere. */
  named?: string[];
  /** Who found this claim: our own rules or an AI model. */
  foundBy: 'rules' | 'ai';
}

/** unknown = "cannot check". It is an honest answer, not a failure. */
export type VerdictKind = 'supported' | 'wrong' | 'unknown';

export interface Proof {
  file?: string;
  line?: number;
  text: string;
}

export interface ClaimResult {
  claim: Claim;
  verdict: VerdictKind;
  reason: string;
  proof: Proof[];
  /**
   * program = decided by our own code alone.
   * ai = an AI read the code. Our own code confirmed that the place is real, and a second, separate question had to agree.
   */
  by: 'program' | 'ai';
  /** Only with "unknown": what most readers think, without a proof that we accept. Never counted as true or wrong. */
  lean?: 'supported' | 'wrong';
  /** Only with "unknown": no code can prove this sentence ("50% faster", "safe for production"). */
  yours?: boolean;
  /** What the readers said, in order. For our own measurements. */
  votes?: string;
}

export interface Conflict {
  /** e.g. "database" */
  about: string;
  said: string;
  agreed: string;
  turnId: string;
  claimText: string;
}

export interface Step {
  name: string;
  ms: number;
  info: Record<string, string | number | boolean>;
}

export interface VerifyRun {
  id: string;
  turnId: string;
  at: string;
  results: ClaimResult[];
  steps: Step[];
  conflicts: Conflict[];
  mode: 'offline' | 'ai';
  model: string | null;
  aiRequests: number;
  toolCalls: number;
  /** Half-finished code and calls to addresses that do not exist. No sentence of the answer is about them. */
  found: Found[];
  /** Why the AI part did not finish, or null. */
  stopped: string | null;
  ms: number;
}

/** The short version that stays with the answer in the ledger. */
export interface Verification {
  at: string;
  mode: 'offline' | 'ai';
  supported: number;
  wrong: number;
  unknown: number;
  /** The user's own AI still reads the open points. Only believed for some minutes after `at`: the editor may have been closed. */
  reading?: boolean;
  /** Half-finished code and broken calls in the new code. Not there: checked by an older version. */
  found?: Found[];
  /** The answer goes against something that the user agreed with earlier. */
  conflicts?: string[];
  results: { text: string; verdict: VerdictKind; reason: string; proof: string | null; by: 'program' | 'ai'; lean?: 'supported' | 'wrong'; yours?: boolean }[];
}

