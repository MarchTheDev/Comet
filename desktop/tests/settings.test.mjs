import { DEFAULT_SETTINGS, readSettings, readSidebar, saveSettings, SETTINGS_KEY } from '../src/utils/settings.ts';

let failures = 0;
function check(name, ok) {
  if (ok) console.log(`  ok   ${name}`);
  else { failures += 1; console.log(`  FAIL ${name}`); }
}

console.log('\nsettings');
const memory = new Map();
const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
check('defaults to system, arrowheads off and reopening enabled, without a background toggle', readSettings(storage).theme === 'system' && !readSettings(storage).todoArrowheads && !('showCover' in readSettings(storage)) && readSettings(storage).reopenWorkspace);
const preferences = { ...DEFAULT_SETTINGS, theme: 'light', editorFontSize: 18, interfaceScale: 125, textScale: 120, todoArrowheads: true, autoCoverArt: false, spellcheck: false, reopenWorkspace: false, rememberPlace: false, shortcuts: { ...DEFAULT_SETTINGS.shortcuts, tags: 'Mod+Alt+P' } };
check('saves and restores all preferences, including false values', saveSettings(preferences, storage) && JSON.stringify(readSettings(storage)) === JSON.stringify(preferences));
memory.set(SETTINGS_KEY, JSON.stringify({ theme: 'system', showCover: false, editorFontSize: 32, interfaceScale: -50, textScale: 1000, todoArrowheads: 'yes', autoCoverArt: false, spellcheck: 'no', reopenWorkspace: false }));
const partial = readSettings(storage);
check('documents open where they were left unless that is turned off', partial.rememberPlace);
check('validates each saved field and fills missing or invalid values', partial.theme === 'system' && !('showCover' in partial) && partial.editorFontSize === DEFAULT_SETTINGS.editorFontSize && partial.interfaceScale === 100 && partial.textScale === 100 && !partial.todoArrowheads && !partial.autoCoverArt && partial.spellcheck && !partial.reopenWorkspace);
memory.set(SETTINGS_KEY, JSON.stringify({ textScale: 120 }));
check('legacy 120% becomes the new 100% without changing its apparent size', readSettings(storage).textScale === 100);
memory.set(SETTINGS_KEY, JSON.stringify({ textScale: 100 }));
check('legacy default adopts the larger new default', readSettings(storage).textScale === 100);
memory.set(SETTINGS_KEY, JSON.stringify({ textScale: 80 }));
check('other legacy text sizes migrate approximately without changing the look', readSettings(storage).textScale === 65);
check('tray preferences round-trip as optional, off-by-default settings', saveSettings({ ...DEFAULT_SETTINGS, startInTray: true, closeToTray: true }, storage) && readSettings(storage).startInTray && readSettings(storage).closeToTray);
check('accepts all additional color themes', ['emerald', 'rubellite', 'navy', '0807-light', '0807-dark', 'sakura', 'matcha', 'ember', 'gothic', 'frog', 'nightjar', 'onyx'].every(theme => { memory.set(SETTINGS_KEY, JSON.stringify({ theme })); return readSettings(storage).theme === theme; }));
memory.set(SETTINGS_KEY, '{invalid');
const bar = readSidebar([{ id: 'tools', shown: false }, { id: 'nope' }, { id: 'tools' }, null, { id: 'rss' }]);
check('a saved sidebar keeps its order, drops what it does not know, and gains what is new', bar.map((item) => item.id).join() === 'tools,rss,favorites,calendar,subscriptions,templates,tags' && !bar[0].shown && bar.slice(1).every((item) => item.shown));
check('falls back safely for corrupt preferences', JSON.stringify(readSettings(storage)) === JSON.stringify(DEFAULT_SETTINGS));
const unavailable = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
check('continues with temporary defaults if storage is unavailable', readSettings(unavailable).theme === 'system' && !saveSettings(preferences, unavailable));

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
