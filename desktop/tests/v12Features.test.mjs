/**
 * Paths to folders and files, the calculator's keyboard, and what a sync puts aside.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { calculatorInput, evaluateCalculation } from '../src/utils/toolsMath.ts';
import { fileUrlToPath, findSystemPaths, findWorkspacePathCandidates, pathToFileUrl, systemPath, systemPathHref } from '../src/utils/systemPaths.ts';
import { formatInlineLink, insertInlineLink, normalizeLinkInput, parseInlineLinks, safeLinkTarget } from '../src/utils/inlineLinks.ts';
import { parseReplaced, roomLimit, roomTaken } from '../../shared/ts/lanSync.ts';
import { snapBox, snapResize } from '../../shared/ts/todoGeometry.ts';

let failures = 0, checks = 0;
function check(name, ok) { checks++; if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (file) => readFileSync(file, 'utf8');

// ---------------------------------------------------------------------------
console.log('\npaths to folders and files of this computer');
{
  const kept = 'C:\\Users\\marco\\AppData\\Roaming\\com.comet\\sync-replaced';
  check('a Windows path is a path, with either slash, with or without quotes around it', systemPath(kept) === kept && systemPath('D:/Music/a.mp3') === 'D:/Music/a.mp3' && systemPath('"C:\\Program Files\\Comet"') === 'C:\\Program Files\\Comet' && systemPath('  C:\\  ') === 'C:\\');
  check('a path may start from a known place by name, and from no other', systemPath('%APPDATA%\\com.comet') === '%APPDATA%\\com.comet' && systemPath('%appdata%') === '%appdata%' && systemPath('%PATH%\\x') === null && systemPath('%SECRET%') === null);
  check('paths of a Mac and of Linux are paths; a lone "/word" is not', systemPath('/home/marco/Notes') === '/home/marco/Notes' && systemPath('~/Documents/a b') === '~/Documents/a b' && systemPath('/Users/marco') === '/Users/marco' && systemPath('/and/or') === null && systemPath('~') === null);
  check('a place on another computer, a way round by "..", and anything that is no path are refused', [ '\\\\server\\share', '//server/share', 'C:\\Users\\..\\Windows', '/home/../etc', 'relative\\path', 'example.com', 'https://example.com', 'C:', 'javascript:alert(1)', '', 'C:\\a\u0000b' ].every((value) => systemPath(value) === null));
  check('as the address of a link a path is a file: address, and comes back as it was typed', pathToFileUrl('C:\\Program Files\\Comet') === 'file:///C:/Program%20Files/Comet' && pathToFileUrl('/home/marco/My Notes') === 'file:///home/marco/My%20Notes'
    && ['C:\\Program Files\\Comet', '%APPDATA%\\com.comet', '/home/marco/My Notes', '~/Documents', 'D:\\', 'C:\\a#b\\100% done'].every((path) => fileUrlToPath(pathToFileUrl(path)) === path));
  check('a file: address that leads to another computer is not a path', fileUrlToPath('file://server/share/x') === null && fileUrlToPath('file:///C:/a/../b') === null && systemPathHref('file:///C:/Users/marco') === 'file:///C:/Users/marco' && fileUrlToPath('https://example.com/C:/x') === null);

  const text = `See ${kept}, and (D:/Music/a.mp3). Also "C:\\Program Files\\Comet" or %APPDATA%\\com.comet\\sync.json; https://example.com/a/b and/or ~/notes/x.md. /home/marco/x! http://c:/x 1:/2`;
  const found = findSystemPaths(text);
  check('paths are found in running text, without the punctuation after them and never inside a web address', same(found.map((item) => item.path), [kept, 'D:/Music/a.mp3', 'C:\\Program Files\\Comet', '%APPDATA%\\com.comet\\sync.json', '~/notes/x.md', '/home/marco/x']) && found.every((item) => text.slice(item.start, item.end) === item.path));
  check('text without a path costs nothing and finds nothing', same(findSystemPaths('no path here: a/b, c:d, and/or'), []) && same(findSystemPaths(''), []));

  const parts = parseInlineLinks(`open ${kept} or https://example.com now`);
  check('in a to-do a path is a link beside the web links', same(parts.map((part) => [part.kind, part.text]), [['text', 'open '], ['link', kept], ['text', ' or '], ['link', 'https://example.com'], ['text', ' now']]) && parts[1].href === pathToFileUrl(kept) && parts.map((part) => text && part.end - part.start).reduce((a, b) => a + b, 0) === `open ${kept} or https://example.com now`.length);
  const named = parseInlineLinks('[the folder](file:///C:/Program%20Files/Comet) and [bad](file://server/x)');
  check('a hyperlink may lead to a path; one that leads to another computer stays plain text', named[0].kind === 'link' && named[0].text === 'the folder' && named[0].href === 'file:///C:/Program%20Files/Comet' && named.filter((part) => part.kind === 'link').length === 1);
  check('the link dialog takes a path as well as a web address', normalizeLinkInput(kept) === pathToFileUrl(kept) && normalizeLinkInput('"C:\\Program Files\\Comet"') === 'file:///C:/Program%20Files/Comet' && normalizeLinkInput('example.com') === 'https://example.com/' && normalizeLinkInput('\\\\server\\share') === null && normalizeLinkInput('not a link') === null);
  check('a path without words of its own is written as it was typed; with words or a space, as a hyperlink', formatInlineLink('', pathToFileUrl(kept)) === kept && formatInlineLink('Kept files', pathToFileUrl(kept)) === `[Kept files](${pathToFileUrl(kept)})` && formatInlineLink('', 'file:///C:/Program%20Files/Comet') === '[C:\\Program Files\\Comet](file:///C:/Program%20Files/Comet)');
  const inserted = insertInlineLink('see here', 4, 8, 'here', pathToFileUrl('/home/marco/x'));
  check('a link put into a to-do reads back as the same link', inserted.text === 'see [here](file:///home/marco/x)' && parseInlineLinks(inserted.text)[1].href === 'file:///home/marco/x');
  check('only the web and paths of this computer are ever link targets', safeLinkTarget('https://example.com') === 'https://example.com/' && safeLinkTarget('file:///C:/x') === 'file:///C:/x' && safeLinkTarget('file://server/x') === null && safeLinkTarget('javascript:alert(1)') === null);

  const lib = read('src-tauri/src/lib.rs'), embeds = read('src/utils/linkEmbeds.tsx'), app = read('src/App.tsx'), board = read('src/Whiteboard.tsx');
  check('the desktop app shows a path, and never runs what is there', lib.includes('async fn show_system_path(') && /show_system_path,\s/.test(lib) && lib.includes('reveal_item_in_dir(shown)') && lib.includes("Folders on other computers aren't opened from a note.") && embeds.includes('invoke("show_system_path"'));
  check('the names a path may start from are the same in the window and in the app', (() => { const names = (source) => [...(/PATH_VARIABLES[^=]*=\s*\[([^\]]+)\]/.exec(source)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1]); return names(lib).length === 13 && same(names(lib), names(read('src/utils/systemPaths.ts'))); })());
check('typed workspace places are found as candidates; lone words, addresses and whole paths are not', (() => { const places = (text) => findWorkspacePathCandidates(text).map((c) => c.place); return places('see folder/note.md and ../trips/rome.md.').join('|') === 'folder/note.md|../trips/rome.md' && places('a lone note.md here').length === 0 && places('visit https://example.com/x.md now').length === 0 && places('the folder is C:\\Users\\marco\\f.md').length === 0; })());
  check('notes and whiteboard text both mark the paths typed into them', read('src/utils/noteEditor.ts').includes('SystemPaths.configure({ getWorkspace: host.paths })') && app.includes('paths: () => pathWorkspaceRef.current') && board.includes('SystemPaths.configure({') && app.includes('addEventListener("comet:notice"'));
}

// ---------------------------------------------------------------------------
console.log('\npaths in a note');
{
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'https://comet-paths.test/' });
  const before = { window: globalThis.window, document: globalThis.document };
  globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.Node = dom.window.Node; globalThis.HTMLElement = dom.window.HTMLElement;
  for (const name of ['Element', 'MutationObserver', 'DOMParser', 'getComputedStyle', 'CustomEvent', 'Event', 'MouseEvent', 'KeyboardEvent']) if (!(name in globalThis)) globalThis[name] = dom.window[name];
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  const nodeCustomEvent = globalThis.CustomEvent; globalThis.CustomEvent = dom.window.CustomEvent;
  const { Editor } = await import('@tiptap/core');
  const { default: StarterKit } = await import('@tiptap/starter-kit');
  const { Markdown } = await import('@tiptap/markdown');
  const { cometLinkExtension, noteBlockExtensions } = await import('../src/utils/noteExtensions.ts');
  const { richTextExtensions } = await import('../src/utils/richText.ts');
  const { SystemPaths } = await import('../src/utils/linkEmbeds.tsx');
  const host = document.createElement('div'); document.body.appendChild(host);
  const editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ paragraph: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, ...richTextExtensions, SystemPaths, Markdown],
    content: 'The kept files are in C:\\Users\\marco\\AppData\\Roaming\\com.comet\\sync-replaced for now.\n\n[the folder](file:///C:/Program%20Files/Comet) and [a site](https://example.com) and [elsewhere](file://server/share) and [Path](C:\\User\\Downloads)\n\nNothing here.',
    contentType: 'markdown',
  });
  const marked = [...host.querySelectorAll('[data-system-path]')];
  check('a path typed into a note is marked as one, and only the path', marked.length === 1 && marked[0].textContent === 'C:\\Users\\marco\\AppData\\Roaming\\com.comet\\sync-replaced' && marked[0].getAttribute('data-system-path') === marked[0].textContent && marked[0].classList.contains('system-path'));
  const links = [...host.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')]);
  check('a hyperlink keeps a path as its address; an address on another computer does not become a link', links.some(([text, href]) => text === 'the folder' && href === 'file:///C:/Program%20Files/Comet') && links.some(([, href]) => href === 'https://example.com') && links.some(([text, href]) => text === 'Path' && href === 'C:\\User\\Downloads') && !links.some(([, href]) => /^file:\/\/server/.test(href ?? '')));
  const saved = editor.getMarkdown();
  check('marking a path changes nothing that is saved', saved.includes('sync-replaced for now.') && saved.includes('[the folder](file:///C:/Program%20Files/Comet)') && saved.includes('[Path](C:\\User\\Downloads)') && !saved.includes('system-path'));
  const asked = [];
  const onNotice = (event) => asked.push(event.detail);
  window.addEventListener('comet:notice', onNotice);
  const { openExternalWebUrl, showSystemPath } = await import('../src/utils/linkEmbeds.tsx');
  showSystemPath('C:\\Users\\marco');
  openExternalWebUrl('file:///C:/Users/marco');
  showSystemPath('\\\\server\\share');
  check('outside the desktop app a path says where it can be opened, and a refused one does nothing', asked.length === 2 && asked.every((message) => message.includes('desktop app')));
  window.removeEventListener('comet:notice', onNotice);
  editor.commands.setContent('Now D:/Music/a.mp3 instead', { contentType: 'markdown' });
  check('the marks follow the text as it changes', [...host.querySelectorAll('[data-system-path]')].map((item) => item.textContent).join() === 'D:/Music/a.mp3');
  editor.destroy(); dom.window.close();
  globalThis.window = before.window; globalThis.document = before.document; globalThis.CustomEvent = nodeCustomEvent;
}

// ---------------------------------------------------------------------------
console.log('\nthe calculator and the keyboard');
{
  check('letters and other signs are left out of a sum; the keyboard\'s signs become the calculator\'s', calculatorInput('12abc+3') === '12+3' && calculatorInput('hello') === '' && calculatorInput('2*3/4-1') === '2×3÷4−1' && calculatorInput('2x3') === '2×3' && calculatorInput('(1,5 + 2.5)^2 %') === '(1,5 + 2.5)^2 %' && calculatorInput('€5 $ # @ ! = ;') === '5      ');
  check('a very large result keeps its "e", a word does not bring one in', calculatorInput('1e+21') === '1e+21' && calculatorInput('1e21') === '1e21' && calculatorInput('2e-3') === '2e-3' && evaluateCalculation(calculatorInput('2e-3 * 2')) === 0.004 && calculatorInput('three') === '' && calculatorInput('5e') === '5' && calculatorInput('5 else 6') === '5  6');
  check('what the calculator shows can always be worked out again', evaluateCalculation(calculatorInput('2*3+4/2-1')) === 7);

  const dom = new JSDOM('<!doctype html><html><body><div class="workspace-scroll"><div id="root"></div></div></body></html>', { pretendToBeVisual: true, url: 'https://comet-calc.test/' });
  const before = { window: globalThis.window, document: globalThis.document, raf: globalThis.requestAnimationFrame };
  dom.window.HTMLElement.prototype.attachEvent = function(name, listener) { this.addEventListener(name.replace(/^on/, ''), listener); };
  dom.window.HTMLElement.prototype.detachEvent = function(name, listener) { this.removeEventListener(name.replace(/^on/, ''), listener); };
  globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.Node = dom.window.Node; globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.requestAnimationFrame = (callback) => { callback(); return 1; };
  const { ToolsView } = await import('../src/ToolsView.tsx');
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(ToolsView)));
  await act(async () => document.querySelector('.tools-tile-calculator').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })));
  const field = () => document.querySelector('[aria-label="Calculation expression"]');
  const key = async (name, target = document.body) => { const event = new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }); await act(async () => target.dispatchEvent(event)); return event.defaultPrevented; };
  // the pointer was last on the page, not in the field
  await act(async () => field().blur());
  for (const name of ['1', '2', '*', '3']) await key(name);
  check('typing works without clicking the number first', field().value === '12×3' && document.activeElement === field());
  await act(async () => field().blur());
  const letter = await key('a'), shift = await key('Shift'), arrow = await key('ArrowLeft');
  check('a letter typed at the calculator goes nowhere, and keys that are no characters are left alone', field().value === '12×3' && !letter && !shift && !arrow);
  await act(async () => field().blur());
  await key('Backspace');
  check('Backspace takes the last character away', field().value === '12×');
  await act(async () => field().blur());
  await key('4'); await act(async () => field().blur()); await key('Enter');
  check('Enter works the sum out', field().value === '48' && document.querySelector('.calculator-history-list').textContent.includes('12×4'));
  // typed or pasted into the field itself
  const set = async (value) => { await act(async () => { const element = field(); element.focus(); Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(element, value); const property = new dom.window.Event('propertychange', { bubbles: true }); Object.defineProperty(property, 'propertyName', { value: 'value' }); element.dispatchEvent(property); element.dispatchEvent(new dom.window.Event('input', { bubbles: true })); element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); }); };
  await set('7 apples + 5 pears');
  check('words typed or pasted into the number are dropped', field().value === '7  + 5 ');
  await set('hello');
  check('a word alone leaves the field empty', field().value === '');
  // a key pressed while another field is being typed in is not the calculator's
  const other = document.createElement('input'); document.body.appendChild(other); other.focus();
  await key('9', other);
  check('typing in another field is left to that field', field().value === '');
  other.remove();
  await act(async () => root.unmount());
  check('the calculator stops listening when it is closed', await key('5') === false);
  dom.window.close();
  globalThis.window = before.window; globalThis.document = before.document; globalThis.requestAnimationFrame = before.raf; delete globalThis.IS_REACT_ACT_ENVIRONMENT;
}

// ---------------------------------------------------------------------------
console.log('\nwhat a sync puts aside');
{
  check('how much is put aside is read from the app, and nonsense is not', same(parseReplaced({ bytes: 1536, files: 2, days: 30, megabytes: 500, folder: '/kept' }), { bytes: 1536, files: 2, days: 30, megabytes: 500, folder: '/kept' }) && parseReplaced(undefined) === null && parseReplaced({ bytes: 1 }) === null && parseReplaced({ bytes: -5, files: 'x', days: 7, megabytes: 50 }).bytes === 0);
  check('room is said in words a person reads', roomTaken(0) === '0 KB' && roomTaken(300) === '1 KB' && roomTaken(340 * 1024) === '340 KB' && roomTaken(12.4 * 1024 * 1024) === '12.4 MB' && roomTaken(250 * 1024 * 1024) === '250 MB' && roomTaken(1.5 * 1024 * 1024 * 1024) === '1.5 GB' && roomLimit(500) === '500 MB' && roomLimit(2000) === '2 GB');

  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'https://comet-sync.test/' });
  globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.Node = dom.window.Node; globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.requestAnimationFrame = (callback) => { callback(); return 1; };
  const { SyncSettings } = await import('../src/SyncSettings.tsx');
  const state = { enabled: true, running: true, discovery: true, id: 'a'.repeat(32), name: 'Desk', address: '192.168.1.14', port: 47820, peers: [], found: [], shares: [{ id: '1'.repeat(32), name: 'Notes', path: '/home/me/Notes', state: 'idle', message: '', notes: [], synced: 0 }], pairing: null, replaced: '/kept' };
  const kept = { bytes: 3 * 1024 * 1024, files: 12, days: 30, megabytes: 500, folder: '/kept' };
  const calls = [];
  const bridge = {
    async call(command, args = {}) {
      calls.push([command, args]);
      if (command === 'lan_sync_status') return state;
      if (command === 'lan_sync_replaced') return kept;
      if (command === 'lan_sync_set_replaced') { kept.days = args.days; kept.megabytes = args.megabytes; return kept; }
      if (command === 'lan_sync_clear_replaced') { kept.bytes = 0; kept.files = 0; return kept; }
      return undefined;
    },
    watch: () => () => {},
    chooseFolder: async () => null,
  };
  const root = createRoot(document.getElementById('root'));
  const settle = async () => { for (let turn = 0; turn < 6; turn++) await act(async () => { await new Promise((done) => setTimeout(done, 0)); }); };
  await act(async () => root.render(React.createElement(SyncSettings, { desktop: true, workspace: '/home/me/Notes', workspaceName: 'Notes', onOpenWorkspace: () => {}, bridge })));
  await settle();
  const row = () => document.querySelector('.sync-replaced');
  const click = async (element) => { if (!element) throw new Error('missing element'); await act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }))); await settle(); };
  const button = (text) => [...row().querySelectorAll('button')].find((item) => item.textContent.trim() === text);
  check('the row says how much is put aside and what the limits are', row().textContent.includes('12 files, 3 MB') && row().textContent.includes('30 days') && row().textContent.includes('500 MB'));
  await click(row().querySelector('[role="combobox"][aria-label="Keep at most"]'));
  await click([...document.querySelectorAll('[role="option"]')].find((item) => item.textContent.trim() === 'Up to 50 MB'));
  check('a smaller limit can be chosen, and is sent to the app', same(calls.filter((call) => call[0] === 'lan_sync_set_replaced').at(-1)?.[1], { days: 30, megabytes: 50 }) && row().textContent.includes('no more than 50 MB'));
  await click(row().querySelector('[role="combobox"][aria-label="Keep replaced files for"]'));
  await click([...document.querySelectorAll('[role="option"]')].find((item) => item.textContent.trim() === '7 days'));
  check('and a shorter time', same(calls.filter((call) => call[0] === 'lan_sync_set_replaced').at(-1)?.[1], { days: 7, megabytes: 50 }) && row().textContent.includes('stays for 7 days'));
  await click(button('Clear now'));
  check('clearing asks first', calls.every((call) => call[0] !== 'lan_sync_clear_replaced') && !!button('Remove them for good') && !!button('Keep them'));
  await click(button('Keep them'));
  check('and can be called off', !!button('Clear now') && calls.every((call) => call[0] !== 'lan_sync_clear_replaced'));
  await click(button('Clear now')); await click(button('Remove them for good'));
  check('cleared, nothing is put aside and there is nothing left to clear', calls.filter((call) => call[0] === 'lan_sync_clear_replaced').length === 1 && row().textContent.includes('Nothing is put aside right now.') && !button('Clear now'));
  await act(async () => root.unmount()); dom.window.close(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;

  const tree = read('../shared/sync/src/tree.rs'), engine = read('../shared/sync/src/lib.rs'), session = read('../shared/sync/src/session.rs'), serve = read('../shared/sync/src/serve.rs');
  check('the engine keeps what is put aside within a size as well as a time', tree.includes('pub fn prune(kept_root: &Path, days: u64, most: u64)') && engine.includes('const KEEP_MB: u64 = 500;') && engine.includes('pub fn clear_replaced('));
  check('a workspace fetched anew is compared, never taken for one with removals', session.includes('"fresh": fresh') && session.includes('if reply["fresh"] == true { base.clear(); }') && serve.includes('if head["fresh"] == true { let _ = std::fs::remove_file(&memory); }'));
}


// The main search walks its results with the arrow keys.
{
  const dialog = read('src/SearchDialog.tsx');
  check('search results are walked with ArrowUp and ArrowDown', dialog.includes('event.key === "ArrowDown"') && dialog.includes('event.key === "ArrowUp"'));
  check('Enter in search opens the walked-to result', dialog.includes('visible[active]) {') && dialog.includes('visible[active].run()') && dialog.includes('run: () => onOpen(entry)'));
  check('the walked-to result is the highlighted one', dialog.includes('index === active ? " is-active" : ""') && dialog.includes('aria-activedescendant'));
}


// Canvas naming, the centred bubble, canvas path clicks and the block
// handle's second chance at being born.
{
  const app = read('src/App.tsx'), board = read('src/Whiteboard.tsx');
  const handle = read('../shared/ts/blockHandle.ts'), menus = read('../shared/ts/triggerMenus.ts');
  const embeds = read('src/utils/linkEmbeds.tsx'), todoText = read('src/WhiteboardTodoText.tsx');
  check('a canvas is called a canvas everywhere it is seen', !board.includes('YOUR WHITEBOARD') && !board.includes('aria-label="Whiteboard') && !board.includes('>Clear board<') && !app.includes('whiteboard limits'));
  const bar = read('src/SelectionToolbar.tsx');
  check('the selection bar centres on the first line of the words', read('src/SelectionBubble.tsx').includes('firstVisibleLine(') && read('src/SelectionBubble.tsx').includes('(line.left + line.right) / 2'));
  check('the selection bar keeps turn-into and the font-size steps, in its own file', bar.includes('bubble-pop') && bar.includes('FONT_STEPS') && bar.includes('setHeading({ level })'));
  check('the smaller headings are one row that opens beside the list, as in AFFiNE', bar.includes('label: "Headings 4–6"') && bar.includes('submenu: [') && bar.includes('bubble-pop-sub'));
  check('canvas path clicks are routed by the canvas, not the web opener', board.includes('openOnClick: false') && board.includes('if (systemTarget) { showSystemPath(systemTarget); return; }') && embeds.includes('openOnClick?: boolean'));
  check('canvas to-do text dresses bare computer paths as links', todoText.includes('dressSystemPlaces') && todoText.includes('data-system-path={piece.systemPath}'));
  check('the block controls sit in the editor\'s own box, so they move with the words', handle.includes('host.appendChild(widget)') && handle.includes('host.style.position = "relative"') && handle.includes('px, ${top + 2}px)'));
  check('slash headings past the fourth open beside the menu, and the keys win over a resting mouse', menus.includes('label: "Headings 4–6"') && menus.includes('submenu: HEADING_ITEMS') && menus.includes('showFlyout') && menus.includes('mouseTravelled') && menus.includes('indexSource'));
  check('the media list is gone from the slash menu, and Image and the date are not', !menus.includes('id: "media"') && menus.includes('id: "image"') && menus.includes('id: "date"'));
  check('every block menu draws its signs instead of typing them', menus.includes('blockIcon(iconForItemId') && handle.includes('blockIcon(iconForLabel') && bar.includes('blockIcon(iconForLabel'));
}

console.log('\nround three: the canvas, the table, the templates');
{
  const board = read('src/Whiteboard.tsx'), css = read('src/index.css'), app = read('src/App.tsx');
  const notes = read('../shared/ts/noteExtensions.ts'), bar = read('src/TableBar.tsx');
  const templates = read('src/utils/templates.ts');

  // A box dragged near a neighbour sits on its line, and the line is drawn.
  const other = { x: 100, y: 100, width: 200, height: 100 };
  const pulled = snapBox({ x: 103, y: 197, width: 200, height: 100 }, [other]);
  check('a box near a neighbour lines up with it', pulled.x === 100 && pulled.y === 200);
  check('and the lines it lined up with are drawn', pulled.guides.length === 2 && pulled.guides.some((g) => g.axis === 'x' && g.at === 100));
  const left = snapBox({ x: 400, y: 400, width: 200, height: 100 }, [other]);
  check('a box far from everything is left where it was put', left.x === 400 && left.y === 400 && left.guides.length === 0);
  const sized = snapResize({ x: 400, y: 400, width: 203, height: 97 }, 'se', [other]);
  check('a box being resized stops at the size of another', sized.dx === other.width - 203 && sized.dy === other.height - 97 && sized.guides.length === 2);
  const edge = snapResize({ x: other.x + other.width + 4, y: 700, width: 150, height: 150 }, 'nw', [other]);
  check('and its edge lines up with the edge of another', edge.dx === -4 && edge.dy === 0);
  check('the canvas draws the guiding line while a box is dragged', board.includes('snapBox') && board.includes('todo-guide'));
  check('a connection on the edgeless is a plain line, with no end to turn around', !board.includes('markerEnd') && !board.includes('todo-link-flip'));
  check('an edgeless about a note says so, and leads back to it', app.includes('<ViewSwitch edgeless onChange={() => void selectNote(surfaceNote)}'));
  check('a note has one edgeless, opened as a switch and not a copy', app.includes('The note\'s own edgeless surface') && app.includes('openEdgeless') && app.includes('.edgeless') && !app.includes('Open in Canvas'));

  // The table a note makes a moment ago is a table on screen.
  check('a new table is visible: laid out by its cells, not by a stored width', !notes.includes('resizable: true') && css.includes('table-layout: auto') && css.includes('min-width: 100%'));
  check('the table controls sit on the table, not in a strip above the page', bar.includes('host.appendChild(mount)') && bar.includes('getBoundingClientRect') && css.includes('.table-controls { position: absolute'));

  // Templates are the Templates box's notes.
  check('a template is not a file on the workspace shelf', templates.includes('isTemplatePath') && app.includes('listedEntries') && app.includes('!isTemplatePath(vaultPath, entry.path)'));

  // Nothing on the page being written moves on its own.
  check('the note does not animate as it is written', css.includes('.note-card *, .note-card *::before, .note-card *::after { animation: none !important; }'));
  check('a file waits a little below its own name', /\.media-card > \.spreadsheet-view\s*\{[^}]*margin-top:\s*14px/.test(css) && /\.media-heading\s*\{[^}]*margin-bottom:\s*18px/.test(css));
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
console.log(`  ${checks - failures}/${checks} checks passed`);
