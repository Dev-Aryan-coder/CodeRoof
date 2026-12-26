import * as path from 'path';

/** Only ever read Antigravity transcript files — never an arbitrary path from the inbox. */
export function isSafeTranscriptPath(p: unknown): p is string {
  return typeof p === 'string' && path.isAbsolute(p) && path.basename(p) === 'transcript_full.jsonl';
}

/** Written files inside this project, relative with forward slashes. CodeRoof's own folder does not count. */
export function projectFiles(projectRoot: string, files: readonly string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const rel = path.relative(projectRoot, path.resolve(projectRoot, f)).replace(/\\/g, '/');
    if (!rel || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel) || /^\.coderoof(\/|$)/i.test(rel)) continue;
    out.add(rel);
  }
  return [...out].slice(0, 200);
}
