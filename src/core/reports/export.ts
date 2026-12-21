// Writes report files. Same file name every time, so the report is UPDATED as new answers are agreed
// (the user's original idea). If the old file is open/locked in a viewer, a dated copy is written instead.

import * as fs from 'fs';
import * as path from 'path';
import { Turn } from '../types';
import { renderDocx } from './docx';
import { buildReportModel, renderMarkdownReport } from './model';
import { renderPdf } from './pdf';

export type ReportFormat = 'pdf' | 'docx' | 'md';

export interface ExportResult { file: string; agreed: number; lockedFallback: boolean }

export async function renderReport(turns: readonly Turn[], projectName: string, format: ReportFormat): Promise<Buffer> {
  const model = buildReportModel(turns, projectName);
  if (format === 'pdf') return renderPdf(model);
  if (format === 'docx') return renderDocx(model);
  return Buffer.from(renderMarkdownReport(model), 'utf8');
}

export async function exportReport(
  turns: readonly Turn[], projectRoot: string, format: ReportFormat, outDir = 'coderoof-reports',
): Promise<ExportResult> {
  const projectName = path.basename(projectRoot);
  const data = await renderReport(turns, projectName, format);
  const dir = path.isAbsolute(outDir) ? outDir : path.join(projectRoot, outDir);
  fs.mkdirSync(dir, { recursive: true });

  const file = path.join(dir, `CodeRoof-Report.${format}`);
  try {
    fs.writeFileSync(file, data);
    return { file, agreed: turns.filter(t => t.status === 'AGREED').length, lockedFallback: false };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES') throw err;
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const alt = path.join(dir, `CodeRoof-Report-${stamp}.${format}`);
    fs.writeFileSync(alt, data);
    return { file: alt, agreed: turns.filter(t => t.status === 'AGREED').length, lockedFallback: true };
  }
}
