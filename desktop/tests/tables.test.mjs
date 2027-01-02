import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cometLinkExtension, noteBlockExtensions } from '../src/utils/noteExtensions.ts';
import { richTextExtensions } from '../src/utils/richText.ts';
import { alignColumn, caretSpot, clearLine, deleteLine, deleteTable, duplicateLine, insertLine, moveLine, toggleHeaderRow } from '../src/utils/tableActions.ts';

let failures = 0;
function check(name, ok) {
  if (ok) console.log(`  ok   ${name}`);
  else { failures += 1; console.log(`  FAIL ${name}`); }
}

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
for (const key of ['document', 'Node', 'HTMLElement', 'Element', 'MouseEvent', 'DOMRect', 'Range', 'MutationObserver', 'getComputedStyle']) globalThis[key] = dom.window[key];
globalThis.window = dom.window;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
// jsdom lays nothing out, and undo scrolls to the caret.
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const open = (content, contentType = 'markdown') => new Editor({
  element: document.body.appendChild(document.createElement('div')),
  extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, ...richTextExtensions, Markdown],
  content,
  contentType,
});
const TABLE = '| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |';
const grid = (editor) => [...editor.view.dom.querySelectorAll('tr')].map((row) => [...row.cells].map((cell) => (cell.tagName === 'TH' ? '#' : '') + cell.textContent).join(' ')).join(' / ');
/** Do one thing to a fresh table; give what is on screen, and what is there after the file is read back. */
function after(act, spot = {}, content = TABLE, type = 'markdown') {
  const editor = open(content, type);
  act(editor, { pos: 0, row: 0, col: 0, ...spot });
  return { editor, screen: grid(editor), file: grid(open(editor.getMarkdown())), caret: caretSpot(editor) };
}
const both = (result, want) => { const ok = result.screen === want && result.file === want; if (!ok) console.log('       ', JSON.stringify(result.screen), JSON.stringify(result.file)); return ok; };

console.log('\nthe lines around a table');
for (const [where, file] of Object.entries({
  'between words': `one\n\n${TABLE}\n\ntwo`,
  'with empty lines around it': `one\n\n\n\n${TABLE}\n\n\ntwo`,
  'alone in the note': TABLE,
  'after another table': `${TABLE}\n\n${TABLE}`,
  'in a quote': `> one\n>\n${TABLE.replace(/^/gm, '> ')}\n>\n> two`,
  'in a list': `- one\n\n${TABLE.replace(/^/gm, '  ')}\n- two`,
})) {
  const once = open(file).getMarkdown();
  const twice = open(open(once).getMarkdown());
  const ok = (where === 'in a list' || once.replace(/ +\|/g, ' |') === file) && twice.getMarkdown() === once && twice.view.dom.querySelectorAll('table').length === file.split('| a ').length - 1;
  if (!ok) console.log('       ', JSON.stringify(once), JSON.stringify(twice.getMarkdown()));
  check(`stay as they are, ${where}`, ok);
}

console.log('\nwhat the presses on a table do, on screen and in the file');
{
  check('a row is added below', both(after((e, s) => insertLine(e, s, 'row', 2), { row: 1 }), '#a #b #c / 1 2 3 /    / 4 5 6'));
  const above = after((e, s) => insertLine(e, s, 'row', 0));
  check('a row above the header becomes the header', above.screen === '# # # / a b c / 1 2 3 / 4 5 6');
  check('and the caret is in the new row', above.caret?.row === 0);
  check('a column is added to the left', both(after((e, s) => insertLine(e, s, 'col', 0)), '# #a #b #c /  1 2 3 /  4 5 6'));
  check('a row moves, and the header stays on top', both(after((e, s) => moveLine(e, s, 'row', 0), { row: 2 }), '#4 #5 #6 / a b c / 1 2 3'));
  const moved = after((e, s) => moveLine(e, s, 'col', 2));
  check('a column moves', both(moved, '#b #c #a / 2 3 1 / 5 6 4'));
  check('and takes the caret with it', moved.caret?.col === 2);
  moved.editor.commands.undo();
  check('and one undo puts it back', grid(moved.editor) === '#a #b #c / 1 2 3 / 4 5 6');
  check('a row is duplicated', both(after((e, s) => duplicateLine(e, s, 'row'), { row: 1 }), '#a #b #c / 1 2 3 / 1 2 3 / 4 5 6'));
  check('a column is duplicated', both(after((e, s) => duplicateLine(e, s, 'col'), { col: 1 }), '#a #b #b #c / 1 2 2 3 / 4 5 5 6'));
  check('a column is cleared', both(after((e, s) => clearLine(e, s, 'col'), { col: 1 }), '#a # #c / 1  3 / 4  6'));
  check('the header row is deleted, and the next one is the header', both(after((e, s) => deleteLine(e, s, 'row')), '#1 #2 #3 / 4 5 6'));
  check('a column is deleted', both(after((e, s) => deleteLine(e, s, 'col'), { col: 2 }), '#a #b / 1 2 / 4 5'));
  const last = after((e, s) => deleteLine(e, s, 'col'), {}, '| a |\n| --- |\n| 1 |');
  check('the last column takes the table with it, and leaves a line', !last.editor.view.dom.querySelector('table') && last.editor.state.doc.childCount >= 1);
  check('the whole table is deleted', !after((e, s) => deleteTable(e, s)).editor.view.dom.querySelector('table'));
}

console.log('\nwhat Markdown can and cannot say about a table');
{
  const centred = after((e, s) => alignColumn(e, s, 'center'), { col: 1 });
  check('a column keeps its alignment in the file', /:-+:/.test(centred.editor.getMarkdown()) && open(centred.editor.getMarkdown()).getHTML().match(/text-align: center|align="center"/g)?.length === 3);
  insertLine(centred.editor, { pos: 0, row: 0, col: 0 }, 'row', 1);
  check('and a new row stands in line with it', centred.editor.state.doc.nodeAt(0).child(1).child(1).attrs.align === 'center');
  const plain = after((e, s) => toggleHeaderRow(e, s));
  check('a header turned off is still off when the note is opened again', both(plain, 'a b c / 1 2 3 / 4 5 6'));
  toggleHeaderRow(plain.editor, { pos: 0, row: 0, col: 0 });
  check('and can be turned on again', grid(plain.editor) === '#a #b #c / 1 2 3 / 4 5 6');
  const empty = '|   |   |\n| --- | --- |\n|   |   |';
  check('an empty table keeps its header row', grid(open(empty)) === '# # /  ');
  const joined = '<table><tbody><tr><th colspan="2">a</th><th>b</th></tr><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>';
  check('a joined cell from elsewhere becomes a plain grid when the table is changed', both(after((e, s) => insertLine(e, s, 'row', 2), {}, joined, 'html'), '#a # #b / 1 2 3 /   '));
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
