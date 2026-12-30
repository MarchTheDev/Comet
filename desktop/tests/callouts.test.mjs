import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cometLinkExtension, CometMindMap, noteBlockExtensions } from '../src/utils/noteExtensions.ts';
import { richTextExtensions } from '../src/utils/richText.ts';
import { CometTriggerMenus } from '../../shared/ts/triggerMenus.ts';
import { openCalloutMenu } from '../../shared/ts/calloutBlocks.ts';
import { calloutGuess, calloutIconList, calloutOf, calloutsKind, calloutStyles, calloutTypes, findCallouts, readCallouts, saveCallouts } from '../../shared/ts/callouts.ts';
import { countWords } from '../../shared/ts/markdown.ts';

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
const key = (editor, name) => { clock += 1000; const event = new dom.window.KeyboardEvent('keydown', { key: name, cancelable: true, bubbles: true }); return editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)); };
const again = (text) => saved(open(text));
const same = (name, text) => { const got = again(text); check(name, got === text); if (got !== text) console.log(JSON.stringify(got)); };
const is = (name, got, wanted) => { check(name, got === wanted); if (got !== wanted) console.log(JSON.stringify(got)); };
const caretIn = (editor) => editor.state.selection.$from.parent.type.name;
globalThis.localStorage = (() => { const held = new Map(); return { getItem: (name) => held.get(name) ?? null, setItem: (name, value) => void held.set(name, value) }; })();

console.log('\na callout in a file');
{
  same('a block, its title and its text', '> [!note] A title\n> Some **bold** text\n>\n> - one\n> - two');
  same('a block without a title, and one without text', '> [!warning]\n> Careful\n\n> [!tip] Only a title');
  same('closed, open, and a word with more behind it', '> [!faq]- Why?\n> Because.\n\n> [!Idea|wide]+ Own\n> text');
  same('one inside another, and one inside a list', '> [!note] Out\n> text\n>\n> > [!tip] In\n> > deep\n\n- item\n  > [!bug] There\n  > text');
  same('code in one', '> [!example] Code\n> ```js\n> const a = "[!note]";\n>\n> b\n> ```');
  same('blank lines around one stay', 'before\n\n\n\n> [!note] A\n> b\n\n\n\nafter');
  same('a plain quote stays one', '> just a quote\n> [!x](https://a.example)');
  same('a heading, with and without words', '## [!idea] A plan\n\n# [!note]');
  same('in a sentence', 'Use [!note]{this *one*} here and [!tip]{that}.');
  is('a known type alone in a sentence says its name', again('See [!tip] now'), 'See [!tip]{Tip} now');
  is('what is no callout is left as text', again('a [!nothing] b'), 'a \\[!nothing\\] b');
  is('a callout an older Comet saved as text is one again', again('> \\[!note\\] Old\n> text'), '> [!note] Old\n> text');
  is('a line that carries on without its sign belongs to it', again('> [!note] T\n> one\ntwo'), '> [!note] T\n> one  \n> two'.replace('  \n', '\n'));
  const odd = open('');
  odd.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a } b', marks: [{ type: 'calloutWord', attrs: { kind: 'tip' } }] }] }] });
  is('a brace inside one is kept', open(saved(odd)).getText(), 'a } b');
  const picture = open('> [!note] ![x](data:image/png;base64,AAAA)');
  check('a title holds words; what else was there stands under it', picture.state.doc.child(0).type.name === 'callout' && picture.state.doc.firstChild.childCount >= 2);
  picture.state.doc.check();
  is('an aligned heading keeps its callout', again('<h2 style="text-align:center" data-callout-kind="tip">Hi</h2>'), '<h2 style="text-align:center" data-callout-kind="tip">Hi</h2>');
  check('the words are counted, not the type', countWords('> [!note]- Two words\n\n[!tip]{three} [a](https://b.example)') === 4);
}

