import { Source } from '../types';

/** What a classifier says about the user's reaction to the previous AI answer. */
export interface Verdict {
  status: 'AGREED' | 'DISAGREED' | 'OPEN';
  confidence: number; // 0–1
  reason: string;
  topic: string | null;
  source: Extract<Source, 'rules' | 'local' | 'cloud'>;
}

/** 'cloud' = CodeRoof AI (needs "CodeRoof: Sign In"). */
export type ClassifierMode = 'auto' | 'rules' | 'local' | 'cloud' | 'off';

/** Settings saved by older builds said 'groq'; that option is now CodeRoof AI. */
export function normalizeMode(m: string | undefined): ClassifierMode {
  if (m === 'groq') return 'cloud';
  return m === 'auto' || m === 'rules' || m === 'local' || m === 'cloud' || m === 'off' ? m : 'auto';
}
