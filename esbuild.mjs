// Builds two bundles:
//   dist/extension.js — the VS Code / Antigravity extension (vscode is provided by the editor)
//   dist/hook.js      — the tiny Stop-hook script copied into each project's .coderoof/bin/
import * as esbuild from 'esbuild';
import * as fs from 'fs';

// pdfkit reads its standard-font metrics (*.afm) from `<bundle dir>/data` at runtime.
fs.mkdirSync('dist/data', { recursive: true });
for (const f of fs.readdirSync('node_modules/pdfkit/js/data')) {
  fs.copyFileSync(`node_modules/pdfkit/js/data/${f}`, `dist/data/${f}`);
}

const watch = process.argv.includes('--watch');
const production = process.argv.includes('--production');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: !production,
  minify: production,
  logLevel: process.argv.includes('--quiet') ? 'error' : 'info',
};

const configs = [
  { ...common, entryPoints: ['src/extension/extension.ts'], outfile: 'dist/extension.js', external: ['vscode'] },
  { ...common, entryPoints: ['src/hook/hook.ts'], outfile: 'dist/hook.js', sourcemap: false },
  // Command-line tool used by chat slash commands (Phase 8): `node cli.js pdf|docx|md|summary [projectRoot]`
  { ...common, entryPoints: ['src/cli/coderoof.ts'], outfile: 'dist/cli.js', sourcemap: false },
  // Future AGI tracing, loaded by the CLI only when both FI_* keys are set.
  { ...common, entryPoints: ['src/trace/fi.ts'], outfile: 'dist/trace.js', sourcemap: false, minify: true },
];

if (watch) {
  for (const c of configs) (await esbuild.context(c)).watch();
} else {
  await Promise.all(configs.map(c => esbuild.build(c)));
}
