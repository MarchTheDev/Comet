/**
 * Comet 1.1, second round: a doubled Enter, feed pages that are not articles,
 * struck text, connections that go around cards, reordering by drag, files on
 * a whiteboard and compressed folders.
 */
import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

let failures = 0;
const check = (name, ok) => {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}`);
  }
};

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'https://comet-v11b.test/' });
for (const key of ['window', 'document', 'Node', 'HTMLElement', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent']) globalThis[key] = dom.window[key] ?? dom.window;
globalThis.window = dom.window;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const { noteBlockExtensions, DOUBLE_ENTER_MS } = await import('../src/utils/noteExtensions.ts');
const { compactFragmentRuns, extractReadableArticleFromHtml, CURRENT_EXTRACTOR_VERSION } = await import('../src/utils/rss.ts');
const { splitStruckText, splitStruckLive, hasStruckText, toggleStruck, isStrikeShortcut } = await import('../src/utils/inlineLinks.ts');
const { routeConnection, segmentCrossesRect } = await import('../src/utils/connectionRoute.ts');
const { movedInList } = await import('../src/utils/arrange.ts');
const { newWhiteboard, newWhiteboardItem, serializeWhiteboard, parseWhiteboard, isWorkspaceFilePath } = await import('../src/utils/whiteboard.ts');
const { notePreviewText, fileCardName } = await import('../src/WhiteboardFileCard.tsx');
const { listZip, archiveRows, formatBytes } = await import('../src/utils/zipListing.ts');
const { fileKind, fileKindLabel } = await import('../src/utils/fileTypes.ts');
const { displayEntryName } = await import('../src/utils/vault.ts');

// ---------------------------------------------------------------------------
console.log('\na doubled Enter');
{
  const editor = new Editor({ element: document.createElement('div'), extensions: [StarterKit.configure({ paragraph: false, heading: false }), ...noteBlockExtensions], content: '<p>one</p>' });
  // Enter now writes the next line of the same block, so a doubled press is
  // counted in hard line breaks inside the one paragraph.
  const paragraphs = () => {
    let breaks = 0;
    editor.state.doc.descendants((node) => { if (node.type.name === 'hardBreak') breaks++; });
    return 1 + breaks;
  };
  const enter = (init = {}) => editor.view.dom.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true, ...init }));
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  editor.commands.focus('end');
  enter();
  enter();
  check('the same press delivered twice makes one new line', paragraphs() === 2);
  await wait(DOUBLE_ENTER_MS + 40);
  enter();
  check('a second press a moment later makes another', paragraphs() === 3);
  await wait(DOUBLE_ENTER_MS + 40);
  enter();
  enter({ repeat: true });
  enter({ repeat: true });
  check('holding the key down still repeats', paragraphs() === 6);
  await wait(DOUBLE_ENTER_MS + 40);
  const before = paragraphs();
  enter();
  const late = new dom.window.Event('beforeinput', { bubbles: true, cancelable: true });
  late.inputType = 'insertParagraph';
  editor.view.dom.dispatchEvent(late);
  check('a paragraph request that follows the handled key press is dropped', late.defaultPrevented && paragraphs() === before + 1);
  editor.destroy();
}

// ---------------------------------------------------------------------------
console.log('\nfeed pages that are not articles');
{
  const joined = compactFragmentRuns(['Stars', '81,173', '+81 this week', 'Forks', '6.3k', 'Download ZIP', 'Copy'].map((text) => ({ kind: 'paragraph', text })));
  check('counters and their labels become one line', joined.length === 1 && joined[0].text === 'Stars 81,173 +81 this week · Forks 6.3k');
  check('buttons that came through as text are left out', !/Download|Copy/.test(joined[0].text));
  const prose = [{ kind: 'paragraph', text: 'A short line.' }, { kind: 'paragraph', text: 'Another one' }];
  check('ordinary short paragraphs are left alone', compactFragmentRuns(prose).length === 2);
  check('a page of nothing but buttons is not emptied', compactFragmentRuns([{ kind: 'paragraph', text: 'Share' }]).length === 1);
  const filler = 'Hoppscotch sends requests from one light app and shows the response as it arrives, with headers and timing beside it. '.repeat(3);
  const html = `<!doctype html><html><head><meta property="og:image" content="https://example.test/cards/project.jpg"></head><body><main><article>
    <img src="https://avatars.githubusercontent.com/u/1?s=64" width="48" height="48" alt="">
    <h2>How it works</h2><p>${filler}</p>
    <div><div>Clone this copy with git</div><code>git clone https://example.test/project.git</code><div>Or from the source</div><code>git clone https://github.com/example/project.git</code><a href="/a.zip">Download ZIP</a></div>
    <p>Run <code>npm install</code> and then start it. ${filler}</p>
    <ol><li>Input <strong>You</strong><ul><li>REST</li><li>GraphQL</li></ul></li><li>Output</li></ol>
    <p>${filler}</p></article></main></body></html>`;
  const { blocks, heroImage } = extractReadableArticleFromHtml(html, 'https://example.test/project', 'Project');
  const code = blocks.filter((block) => block.kind === 'code').map((block) => block.text);
  check('a command on a line of its own is shown as code', code.length === 2 && code[0] === 'git clone https://example.test/project.git');
  check('code inside a sentence stays in the sentence', blocks.some((block) => block.kind === 'paragraph' && block.text.startsWith('Run npm install and then')));
  check('the button beside a command is dropped', !blocks.some((block) => 'text' in block && /Download ZIP/.test(block.text)));
  const list = blocks.find((block) => block.kind === 'list');
  check('a list inside a list item keeps its own lines', JSON.stringify(list?.items) === JSON.stringify(['Input You', '– REST', '– GraphQL', 'Output']));
  check('a small avatar is not the lead picture; the page card is', heroImage === 'https://example.test/cards/project.jpg');
  check('stored articles are read again with the new rules', CURRENT_EXTRACTOR_VERSION >= 5);
}

// ---------------------------------------------------------------------------
console.log('\nstruck text in to-dos');
{
  const pieces = splitStruckText('buy ~~milk~~ and eggs');
  check('~~text~~ is split into plain and struck pieces', pieces.length === 3 && pieces[1].struck && pieces[1].text === 'milk' && pieces[1].start === 6);
  check('the marks stay visible while typing', splitStruckLive('a ~~b~~').map((piece) => piece.kind).join(',') === 'text,mark,struck,mark');
  check('text without a closed pair is not struck', !hasStruckText('~~open') && !hasStruckText('~~ ~~') && hasStruckText('~~x~~'));
  const on = toggleStruck('buy milk', 4, 8);
  check('the shortcut wraps the selection', on.text === 'buy ~~milk~~');
  const off = toggleStruck(on.text, on.from, on.to);
  check('and takes the marks away again', off.text === 'buy milk');
  check('Ctrl+Shift+S and Cmd+Shift+X are the shortcut', isStrikeShortcut({ key: 'S', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }) && isStrikeShortcut({ key: 'x', ctrlKey: false, metaKey: true, shiftKey: true, altKey: false }) && !isStrikeShortcut({ key: 's', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }));
  check('messages name a board without its file ending', displayEntryName('Plan.comet-whiteboard') === 'Plan' && displayEntryName('List.comet-todo') === 'List');
  check('an edgeless opens under any of its three endings, and is named Edgeless', fileKind('Board.edgeless') === 'whiteboard' && fileKind('Board.canva') === 'whiteboard' && fileKind('Board.comet-whiteboard') === 'whiteboard' && fileKindLabel('Board.edgeless') === 'Edgeless' && displayEntryName('Board.edgeless') === 'Board');
}

// ---------------------------------------------------------------------------
console.log('\nconnections go around cards');
{
  const a = { x: 0, y: 100, width: 200, height: 100 };
  const b = { x: 700, y: 100, width: 200, height: 100 };
  const wall = { x: 380, y: 60, width: 140, height: 180 };
  check('a line through a card is seen as crossing it', segmentCrossesRect({ x: 200, y: 150 }, { x: 700, y: 150 }, wall));
  check('a line that passes beside it is not', !segmentCrossesRect({ x: 200, y: 20 }, { x: 700, y: 20 }, wall));
  const free = routeConnection(a, b, []);
  check('with nothing in the way the line is the usual one', !free.routed);
  const around = routeConnection(a, b, [wall]);
  const numbers = (around.path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const points = []; for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
  check('with a card in the way the line is routed', around.routed && points.length >= 4);
  check('no corner of the route lies inside that card', points.every((point) => !(point.x > wall.x && point.x < wall.x + wall.width && point.y > wall.y && point.y < wall.y + wall.height)));
  check('it still starts and ends on the two cards', around.from.x === free.from.x && around.to.x === free.to.x);
  check('a card far away changes nothing', !routeConnection(a, b, [{ x: 380, y: 900, width: 140, height: 100 }]).routed);
}

// ---------------------------------------------------------------------------
console.log('\nreordering by drag');
{
  const list = ['a', 'b', 'c', 'd'];
  check('an item dropped after a later one lands behind it', movedInList(list, 0, 2, true).join('') === 'bcad');
  check('an item dropped before an earlier one lands in front of it', movedInList(list, 3, 1, false).join('') === 'adbc');
  check('dropping an item on itself changes nothing', movedInList(list, 1, 1, true).join('') === 'abcd');
  check('the list given is not changed', list.join('') === 'abcd');
  const css = readFileSync('src/index.css', 'utf8');
  check('neighbours slide aside with a transition, unless motion is reduced', /data-arranging/.test(css) && /prefers-reduced-motion/.test(css));
}

// ---------------------------------------------------------------------------
console.log('\nfiles on a whiteboard');
{
  const board = newWhiteboard();
  check('a board without file cards keeps the older format number', JSON.parse(serializeWhiteboard(board)).version < 6);
  const card = newWhiteboardItem('file', 40, 40);
  card.text = 'Projects/Plan.md';
  board.items.push(card);
  const saved = serializeWhiteboard(board);
  check('a board with a file card is saved as version 6', JSON.parse(saved).version === 6);
  const again = parseWhiteboard(saved);
  check('and opens again with the card pointing at the same file', again?.items[0]?.type === 'file' && again.items[0].text === 'Projects/Plan.md');
  check('a place inside the workspace is accepted', isWorkspaceFilePath('Notes.md') && isWorkspaceFilePath('A/B/C.pdf'));
  check('a way out of the workspace is refused', !isWorkspaceFilePath('../secret.md') && !isWorkspaceFilePath('/etc/passwd') && !isWorkspaceFilePath('C:\\Users\\x.md') && !isWorkspaceFilePath(''));
  const escaped = JSON.parse(saved); escaped.items[0].text = '../../outside.md';
  check('a board whose card points outside is not opened', parseWhiteboard(JSON.stringify(escaped)) === null);
  const preview = notePreviewText('# Title\n\nSome **bold** text with a [link](https://example.test).\n\n- [ ] task\n');
  check('the note preview is plain text', /Some bold text with a link/.test(preview) && !/[*#\]]|https:/.test(preview));
  check('the card shows the name without the ending', fileCardName('Plan.comet-todo') === 'Plan');
}

// ---------------------------------------------------------------------------
console.log('\ncompressed folders');
{
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const u32 = (n) => [...u16(n & 0xffff), ...u16((n >>> 16) & 0xffff)];
  const zip = (files) => {
    const local = []; const central = []; let offset = 0;
    for (const [name, content] of files) {
      const nameBytes = [...Buffer.from(name, 'utf8')];
      const raw = Buffer.from(content, 'utf8');
      const packed = name.endsWith('/') ? Buffer.alloc(0) : deflateRawSync(raw);
      const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x800), ...u16(name.endsWith('/') ? 0 : 8), ...u16(0), ...u16(0), ...u32(0), ...u32(packed.length), ...u32(raw.length), ...u16(nameBytes.length), ...u16(0), ...nameBytes, ...packed];
      central.push(0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x800), ...u16(name.endsWith('/') ? 0 : 8), ...u16(0), ...u16(0), ...u32(0), ...u32(packed.length), ...u32(raw.length), ...u16(nameBytes.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nameBytes);
      local.push(...head); offset += head.length;
    }
    const end = [0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(central.length), ...u32(offset), ...u16(0)];
    return Uint8Array.from([...local, ...central, ...end]);
  };
  const bytes = zip([['Photos/2024/a.jpg', 'x'.repeat(5000)], ['Photos/b.png', 'y'.repeat(120)], ['readme.txt', 'hello'], ['Docs/', ''], ['Docs/Übersicht.md', '# hi']]);
  let asked = 0;
  const read = async (start, end) => { asked += end - start; return bytes.slice(start, end); };
  const listing = await listZip(read, bytes.length);
  check('the list of a ZIP is read from its index', listing.total === 5 && listing.entries.length === 5 && listing.unpacked === 5129);
  check('only the index is read, not the contents', asked < bytes.length * 2 && asked > 0);
  check('names outside ASCII survive', listing.entries.some((entry) => entry.path === 'Docs/Übersicht.md'));
  const rows = archiveRows(listing.entries);
  check('rows are a folder tree: folders first, each file under its folder', rows.map((row) => `${row.depth}${row.name}`).join('|') === '0Docs|1Übersicht.md|0Photos|12024|2a.jpg|1b.png|0readme.txt');
  check('folders the archive only implies are added', rows.filter((row) => row.folder).length === 3);
  let refused = '';
  try { await listZip(async (start, end) => Uint8Array.from({ length: end - start }, () => 7), 400); } catch (error) { refused = String(error?.message ?? error); }
  check('a file that is not a ZIP is refused with a message', refused.length > 0);
  check('sizes read as people write them', formatBytes(0) === '0 bytes' && formatBytes(120) === '120 bytes' && /KB$/.test(formatBytes(5000)) && /MB$/.test(formatBytes(5 * 1024 * 1024)));
  check('archives are a kind of their own', ['a.zip', 'b.7z', 'c.RAR', 'd.tar.gz', 'e.tgz'].every((name) => fileKind(name) === 'archive') && fileKind('note.md') !== 'archive');
  check('and are called compressed folders', /compressed folder/i.test(fileKindLabel('a.zip')));
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
