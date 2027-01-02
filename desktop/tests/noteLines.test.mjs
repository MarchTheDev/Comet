import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cometLinkExtension, CometMindMap, noteBlockExtensions } from '../src/utils/noteExtensions.ts';
import { richTextExtensions } from '../src/utils/richText.ts';
import { CometTriggerMenus } from '../../shared/ts/triggerMenus.ts';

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
  extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, CometMindMap, CometTriggerMenus, ...richTextExtensions, Markdown],
  content,
  contentType,
});

/** Write into an empty note the way a keyboard does: `\n` is Enter. */
function write(...pieces) {
  const editor = open('');
  editor.commands.focus('end');
  return type(editor, ...pieces);
}
/** The same where the caret is. */
function type(editor, ...pieces) {
  // Two presses this close together are one press delivered twice, so each gets a time of its own.
  for (const text of pieces.join('')) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    if (text === '\n') { clock += 1000; view.someProp('handleKeyDown', (handle) => handle(view, new dom.window.KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))); }
    else if (!view.someProp('handleTextInput', (handle) => handle(view, from, to, text, () => view.state.tr.insertText(text, from, to)))) view.dispatch(view.state.tr.insertText(text, from, to));
  }
  return editor;
}
let clock = 1000;
const realNow = performance.now;
performance.now = () => clock;
const saved = (editor) => editor.getMarkdown().trim();
const menu = () => { const list = document.querySelectorAll('.comet-trigger-menu').length; document.querySelectorAll('.comet-trigger-menu').forEach((item) => item.remove()); return list > 0; };
const select = (editor, words) => {
  let from = 0;
  editor.state.doc.descendants((node, pos) => { if (node.isText && node.text.includes(words)) from = pos + node.text.indexOf(words); });
  editor.commands.setTextSelection({ from, to: from + words.length });
  return editor;
};

console.log('\nMarkdown typed on a line made with Enter');
{
  check('bold, slanted, code and struck words', saved(write('one\na **b** *i* `c` ~~s~~ z')) === 'one  \na **b** *i* `c` ~~s~~ z');
  check('a heading, with the line above left as text', saved(write('one\n# Two')) === 'one\n\n# Two');
  const spaced = write('one\n\n## Two');
  check('the empty line above it stays, on screen and in the file', spaced.state.doc.child(1).content.size === 0 && open(spaced.getMarkdown()).state.doc.child(2).type.name === 'heading');
  for (const [sign, after] of [['# ', '# X\n\nthree'], ['> ', '> X\n\nthree'], ['- ', '- X\n\nthree']]) {
    const between = write('one\n\nthree');
    between.commands.setTextSelection(5);
    check(`${sign}on an empty line with text under it keeps the caret on that line`, saved(type(between, sign, 'X')) === `one\n\n${after}`);
  }
  const middle = write('one\ntwo\nthree');
  select(middle, 'two').commands.setHeading({ level: 1 });
  check('a heading made of one line leaves the lines around it', saved(middle) === 'one\n\n# two\n\nthree');
  check('a quote', saved(write('one\n> two')) === 'one\n\n> two');
  check('and Enter on its empty line leaves it', saved(write('> one\n\ntwo')) === '> one\n\ntwo');
  check('a divider', saved(write('one\n---two')) === 'one\n\n---\n\ntwo');
  const list = write('one\ntwo');
  list.commands.selectAll();
  list.commands.toggleBulletList();
  check('several lines become a list with one dot each', saved(list) === '- one\n- two');
}

console.log('\nthe words on a blank page');
{
  const page = write('');
  const words = () => page.view.dom.querySelectorAll('.comet-ghost-block').length;
  check('they are there until something is written', words() === 1);
  page.commands.insertContent({ type: 'hardBreak' });
  check('Enter takes them away, so they never stand beside the new line', words() === 0);
  page.commands.undo();
  check('and they are back when the line is gone', words() === 1);
}

console.log('\nwhere the / menu opens');
{
  for (const text of ['/', 'one\n/', 'one /', 'one / two /', '# One /', '- one /', '(/', 'one, "/he']) check(`after ${JSON.stringify(text.slice(0, -1))}`, Boolean(write(text)) && menu());
  for (const text of ['and/', '12/', 'https:/', 'one / two']) check(`not in ${JSON.stringify(text)}`, Boolean(write(text)) && !menu());
  check('what is chosen changes the line it was opened on', saved(write('one\ntwo /heading\n')) === 'one\n\n# two');
  menu();
}

console.log('\nthe / menu acts on the line it is opened on');
{
  check('an empty line becomes the divider', saved(write('one\n/divider\nX')) === 'one\n\n---\n\nX');
  check('a line with words keeps them above it', saved(write('one /divider\nX')).replace('one ', 'one') === 'one\n\n---\n\nX');
  check('a heading, with its number apart', saved(write('one\n/heading 2\nX')) === 'one\n\n## X');
  check('back to text', saved(write('# one /text\n')) === 'one');
  check('a dot becomes the divider, and the list ends above it', saved(write('- a\n/divider\nX')) === '- a\n\n---\n\nX');
  check('one dot becomes a to-do', saved(write('- a\n/task\nX')) === '- a\n\n- [ ] X');
  menu();
}

console.log('\nsquare brackets make a to-do');
for (const typed of ['[] a', '[ ] a', '- [] a']) check(typed, saved(write(typed)) === '- [ ] a');
check('on a line of its own', saved(write('one\n[] a')) === 'one\n\n- [ ] a');

