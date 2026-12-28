import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { richTextExtensions } from '../src/utils/richText.ts';
import { VideoEmbeds } from '../src/utils/videoEmbeds.ts';
import { noteBlockExtensions } from '../src/utils/noteExtensions.ts';

let failures = 0;
function check(name, ok) { if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } }
console.log('\nrich text persistence');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
const makeEditor = (value) => new Editor({ element: document.createElement('div'), extensions: [StarterKit, ...richTextExtensions, Markdown], content: value, contentType: 'markdown' });
const editor = makeEditor('Hello world');
editor.commands.setTextSelection({ from: 1, to: 6 });
editor.commands.setColor('#aabbcc');
editor.commands.setFontSize('24px');
const styledMarkdown = editor.getMarkdown();
const reopened = makeEditor(styledMarkdown);
check('saves styled text as inline HTML without losing content', styledMarkdown.includes('Hello') && styledMarkdown.includes('#aabbcc') && styledMarkdown.includes('24px'));
const styled = reopened.getJSON().content?.[0]?.content?.[0];
check('reopens font size and color from Markdown', styled?.marks?.some((mark) => mark.type === 'textStyle' && mark.attrs.color === '#aabbcc' && mark.attrs.fontSize === '24px'));
editor.commands.setTextSelection({ from: 7, to: 12 });
editor.commands.toggleHighlight();
const highlightedMarkdown = editor.getMarkdown();
const reopenedHighlight = makeEditor(highlightedMarkdown);
check('saves and reopens highlighted text', reopenedHighlight.getJSON().content?.[0]?.content?.some((node) => node.text === 'world' && node.marks?.some((mark) => mark.type === 'highlight')));
const combined = makeEditor('Bold color underline');
combined.commands.setTextSelection({ from: 1, to: 5 });
combined.commands.toggleBold(); combined.commands.toggleUnderline(); combined.commands.setColor('#123456'); combined.commands.setFontSize('32px');
const combinedMarkdown = combined.getMarkdown();
const reopenedCombined = makeEditor(combinedMarkdown);
const combinedMarks = reopenedCombined.getJSON().content?.[0]?.content?.find((node) => node.text?.includes('Bold'))?.marks ?? [];
check('round-trips combined bold, underline, color and size', combinedMarks.some((mark) => mark.type === 'bold') && combinedMarks.some((mark) => mark.type === 'underline') && combinedMarks.some((mark) => mark.type === 'textStyle' && mark.attrs.color === '#123456' && mark.attrs.fontSize === '32px'));
const special = makeEditor('');
special.commands.insertContent({ type: 'text', text: 'literal <b> & text' });
special.commands.selectAll(); special.commands.setColor('#445566'); special.commands.toggleHighlight();
const specialMarkdown = special.getMarkdown();
const reopenedSpecial = makeEditor(specialMarkdown);
check('preserves literal angle brackets and ampersands in styled text', reopenedSpecial.getText() === special.getText());
const linked = makeEditor('Watch this');
linked.commands.setTextSelection({ from: 1, to: 6 }); linked.commands.setLink({ href: 'https://example.com' }); linked.commands.setColor('#abcdef'); linked.commands.toggleHighlight();
const reopenedLink = makeEditor(linked.getMarkdown());
const linkMarks = reopenedLink.getJSON().content?.[0]?.content?.find((node) => node.text?.includes('Watch'))?.marks ?? [];
check('round-trips a link with highlight and color', linkMarks.some((mark) => mark.type === 'link' && mark.attrs.href === 'https://example.com') && linkMarks.some((mark) => mark.type === 'highlight') && linkMarks.some((mark) => mark.type === 'textStyle' && mark.attrs.color === '#abcdef'));
linked.commands.toggleUnderline();
const reopenedJustUnderline = makeEditor(linked.getMarkdown());
const justUnderlineMarks = reopenedJustUnderline.getJSON().content?.[0]?.content?.find((node) => node.text?.includes('Watch'))?.marks ?? [];
check('round-trips underline within a link without bold', justUnderlineMarks.some((mark) => mark.type === 'underline') && justUnderlineMarks.some((mark) => mark.type === 'link'));
linked.commands.toggleBold();
const reopenedLinkUnderline = makeEditor(linked.getMarkdown());
const linkUnderlineMarks = reopenedLinkUnderline.getJSON().content?.[0]?.content?.find((node) => node.text?.includes('Watch'))?.marks ?? [];
check('round-trips underline and bold within links', linkUnderlineMarks.some((mark) => mark.type === 'link') && linkUnderlineMarks.some((mark) => mark.type === 'bold') && linkUnderlineMarks.some((mark) => mark.type === 'underline'));
const videoEditor = new Editor({ element: document.createElement('div'), extensions: [StarterKit, VideoEmbeds, Markdown], content: '[A video](https://youtu.be/dQw4w9WgXcQ)\n\nAfter', contentType: 'markdown' });
const frame = videoEditor.view.dom.querySelector('.inline-video iframe');
check('renders validated video links inline without changing Markdown', frame?.getAttribute('src') === 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ' && videoEditor.getMarkdown().includes('[A video](https://youtu.be/dQw4w9WgXcQ)') && !videoEditor.getMarkdown().includes('iframe'));
videoEditor.commands.insertContentAt(videoEditor.state.doc.content.size - 1, ' more');
check('retains the same iframe while unrelated text changes', videoEditor.view.dom.querySelector('.inline-video iframe') === frame);
videoEditor.destroy();
editor.destroy(); reopened.destroy(); reopenedHighlight.destroy(); combined.destroy(); reopenedCombined.destroy(); special.destroy(); reopenedSpecial.destroy(); linked.destroy(); reopenedLink.destroy(); reopenedJustUnderline.destroy(); reopenedLinkUnderline.destroy(); dom.window.close();


// Coloured highlights and block alignment, saved as the inline HTML every
// Markdown reader understands and read back on reopening.
{
  const coloured = makeEditor('alpha beta gamma');
  coloured.commands.setTextSelection({ from: 7, to: 11 });
  coloured.commands.setHighlight({ color: '#f8cecc' });
  const colouredMarkdown = coloured.getMarkdown();
  check('a chosen highlight colour is written into the file', colouredMarkdown.includes('<mark style="background-color:#f8cecc">beta</mark>'));
  const reopenedColoured = makeEditor(colouredMarkdown);
  const beta = reopenedColoured.getJSON().content?.[0]?.content?.find((node) => node.text === 'beta');
  check('the highlight colour is still there after reopening', beta?.marks?.some((mark) => mark.type === 'highlight' && mark.attrs.color === '#f8cecc'));
  coloured.destroy(); reopenedColoured.destroy();

  const makeBlockEditor = (value) => new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), ...noteBlockExtensions, ...richTextExtensions, Markdown],
    content: value,
    contentType: 'markdown',
  });
  const aligned = makeBlockEditor('first\n\n# Head\n\nlast');
  aligned.commands.setTextSelection({ from: 2, to: 2 });
  aligned.commands.setTextAlign('center');
  let headingCaret = 1;
  aligned.state.doc.descendants((node, pos) => { if (node.type.name === 'heading') headingCaret = pos + 1; });
  aligned.commands.setTextSelection(headingCaret);
  aligned.commands.setTextAlign('right');
  const alignedMarkdown = aligned.getMarkdown();
  check('centred paragraphs and right-aligned headings are written as styled HTML', alignedMarkdown.includes('<p style="text-align:center">first</p>') && alignedMarkdown.includes('<h1 style="text-align:right">Head</h1>') && alignedMarkdown.includes('last'));
  const reopenedAligned = makeBlockEditor(alignedMarkdown);
  const blocks = reopenedAligned.getJSON().content ?? [];
  check('alignment survives reopening, and plain blocks stay plain', blocks[0]?.attrs?.textAlign === 'center' && blocks[1]?.attrs?.textAlign === 'right' && blocks[2]?.attrs?.textAlign === null && reopenedAligned.getMarkdown() === alignedMarkdown);
  aligned.destroy(); reopenedAligned.destroy();

  // Enter on an empty heading gives the heading up instead of splitting:
  // splitting left the empty heading standing with a fresh ghost line
  // under it.
  const headingEdit = makeBlockEditor('#\n\nbody text');
  let headingCaretAt = 1;
  headingEdit.state.doc.descendants((node, pos) => { if (node.type.name === 'heading') headingCaretAt = pos + 1; });
  headingEdit.commands.setTextSelection(headingCaretAt);
  headingEdit.view.dom.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
  const afterHeadingEnter = headingEdit.getJSON().content ?? [];
  check('Enter on an empty heading turns it into text, with no extra line', afterHeadingEnter[0]?.type === 'paragraph' && afterHeadingEnter.length === 2 && afterHeadingEnter[1]?.content?.[0]?.text === 'body text');
  headingEdit.destroy();

  // The "Start writing…" ghost is the blank page's invitation: it is drawn
  // on the first block only, not on every empty line left mid-note.
  // It is drawn on the block itself (`data-ghost` + ::before in the app's
  // stylesheet), never put into the line, so it cannot break into letters.
  const numbered = makeBlockEditor('1. A *slanted* word\n2. Some `code`\n   - **inside**\n');
  check('a numbered list shows its styles, not their signs, and is written back the same', numbered.getText().includes('A slanted word') && !!numbered.view.dom.querySelector('ol em') && !!numbered.view.dom.querySelector('ol code') && !!numbered.view.dom.querySelector('ol ul strong') && /^1\. A \*slanted\* word\n2\. Some `code`\n +- \*\*inside\*\*/.test(numbered.getMarkdown()));
  numbered.destroy();
  const blankNote = makeBlockEditor('');
  const blankGhosts = [...blankNote.view.dom.querySelectorAll('.comet-ghost-block')];
  check('a blank note shows its ghost hint once', blankGhosts.length === 1 && (blankGhosts[0].getAttribute('data-ghost') ?? '').includes('Start writing') && blankGhosts[0].textContent === '');
  blankNote.destroy();
  const midEmpty = makeBlockEditor('first\n\n\n\nlast');
  check('an empty line in the middle of a note shows no ghost', midEmpty.view.dom.querySelectorAll('.comet-ghost-block').length === 0);
  midEmpty.destroy();
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
