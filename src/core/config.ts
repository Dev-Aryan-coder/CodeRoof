import * as fs from 'fs';
import { coderoofPaths } from './paths';
import { DEFAULT_CONFIG, ProjectConfig } from './types';

export function isConnected(projectRoot: string): boolean {
  return fs.existsSync(coderoofPaths(projectRoot).config);
}

export function readConfig(projectRoot: string): ProjectConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(coderoofPaths(projectRoot).config, 'utf8'));
    return { ...DEFAULT_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function writeConfig(projectRoot: string, config: ProjectConfig): void {
  const p = coderoofPaths(projectRoot);
  fs.mkdirSync(p.dir, { recursive: true });
  fs.writeFileSync(p.config, JSON.stringify(config, null, 2) + '\n');
}
