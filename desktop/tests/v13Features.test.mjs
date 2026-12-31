/**
 * Round four: the edgeless surface, the mind map, and the small things the
 * editor does around the words.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { foldAll, formatOutline, layoutMindMap, mindMapFence, readMindMapFile, shownIds, lineIndent, moveBranch, outlineLines, parseOutline, pastedBranches, planColumns, readMapOptions, takeBranch, writeMapOptions } from '../../shared/ts/mindMap.ts';
import { fileKind, fileKindLabel } from '../src/utils/fileTypes.ts';
import { displayEntryName, preserveRenamedExtension } from '../src/utils/vault.ts';
import { isNoteSurfacePath, noteSurfacePath, remapWithSurface, surfaceFolder, surfaceNotePath, withNoteCard } from '../src/utils/noteSurface.ts';
import { copyOfItems, newWhiteboard, newWhiteboardItem, parseWhiteboard, roomAtTheEdges, serializeWhiteboard } from '../src/utils/whiteboard.ts';
import { SaveQueue } from '../src/utils/saveQueue.ts';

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

  const overlaps = (cards) => cards.some((a, i) => cards.some((b, j) => i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
  const both = layoutMindMap(root, 'both');
  const centre = both.cards.find((card) => card.id === '0');
  check('a map can grow to both sides of its centre', both.cards.some((card) => card.x > centre.x) && both.cards.some((card) => card.x < centre.x));
  const left = layoutMindMap(root, 'left');
  check('or to the left', left.cards.every((card) => card.id === '0' || card.x < left.cards.find((other) => other.id === '0').x));
  check('and no card ever lies on another', [layout, both, left].every((one) => !overlaps(one.cards) && one.cards.every((card) => card.x >= 0 && card.y >= 0)));

  const rows = layoutMindMap(root, 'tree').cards;
  check('the tree is one branch to a row, in the order it is read, each a step in from its parent', rows.map((card) => card.id).join() === shownIds(root).join() && !overlaps(rows) && rows.every((card, index) => index === 0 || (card.y > rows[index - 1].y && card.x > rows.find((other) => other.id === card.id.slice(0, card.id.lastIndexOf('.'))).x)));
  // Twelve branches of seven, every third of those with four more: 133 cards.
  const large = parseOutline(['Roadmap', ...Array.from({ length: 12 }, (_, a) => [`  Part ${a}`, ...Array.from({ length: 7 }, (_, b) => [`    Step ${b} of this part`, ...(b % 3 ? [] : ['a', 'b', 'c', 'd'].map((c) => `      ${c}`))])])].flat(3).join('\n'));
  const inColumns = (map, side, sizeOf, room) => layoutMindMap(map, side, sizeOf, planColumns(map, side, room));
  const spread = inColumns(large, 'both');
  const middle = spread.cards.find((card) => card.id === '0');
  check('a large map in columns is wider than tall, on both sides, with no card on another', spread.cards.length === shownIds(large).length && spread.links.length === spread.cards.length - 1 && !overlaps(spread.cards)
    && spread.width > spread.height * 1.3 && spread.width < spread.height * 2.3 && layoutMindMap(large, 'both').height > spread.height * 2 && spread.cards.some((card) => card.x < middle.x) && spread.cards.some((card) => card.x > middle.x)
    && spread.cards.every((card) => card.x >= 0 && card.y >= 0 && card.x + card.width <= spread.width && card.y + card.height <= spread.height));
  check('and a small one, or only a centre, is laid out the same way', ['A', 'A\n  B', outline].every((text) => { const one = inColumns(parseOutline(text), 'both'); return one.cards.length === parseOutline(text).children.length + 1 + (text === outline ? 1 : 0) && !overlaps(one.cards) && one.width > 0 && one.height > 0; }));
  const places = (width) => inColumns(large, 'both', (_branch, id) => ({ width: id === '0.3.2' ? width : 120, height: 28 })).cards.map((card) => card.y).join();
  check('a card growing under the pen sends no other to a new column', places(120) === places(160));
  // What Marco sent: five branches with thirty between them, growing to the right.
  const exam = parseOutline(['CompTIA A+ Core 1 exam', ...[6, 8, 7, 3, 6].flatMap((count, a) => [`  Hardware and networks ${a}`, ...Array.from({ length: count }, (_, b) => `    Configuration and function of ${b}`)])].join('\n'));
  const toRight = inColumns(exam, 'right'), toLeft = inColumns(exam, 'left');
  check('in columns a map that grows one way takes the width as well, and still grows that way', [toRight, toLeft].every((one) => one.width > one.height && !overlaps(one.cards)) && toRight.cards.every((card) => card.x >= toRight.cards[0].x) && toLeft.cards.every((card) => card.x <= toLeft.cards[0].x));
  check('no wider than the note it is in, when there is an edge', inColumns(exam, 'right', undefined, 1000).width <= 1000);
  const some = structuredClone(exam); some.children[1].folded = true;
  const xs = (one) => one.cards.filter((card) => !card.id.startsWith('0.1.')).map((card) => card.x).join();
  check('folding a branch leaves the others in their columns', xs(inColumns(some, 'right')) === xs(toRight));
  const tall = layoutMindMap(exam, 'right');
  check('but a map nobody put in columns keeps its view and grows taller, however large', tall.height > tall.width && tall.links.every((link) => link.path.includes(' C ')));
  const chosen = readMapOptions('right columns folded=1', parseOutline(outline), 'both');
  check('columns are a view that is kept in the fence', chosen.side === 'right' && chosen.columns && writeMapOptions('right', 'color', root, '', 'both', true) === 'right columns' && !readMapOptions('right', root).columns && readMapOptions('spread', root).columns && !readMapOptions('tree columns', root).columns);
  check('a file grows to both sides unless it says otherwise, a note grows to the right', readMapOptions('', root, 'both').side === 'both' && readMapOptions('spread', root).side === 'both' && readMapOptions('', root).side === 'right' && writeMapOptions('right', 'color', root, '', 'both') === 'right');
  const closed = parseOutline(outline); foldAll(closed);
  const shut = shownIds(closed).length; foldAll(closed);
  check('everything folds at once, and opens again', shut === 4 && shownIds(closed).length === 5);
  const file = readMindMapFile(mindMapFence('tree folded=2', outline));
  check('a mind map file is the fence a note holds', file.options === 'tree folded=2' && file.outline === outline && readMindMapFile('A\n  B').outline === 'A\n  B' && readMindMapFile(mindMapFence('', '')).outline === '');
  check('and it is a kind of file with a name of its own', fileKind('Plan.mindmap') === 'mindmap' && fileKindLabel('Plan.mindmap') === 'Mind map' && displayEntryName('Plan.mindmap') === 'Plan' && preserveRenamedExtension('Plan.mindmap', 'Trip') === 'Trip.mindmap');

  check('the tree is written back as the outline it came from', formatOutline(root) === outline);
  check('a branch with no words still holds its place', formatOutline({ text: 'A', children: [{ text: ' ', children: [{ text: 'b', children: [] }] }] }) === 'A\n  New branch\n    b');
  const moved = (id, target, place) => { const tree = parseOutline(outline); const landed = moveBranch(tree, id, target, place); return [landed, formatOutline(tree)]; };
  check('a branch moves under another with all it holds', String(moved('0.1', '0.0', 'into')) === '0.0.0,Central idea\n  First branch\n    Second branch\n      Deeper\n  Third');
  check('or beside one, past where it stood', String(moved('0.0', '0.2', 'before')) === '0.1,Central idea\n  Second branch\n    Deeper\n  First branch\n  Third');
  check('but never into itself, and the centre stays', moved('0.1', '0.1.0', 'into')[0] === '' && moved('0', '0.1', 'into')[0] === '' && moved('0.1', '0.1.0', 'into')[1] === outline);
  const without = parseOutline(outline); takeBranch(without, '0.1');
  check('a branch is removed with what hangs from it', formatOutline(without) === 'Central idea\n  First branch\n  Third');
  const noted = 'Centre\n  > About it\n  A\n    >- One\n    >\n    > - two\n    B\n  \\> 5 people\n    > n';
  const read = parseOutline(noted);
  check('a note is kept under its branch, open or put away', read.note === 'About it' && read.children[0].note === 'One\n\n- two' && read.children[0].shut && read.children[0].children[0].text === 'B' && read.children[1].text === '> 5 people' && read.children[1].note === 'n' && formatOutline(read) === noted);
  check('and pasted with it; a quote on its own is words', pastedBranches('A\n  > n')[0].note === 'n' && pastedBranches('> q')[0].text === '> q');
  check('a pasted list becomes branches', formatOutline({ text: 'x', children: pastedBranches('- a\n  - [ ] b\n- c') }) === 'x\n  a\n    b\n  c');
  const folded = parseOutline(outline);
  const shownAs = readMapOptions('both outline folded=2,3', folded);
  check('how large the edgeless draws a map is kept when the map is written', writeMapOptions('right', 'color', folded, readMapOptions('scale=1.4', parseOutline('A')).scale).endsWith('scale=1.4'));
  check('how a map is shown is read from its fence and written back', shownAs.side === 'both' && shownAs.look === 'outline' && writeMapOptions('both', 'outline', folded) === 'both outline folded=2' && writeMapOptions('right', 'color', root) === '');
  check('a folded branch hides what is under it', layoutMindMap(folded).cards.length === 4);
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
  check('the surface has a mind map to make', board.includes('hold("mindmap")') && board.includes('Mind map'));
  check('and a line that joins two cards', board.includes('setArrowTool') && board.includes('Spline size={18}'));
  check('the surface is called an edgeless everywhere it is seen', board.includes('Edgeless tools') && !board.includes('YOUR CANVAS') && !board.includes('Clear canvas'));
  check('a note opens its own edgeless, and no copy is made for it', app.includes('openEdgeless') && app.includes('noteSurfacePath(vault, path)') && !app.includes('openInCanvas'));
  // The surface is the note's second view, so it is Comet's own file: it never
  // shows up beside the note, and the note's place finds it again.
  const vault = '/vault';
  check('a note\'s surface is kept in the workspace\'s own folder', surfaceFolder(vault) === '/vault/.comet/edgeless' && noteSurfacePath(vault, '/vault/Notes/Plan.md') === '/vault/.comet/edgeless/Notes%2FPlan.md.edgeless');
  check('so it is never listed as one of the workspace\'s files', isNoteSurfacePath(vault, noteSurfacePath(vault, '/vault/Notes/Plan.md')) && !isNoteSurfacePath(vault, '/vault/Notes/Plan.edgeless'));
  check('and the note it belongs to is read back out of it', surfaceNotePath(vault, noteSurfacePath(vault, '/vault/Notes/Plan.md')) === '/vault/Notes/Plan.md' && surfaceNotePath(vault, '/vault/Notes/Plan.edgeless') === null);
  check('on Windows too, with backslashes', noteSurfacePath('C:\\vault', 'C:\\vault\\a\\b.md') === 'C:\\vault\\.comet\\edgeless\\a%2Fb.md.edgeless' && surfaceNotePath('C:\\vault', 'C:\\vault\\.comet\\edgeless\\a%2Fb.md.edgeless') === 'C:\\vault\\a\\b.md');
  check('a renamed note takes its surface along', app.includes('renameWithSurface as renameEntry') && app.includes('moveWithSurface as moveEntry'));
  check('an open surface follows its note, and the folder the note is in', remapWithSurface(vault, noteSurfacePath(vault, '/vault/Notes/Plan.md'), '/vault/Notes', '/vault/Old') === noteSurfacePath(vault, '/vault/Old/Plan.md'));
  check('menus open above a full screen view: the class it sets is on the page itself, not on the app', read('src/utils/useFullScreen.ts').includes('document.documentElement') && read('src/index.css').includes('.has-full-screen-panel :is(.context-menu') && !read('src/index.css').includes('.comet-root.has-full-screen-panel'));
  const surface = withNoteCard(newWhiteboard(), 'Notes/Plan.md');
  check('the note is always on its own surface, once', surface.items.length === 1 && withNoteCard(surface, 'Notes/Plan.md') === surface && !!parseWhiteboard(serializeWhiteboard(surface)));

  const [a, b] = [newWhiteboardItem('text', -300, 20), newWhiteboardItem('text', 100, 20)];
  const wide = { ...newWhiteboard(), items: [a, b], connections: [{ from: a.id, to: b.id, color: '#9c9fe1' }], strokes: [{ id: 's', color: '#9c9fe1', width: 4, points: [{ x: 0, y: 0 }] }] };
  const kept = roomAtTheEdges(wide);
  check('a card left of the beginning moves everything over together', kept.dx === 340 && kept.dy === 0 && kept.board.items[0].x === 40 && kept.board.items[1].x === 440 && kept.board.strokes[0].points[0].x === 340 && !!parseWhiteboard(serializeWhiteboard(kept.board)) && !parseWhiteboard(serializeWhiteboard(wide)));
  const copy = copyOfItems(kept.board, { x: 10, y: 10 });
  check('a copy has its own ids and its own connections', copy.items.every((item) => item.id !== a.id && item.id !== b.id) && copy.connections[0].from === copy.items[0].id && copy.connections[0].to === copy.items[1].id);

  const written = [];
  const queue = new SaveQueue(async (path, text) => { written.push(`${path}=${text}`); }, () => {}, () => {}, 10_000);
  queue.queue('note', '1'); queue.queue('surface', '2');
  await queue.flushAll();
  check('a note and its surface, changed one after the other, are both saved', written.join() === 'note=1,surface=2');
}

console.log('\nthe line beside a block, and the menu that follows it');
{
  const css = read('src/index.css');
  const handle = read('../shared/ts/blockHandle.ts');
  check('the pair sits a finger\'s width from the words', handle.includes('const width = widget.offsetWidth || 52;') && handle.includes('left - width - 6'));
  check('reaching for it does not move it: the gutter belongs to the block beside it', handle.includes('this.blockAtHeight(event.clientY)') && !handle.includes('.posAtCoords(') && handle.includes('if (this.widget && target && this.widget.contains(target))'));
  check('the plus makes a line and opens no menu', !handle.includes('openSlashMenuAt') && handle.includes('One press, one thing: the plus makes a line'));
  check('the `/` menu is drawn like the menu behind the line', /\.comet-trigger-menu\s*\{[^}]*border-radius:\s*var\(--radius-l\)/.test(css) && /\.comet-trigger-menu\s*\{[^}]*padding:\s*5px/.test(css) && (css.match(/\.comet-trigger-menu\s*\{/g) || []).length === 1);
  check('its signs are drawn bare, with no tile behind them', /\.comet-trigger-icon\s*\{[^}]*flex:\s*0 0 18px/.test(css) && !/\.comet-trigger-icon\s*\{[^}]*background:\s*var\(--panel-soft\)/.test(css));
  check('the smaller headings open in a panel of their own, over the menu', read('../shared/ts/triggerMenus.ts').includes('doc.body.appendChild(flyout)') && /\.comet-trigger-submenu\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*3200/.test(css));
}

console.log('\nthe bar over a selection, the table, and the file above the sheet');
{
  const css = read('src/index.css');
  const app = read('src/App.tsx');
  const bar = read('src/SelectionToolbar.tsx');
  check('a box as wide as the editor is the block, not the words', read('src/utils/selectionLine.ts').includes('words.getClientRects()'));
  check('Select all puts the bar over the first line on screen, and scrolling brings it back', read('src/SelectionBubble.tsx').includes('firstVisibleLine(domSelection.getRangeAt(0), view)') && read('src/SelectionBubble.tsx').includes('host?.addEventListener("scroll", scrolled)'));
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
  globalThis.CustomEvent = dom.window.CustomEvent;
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
  check('and the map is written back as the fence it came from', map.getMarkdown().trim() === '```mindmap\nRoot\n  A\n  B\n```');

  const card = (editor, id) => editor.view.dom.querySelector(`[data-mindmap-card="${id}"]`);
  const key = (target, name, more = {}) => target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }));
  const type = (words) => { const field = document.activeElement; field.value = words; field.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const words = (editor) => editor.getMarkdown().trim().split('\n').slice(1, -1).join('\n');
  card(map, '0.0').focus();
  key(document.activeElement, 'Tab');
  const forward = document.activeElement === card(map, '0.1');
  key(document.activeElement, 'Tab');
  const round = document.activeElement === card(map, '0');
  key(document.activeElement, 'Tab'); key(document.activeElement, 'Tab'); key(document.activeElement, 'Tab', { shiftKey: true });
  check('Tab goes from card to card and makes none, and Shift+Tab goes back', forward && round && document.activeElement === card(map, '0.0') && words(map) === 'Root\n  A\n  B');
  key(card(map, '0.0'), 'Enter', { shiftKey: true }); type('C'); key(document.activeElement, 'Escape');
  check('Shift+Enter grows a branch inside and it is written in place', words(map) === 'Root\n  A\n    C\n  B' && document.activeElement === card(map, '0.0.0'));
  key(document.activeElement, 'Enter'); type('D');
  check('Enter puts the next one beside it, and it is in the note as it is typed', words(map) === 'Root\n  A\n    C\n    D\n  B');
  type('');
  document.activeElement.blur(); card(map, '0.0.1').focus();
  check('a card left empty keeps the words it had', words(map) === 'Root\n  A\n    C\n    New branch\n  B');
  key(document.activeElement, 'Delete');
  check('Delete removes it and stays in the map', words(map) === 'Root\n  A\n    C\n  B' && document.activeElement === card(map, '0.0.0'));
  key(document.activeElement, 'z', { ctrlKey: true });
  check('and it can be undone from the map', words(map) === 'Root\n  A\n    C\n    New branch\n  B' && map.view.dom.contains(document.activeElement));
  key(document.activeElement, 'Enter'); type('E'); key(document.activeElement, 'Enter');
  const goesOn = document.activeElement.tagName === 'TEXTAREA';
  key(document.activeElement, 'Enter');
  check('Enter writes one after another, and an unnamed one ends the list', goesOn && document.activeElement.tagName !== 'TEXTAREA' && words(map).includes('\n    E\n') && words(map).split('New branch').length === 2);
  let saved = null;
  dom.window.addEventListener('comet-save-mind-map', (event) => { saved = event.detail; }, { once: true });
  map.view.dom.querySelector('.comet-mindmap-keep').click();
  check('a map can be handed over as a file of its own', saved?.name === 'Root' && saved.text === map.getMarkdown().trim().replace('```mindmap', '```mindmap right'));

  card(map, '0.0').querySelector('.comet-mindmap-fold').click();
  map.view.dom.querySelector('[data-side="both"]').click();
  check('a fold and the side are kept in the fence', map.getMarkdown().startsWith('```mindmap both folded=1\n') && !card(map, '0.0.0'));
  const again = make(map.getMarkdown());
  check('and read back from it', again.getMarkdown() === map.getMarkdown() && !card(again, '0.0.0'));
  const rows = make('```mindmap tree\nRoot\n  A\n    B\n  C\n```');
  const pointer = (type) => { const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }); event.pointerId = 1; return event; };
  const pressCard = (id) => { card(rows, id).querySelector('.comet-mindmap-text').dispatchEvent(pointer('pointerdown')); dom.window.dispatchEvent(pointer('pointerup')); };
  pressCard('0.0');
  check('in the tree one press on a branch folds it', !card(rows, '0.0.0') && !rows.view.dom.querySelector('textarea'));
  pressCard('0.0');
  check('and the second of a double press writes in it, with the branch as it was', Boolean(card(rows, '0.0.0')) && rows.view.dom.querySelector('textarea')?.value === 'A' && rows.getMarkdown().startsWith('```mindmap tree\n'));
  rows.destroy();
  again.setEditable(false);
  card(again, '0.0').querySelector('.comet-mindmap-fold').click();
  check('a map that is only read can be unfolded without changing the note', Boolean(card(again, '0.0.0')) && again.getMarkdown() === map.getMarkdown());
  again.destroy();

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
