import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cometLinkExtension, CometFlowchart, CometMindMap, NOTE_KIT, noteBlockExtensions } from '../src/utils/noteExtensions.ts';
import { richTextExtensions } from '../src/utils/richText.ts';
import { CometTriggerMenus } from '../../shared/ts/triggerMenus.ts';
import { addFootnote, insertMarkdown, writingEnd } from '../../shared/ts/footnoteBlocks.ts';
import { joinGraphFootnotes, splitFootnotes, splitGraphFootnotes } from '../../shared/ts/footnotes.ts';
import { countWords, parseBlocks } from '../../shared/ts/markdown.ts';

let failures = 0;
const check = (name, ok) => { if (ok) console.log(`  ok   ${name}`); else { failures += 1; console.log(`  FAIL ${name}`); } };
const is = (name, got, wanted) => { check(name, got === wanted); if (got !== wanted) console.log(`${JSON.stringify(got)}\n${JSON.stringify(wanted)}`); };

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
for (const key of ['document', 'Node', 'HTMLElement', 'HTMLTextAreaElement', 'Element', 'MouseEvent', 'DOMRect', 'Range', 'MutationObserver', 'getComputedStyle']) globalThis[key] = dom.window[key];
globalThis.window = dom.window;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const open = (content) => new Editor({
  element: document.body.appendChild(document.createElement('div')),
  extensions: [StarterKit.configure(NOTE_KIT), cometLinkExtension, ...noteBlockExtensions, CometMindMap, CometFlowchart, CometTriggerMenus, ...richTextExtensions, Markdown],
  content, contentType: 'markdown',
});
const saved = (editor) => editor.getMarkdown();
const same = (name, text) => is(name, saved(open(text)), text);
const card = () => document.querySelector('.comet-footnote-card');
let kindOf = 0;
const write = (text) => { const field = card().querySelector('textarea'); field.value = text; field.dispatchEvent(new dom.window.Event('input')); };
const key = (editor, name) => editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, new dom.window.KeyboardEvent('keydown', { key: name, cancelable: true, bubbles: true })));
const caret = (editor, words) => { let at = 0; editor.state.doc.descendants((node, pos) => { if (node.isText && node.text.includes(words)) at = pos + node.text.indexOf(words) + words.length; }); editor.commands.setTextSelection(at); };
const numbers = (editor) => [...editor.view.dom.querySelectorAll('sup')].map((ref) => ref.dataset.n).join();

console.log('\nfootnotes in a file');
same('a number and its note', 'One[^1] and two[^2].\n\n[^1]: First\n[^2]: Second **bold** [link](https://a.example/b)');
same('opened', 'One[^1]\n\n<!-- footnotes: open -->\n[^1]: First');
same('more than a line, a list and code in a note', 'One[^a]\n\n[^a]: First\n\n    - one\n    - two\n\n    ```js\n    const a = 1;\n    ```');
same('in a heading, a list, a callout and beside bold words', '## Head[^1]\n\n- item[^2]\n\n> [!note] Title[^4]\n> text\n\n**bold**[^5]\n\n[^1]: a\n[^2]: b\n[^4]: d\n[^5]: e');
check('in a table', /\| a\[\^3\] +\|/.test(saved(open('| a[^3] | b |\n| --- | --- |\n| c | d |\n\n[^3]: c'))));
same('empty lines in front of them stay', 'One[^1]\n\n\n\n[^1]: First');
same('in aligned text', '<p style="text-align:center">Middle<sup data-footnote="1"></sup></p>\n\n[^1]: First');
is('notes in the middle of a file go to its end', saved(open('One[^x]\n\n[^x]: First\nwent on\n\nThree')), 'One[^x]\n\nThree\n\n[^x]: First\n    went on');
is('they are in the order of the numbers', saved(open('A[^b] B[^a]\n\n[^a]: one\n[^b]: two\n')), 'A[^b] B[^a]\n\n[^b]: two\n[^a]: one');
is('and counted that way', numbers(open('A[^b] B[^a] C[^b]\n\n[^a]: one\n[^b]: two')), '1,2,1');
same('a note nobody points at stays', 'One\n\n[^z]: Alone');
same('one is no footnote in code', '```\na[^1]\n[^1]: no\n```\n\n`b[^1]` c[^1]\n\n[^1]: yes');
check('brackets without a note are words', open('match [^a-z] here').state.doc.textContent === 'match [^a-z] here');
is('no word is counted twice', String(countWords('One[^1] two\n\n[^1]: three four')), '4');
check('the reading view has them apart', splitFootnotes('One[^1]\n\n[^1]: x').body === 'One' + '[^1]' && parseBlocks('One[^1]\n\n[^1]: x').length === 1);