console.log('\nwriting one');
{
  is('typed as it is in the file', saved(write('[!note] Title\nfirst\nsecond')), '> [!note] Title\n> first  \n> second');
  is('after `> ` too', saved(write('> [!warning] Mind\nthis')), '> [!warning] Mind\n> this');
  is('Enter instead of a title goes to the text', saved(write('[!note]\ntext')), '> [!note]\n> text');
  is('on a line under others only that line', saved(write('above\n[!note] T\nx')), 'above\n\n> [!note] T\n> x');
  is('a type nobody described', saved(write('[!own thing]- T')), '> [!own thing]- T');
  is('a heading', saved(write('## [!tip] Plan')), '## [!tip] Plan');
  is('in a sentence', saved(write('a [!tip]{word} b')), 'a [!tip]{word} b');
  is('Enter twice leaves it', saved(write('[!note] T\none\n\nafter')), '> [!note] T\n> one\n\nafter');
  is('Enter on an empty text leaves it', saved(write('[!note] T\n\nafter')), '> [!note] T\n\nafter');
  let editor = write('[!wa');
  check('`[!` offers the types', [...[...document.querySelectorAll('.comet-trigger-menu')].at(-1).querySelectorAll('.comet-trigger-label')].map((item) => item.textContent).join() === 'Warning,Create “wa”');
  key(editor, 'Enter');
  is('and puts the chosen one there, ready for a title', saved(editor) + caretIn(editor), '> [!warning]calloutTitle');
  editor = write('a [!wa'); key(editor, 'Enter');
  is('in a sentence it is a word to write over', saved(editor) + editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to), 'a [!warning]{Warning}Warning');
  editor = write('# [!wa'); key(editor, 'Enter');
  is('in a heading it is the heading', saved(editor), '# [!warning]');
  editor = write('/callout'); key(editor, 'Enter');
  check('/callout asks which one, and in which form', saved(editor) === '' && [...document.querySelectorAll('.comet-callout-forms [aria-pressed=true]')].at(-1).textContent === 'Block');
  key(editor, 'Enter');
  is('and makes a note first', saved(editor) + caretIn(editor), '> [!note]calloutTitle');
  editor = write('/warning'); key(editor, 'Enter');
  is('/warning makes that one', saved(editor), '> [!warning]');
  editor = open('words'); editor.commands.selectAll(); editor.commands.toggleCallout();
  is('the selection is put in one', saved(editor), '> [!note]\n> words');
  editor.commands.toggleCallout();
  is('and taken out', saved(editor), 'words');
  editor = open('- a\n- b'); editor.commands.selectAll(); editor.commands.toggleCallout();
  is('a list goes in whole', saved(editor), '> [!note]\n> - a\n> - b');
}

console.log('\nthe three forms');
{
  let editor = write('[!tip'); key(editor, 'Tab'); key(editor, 'Tab');
  check('Tab goes through them', [...document.querySelectorAll('.comet-callout-forms [aria-pressed=true]')].at(-1).textContent === 'In the text');
  key(editor, 'Enter');
  is('a word can start a line', saved(editor), '[!tip]{Tip}');
  editor = open('[!tip]{mine}'); editor.commands.setTextSelection(4); editor.commands.setTextSelection(5); key(editor, 'Enter'); editor.commands.insertContent('on');
  is('Enter at its end goes on behind it', saved(editor), '[!tip]{mine} on');
  editor = write('[!tip'); key(editor, 'Tab'); key(editor, 'Enter');
  is('a heading is made from the list too', saved(editor), '## [!tip]');
  editor = write('some [!tip'); key(editor, 'Tab'); key(editor, 'Enter');
  is('in a sentence, a block takes the line', saved(editor), '> [!tip]\n> some');
  editor = write('[!recipe'); key(editor, 'Enter');
  is('a new name makes a type', saved(editor), '> [!recipe]');
  check('with an icon that fits it', calloutOf('recipe').icon === 'chef-hat' && calloutOf('recipe').name === 'Recipe');
  saveCallouts({ types: [], look: 'filled' });
  const turn = (text, form, icon = '.comet-callout-icon') => { const made = open(text); made.view.dom.querySelector(icon).click(); [...document.querySelectorAll('.comet-callout-menu .comet-callout-forms button')].find((button) => button.textContent === form).click(); return saved(made); };
  is('a block becomes a heading, its text under it', turn('> [!tip] Hi\n> there', 'Heading'), '## [!tip] Hi\n\nthere');
  is('or a word', turn('> [!tip] Hi', 'In the text'), '[!tip]{Hi}');
  is('one without a title gives its line', turn('> [!tip]\n> all of it', 'In the text'), '[!tip]{all of it}');
  editor = open('one two'); select(editor, 'two'); editor.view.coordsAtPos = () => ({ left: 0, top: 0, bottom: 0, right: 0 }); openCalloutMenu(editor);
  [...document.querySelectorAll('.comet-callout-types button')].find((button) => button.textContent === 'Bug').click();
  is('selected words are marked', saved(editor), 'one [!bug]{two}');
}

