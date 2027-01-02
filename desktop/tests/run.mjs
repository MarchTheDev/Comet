/**
 * Run the checks in this folder.
 *
 * The app's own modules are TypeScript, and Node will not read those straight
 * out of the tree, so the test file is bundled first and then run. esbuild comes
 * with Vite, which is already a dependency, so this adds nothing to install.
 */
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
// Written inside the project, so that `import 'jsdom'` in the bundle finds the
// copy that is installed here rather than looking next to a temporary folder.
const dir = path.join('.test-build');
mkdirSync(dir, { recursive: true });
const checks = [
  'tests/markdown.test.mjs',
  'tests/vault.test.mjs',
  'tests/assistants.test.mjs',
  'tests/duplicates.test.mjs',
  'tests/followFiles.test.mjs',
  'tests/pathNavigation.test.mjs',
  'tests/settings.test.mjs',
  'tests/settingsInteractions.test.mjs',
  'tests/appSelect.test.mjs',
  'tests/calendar.test.mjs',
  'tests/tools.test.mjs',
  'tests/linuxPackaging.test.mjs',
  'tests/siteIcons.test.mjs',
  'tests/session.test.mjs',
  'tests/editor.test.mjs',
  'tests/organization.test.mjs',
  'tests/richText.test.mjs',
  'tests/saveQueue.test.mjs',
  'tests/newFeatures.test.mjs',
  'tests/boardInteractions.test.mjs',
  'tests/exploreInteractions.test.mjs',
  'tests/coverCache.test.mjs',
  'tests/audioNativeCacheInteractions.test.mjs',
  'tests/deleteAndAutosize.test.mjs',
  'tests/latestFeatures.test.mjs',
  'tests/whiteboardInteractions.test.mjs',
  'tests/boardCards.test.mjs',
  'tests/uploadInteractions.test.mjs',
  'tests/droppedUpload.test.mjs',
  'tests/playerInteractions.test.mjs',
  'tests/v101Features.test.mjs',
  'tests/v11Features.test.mjs',
  'tests/v11Round2.test.mjs',
  'tests/v11Round3.test.mjs',
  'tests/v11Round4.test.mjs',
  'tests/v11Round5.test.mjs',
  'tests/v11Round6.test.mjs',
  'tests/v11Round7.test.mjs',
  'tests/rss.test.mjs',
  'tests/v12Features.test.mjs',
  'tests/v12Editor.test.mjs',
  'tests/v13Features.test.mjs',
  'tests/tables.test.mjs',
  'tests/noteLines.test.mjs',
  'tests/noteIndent.test.mjs',
  'tests/trash.test.mjs',
  'tests/findAndCreate.test.mjs',
  'tests/openNotes.test.mjs',
  'tests/spelling.test.mjs',
  'tests/noteMedia.test.mjs',
  'tests/callouts.test.mjs',
  'tests/footnotes.test.mjs',
  'tests/codeBlocks.test.mjs',
  'tests/flowchart.test.mjs',
  'tests/copyBlocks.test.mjs',
];
// `ONLY=tests/x.test.mjs npm test` runs one file.
const only = process.env.ONLY;
try {
  for (const file of only ? checks.filter((file) => file === only) : checks) {
    const out = path.join(dir, path.basename(file).replace('.test.mjs', '.mjs'));
    await build({
      entryPoints: [file],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: out,
      // Left to Node, so the bundle finds the copies installed here.
      external: ['jsdom', 'react', 'react-dom', 'react-dom/server', 'lucide-react', 'music-metadata', 'fake-indexeddb'],
      jsx: 'automatic',
      // tsconfig.json tells the type checker where the shared code's packages are; here the plugin below finds them, the way the app's build does.
      tsconfigRaw: { compilerOptions: { jsx: 'react-jsx', useDefineForClassFields: true } },
      loader: { '.txt': 'text' },
      plugins: [
        {
          // The code shared with Comet Mobile (../shared/ts) has no node_modules above it: its packages are found from here.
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
        },
        {
          name: 'vite-worker-stub',
          setup(b) {
            b.onResolve({ filter: /\?worker/ }, (args) => ({ path: args.path, namespace: 'vite-worker' }));
            b.onLoad({ filter: /.*/, namespace: 'vite-worker' }, () => ({
              contents: 'export default class MockWorker {}',
              loader: 'js',
            }));
          },
        },
      ],
      logLevel: 'silent',
    });
    await import(pathToFileURL(path.resolve(out)).href);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
// Each check file adds to this rather than exiting on its own, so one failing
// file cannot stop the next one from being looked at.
const failed = globalThis.__cometFailures ?? 0;
console.log(failed === 0 ? '\nevery check passed' : `\n${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
