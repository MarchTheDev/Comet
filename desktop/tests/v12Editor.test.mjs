import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { cometLinkExtension, noteBlockExtensions } from '../src/utils/noteExtensions.ts';
import { richTextExtensions } from '../src/utils/richText.ts';
import { CometTriggerMenus, openSlashMenuAt } from '../../shared/ts/triggerMenus.ts';
import { firstVisibleLine } from '../src/utils/selectionLine.ts';
import { parseInlineLinks, safeLinkTarget } from '../src/utils/inlineLinks.ts';

let failures = 0;
function check(name, ok) {
  if (ok) console.log(`  ok   ${name}`);
  else { failures += 1; console.log(`  FAIL ${name}`); }
}

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.DOMRect = dom.window.DOMRect;
globalThis.Range = dom.window.Range;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

function makeEditor(content, extra = []) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return new Editor({
    element: host,
    extensions: [
      StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }),
      cometLinkExtension,
      ...noteBlockExtensions,
      ...richTextExtensions,
      Markdown,
      ...extra,
    ],
    content,
    contentType: 'markdown',
  });
}

console.log('\nalignment that stays put in the file');
{
  const editor = makeEditor('one **bold** and [a link](https://x.dev)\n\nsecond line\nthird line');
  editor.commands.selectAll();
  check('justify is applied to the blocks the selection touches', editor.chain().focus().setTextAlign('justify').run() && editor.getAttributes('paragraph').textAlign === 'justify');
  const file = editor.getMarkdown();
  check('an aligned block is written as the HTML every reader understands', file.includes('<p style="text-align:justify">'));
  editor.commands.setContent(file, { contentType: 'markdown', emitUpdate: false });
  const html = editor.getHTML();
  check('bold and links inside an aligned block survive being reopened', html.includes('<strong>bold</strong>') && html.includes('href="https://x.dev"'));
  check('the line breaks of an aligned block survive being reopened', (html.match(/<br>/g) ?? []).length === 1);
  check('the alignment itself survives being reopened', editor.getAttributes('paragraph').textAlign === 'justify' || html.includes('text-align: justify'));
  editor.commands.setTextAlign('left');
  check('left again is plain Markdown, with no tag around it', !editor.getMarkdown().includes('<p style'));
  editor.destroy();
}

console.log('\nlinks to places on this computer, in a canvas as in a note');
{
  const [windows] = parseInlineLinks('[PATH](C:/user/download)');
  check('a Markdown link to a PC path is a link, not a handful of words', windows?.kind === 'link' && windows.text === 'PATH');
  check('its address is the checked file: address of that place', windows?.href === 'file:///C:/user/download');
  const [backslashes] = parseInlineLinks('[Docs](C:\\Users\\me\\Docs)');
  check('backslashes are understood too', backslashes?.kind === 'link' && backslashes.href === 'file:///C:/Users/me/Docs');
  const [home] = parseInlineLinks('[home](~/Documents)');
  check('a home-relative place is a link', home?.kind === 'link' && home.href === 'file:///~/Documents');
  const [local] = parseInlineLinks('[nix](/home/me/notes)');
  check('an absolute place on Linux is a link', local?.kind === 'link' && local.href === 'file:///home/me/notes');
  const [web] = parseInlineLinks('[web](https://example.com)');
  check('web addresses keep their own address', web?.href === 'https://example.com/');
  check('a refused address brings nothing to press', parseInlineLinks('[plain](not a link)').every((segment) => segment.kind === 'text'));
  check('the same checked address is made from a typed path', safeLinkTarget('C:/user/download') === 'file:///C:/user/download');
}

console.log('\nthe block controls');
{
  const editor = makeEditor('first block\n\nsecond block', [CometTriggerMenus]);
  // The controls are drawn in the editor's own box, laid out against it: the
  // scroll and the zoom are the box's, so the pair moves with the words it
  // belongs to instead of being pinned to the page by numbers that go stale.
  const widget = document.querySelector('.comet-block-handle');
  check('the controls are laid out inside the editor\'s own box', Boolean(widget) && widget.parentElement === editor.view.dom.parentElement);
  check('and never inside the editable, where ProseMirror would have to reason about them', !editor.view.dom.querySelector('.comet-block-handle'));
  const line = widget?.querySelector('.comet-block-grip');
  const plus = widget?.querySelector('.comet-block-plus');
  check('the handle is one upright line, and the plus adds a block', Boolean(line) && Boolean(plus) && line.innerHTML.includes('M12 5v14'));

  // The line takes the whole block: the words of it are selected, so the
  // formatting bar has something to work on.
  editor.commands.focus('start');
  line?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  const selected = editor.state.selection;
  check('pressing the line selects the whole block', !selected.empty && selected.from === 1 && selected.to === editor.state.doc.firstChild.content.size + 1);

  // The plus makes a line and nothing else: no menu, and nothing written
  // into the note to summon one.
  const before = editor.state.doc.childCount;
  editor.commands.focus('end');
  plus?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  check('the plus adds a block of its own', editor.state.doc.childCount === before + 1);
  check('and leaves nothing typed in it', editor.state.doc.lastChild.textContent === '');
  check('the plus opens no menu, and writes no "/" into the note', !document.querySelector('.comet-trigger-menu') && !editor.getMarkdown().includes('/'));
  editor.destroy();
  document.querySelector('.comet-trigger-menu')?.remove();
}