console.log('\nbeside a marked word');
{
  const type = (editor, text) => editor.view.dispatch(editor.state.tr.insertText(text));
  let editor = open('a [!tip]{mine}'); editor.commands.setTextSelection(4); editor.commands.setTextSelection(7); type(editor, 'x');
  is('a caret put at its end writes beside it', saved(editor), 'a [!tip]{mine}x');
  editor = open('a [!tip]{mine}'); editor.commands.setTextSelection(6); editor.commands.setTextSelection(7); type(editor, 'x');
  is('one that walked there writes in it', saved(editor), 'a [!tip]{minex}');
  key(editor, 'ArrowRight'); type(editor, ' y');
  is('and the right arrow leaves it', saved(editor), 'a [!tip]{minex} y');
  editor.commands.setTextSelection(8); key(editor, 'ArrowLeft'); type(editor, 'z');
  is('the left arrow goes back in', saved(editor), 'a [!tip]{minexz} y');
  editor = write('a [!tip'); key(editor, 'Enter'); type(editor, 'h'); type(editor, 'ot');
  is('a new one is written over its name', saved(editor), 'a [!tip]{hot}');
  editor = open('a [!tip]{b}'); editor.commands.setTextSelection(3); editor.commands.setTextSelection(4);
  editor.view.dispatch(editor.state.tr.delete(3, 4).ensureMarks(editor.state.selection.$from.marks())); type(editor, 'plain');
  is('once it is deleted, what is typed is plain', saved(editor), 'a plain');
  editor = open('## [!tip]'); editor.commands.setTextSelection(1); key(editor, 'Backspace');
  check('an empty heading callout is a plain line after Backspace', caretIn(editor) === 'paragraph');
  editor = open('> [!tip] Only a title'); editor.commands.setTextSelection(3);
  check('no empty line under a title', !!editor.view.dom.querySelector('.comet-callout-unwritten'));
  key(editor, 'Enter'); editor.commands.setTextSelection(editor.state.selection.head);
  check('until Enter goes there', !editor.view.dom.querySelector('.comet-callout-unwritten'));
  menu(); editor = open(''); editor.commands.setContent('[!', { contentType: 'markdown', emitUpdate: false }); editor.commands.focus('end');
  check('text from another device opens no menu', !menu());
}

console.log('\nicons by name');
for (const [name, icon] of Object.entries({ Recipes: 'chef-hat', 'Book notes': 'book-open', 'Meeting': 'users', 'Workout': 'dumbbell', 'Key takeaway': 'key', 'Shopping list': 'shopping-cart', 'Definition': 'book-a', 'Movie': 'clapperboard', 'Travel': 'plane', 'Health': 'stethoscope', 'Cooking': 'chef-hat', 'Money': 'wallet', 'Joke': 'laugh', 'Prayer': 'church', 'Zzz': 'message-circle' })) is(name, calloutGuess(name).icon, icon);
check('every icon a colour is for is there', calloutIconList('', '').length === calloutIconList('', 'recipe').length && calloutIconList('food', '').includes('utensils'));

