/**
 * Comet Mobile and the desktop app are two apps that meet only in shared/.
 * These checks read the files of the repository and fail when one of them
 * starts to lean on the other, or when a mobile release could be taken for a
 * desktop one.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

let failures = 0;
const check = (name, ok) => { if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const root = path.resolve('..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const SKIP = new Set(['node_modules', 'dist', 'target', 'gen', '.test-build', 'icons']);
function files(folder, endings) {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(path.join(root, dir))) {
      if (SKIP.has(name)) continue;
      const file = `${dir}/${name}`;
      if (statSync(path.join(root, file)).isDirectory()) walk(file);
      else if (endings.some((ending) => name.endsWith(ending))) found.push(file);
    }
  };
  walk(folder);
  return found;
}
const imports = (text) => [...text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)].map((match) => match[1]);

console.log('\nthe two apps are kept apart');
const mobileCode = files('mobile/src', ['.ts', '.tsx']);
const desktopCode = [...files('desktop/src', ['.ts', '.tsx']), ...files('desktop/tests', ['.mjs', '.ts'])];
const sharedCode = files('shared/ts', ['.ts']);
check('there is mobile code to look at', mobileCode.length > 10 && desktopCode.length > 50 && sharedCode.length >= 5);
const reaches = (file, text, word) => imports(text).some((name) => name.startsWith('.') && path.relative(root, path.resolve(root, path.dirname(file), name)).split(path.sep)[0] === word);
check('no file of Comet Mobile takes anything from desktop/', mobileCode.every((file) => !reaches(file, read(file), 'desktop')));
check('no file of the desktop app takes anything from mobile/', desktopCode.every((file) => !reaches(file, read(file), 'mobile')));
check('the shared code takes nothing from either app', sharedCode.every((file) => { const text = read(file); return !reaches(file, text, 'desktop') && !reaches(file, text, 'mobile'); }));
// A package the shared code asks for has to be one both apps have installed, and never React or Tauri.
const packageOf = (name) => (name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0]);
const installed = (app) => new Set(Object.keys(JSON.parse(read(`${app}/package.json`)).dependencies));
const inBoth = [...installed('mobile')].filter((name) => installed('desktop').has(name));
const sharedPackages = [...new Set(sharedCode.flatMap((file) => imports(read(file)).filter((name) => !name.startsWith('.')).map(packageOf)))];
check('the shared code uses nothing only one app has: no React, no Tauri, no page', sharedPackages.every((name) => inBoth.includes(name) && !/^react|^@tauri-apps|^@tiptap\/react$/.test(name)) && sharedCode.every((file) => !/\bdocument\.[a-z]|\bwindow\.[a-z]/.test(read(file))));
// Read from what each app's lock file fixes, so that the check needs neither app installed.
const locked = (app, name) => JSON.parse(read(`${app}/package-lock.json`)).packages[`node_modules/${name}`]?.version;
check('the editor both apps share is the same version in each', sharedPackages.filter((name) => name.startsWith('@tiptap/')).length > 3 && sharedPackages.filter((name) => name.startsWith('@tiptap/')).every((name) => locked('mobile', name) && locked('mobile', name) === locked('desktop', name)));

const mobileCargo = read('mobile/src-tauri/Cargo.toml'), desktopCargo = read('desktop/src-tauri/Cargo.toml'), syncCargo = read('shared/sync/Cargo.toml');
check('both apps are built from the one sync engine in shared/sync', /comet-sync\s*=\s*\{\s*path\s*=\s*"\.\.\/\.\.\/shared\/sync"/.test(mobileCargo) && /comet-sync\s*=\s*\{\s*path\s*=\s*"\.\.\/\.\.\/shared\/sync"/.test(desktopCargo));
check('the mobile app is not built from the desktop app, nor the other way round', !/path\s*=\s*"[^"]*desktop/.test(mobileCargo) && !/path\s*=\s*"[^"]*mobile/.test(desktopCargo));
check('the sync engine is built from neither app and without Tauri', !/path\s*=/.test(syncCargo) && !/^tauri/m.test(syncCargo));
const mobileRust = files('mobile/src-tauri/src', ['.rs']);
// player.rs serves YouTube's player to the app itself: it may listen, but to this device only.
check('the mobile app has no sync code of its own: it asks the shared engine', mobileRust.length >= 3 && !mobileRust.some((file) => !file.endsWith('player.rs') && /TcpListener|UdpSocket|TcpStream/.test(read(file))) && read('mobile/src-tauri/src/sync.rs').includes('comet_sync::Engine'));
check('and what listens on the phone listens to the phone only', [...read('mobile/src-tauri/src/player.rs').matchAll(/TcpListener::bind\(([^;]*);/g)].map((match) => match[1].includes('LOCALHOST')).join() === 'true');

console.log('\ntwo apps, two identities, two versions');
const mobileConf = JSON.parse(read('mobile/src-tauri/tauri.conf.json')), desktopConf = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
check('each app has its own identifier', mobileConf.identifier === 'com.comet.mobile' && desktopConf.identifier !== mobileConf.identifier);
const version = read('mobile/VERSION').trim();
check('mobile/VERSION holds a version of three numbers', /^\d+\.\d+\.\d+$/.test(version));
check('the mobile app\'s other files say the same version', JSON.parse(read('mobile/package.json')).version === version && mobileConf.version === version && new RegExp(`^version = "${version.replace(/\./g, '\\.')}"$`, 'm').test(mobileCargo));
check('the mobile app\'s version is its own, not read from the desktop\'s', read('mobile/vite.config.ts').includes('path.resolve(here, "VERSION")') && !/\.\.\/desktop/.test(read('mobile/vite.config.ts')) && existsSync(path.join(root, 'desktop/VERSION')));
check('the two apps use different ports while being worked on', mobileConf.build.devUrl !== desktopConf.build.devUrl);

console.log('\nreleases do not get in each other\'s way');
const mobileFlow = read('.github/workflows/mobile.yml'), desktopFlow = read('.github/workflows/release.yml'), checksFlow = read('.github/workflows/checks.yml');
const triggerPaths = (text) => { const start = text.indexOf('\non:'), end = text.indexOf('\njobs:'); return [...text.slice(start, end).matchAll(/^\s*-\s*["']?([^"'\n#]+?)["']?\s*$/gm)].map((match) => match[1].trim()); };
check('a change under mobile/ does not start a desktop release', triggerPaths(desktopFlow).length > 3 && !triggerPaths(desktopFlow).some((item) => item.startsWith('mobile')));
check('a change under desktop/ does not start a mobile release', triggerPaths(mobileFlow).length > 0 && !triggerPaths(mobileFlow).some((item) => item.startsWith('desktop')));
check('a mobile release is tagged mobile-v…, which the desktop app\'s update check does not read', (() => { const tags = [...mobileFlow.matchAll(/\btag="([^"]*)"/g)].map((match) => match[1]); return tags.length > 0 && tags.every((tag) => tag === 'mobile-v${VERSION}') && /tag_name=\$tag\b/.test(mobileFlow) && !/tag_name[:=]\s*"?v/.test(mobileFlow); })());
check('and never takes the place of the latest release, where the desktop app\'s download link leads', /make_latest=false/.test(mobileFlow) && !/make_latest[:=]\s*"?true/.test(mobileFlow) && /-F draft=true/.test(mobileFlow));
check('the desktop app has a check that it never takes a mobile release for an update of itself', read('desktop/tests/latestFeatures.test.mjs').includes("mobile-v"));
check('the mobile release makes an .ipa and an .apk', /tauri ios build[^\n]*--no-sign/.test(read('.github/actions/mobile-ios/action.yml')) && /uses: \.\/\.github\/actions\/mobile-ios/.test(mobileFlow) && /tauri android build[^\n]*--apk/.test(mobileFlow));
check('the checks build and test the mobile app on its own', /working-directory:\s*mobile\/src-tauri/.test(checksFlow) && /working-directory:\s*mobile\b/.test(checksFlow));

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
