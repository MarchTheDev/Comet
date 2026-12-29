// Tab, Shift+Tab, and where Backspace and Delete stop. The same keys were tried in a real browser too.
import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cometLinkExtension, CometMindMap, noteBlockExtensions } from '../src/utils/noteExtensions.ts';
import { richTextExtensions } from '../src/utils/richText.ts';

let failures = 0;
function check(name, got, wanted) {
  if (got === wanted) console.log(`  ok   ${name}`);
  else { failures += 1; console.log(`  FAIL ${name}\n       got    ${JSON.stringify(got)}\n       wanted ${JSON.stringify(wanted)}`); }
}

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
for (const key of ['document', 'Node', 'HTMLElement', 'Element', 'MouseEvent', 'DOMRect', 'Range', 'MutationObserver', 'getComputedStyle']) globalThis[key] = dom.window[key];
globalThis.window = dom.window;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const open = (content, contentType = 'markdown') => new Editor({
  element: document.body.appendChild(document.createElement('div')),
  extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, CometMindMap, ...richTextExtensions, Markdown],
  content,
  contentType,
});
const saved = (editor) => editor.getMarkdown().trim();
/** Open a note, put the caret at `|`, press the keys, and say what the file holds, with the caret in it. */
function press(note, ...keys) {
  const editor = open(note.replace('|', '§'));
  let at = 0;
  editor.state.doc.descendants((node, pos) => { if (node.isText && node.text.includes('§')) at = pos + node.text.indexOf('§'); });
  editor.view.dispatch(editor.state.tr.delete(at, at + 1));
  editor.commands.setTextSelection(at);
  for (const name of keys) {
    const [key, shiftKey] = name.startsWith('Shift+') ? [name.slice(6), true] : [name, false];
    editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, new dom.window.KeyboardEvent('keydown', { key, shiftKey, cancelable: true })));
  }
  const { selection } = editor.state;
  if (selection.empty) editor.view.dispatch(editor.state.tr.insertText('§', selection.from));
  return editor.getMarkdown().replace(/^\n+|\n+$/g, '').replace('§', '|');
}
const W = '\u2003\u2003', code = '```\ngit\n```';

console.log('\nBackspace and Delete at the border of a block');
check('text under a code block stays out of it', press(`${code}\n\n|below`, 'Backspace'), '```\ngit|\n```\n\nbelow');
check('an empty line under it goes', press(`${code}\n\n|`, 'Backspace'), '```\ngit|\n```');
check('code does not run into the text above', press('above\n\n```\n|git\n```', 'Backspace'), 'above|\n\n```\ngit\n```');
check('Delete does not pull text into code', press('```\ngit|\n```\n\nbelow', 'Delete'), '```\ngit|\n```\n\nbelow');
check('nor code into text', press(`above|\n\n${code}`, 'Delete'), `above|\n\n${code}`);
check('nor from under a list that ends in code', press('- a\n\n  ```\n  git\n  ```\n\n|below', 'Backspace'), '- a\n  ```\n  git|\n  ```\n\nbelow');
check('text joins the quote above where they meet', press('> a\n\n|below', 'Backspace'), '> a|below');
check('a heading becomes text first', press('above\n\n# |head', 'Backspace'), 'above\n\n|head');
check('and joins the line above next', press('above\n\n# |head', 'Backspace', 'Backspace'), 'above|head');

console.log('\nTab and Shift+Tab');
check('a line of text', press('one|', 'Tab'), `${W}one|`);
check('only the line the caret is on', press('one  \ntwo|', 'Tab'), `one\n\n${W}two|`);
check('and back', press('one  \ntwo|', 'Tab', 'Shift+Tab'), 'one\n\ntwo|');
check('Backspace at its start steps back', press(`one\n\n${W}|two`, 'Backspace'), 'one\n\n|two');
check('text goes into the list item above', press('1. a\n\nbelow|', 'Tab'), '1. a\n\n   below|');
check('code goes into the list item above', press('1. a\n\n```\n|git\n```', 'Tab'), '1. a\n   ```\n   |git\n   ```');
check('and the count goes on past it', press('1. a\n\nbelow|\n\n2. b', 'Tab'), '1. a\n\n   below|\n2. b');
check('out again, and the count still goes on', press('1. a\n\n   below|\n2. b', 'Shift+Tab'), '1. a\n\nbelow|\n\n2. b');
check('code under text', press('text\n\n```\n|git\n```', 'Tab'), 'text\n\n ```\n |git\n ```');
check('no deeper than Markdown allows', press('text\n\n```\n|git\n```', 'Tab', 'Tab', 'Tab', 'Tab'), 'text\n\n   ```\n   |git\n   ```');
check('one line of the text under a dot', press('- a\n\n  one  \n  two|', 'Tab'), `- a\n\n  one\n\n  ${W}two|`);
check('spaces inside code', press('```\ngit|\n```', 'Tab'), '```\ngit  |\n```');
check('a dot under the one above', press('- a\n- b|', 'Tab'), '- a\n  - b|');
check('a whole list from its first dot', press('text\n\n- a|\n- b', 'Tab'), 'text\n\n - a|\n - b');

console.log('\nThe file says it back');
for (const [name, note] of [
  ['text, over two lines', `one\n\n${W}${W}two  \n${W}${W}three`],
  ['code, a heading and lists', 'one\n\n  ```js\n  a\n\n    b\n  ```\n\n  ## two\n\n - a\n   - b\n\none\n\n  1. a\n  2. b\n\none\n\n - [ ] a\n - [x] b'],
  ['aligned text', '<p data-indent="2" style="text-align:center">mid</p>'],
]) check(name, saved(open(note)), note);
check('a fence some spaces in is not left out of the note', open('a\n\n  ```\n  git\n  ```').state.doc.child(1).textContent, 'git');
const line = (...lines) => ({ type: 'doc', content: [{ type: 'paragraph', content: lines.flatMap((text, index) => [...(index ? [{ type: 'hardBreak' }] : []), { type: 'text', text }]) }] });
for (const lines of [['one', '-'], ['one', '--'], ['one', '==='], ['- x'], ['+ x'], ['1. x'], ['1998. x'], ['# x'], ['one', '# x'], ['one', '- x'], ['a | b', '- | -'], ['if a==b and c==d']]) {
  const editor = open(line(...lines), 'json');
  check(`typed ${JSON.stringify(lines.join('\n'))} is still text when opened again`, JSON.stringify(open(editor.getMarkdown()).getJSON()), JSON.stringify(editor.getJSON()));
}
check('spaces in front are not code', open(open(line('     x'), 'json').getMarkdown()).state.doc.firstChild.type.name, 'paragraph');
check('a highlighted a_b gains no backslash', open('<mark>a\\_b</mark>').state.doc.textContent, 'a_b');
check('an empty box at the end stays a box', open('- [x] a\n- [ ]').state.doc.firstChild.childCount, 2);

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