console.log('\nkeys in one');
{
  let editor = open('> [!note] Title\n> text');
  editor.commands.setTextSelection(4); key(editor, 'Enter');
  is('Enter in the title takes the rest of it below', saved(editor), '> [!note] Ti\n> tle\n>\n> text');
  editor = open('> [!note] Title\n> text'); editor.commands.setTextSelection(2); key(editor, 'Backspace');
  is('Backspace before the title takes the frame away', saved(editor), 'Title\n\ntext');
  editor = open('> [!note] Title\n> text'); editor.commands.setTextSelection(9); key(editor, 'Backspace');
  is('Backspace before the text goes up without joining', saved(editor) + caretIn(editor), '> [!note] Title\n> textcalloutTitle');
  editor.commands.setTextSelection(7); check('Delete behind the title joins nothing', key(editor, 'Delete') && saved(editor) === '> [!note] Title\n> text');
  editor = open('> [!note]- Title\n> text'); editor.commands.setTextSelection(11);
  check('a closed one opens when the caret gets in', saved(editor).includes('[!note]+'));
  editor.view.dom.querySelector('.comet-callout-arrow').click();
  check('and closes by its arrow, the caret in the title', saved(editor).includes('[!note]-') && caretIn(editor) === 'calloutTitle');
  editor = open('# [!tip] Hi'); editor.commands.setTextSelection(1); key(editor, 'Backspace');
  is('Backspace before a heading takes its callout first', saved(editor), '# Hi');
  editor = open('> [!note] T\n> text\n\nafter'); editor.commands.setTextSelection(select(editor, 'after').state.selection.from); key(editor, 'Backspace');
  is('a line after one joins its text, as with a quote', saved(editor), '> [!note] T\n> textafter');
}

console.log('\nthe list of types');
{
  const editor = open('> [!note] T\n> x'), menu = () => document.querySelector('.comet-callout-menu'), item = (name) => [...menu().querySelectorAll('button')].find((button) => button.textContent === name);
  editor.view.dom.querySelector('.comet-callout-icon').click();
  check('the icon opens it, with the type it has marked', menu().querySelector('[aria-checked=true]').textContent === 'Note' && !item('Edit “Note”'));
  item('Bug').click();
  is('another is chosen', saved(editor), '> [!bug] T\n> x');
  editor.view.dom.querySelector('.comet-callout-icon').click(); item('Can be closed').click();
  is('it can be made to close', saved(editor), '> [!bug]+ T\n> x');
  editor.view.dom.querySelector('.comet-callout-icon').click(); item('Turn into text').click();
  is('or be text again', saved(editor) + !!menu(), 'T\n\nxfalse');
}

console.log('\nthe types');
{
  const idea = { id: 'idea', name: 'Idea', also: ['spark', 'note'], color: '#a77bff', icon: 'lightbulb' };
  saveCallouts({ types: [idea, { ...calloutOf('tip'), color: '#112233' }], look: 'line' });
  check('one of your own is found by all its words, first in the list', calloutOf('Spark|x').id === 'idea' && calloutTypes()[0].id === 'idea');
  check('a type keeps its own word against another that also wants it', calloutOf('note').id === 'note' && !/data-callout="note"\][^{]*\{--callout:#a77bff/.test(calloutStyles()));
  check('a changed one stays in its place and can be put back', calloutTypes().length === 14 && calloutOf('hint').color === '#112233');
  check('every open note has the new look at once', document.getElementById('comet-callouts').textContent.includes('#a77bff') && document.documentElement.dataset.calloutLook === 'line');
  const records = calloutsKind().read();
  check('they travel as one record each', Object.keys(records).sort().join() === 'callout:idea,callout:tip,look');
  calloutsKind().write('', { ...records, 'callout:evil': { name: 'x', color: 'red;}*{display:none', icon: 'x' }, 'callout:a"b': { color: '#112233' }, 'callout:ok': { name: 'a"}</style>', color: '#112233', icon: 'constructor' } });
  check('what another device sends is only taken when it makes sense', readCallouts().types.map((type) => type.id).sort().join() === 'idea,ok,tip' && calloutOf('ok').icon === 'pencil' && !calloutStyles().includes('</style'));
  const found = findCallouts('> [!idea] a\n## [!spark]- x\ntext [!tip]{b} and [!no] and `[!tip]{c}` [![i](a)](b)\n```\n> [!bug]\n```\n> > [!new] c');
  is('those in a note are found, code left out', found.map(({ word, line }) => `${word}${line}`).join(), 'idea0,spark1,tip2,new6');
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
performance.now = realNow;
