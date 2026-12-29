// Writes report files. Same file name every time, so the report is UPDATED as new answers are agreed
// (the user's original idea). If the old file is open/locked in a viewer, a dated copy is written instead.

import * as fs from 'fs';
import * as path from 'path';
import { readable } from '../explain';
import { Turn } from '../types';
import { buildReportModel, FileModified, renderMarkdownReport, ReportModel, ReportVariant } from './model';

export type ReportFormat = 'pdf' | 'docx' | 'md';

/** `agreed` = agreed answers in the file; `included` = all answers printed in full (Code Report: agreed + open + to decide). */
export interface ExportResult { file: string; agreed: number; included: number; lockedFallback: boolean }

/** Last-modified time of a project file (ms), or null if it is gone. Paths outside the project count as gone. */
export function fileModifiedIn(projectRoot: string): FileModified {
  const root = path.resolve(projectRoot);
  return rel => {
    const abs = path.resolve(root, rel);
    if (abs !== root && !abs.startsWith(root + path.sep)) return null;
    try { return fs.statSync(abs).mtimeMs; } catch { return null; }
  };
}

export async function renderReport(
  turns: readonly Turn[], projectName: string, format: ReportFormat, variant: ReportVariant = 'main',
  projectRoot?: string,
): Promise<Buffer> {
  const model = buildReportModel(turns, projectName, new Date(), variant, projectRoot ? { fileModified: fileModifiedIn(projectRoot), readable: t => readable(projectRoot, t) } : {});
  return renderModel(model, format);
}

export async function renderModel(model: ReportModel, format: ReportFormat): Promise<Buffer> {
  // Big libraries. They are loaded when somebody really exports a report, not when the editor starts.
  if (format === 'pdf') return (await import('./pdf')).renderPdf(model);
  if (format === 'docx') return (await import('./docx')).renderDocx(model);
  return Buffer.from(renderMarkdownReport(model), 'utf8');
}

export async function exportReport(
  turns: readonly Turn[], projectRoot: string, format: ReportFormat, outDir = 'coderoof-reports',
  variant: ReportVariant = 'main',
): Promise<ExportResult> {
  const projectName = path.basename(projectRoot);
  const model = buildReportModel(turns, projectName, new Date(), variant, { fileModified: fileModifiedIn(projectRoot), readable: t => readable(projectRoot, t) });
  const data = await renderModel(model, format);
  const base = variant === 'code' ? 'CodeRoof-Code-Report' : 'CodeRoof-Report';
  const inReport = model.agreedCount;
  const included = model.itemCount;
  const dir = path.isAbsolute(outDir) ? outDir : path.join(projectRoot, outDir);
  fs.mkdirSync(dir, { recursive: true });

  const file = path.join(dir, `${base}.${format}`);
  try {
    fs.writeFileSync(file, data);
    return { file, agreed: inReport, included, lockedFallback: false };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES') throw err;
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const alt = path.join(dir, `${base}-${stamp}.${format}`);
    fs.writeFileSync(alt, data);
    return { file: alt, agreed: inReport, included, lockedFallback: true };
  }
}