console.log('\nreaching for the block controls, and the bar over what is on screen');
{
  const editor = makeEditor('first block\n\n---\n\nlast block');
  const place = (element, top, bottom) => { element.getBoundingClientRect = () => ({ left: 0, right: 500, width: 500, top, bottom, height: bottom - top }); };
  const [first, divider, last] = editor.view.dom.children;
  place(first, 0, 30); place(divider, 58, 59); place(last, 87, 117);
  const widget = editor.view.dom.parentElement.querySelector('.comet-block-handle');
  // What jsdom cannot lay out: the first words above the page, the last on it.
  const rects = new Map([[first.firstChild, [-40, -10]], [last.firstChild, [80, 110]]]);
  const rangeProto = dom.window.Range.prototype;
  rangeProto.getClientRects = function () { const at = rects.get(this.startContainer); return at ? [{ left: 60, right: 160, width: 100, top: at[0], bottom: at[1], height: 30 }] : []; };
  rangeProto.getBoundingClientRect = () => ({ left: 0, right: 500, width: 500, top: -40, bottom: 110, height: 150 });
  const press = (y) => {
    // The event lands on the editor itself, as it does in the empty gutter.
    editor.view.dom.dispatchEvent(new dom.window.MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: y }));
    widget.querySelector('.comet-block-grip').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    return editor.state.selection.$from.index(0);
  };
  check('the gutter beside a block belongs to that block', press(100) === 2 && press(15) === 0);
  check('a divider can be taken too, from close by', press(62) === 1 && editor.state.selection.node?.type.name === 'horizontalRule');

  const all = document.createRange();
  all.selectNodeContents(editor.view.dom);
  const line = firstVisibleLine(all, { top: 0, bottom: 600 });
  check('Select all puts the bar over the first words on screen, not the top of the note', line?.top === 80 && line.left === 60 && line.right === 160);
  check('with no words on screen it stays inside the view', firstVisibleLine(all, { top: 0, bottom: 50 })?.top === 0);
  check('and it stays away when none of the selection is on screen', firstVisibleLine(all, { top: 200, bottom: 600 }) === null);
  delete rangeProto.getClientRects;
  delete rangeProto.getBoundingClientRect;
  editor.destroy();
}

console.log('\na menu opened without a typed slash');
{
  const editor = makeEditor('a line', [CometTriggerMenus]);
  editor.commands.focus('end');
  editor.view.dispatch(openSlashMenuAt(editor.state.tr, editor.state.selection.head));
  check('the menu appears where the button asked for it', Boolean(document.querySelector('.comet-trigger-menu')));
  const choice = [...document.querySelectorAll('.comet-trigger-item')].find((item) => item.textContent.includes('Bulleted list'));
  choice?.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  check('choosing turns the line into that block', editor.getMarkdown().trim().startsWith('- a line'));
  check('and no slash is left in the note', !editor.getMarkdown().includes('/'));
  editor.destroy();
  document.querySelector('.comet-trigger-menu')?.remove();
}

console.log('\nthe invitation belongs to a blank page');
{
  const editor = makeEditor('a line');
  editor.chain().focus('end').splitBlock().run();
  check('Enter on a line starts a second line and takes the words away with it', editor.state.doc.childCount === 2 && !editor.view.dom.querySelector('.comet-ghost-block'));
  editor.destroy();
}

console.log('\nthe words an empty block shows');
{
  const editor = makeEditor('# ');
  const heading = editor.view.dom.querySelector('h1');
  check('an empty heading carries its own words, on the block itself', heading?.classList.contains('comet-ghost-block') && heading?.getAttribute('data-ghost') === 'Heading 1');
  check('nothing is put in the line itself, so the words cannot break into letters', heading?.textContent === '');
  check('a written block shows nothing', !editor.getMarkdown().includes('Heading 1') && !editor.view.dom.querySelector('p.comet-ghost-block'));
  editor.destroy();
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