console.log('\nwriting them');
{
  const editor = open('One two\n\n```\ncode\n```');
  caret(editor, 'One');
  check('one is added behind the caret, and its card asks for the note', addFootnote(editor) && !!card()?.querySelector('textarea'));
  write('A **note**');
  is('it is in the note at once', saved(editor), 'One[^1] two\n\n```\ncode\n```\n\n[^1]: A **note**');
  card().querySelector('textarea').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  check('Enter closes it, and writing goes on behind the number', !card() && editor.state.selection.head === 5);
  check('there is a line to write in between code and list', editor.state.doc.child(editor.state.doc.childCount - 2).type.name === 'paragraph');
  check('writing at the end begins there', editor.state.doc.resolve(writingEnd(editor.state.doc)).depth === 1);
  editor.commands.setTextSelection(1); editor.commands.insertContent('x '); editor.commands.setTextSelection(2);
  addFootnote(editor); write('Before');
  is('one before it takes its number', numbers(editor), '1,2');
  check('and its place', /\[\^2\]: Before\n\[\^1\]: A/.test(saved(editor)));
  document.dispatchEvent(new dom.window.Event('pointerdown'));
  addFootnote(editor); document.dispatchEvent(new dom.window.Event('pointerdown'));
  is('one left empty goes again', numbers(editor), '1,2');
  editor.commands.setTextSelection(3); key(editor, 'Backspace');
  check('a number deleted takes its note along', numbers(editor) === '1' && !saved(editor).includes('Before'));
  editor.commands.undo();
  check('and undo brings both back', numbers(editor) === '1,2' && saved(editor).includes('[^2]: Before'));
}
{
  const editor = open('One[^1] two[^2] end\n\n[^1]: First\n[^2]: Second');
  const sup = editor.view.dom.querySelector('sup');
  sup.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  is('a press on a number shows its note', card()?.querySelector('.comet-footnote-card-text')?.textContent, 'First');
  card().querySelector('[aria-label=Remove]').click();
  is('it can be removed there', saved(editor), 'One two[^2] end\n\n[^2]: Second');
  const folded = () => editor.view.dom.querySelector('.comet-footnotes').classList.contains('is-folded');
  check('the list is minimized at first', folded());
  editor.commands.focus(); editor.commands.setContent(saved(editor), { contentType: 'markdown' });
  check('also when the text is loaded anew', folded());
  editor.view.dom.querySelector('.comet-footnotes-head').click();
  check('it is opened, and that is kept', saved(editor).includes('<!-- footnotes: open -->') && !folded());
  editor.view.dom.querySelector('.comet-footnotes-head').click();
  check('and minimized again', !saved(editor).includes('<!--') && folded());
  caret(editor, 'Second');
  check('it opens when the caret goes there', !editor.view.dom.querySelector('.is-folded'));
  const note = editor.state.selection.head;
  editor.commands.deleteRange({ from: note - 6, to: note }); key(editor, 'Backspace');
  is('an emptied note goes with its number', saved(editor), 'One two end');
}
{
  const editor = open('One[^1]\n\n[^1]: First'), other = open('Mine[^1] too\n\n[^1]: Mine');
  const slice = editor.state.doc.slice(1, 5);
  editor.view.someProp('transformCopied', (change) => { change(slice, editor.view); });
  let pasted; other.view.someProp('transformPasted', (change) => { pasted = change(Slice.fromJSON(other.schema, slice.toJSON()), other.view, false); });
  other.view.dispatch(other.state.tr.replaceRange(other.state.doc.child(0).nodeSize - 1, other.state.doc.child(0).nodeSize - 1, pasted));
  is('words brought to another note bring their note', saved(other), 'Mine[^1] tooOne[^2]\n\n[^1]: Mine\n[^2]: First');
  caret(other, 'Mine'); other.commands.setTextSelection(1);
  insertMarkdown(other, 'T[^1]\n\n[^1]: Template');
  check('so does a template', /T\[\^3\]/.test(saved(other)) && saved(other).includes('[^3]: Template') && saved(other).includes('[^1]: Mine'));
  other.commands.selectAll(); other.commands.deleteSelection();
  is('deleting everything deletes them', saved(other).trim(), '');
}