console.log('\na sign changes its line only');
{
  for (const [sign, wanted] of [['- ', '- one\n\ntwo'], ['[] ', '- [ ] one\n\ntwo'], ['``` ', '```\none\n```\n\ntwo']]) {
    const editor = open('one  \ntwo');
    editor.commands.setTextSelection(1);
    for (const text of sign) if (!editor.view.someProp('handleTextInput', (handle) => handle(editor.view, editor.state.selection.from, editor.state.selection.from, text, () => editor.state.tr.insertText(text)))) editor.view.dispatch(editor.state.tr.insertText(text));
    check(JSON.stringify(sign), saved(editor) === wanted);
  }
}

console.log('\nfaded words in empty blocks');
{
  const ghosts = (editor) => [...editor.view.dom.querySelectorAll('[data-ghost]')].map((block) => block.dataset.ghost).join();
  check('a heading, anywhere in the note', ghosts(write('one\n## ')) === 'Heading 2');
  check('a to-do with the caret in it', ghosts(write('[] one\n')) === 'To-do');
  check('not an ordinary empty line', ghosts(write('one\n/divider\n')) === '');
}

console.log('\nselected words, turned into a table or a mind map');
{
  const table = write('one **two**\nthree');
  table.commands.selectAll();
  check('each line is a row, and bold stays bold', table.commands.turnIntoTable() && /\| one \*\*two\*\* \|.*\n.*\n\| three/.test(table.getMarkdown()));
  const cells = write('a | b\n1 | 2');
  cells.commands.selectAll();
  check('upright bars keep the columns apart', cells.commands.turnIntoTable() && /\| a +\| b +\|\n.*\n\| 1 +\| 2 +\|/.test(cells.getMarkdown()));
  const map = write('Plan\n- one\n- two\n');
  map.commands.selectAll();
  check('the first line is the centre of the map, the rest its branches', map.commands.turnIntoMindMap() && saved(map) === '```mindmap\nPlan\n  one\n  two\n```');
  const part = write('one\ntwo\nthree');
  check('only the selected line goes in', select(part, 'two').commands.turnIntoMindMap() && /^one\n\n```mindmap\ntwo\n[^`]*```\n\nthree$/.test(saved(part)));
  const items = write('- a\nb\nc');
  check('of a list, only the selected dot', select(items, 'b').commands.turnIntoMindMap() && /^- a\n\n```mindmap\nb\n[^`]*```\n\n- c$/.test(saved(items)));
  const whole = saved(items);
  items.commands.undo();
  check('one undo puts it back', whole !== saved(items) && saved(items) === '- a\n- b\n- c');
  const kept = open('one\n\n```mindmap\nA\n  B\n```\n\ntwo');
  kept.commands.selectAll();
  const before = kept.getMarkdown();
  check('a map or a picture among the words is never thrown away', !kept.commands.turnIntoTable() && kept.getMarkdown() === before);
}

console.log('\nthe controls beside one line of a paragraph');
{
  const click = (element) => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  const at = (words) => { const editor = write('one\ntwo\nthree'); editor.commands.focus(); select(editor, words).commands.setTextSelection(editor.state.selection.from); return editor; };
  const button = (editor, name) => editor.view.dom.parentElement.querySelector(`.comet-block-${name}`);
  const choose = (editor, label) => { click(button(editor, 'grip')); click(button(editor, 'grip')); click([...document.querySelectorAll('.comet-block-menu-item')].find((item) => item.textContent.includes(label))); return saved(editor); };
  const taken = at('two');
  click(button(taken, 'grip'));
  check('the handle takes that line, and the file stays as it is', taken.state.selection.from === 5 && taken.state.selection.to === 8 && saved(taken) === 'one  \ntwo  \nthree');
  const added = at('two');
  click(button(added, 'plus'));
  check('the plus makes a line under it', saved(type(added, 'new')) === 'one\n\ntwo\n\nnew\n\nthree');
  check('only that line becomes a heading', choose(at('two'), 'Heading 2') === 'one\n\n## two\n\nthree');
  check('it moves past one line, not past all of them', choose(at('three'), 'Move up') === 'one\n\nthree\n\ntwo');
  const listed = at('two');
  choose(listed, 'Bulleted list');
  check('as a list it has its words on the first line, and the caret there', saved(type(listed, 'X')) === 'one\n\n- Xtwo\n\nthree');
}

console.log('\nthe sign for "is not"');
{
  check('!= and =/= are written as it, with text around them', saved(write('a != b\nc =/= d')) === 'a ≠ b  \nc ≠ d');
  check('and no menu is left open by the slash', !menu());
  check('not inside code', saved(write('``` a != b')).includes('a != b'));
  check('the / menu has it', (() => { const editor = write('a /equal'), row = document.querySelector('.comet-trigger-item'); row.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true })); menu(); return saved(editor) === 'a ≠'; })());
}

console.log('\nthe style the lines are drawn with');
{
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const theirs = /const style = `([^`]*)`;/.exec(read('../node_modules/@tiptap/core/dist/index.js'))?.[1];
  check("shared/editor.css still holds all of Tiptap's own", Boolean(theirs) && read('../../shared/editor.css').includes(theirs));
  check('and both apps load it', read('../src/index.css').includes('shared/editor.css') && read('../../mobile/src/main.tsx').includes('shared/editor.css'));
}

performance.now = realNow;
globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
