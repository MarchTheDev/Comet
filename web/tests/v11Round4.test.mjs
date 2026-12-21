/**
 * Comet 1.1, fourth round: one Enter is one line in every plain field, a list
 * that keeps an empty dot, rows that are reordered without going back and
 * forth, a file icon with one size, a new picture that finds free room, and
 * copy format that can be put on a word with one click.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

let failures = 0;
const check = (name, ok) => {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}`);
  }
};

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'https://comet-v11d.test/' });
for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent']) globalThis[key] = dom.window[key] ?? dom.window;
globalThis.window = dom.window;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const { Editor } = await import('@tiptap/core');
const { default: StarterKit } = await import('@tiptap/starter-kit');
const { Markdown } = await import('@tiptap/markdown');
const { newEnterWatch, isRepeatedEnterKey, isRepeatedLine } = await import('../src/utils/enterGuard.ts');
const { addDotBelowEmptyDot, DOUBLE_ENTER_MS, ENTER_ECHO_MS } = await import('../src/utils/noteExtensions.ts');
const { placeAmong, dropZone } = await import('../src/utils/arrange.ts');
const { newWhiteboard, newWhiteboardItem, serializeWhiteboard, parseWhiteboard, FILE_ICON_SIZE } = await import('../src/utils/whiteboard.ts');
const { copyFormat, applyFormat, describeFormat, wordRangeAt } = await import('../src/utils/formatPainter.ts');
const { isFullScreenKey } = await import('../src/utils/windowChrome.ts');

// ---------------------------------------------------------------------------
console.log('\none press of Enter in a plain field (the Markdown view)');
{
  const watch = newEnterWatch();
  const press = (pressedAt, now, repeat = false) => isRepeatedEnterKey(watch, { enter: true, repeat, pressedAt }, now);
  check('a press is let through', press(1000, 1000) === false);
  check('the same press delivered again a few milliseconds later is dropped', press(1004, 1004) === true);
  check('a second real press is never dropped', press(1000 + DOUBLE_ENTER_MS + 40, 1000 + DOUBLE_ENTER_MS + 40) === false);
  check('holding the key still repeats', press(1000 + DOUBLE_ENTER_MS + 45, 1000 + DOUBLE_ENTER_MS + 45, true) === false);
}
{
  const watch = newEnterWatch();
  isRepeatedEnterKey(watch, { enter: true, repeat: false, pressedAt: 2000 }, 2000);
  check('the first line that press asks for is added', isRepeatedLine(watch, 2001) === false);
  check('a second line for the same press is dropped', isRepeatedLine(watch, 2003) === true);
  isRepeatedEnterKey(watch, { enter: true, repeat: false, pressedAt: 2200 }, 2200);
  check('the next press gets its own line', isRepeatedLine(watch, 2201) === false);
  check('a line with no recent press goes through (paste, dictation)', isRepeatedLine(newEnterWatch(), 5000) === false);
  check('long after the press a line goes through', isRepeatedLine(watch, 2200 + ENTER_ECHO_MS + 1) === false);
  const typed = newEnterWatch();
  isRepeatedEnterKey(typed, { enter: true, repeat: false, pressedAt: 3000 }, 3000);
  isRepeatedLine(typed, 3001);
  isRepeatedEnterKey(typed, { enter: false, repeat: false, pressedAt: 3010 }, 3010);
  check('another key ends the watch', isRepeatedLine(typed, 3012) === false);
}
check('the guard is started before the app is drawn', /startEnterGuard\(\);/.test(readFileSync('src/main.tsx', 'utf8')));

// ---------------------------------------------------------------------------
console.log('\nEnter on an empty dot of a list');
const makeEditor = (content) => new Editor({ element: document.createElement('div'), extensions: [StarterKit, Markdown], content, contentType: 'markdown' });
const dots = (editor) => { const list = editor.state.doc.firstChild; return list && list.type.name === 'bulletList' ? list.childCount : 0; };
{
  const editor = makeEditor('');
  editor.commands.toggleBulletList();
  check('the list button gives one empty dot', dots(editor) === 1);
  check('Enter on it adds a dot below', addDotBelowEmptyDot(editor.state, editor.view.dispatch) === true && dots(editor) === 2);
  check('and again', addDotBelowEmptyDot(editor.state, editor.view.dispatch) === true && dots(editor) === 3);
  editor.commands.insertContent('third dot');
  check('typing goes into the new dot', editor.state.doc.firstChild.lastChild.textContent === 'third dot' && editor.state.doc.firstChild.firstChild.textContent === '');
  editor.destroy();
}
{
  const editor = makeEditor('- one\n- two');
  editor.commands.focus('end');
  check('in a dot that has text the usual Enter is used', addDotBelowEmptyDot(editor.state, editor.view.dispatch) === false);
  editor.commands.splitListItem('listItem');
  check('after a written dot, Enter on the empty one still ends the list', dots(editor) === 3 && addDotBelowEmptyDot(editor.state, editor.view.dispatch) === false);
  editor.destroy();
}
{
  const editor = makeEditor('plain text');
  editor.commands.focus('end');
  check('outside a list nothing is done', addDotBelowEmptyDot(editor.state, editor.view.dispatch) === false && editor.getMarkdown().trim() === 'plain text');
  editor.destroy();
}

// ---------------------------------------------------------------------------
console.log('\nreordering: the place comes from the pointer, and is held');
{
  const middles = [116, 148, 180, 212];
  check('above every row is the first place', placeAmong(middles, 90, 0) === 0);
  check('past two middles is the third place', placeAmong(middles, 160, 0) === 2);
  check('below every row is the last place', placeAmong(middles, 400, 0) === 4);
  check('on the line between two places the place held so far stays', placeAmong(middles, 149, 1) === 1 && placeAmong(middles, 149, 2) === 2);
  check('clearly past the line it changes', placeAmong(middles, 153, 1) === 2 && placeAmong(middles, 143, 2) === 1);
  let place = 0;
  let changes = 0;
  for (let step = 0; step < 200; step++) {
    const next = placeAmong(middles, 147 + (step % 4 < 2 ? 2 : -2), place);
    if (next !== place) changes++;
    place = next;
  }
  check('a hand shaking on the line changes the place once at most', changes <= 1);
}
{
  check('upper half of a file row is "before", lower half "after"', dropZone(0.2, 34, false) === 'before' && dropZone(0.8, 34, false) === 'after');
  check('the middle of a folder is "into"', dropZone(0.5, 34, true) === 'into' && dropZone(0.1, 34, true) === 'before' && dropZone(0.9, 34, true) === 'after');
  check('just past the middle of a file row the answer given is kept', dropZone(0.55, 34, false, 'before') === 'before' && dropZone(0.45, 34, false, 'after') === 'after');
  check('well past it the answer changes', dropZone(0.7, 34, false, 'before') === 'after');
  check('a folder keeps "into" at its edge', dropZone(0.25, 34, true, 'into') === 'into' && dropZone(0.25, 34, true, 'before') === 'before');
  let zone = dropZone(0.5, 34, false);
  let flips = 0;
  for (let step = 0; step < 200; step++) {
    const next = dropZone(0.5 + (step % 4 < 2 ? 0.05 : -0.05), 34, false, zone);
    if (next !== zone) flips++;
    zone = next;
  }
  check('a hand shaking on the middle of a row flips the answer once at most', flips <= 1);
}
{
  const app = readFileSync('src/App.tsx', 'utf8');
  check('the space between rows of the files panel belongs to the nearest row during a drag', /const dragOverWorkspaceBlank[\s\S]{0,400}nearestRestingRow/.test(app) && /onDragOver=\{dragOverWorkspaceBlank\}/.test(app));
  check('a drop there does what is shown', /onDrop=\{dropOnWorkspaceBlank\}/.test(app) && /onDrop=\{dropOnTreeBlank\}/.test(app));
  check('entering another element does not refuse the drop', /onDragEnter=\{acceptOwnDrag\}/.test(app));
}

// ---------------------------------------------------------------------------
console.log('\na file shown as an icon keeps the size it was given');
{
  const board = newWhiteboard();
  const icon = { ...newWhiteboardItem('file', 40, 40), text: 'Notes.md', view: 'icon', width: 420, height: 300 };
  const box = { ...newWhiteboardItem('file', 400, 40), text: 'Plan.md', view: 'preview', width: 420, height: 300 };
  board.items.push(icon, box);
  const back = parseWhiteboard(serializeWhiteboard(board));
  const readIcon = back.items.find((item) => item.text === 'Notes.md');
  const readBox = back.items.find((item) => item.text === 'Plan.md');
  // since round five an icon can be made larger or smaller, so its size is kept as it is
  check('an icon keeps the size it was given, like a box', readIcon.width === 420 && readIcon.height === 300 && readIcon.view === 'icon');
  check('a new icon still starts at the icon size', FILE_ICON_SIZE.width === 160 && FILE_ICON_SIZE.height >= 110);
  check('a box keeps the size it was given', readBox.width === 420 && readBox.height === 300 && readBox.view === 'preview');
  const source = readFileSync('src/Whiteboard.tsx', 'utf8');
  check('each way of showing a file remembers its own size while the other is in use', source.includes('(toPreview ? iconSizes : boxSizes).current.set(item.id') && /boxSizes\.current\.get\(item\.id\)/.test(source) && /iconSizes\.current\.get\(item\.id\)/.test(source));
}

// ---------------------------------------------------------------------------
console.log('\ncopy format');
{
  const editor = makeEditor('**source** words here\n\nplain target line');
  editor.commands.setTextSelection(3);
  const format = copyFormat(editor);
  check('the look at the cursor is copied', format.length === 1 && format[0].type.name === 'bold');
  check('it is named in plain words', describeFormat(format) === 'bold' && describeFormat([]) === 'plain text');
  const second = editor.state.doc.child(1);
  const start = editor.state.doc.child(0).nodeSize + 1;
  const at = start + second.textContent.indexOf('target') + 2;
  const word = wordRangeAt(editor, at);
  check('a click inside a word finds the whole word', !!word && editor.state.doc.textBetween(word.from, word.to) === 'target');
  check('a click at the end of a word finds it, a click between two paragraphs finds nothing', wordRangeAt(editor, start + second.textContent.length) !== null && wordRangeAt(editor, start - 1) === null);
  check('the word gets the look without being selected', applyFormat(editor, format, word) === true && /plain \*\*target\*\* line/.test(editor.getMarkdown()));
  editor.commands.setTextSelection(start);
  check('with nothing selected and no word given nothing changes', applyFormat(editor, format) === false);
  editor.destroy();
}

// ---------------------------------------------------------------------------
console.log('\nF11 and files opened from outside');
{
  const key = (over) => ({ key: 'F11', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...over });
  check('plain F11 switches full screen', isFullScreenKey(key({})) === true);
  check('held down it does not switch back and forth', isFullScreenKey(key({ repeat: true })) === false);
  check('with Ctrl, Alt or Shift it is left alone', !isFullScreenKey(key({ ctrlKey: true })) && !isFullScreenKey(key({ altKey: true })) && !isFullScreenKey(key({ shiftKey: true })));
  check('other keys are left alone', isFullScreenKey(key({ key: 'F10' })) === false);
  const allowed = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8')).permissions;
  check('the window is allowed to go full screen', allowed.includes('core:window:allow-set-fullscreen') && allowed.includes('core:window:allow-is-fullscreen'));
  check('the key is listened for from the start', /startFullScreenKey\(\);/.test(readFileSync('src/main.tsx', 'utf8')));

  const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const kinds = config.bundle.fileAssociations;
  check('whiteboards and to-do boards are Comet\'s, each with its own kind', kinds.length === 2 && kinds.every((kind) => /^application\/x-comet-(whiteboard|todo)$/.test(kind.mimeType)));
  check('notes are not taken over', !kinds.some((kind) => kind.ext.includes('md') || kind.ext.includes('markdown')));
  const desktop = readFileSync('../packaging/linux/comet.desktop', 'utf8');
  const kindsXml = readFileSync('../packaging/linux/com.comet.xml', 'utf8');
  check('on Linux the menu entry takes the files it is given', /^Exec=comet %F$/m.test(desktop));
  check('and says which kinds it opens', /^MimeType=application\/x-comet-whiteboard;application\/x-comet-todo;$/m.test(desktop) && !/^MimeType=.*(markdown|text\/)/m.test(desktop));
  check('the two kinds are described for the desktop', /\*\.comet-whiteboard/.test(kindsXml) && /\*\.comet-todo/.test(kindsXml) && !/\*\.md/.test(kindsXml));
  check('the packages carry that description', ['deb', 'rpm'].every((kind) => config.bundle.linux[kind].files['/usr/share/mime/packages/com.comet.xml']) && /com\.comet\.xml/.test(readFileSync('../packaging/arch/PKGBUILD', 'utf8')));
}

console.log(failures ? `\n${failures} check(s) failed` : '\nevery check passed');
if (failures) process.exit(1);