{
  const editor = open('One\n\n## Two[^1]\n\n[^1]: First');
  caret(editor, 'Two'); editor.commands.clearNodes();
  is('a line after the first can lose its format', saved(editor), 'One\n\nTwo[^1]\n\n[^1]: First');
}
for (const mermaid of [false, true]) {
  const body = mermaid ? 'flowchart TD\n  s1["A[^1] B[^2]"]\n  %% comet s1 0 0' : 'Root\n- A[^1]\n- B[^2]';
  const text = joinGraphFootnotes(body, [{ id: '2', text: 'b\nmore' }, { id: '1', text: 'a "x"' }, { id: '9', text: 'unused' }], true, mermaid);
  const { body: rest, notes, folded } = splitGraphFootnotes(text, mermaid);
  check(`${mermaid ? 'a flowchart' : 'a mind map'} keeps its notes at its end`, rest === body && folded && notes.map((note) => note.text).join('|') === 'a "x"|b\nmore');
}

console.log('\nfootnotes in mind maps and flowcharts');
// Nothing has a size on this page, and a number out of sight has no card.
dom.window.Element.prototype.getClientRects = () => [1];
const press = (on) => on.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
const graphs = {
  'a mind map': ['```mindmap\nTrip\n  Rome[^b]\n    > Two nights[^1]\n  Oslo\n[^b]: Capital, see [this](https://a.example/b)\n[^1]: Hotel\n```', 'Oslo'],
  'a flowchart': ['```mermaid\nflowchart TD\n  s1["Start[^b]<br>First[^1]"]\n  s2["Oslo"]\n  s1 -->|"go"| s2\n  %% comet s1 note\n%% [^b]: Capital, see [this](https://a.example/b)\n%% [^1]: Hotel\n```', 'Oslo'],
};
for (const [name, [text, other]] of Object.entries(graphs)) {
  const editor = open(text), graph = () => editor.view.dom.querySelector('.comet-mindmap');
  is(`${name} is saved with them as it was`, saved(editor).trim(), text);
  is('the numbers follow the order of the words', [...graph().querySelectorAll('sup')].map((ref) => ref.dataset.n).join(), '1,2');
  is('the notes are listed under it', [...graph().querySelectorAll('.comet-footnote-body')].map((one) => one.textContent).join('|'), 'Capital, see this|Hotel');
  const sup = graph().querySelector('sup');
  press(sup);
  is('a press on a number opens its note', card()?.querySelector('.comet-footnote-card-text')?.textContent, 'Capital, see this');
  check('and writes nothing on the card', !graph().querySelector('textarea'));
  card().querySelector('[aria-label=Edit]').click(); write('Changed');
  check('it is changed there', saved(editor).includes('[^b]: Changed'));
  card().querySelector('[aria-label=Remove]').click();
  check('and removed, with its number', !saved(editor).includes('[^b]') && saved(editor).includes('[^1]: Hotel') && graph().querySelectorAll('sup').length === 1);
  check('the list is minimized at first', graph().querySelector('.comet-footnotes').classList.contains('is-folded'));
  graph().querySelector('.comet-footnotes-head').click();
  check('it is opened, and that is kept', saved(editor).includes('<!-- footnotes: open -->') && !graph().querySelector('.comet-footnotes').classList.contains('is-folded'));
  const box = [...graph().querySelectorAll('[data-mindmap-card]')].find((one) => one.querySelector('.comet-mindmap-text').textContent === other);
  const type = (on, how) => on.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...how }));
  const inBar = graph().querySelector('.comet-mindmap-head .comet-mindmap-numbered');
  box.focus(); inBar.click();
  check('with no words selected the button does nothing', !card() && inBar.getAttribute('aria-disabled') === 'true' && !saved(editor).includes('[^2]'));
  type(box, { code: 'KeyF', ctrlKey: true, altKey: true }); write('Cold');
  check('one is added to the chosen box', saved(editor).includes(`${other}[^2]`) && saved(editor).includes('[^2]: Cold'));
  box.focus(); type(box, { code: 'KeyF', ctrlKey: true, altKey: true }); card().querySelector('textarea').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('left empty it goes again', !saved(editor).includes('[^3]') && saved(editor).includes(`${other}[^2]`));
  // While the words or the note of a box are written.
  const last = () => [...graph().querySelectorAll('[data-mindmap-card]')].find((one) => one.querySelector('.comet-mindmap-text').textContent.startsWith(other));
  const field = () => graph().querySelector('textarea');
  last().focus(); type(last(), { key: 'Enter', ctrlKey: true });
  field().value = 'Fjord'; field().setSelectionRange(5, 5); field().dispatchEvent(new dom.window.Event('input'));
  type(field(), { key: 'ƒ', code: 'KeyF', ctrlKey: true, altKey: true }); write('Deep');
  check('one is added in the note of a box', saved(editor).includes('Fjord[^3]') && saved(editor).includes('[^3]: Deep'));
  type(card().querySelector('textarea'), { key: 'Escape' });
  check('and writing goes on behind it', field()?.value === 'Fjord[^3]' && field().selectionEnd === 9);
  type(field(), { key: 'Escape' }); type(last(), { key: 'F2' });
  field().value = `${other}[^2] is[^7]`; field().dispatchEvent(new dom.window.Event('input')); write('Typed');
  check('[^7] typed in a box is one too', saved(editor).includes(' is[^7]') && saved(editor).includes('[^7]: Typed'));
  if (!field()) { last().focus(); type(last(), { key: 'F2' }); }
  const offer = () => graph().querySelector('.comet-mindmap-offer');
  const choose = (from, to) => { field().setSelectionRange(from, to); field().dispatchEvent(new dom.window.Event('select')); };
  check('no button stands at a box without selected words', !offer());
  choose(0, 2); check('selected words of a box bring the button', Boolean(offer()) && inBar.getAttribute('aria-disabled') === 'false');
  choose(2, 2); check('and it goes with the selection', !offer());
  choose(0, other.length); (kindOf++ ? inBar : offer()).click(); write('Offered');
  check('pressed, the words have a footnote', saved(editor).includes(`${other}[^8]`) && saved(editor).includes('[^8]: Offered') && !offer());
  editor.destroy();
}
{
  const editor = open('Rome[^1]\n\nOslo\n\n[^1]: Capital **city**');
  editor.commands.setTextSelection({ from: 1, to: editor.state.doc.child(0).nodeSize + 4 }); editor.commands.turnIntoMindMap();
  is('lines turned into a mind map bring theirs', saved(editor).trim().split('```')[1], 'mindmap\nRome[^1]\n  Oslo\n[^1]: Capital **city**\n');
  check('and leave none behind', !editor.view.dom.querySelector(':scope > .comet-footnotes'));
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
