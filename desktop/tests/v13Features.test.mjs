/**
 * Round four: the edgeless surface, the mind map, and the small things the
 * editor does around the words.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { addOutlineLine, layoutMindMap, lineIndent, outlineLines, parseOutline } from '../../shared/ts/mindMap.ts';
import { fileKind, fileKindLabel } from '../src/utils/fileTypes.ts';
import { displayEntryName, preserveRenamedExtension } from '../src/utils/vault.ts';
import { isNoteSurfacePath, noteSurfacePath, surfaceFolder, surfaceNotePath } from '../src/utils/noteSurface.ts';

let failures = 0, checks = 0;
function check(name, ok) { checks++; if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } }
const read = (file) => readFileSync(file, 'utf8');

console.log('\na mind map is an outline, drawn');
{
  const outline = 'Central idea\n  First branch\n  Second branch\n    Deeper\n  Third';
  const root = parseOutline(outline);
  check('the first line is the centre of the map', root.text === 'Central idea' && root.children.length === 3);
  check('indentation decides who a branch belongs to', root.children[0].text === 'First branch' && root.children[1].children[0]?.text === 'Deeper' && root.children[2].text === 'Third');
  check('a tab counts as four spaces of depth', lineIndent('\tx') === 4 && lineIndent('    x') === 4);
  check('blank lines in the outline are not branches', outlineLines('a\n\n  b').length === 2);

  const layout = layoutMindMap(root);
  check('every branch becomes a card', layout.cards.length === 5);
  check('each branch stands to the right of the one it grew from', layout.cards.every((card) => {
    const id = card.id.split('.');
    if (id.length === 1) return card.x === 0;
    const parent = layout.cards.find((other) => other.id === id.slice(0, -1).join('.'));
    return Boolean(parent) && card.x >= parent.x + parent.width;
  }));
  check('a branch is joined to its parent by one curve', layout.links.length === 4 && layout.links.every((link) => link.path.startsWith('M ')));
  check('the picture is as big as the cards in it', layout.width > 0 && layout.height > 0);

  const branched = addOutlineLine('Root\n  One', 6, 'New branch', false);
  check('+ Branch writes a line at the same depth', branched.text === 'Root\n  One\n  New branch');
  const child = addOutlineLine('Root\n  One', 6, 'New branch', true);
  check('+ Child writes a line one step deeper', child.text === 'Root\n  One\n    New branch');
  check('and the caret waits in the line it wrote', child.text.slice(child.caret - 'New branch'.length, child.caret) === 'New branch');

  // Branches are written on the map itself, as in AFFiNE: every card knows
  // which line of the outline it is, and pressing it lands there.
  const view = read('src/utils/mindMapExtension.ts');
  check('a card carries the branch it draws', view.includes('item.dataset.mindmapCard = card.id') && view.includes("if (!target) return;"));
  check('a press on a card puts the caret on that branch\'s line, with its words taken', view.includes('this.lineAt.get(id)') && view.includes('TextSelection.create(view.state.doc, from, Math.max(from, to))'));
  check('the outline is a press away, not a third of every map', view.includes('comet-mindmap-words') && view.includes('this.outline.hidden = words.trim() ? !this.wordsOpen : false;'));
}

console.log('\nthe edgeless surface');
{
  const css = read('src/index.css');
  const board = read('src/Whiteboard.tsx');
  const app = read('src/App.tsx');
  check('an edgeless file is called an edgeless, and opens under its three endings', fileKindLabel('Board.edgeless') === 'Edgeless' && fileKind('Board.edgeless') === 'whiteboard' && fileKind('Board.canva') === 'whiteboard' && fileKind('Board.comet-whiteboard') === 'whiteboard');
  check('a renamed edgeless keeps its ending, whichever it had', preserveRenamedExtension('Board.edgeless', 'Notes') === 'Notes.edgeless' && preserveRenamedExtension('Old.canva', 'Notes') === 'Notes.edgeless');
  check('the name on screen is the name without the ending', displayEntryName('Board.edgeless') === 'Board');
  check('the tools of the surface sit at the bottom of it', /\.whiteboard-toolbar\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*14px/.test(css));
  check('the surface has a mind map to make', board.includes('add("mindmap")') && board.includes('Mind map'));
  check('and an arrow that joins two cards', board.includes('setArrowTool') && board.includes('ArrowUpRight size={16}'));
  check('the surface is called an edgeless everywhere it is seen', board.includes('YOUR EDGELESS') && !board.includes('YOUR CANVAS') && !board.includes('Clear canvas'));
  check('a note opens its own edgeless, and no copy is made for it', app.includes('openEdgeless') && app.includes('noteSurfacePath(vault, path)') && !app.includes('openInCanvas'));
  // The surface is the note's second view, so it is Comet's own file: it never
  // shows up beside the note, and the note's place finds it again.
  const vault = '/vault';
  check('a note\'s surface is kept in the workspace\'s own folder', surfaceFolder(vault) === '/vault/.comet/edgeless' && noteSurfacePath(vault, '/vault/Notes/Plan.md') === '/vault/.comet/edgeless/Notes%2FPlan.md.edgeless');
  check('so it is never listed as one of the workspace\'s files', isNoteSurfacePath(vault, noteSurfacePath(vault, '/vault/Notes/Plan.md')) && !isNoteSurfacePath(vault, '/vault/Notes/Plan.edgeless'));
  check('and the note it belongs to is read back out of it', surfaceNotePath(vault, noteSurfacePath(vault, '/vault/Notes/Plan.md')) === '/vault/Notes/Plan.md' && surfaceNotePath(vault, '/vault/Notes/Plan.edgeless') === null);
  check('on Windows too, with backslashes', noteSurfacePath('C:\\vault', 'C:\\vault\\a\\b.md') === 'C:\\vault\\.comet\\edgeless\\a%2Fb.md.edgeless' && surfaceNotePath('C:\\vault', 'C:\\vault\\.comet\\edgeless\\a%2Fb.md.edgeless') === 'C:\\vault\\a\\b.md');
  check('a renamed note takes its surface along, and a deleted one takes it away', app.includes('moveNoteSurface') && app.includes('removeNoteSurfaces'));
}

console.log('\nthe line beside a block, and the menu that follows it');
{
  const css = read('src/index.css');
  const handle = read('../shared/ts/blockHandle.ts');
  check('the pair sits a finger\'s width from the words', handle.includes('const width = widget.offsetWidth || 52;') && handle.includes('left - width - 6'));
  check('reaching for it does not move it: the gutter belongs to the block beside it', handle.includes('this.blockAtHeight(event.clientY)') && !handle.includes('.posAtCoords(') && handle.includes('if (this.widget && target && this.widget.contains(target))'));
  check('the plus makes a line and opens no menu', !handle.includes('openSlashMenuAt') && handle.includes('One press, one thing: the plus makes a line'));
  check('the `/` menu is drawn like the menu behind the line', /\.comet-trigger-menu\s*\{[^}]*border-radius:\s*11px/.test(css) && /\.comet-trigger-menu\s*\{[^}]*padding:\s*5px/.test(css) && (css.match(/\.comet-trigger-menu\s*\{/g) || []).length === 1);
  check('its signs are drawn bare, with no tile behind them', /\.comet-trigger-icon\s*\{[^}]*flex:\s*0 0 18px/.test(css) && !/\.comet-trigger-icon\s*\{[^}]*background:\s*var\(--panel-soft\)/.test(css));
  check('the smaller headings open in a panel of their own, over the menu', read('../shared/ts/triggerMenus.ts').includes('doc.body.appendChild(flyout)') && /\.comet-trigger-submenu\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*3200/.test(css));
}

console.log('\nthe bar over a selection, the table, and the file above the sheet');
{
  const css = read('src/index.css');
  const app = read('src/App.tsx');
  const bar = read('src/SelectionToolbar.tsx');
  check('a box as wide as the editor is the block, not the words', read('src/utils/selectionLine.ts').includes('words.getClientRects()'));
  check('Select all puts the bar over the first line on screen, and scrolling brings it back', app.includes('firstVisibleLine(domSelection.getRangeAt(0), view)') && app.includes('scroller?.addEventListener("scroll", scrolled)'));
  check('a selection can become a table, from the bar itself', bar.includes('label="Insert a table"') && bar.includes('insertTable({ rows: 3, cols: 3, withHeaderRow: true })'));
  check('and a mind map', bar.includes('label="Insert a mind map"') && bar.includes('insertMindMap'));
  check('the table keeps a header row you can turn on and off', read('src/TableBar.tsx').includes('toggleHeaderRow'));
  check('a spreadsheet keeps its distance from the name above it', /\.media-card > \.spreadsheet-view\s*\{[^}]*margin-top:\s*14px/.test(css) && /\.media-heading\s*\{[^}]*margin-bottom:\s*18px/.test(css));
}

console.log('\nthe mind map block holds its words as a fence');
{
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  globalThis.Node = dom.window.Node; globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Element = dom.window.Element; globalThis.MouseEvent = dom.window.MouseEvent;
  globalThis.DOMRect = dom.window.DOMRect; globalThis.Range = dom.window.Range;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.getComputedStyle = dom.window.getComputedStyle;
  globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  const { Editor } = await import('@tiptap/core');
  const StarterKit = (await import('@tiptap/starter-kit')).default;
  const { Markdown } = await import('@tiptap/markdown');
  const { CometMindMap, cometLinkExtension, noteBlockExtensions } = await import('../src/utils/noteExtensions.ts');
  const { richTextExtensions } = await import('../src/utils/richText.ts');
  const make = (content) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    return new Editor({
      element: host,
      extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, CometMindMap, ...richTextExtensions, Markdown],
      content,
      contentType: 'markdown',
    });
  };

  const map = make('```mindmap\nRoot\n  A\n  B\n```');
  check('a ```mindmap fence is read as a map', map.getJSON().content?.[0]?.type === 'mindMap');
  check('the map is drawn, with a card for each branch', map.view.dom.querySelectorAll('.comet-mindmap-card').length === 3);
  check('the outline under the picture is the same words', (map.view.dom.querySelector('.comet-mindmap-outline code')?.textContent ?? '').includes('A'));
  check('and the map is written back as the fence it came from', map.getMarkdown().trim() === '```mindmap\nRoot\n  A\n  B\n```');

  const plain = make('```js\nconsole.log(1)\n```');
  check('every other fence stays a code block', plain.getJSON().content?.[0]?.type === 'codeBlock' && plain.getJSON().content?.[0]?.attrs?.language === 'js');

  const blank = make('');
  check('an empty note is a paragraph, not a map', blank.getJSON().content?.[0]?.type === 'paragraph');

  const added = make('a line');
  added.commands.focus('end');
  added.commands.insertMindMap();
  check('the command writes a map with its first branches', added.getMarkdown().includes('```mindmap') && added.getMarkdown().includes('Central idea'));
  check('and the new map is on the page', Boolean(added.view.dom.querySelector('.comet-mindmap')));
  map.destroy(); plain.destroy(); blank.destroy(); added.destroy();
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
console.log(`  ${checks - failures}/${checks} checks passed`);
