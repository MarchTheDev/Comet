// Code blocks: what the file holds, the bar's buttons, and the colours.
import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cometLinkExtension, CometMindMap, noteBlockExtensions } from '../src/utils/noteExtensions.ts';
import { richTextExtensions } from '../src/utils/richText.ts';
import { colorCode } from '../../shared/ts/codeHighlight.ts';

let failures = 0;
function check(name, got, wanted = true) {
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
let clipboard = '';
Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText: async (text) => { clipboard = text; } } });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const open = (content) => new Editor({
  element: document.body.appendChild(document.createElement('div')),
  extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, CometMindMap, ...richTextExtensions, Markdown],
  content,
  contentType: 'markdown',
});
const saved = (editor) => editor.getMarkdown().trim();
const press = (editor, label) => [...editor.view.dom.querySelectorAll('.comet-code-bar button')].find((button) => button.getAttribute('aria-label').startsWith(label)).click();
const choose = (label) => [...document.querySelectorAll('.comet-code-menu button')].find((button) => button.textContent.endsWith(label)).click();
const code = '```js\nlet a = 1;\nlet b = 2;\n```';

console.log('\nCode blocks in the file');
for (const [name, note] of Object.entries({
  'a plain block stays as it was': '```\ngit\n```',
  'and one with a language': code,
  'caption, no numbers and closed are kept': '```js caption="How it starts" lines=off closed\nlet a;\n```',
  'plain text with a caption says it is text': '```text caption="Log"\nok\n```',
  "another app's words after the language are kept": '```js {1,3} title="x.js"\nlet a;\n```',
  'signs in a caption are kept': '```js caption="say &#34;hi&#34; &#38; &#96;x&#96; &#92;n"\nlet a;\n```',
  'code that holds a fence is not cut in two': '~~~markdown\n```js\nlet a;\n```\n~~~',
  'signs of HTML stay signs': '```html\n<b>&amp; &lt;</b>\n```',
  'an empty block': '```js\n\n```',
  'a block in a list': '- a\n  ```js caption="x"\n  let a;\n  ```',
})) { const once = saved(open(note)); check(name, once, note); check('  and the second time', saved(open(once)), note); }
check('the caption reads as it was written', open('```js caption="say &#34;hi&#34;"\na\n```').state.doc.firstChild.attrs.caption, 'say "hi"');

console.log('\nThe bar');
{
  const editor = open(code), block = () => editor.view.dom.querySelector('.comet-code');
  check('it names the language', block().querySelector('.comet-code-language').textContent, 'JavaScript');
  check('the lines are counted', block().querySelector('.comet-code-numbers').textContent, '1\n2');
  press(editor, 'Language');
  const search = document.querySelector('.comet-code-menu input');
  search.value = 'py'; search.dispatchEvent(new dom.window.Event('input'));
  check('looking for a language finds it first', document.querySelector('.comet-code-menu button').textContent, 'Python');
  choose('Python');
  check('choosing it changes the block', saved(editor), code.replace('js', 'python'));
  press(editor, 'More'); choose('Line numbers');
  check('line numbers go', saved(editor).split('\n')[0], '```python lines=off');
  press(editor, 'More'); choose('Line numbers');
  press(editor, 'Collapse');
  check('it closes', saved(editor).split('\n')[0], '```python closed');
  check('and says how much is in it', block().querySelector('.comet-code-count').textContent, '2 lines');
  editor.commands.undo();
  check('undo passes closing by', editor.state.doc.firstChild.attrs.collapsed);
  press(editor, 'Expand');
  press(editor, 'Caption');
  const caption = block().querySelector('textarea');
  check('the caption can be written', caption.hidden, false);
  caption.value = 'Two lines'; caption.dispatchEvent(new dom.window.Event('input'));
  check('and is kept', /caption="Two lines"/.test(saved(editor)));
  press(editor, 'More'); choose('Copy as Markdown');
  check('copy as Markdown takes the fence too', /^```\w+ caption="Two lines"[^\n]*\nlet a = 1;\nlet b = 2;\n```$/.test(clipboard));
  press(editor, 'Copy');
  check('copy takes the code alone', clipboard, 'let a = 1;\nlet b = 2;');
  press(editor, 'More'); choose('Duplicate');
  check('duplicate makes a second one', editor.view.dom.querySelectorAll('.comet-code').length, 2);
  press(editor, 'More'); choose('Delete'); press(editor, 'More'); choose('Delete');
  check('the last one can be deleted too', saved(editor), '');
}
{
  const editor = open('```js closed\nlet a;\n```\n\nbelow');
  check('a closed block that only is opened stays closed', saved(editor).startsWith('```js closed'));
  editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, new dom.window.KeyboardEvent('keydown', { key: 'x', cancelable: true })));
  check('writing in it opens it', saved(editor).startsWith('```js\n'));
}

console.log('\nThe colours');
{
  const text = 'const a = "<b>"; // x & y', kinds = colorCode(text, 'js').map(([from, to, kind]) => `${kind}:${text.slice(from, to)}`);
  check('words, strings and comments are told apart', ['keyword:const', 'comment:// x '].every((piece) => kinds.includes(piece)) && kinds.filter((piece) => piece.startsWith('string')).map((piece) => piece.slice(7)).join('') === '"<b>"');
  check('a language nobody knows has none', colorCode('x', 'nonsense').length, 0);
  const editor = open(code);
  await new Promise((done) => setTimeout(done, 100));
  const colored = () => editor.view.dom.querySelectorAll('.code-keyword').length;
  check('they come to the note', colored(), 2);
  editor.commands.insertContentAt(editor.state.doc.firstChild.nodeSize - 1, '\nlet c');
  check('and follow what is written', colored(), 3);
  press(editor, 'Language'); choose('Plain text');
  check('plain text has none', colored(), 0);
  editor.commands.undo();
  check('and undo brings them back', colored(), 3);
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
