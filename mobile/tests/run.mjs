/**
 * Run Comet Mobile's checks: `npm test` in mobile/.
 *
 * The app's modules are TypeScript, so each check file is bundled first and
 * then run, the way the desktop app's checks are (desktop/tests/run.mjs).
 * These are the mobile app's own checks; the desktop app's are in
 * desktop/tests and neither set runs the other.
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// Written inside the project, so that `import 'jsdom'` in the bundle finds the copy installed here.
const dir = path.join('.test-build');
mkdirSync(dir, { recursive: true });
const checks = ['tests/logic.test.mjs', 'tests/feeds.test.mjs', 'tests/boards.test.mjs', 'tests/separation.test.mjs', 'tests/app.test.mjs']; if (process.env.ONLY) checks.splice(0, checks.length, process.env.ONLY);
const version = readFileSync('VERSION', 'utf8').trim();
try {
  for (const file of checks) {
    const out = path.join(dir, path.basename(file).replace('.test.mjs', '.mjs'));
    await build({
      entryPoints: [file],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: out,
      // Left to Node, so the bundle finds the copies installed here.
      external: ['jsdom', 'react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@tauri-apps/api', '@tauri-apps/api/*', 'pdfjs-dist/*'],
      jsx: 'automatic',
      // tsconfig.json tells the type checker where the shared code's packages are; here the plugin below finds them, the way the app's build does.
      tsconfigRaw: { compilerOptions: { jsx: 'react-jsx', useDefineForClassFields: true } },
      loader: { '.css': 'empty' },
      plugins: [{
        // The code shared with the desktop app (../shared/ts) has no node_modules above it: its packages are found from here.
        name: 'shared-packages',
        setup(b) {
          const shared = path.resolve('../shared');
            // path.relative, because the two may be written with different slashes on Windows
            const inShared = (file) => { const from = path.relative(shared, file); return from !== '' && !from.startsWith('..') && !path.isAbsolute(from); };
          b.onResolve({ filter: /^[^./]/ }, (args) => {
            if (!inShared(args.importer) || path.isAbsolute(args.path) || args.pluginData === 'shared') return null;
            return b.resolve(args.path, { resolveDir: path.resolve('src'), kind: args.kind, pluginData: 'shared' });
          });
        },
      }, {
        // PDF.js draws in a worker, which only the real build makes; a PDF is looked at in a browser
        name: 'no-workers',
        setup(b) {
          b.onResolve({ filter: /\?worker/ }, (args) => ({ path: args.path, namespace: 'worker' }));
          b.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: 'export default class {}', loader: 'js' }));
        },
      }, {
        // what vite.config.ts provides when the app is built
        name: 'comet-mobile-version',
        setup(b) {
          b.onResolve({ filter: /^virtual:comet-mobile-version$/ }, (args) => ({ path: args.path, namespace: 'version' }));
          b.onLoad({ filter: /.*/, namespace: 'version' }, () => ({ contents: `export const APP_VERSION = ${JSON.stringify(version)};`, loader: 'js' }));
        },
      }],
      logLevel: 'silent',
    });
    await import(pathToFileURL(path.resolve(out)).href);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
// Each check file adds to this rather than exiting on its own, so one failing file cannot stop the next from being looked at.
const failed = globalThis.__cometFailures ?? 0;
console.log(failed === 0 ? '\nevery check passed' : `\n${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
