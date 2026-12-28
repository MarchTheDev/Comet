/**
 * Comet 1.1, third round: pages that present a thing instead of telling a
 * story (read as articles they were noise), files on a whiteboard shown as an
 * icon or as a box, pictures given room, and files opened from outside Comet.
 */
import { JSDOM } from 'jsdom';

let failures = 0;
const check = (name, ok) => {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}`);
  }
};

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'https://comet-v11c.test/' });
for (const key of ['window', 'document', 'Node', 'HTMLElement', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent']) globalThis[key] = dom.window[key] ?? dom.window;
globalThis.window = dom.window;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const { extractReadableArticleFromHtml, tidyCatalogPage, isRunningText, textWithGaps, CURRENT_EXTRACTOR_VERSION } = await import('../src/utils/rss.ts');
const { newWhiteboard, newWhiteboardItem, serializeWhiteboard, parseWhiteboard, pictureCardSize, FILE_ICON_SIZE } = await import('../src/utils/whiteboard.ts');
const { workspaceOfFile, samePath, folderOfFile } = await import('../src/utils/openedFiles.ts');
const { movedInList } = await import('../src/utils/arrange.ts');

// ---------------------------------------------------------------------------
console.log('\na page that presents a repository, read as an article');
// The page as a site built from boxes writes it: no <p>, no spaces between boxes, buttons everywhere.
const html = `<!doctype html><html><head><title>apple/foundationdb</title><meta property="og:image" content="https://bestgithubrepositories.com/storage/cards/apple_foundationdb.jpg"></head><body>
<header><nav><a href="/">Best GitHub Repos</a><a href="/categories">Categories</a><button>Search</button></nav></header>
<main><div class="hero"><img src="https://avatars.githubusercontent.com/apple?s=96"><h1>FoundationDB: the open source, distributed, transactional key-value store</h1>
<div class="crumbs"><a href="/owners/apple">apple</a><a href="/apple/foundationdb">foundationdb</a></div>
<div class="meta"><a href="/categories/databases">Databases</a><span>Mirror of <a href="https://github.com/apple/foundationdb">github.com/apple/foundationdb</a></span></div>
<div class="stats"><div><span>Stars</span><span>16,945</span></div><div><span>Forks</span><span>1.6k</span></div><div><span>Contributors</span><span>319</span></div></div>
<div class="clone"><button>main</button><button>Clone</button><div class="pop"><span>Clone this copy with git</span><div class="cmd"><code>git clone https://bestgithubrepositories.com/apple/foundationdb.git</code><button>Copy</button></div><span>Or from the source</span><div class="cmd"><code>git clone https://github.com/apple/foundationdb.git</code><button>Copy</button></div><a href="/apple/foundationdb/archive/main.zip">Download ZIP</a></div></div></div>
<div class="section"><h2>How it works</h2><div class="lead">Data across many servers is hard. <strong>ACID transactions cluster-wide.</strong></div><div class="body">Your application talks to FoundationDB through one of its language bindings. Data is stored as ordered keys and values spread across a cluster of commodity servers, and reads and writes run inside ACID transactions, so a group of changes either commits fully or not at all.</div>
<div class="explainer"><div><span>10-second explainer</span><a href="/storage/explainers/apple_foundationdb.gif">Download GIF</a></div><div class="flow"><div><span>Input</span><strong>Your app</strong><span>Reads</span><span>Writes</span><span>Bindings</span></div><div><span>Inside foundationdb</span><div><span>1</span><span>open a transaction</span></div><div><span>2</span><span>read and write keys</span></div><div><span>3</span><span>commit all or nothing</span></div></div><div><span>Output</span><strong>Cluster</strong><span>Ordered keys</span><span>Structured</span><span>ACID</span></div></div></div>
<div class="try"><span>Try it</span><code>cmake -G Ninja &lt;FDB_SOURCE_DIR&gt;</code><button>Copy</button></div>
<div class="why"><span>Why it was picked</span><blockquote>FoundationDB is a distributed database designed to handle large volumes of structured data across clusters of commodity servers.</blockquote><div><strong>FoundationDB:</strong></div><ul><li>It organizes data as an ordered key-value store and employs ACID transactions for all operations.</li><li>It is especially well-suited for read/write workloads, but also has excellent performance for write-intensive workloads.</li><li>Users interact with the database using API language bindings.</li></ul><blockquote>Developers interested in using FoundationDB can get started by downloading and installing a binary package.</blockquote></div></div>
<div class="section"><h2>Repository stats</h2><span>As of 20 Dec 2026</span><div class="grid"><div><span>Stars</span><span>16,945</span><span>+19 this week</span></div><div><span>Forks</span><span>1.6k</span></div><div><span>Contributors</span><span>319</span></div><div><span>Last release</span><span>7.4.8</span><span>24 Sep 2026</span></div></div>
<h3>Star momentum</h3><div class="grid"><div><span>Since yesterday</span><span>+0</span></div><div><span>This week</span><span>+19</span></div><div><span>This month</span><span>+92</span></div></div><div>+565 stars since 24 June 2026, from 16,380 to 16,945. Daily counts from the GitHub API.</div>
<h3>On GitHub Trending</h3><div>Trended on <strong>1</strong> day since we started tracking. Best place: <strong>#18</strong> in C++ (daily list, 20 Dec 2026). Last seen 20 Dec 2026. <a href="/github-trending">GitHub Trending history</a></div>
<h3>Languages</h3><ul><li><a href="/languages/cpp">C++ language</a><span>65.1%</span></li><li><a href="/languages/c">C language</a><span>19.1%</span></li><li><a href="/languages/python">Python language</a><span>6.1%</span></li></ul>
<h3>AI in this repo</h3><table><thead><tr><th>AI tool</th><th>Co-authored commits</th></tr></thead><tbody><tr><td>Copilot</td><td>6</td></tr><tr><td>Claude</td><td>5</td></tr></tbody></table></div>
<div class="section"><h2>Discussed on Hacker News</h2><span>4 posts</span><ul><li><a href="https://news.ycombinator.com/item?id=46191763">Flow: Actor-based language for C++, used by FoundationDB</a><span>189 points</span><span>53 comments</span><span>8 Dec 2025</span></li><li><a href="https://news.ycombinator.com/item?id=41702491">FoundationDB – open-source, distributed, transactional key-value store</a><span>2 points</span><span>0 comments</span><span>30 Sep 2024</span></li></ul></div>
</main><footer><a href="/about">About</a><a href="/feed.xml">RSS</a></footer></body></html>`;

{
  const result = extractReadableArticleFromHtml(html, 'https://bestgithubrepositories.com/apple/foundationdb', 'apple/foundationdb: FoundationDB is a distributed database', '');
  const blocks = result.blocks;
  const texts = blocks.map((block) => block.text ?? (block.items ?? []).join(' | '));
  const all = texts.join('\n');
  check('the extractor version went up, so stored articles are read again', CURRENT_EXTRACTOR_VERSION >= 6);
  check('no clone command is left', !blocks.some((block) => block.kind === 'code' && /git clone/.test(block.text)));
  check('no caption of the clone box is left', !/Clone this copy|Or from the source|Download ZIP|Download GIF/.test(all));
  check('no button is left as text', !texts.some((text) => /^(Copy|Clone|main|Search)$/.test(text.trim())));
  check('the breadcrumb and the category line are gone', !/^apple foundationdb$/m.test(all) && !/Mirror of/.test(all));
  check('the diagram drawn with boxes is gone', !/Input Your app|open a transaction|Ordered keys/.test(all));
  check('the counters at the top are not repeated', (all.match(/Stars 16,945/g) ?? []).length === 1);
  check('the counters are one line', texts.some((text) => /Stars 16,945 \+19 this week · Forks 1\.6k · Contributors 319/.test(text)));
  check('the real paragraphs are kept', /Your application talks to FoundationDB/.test(all) && /Data across many servers is hard\./.test(all));
  check('"Why it was picked" became a heading', blocks.some((block) => block.kind === 'heading' && block.text === 'Why it was picked'));
  check('the quotation and the list under it are kept', blocks.some((block) => block.kind === 'quote' && /distributed database designed/.test(block.text)) && blocks.some((block) => block.kind === 'list' && block.items.length === 3));
  check('"FoundationDB:" still introduces its list', texts.includes('FoundationDB:'));
  check('a heading left with nothing under it is gone', !blocks.some((block) => block.kind === 'heading' && block.text === 'Languages'));
  check('the table is kept', blocks.some((block) => block.kind === 'table' && block.rows.length === 2));
  check('boxes side by side are read with spaces between them', /used by FoundationDB 189 points 53 comments 8 Dec 2025/.test(all));
  check('the first thing read is a heading or a paragraph, not furniture', blocks[0].kind === 'heading' && blocks[0].text === 'How it works');
}

console.log('\nrunning text and furniture');
check('a sentence is running text', isRunningText('Your application talks to FoundationDB through one of its language bindings.'));
check('a sentence with figures is running text', isRunningText('+565 stars since 24 June 2026, from 16,380 to 16,945. Daily counts from the GitHub API.'));
check('a label is not', !isRunningText('Why it was picked'));
check('counters are not', !isRunningText('Stars 16,945 Forks 1.6k Contributors 319 main Clone Clone this copy with git'));
check('boxes run together are not', !isRunningText('Stars16,945Forks1.6kContributors319mainCloneClone this copy with git and more of the same here.'));
check('a line of capitalised labels is not', !isRunningText('Input Your App Reads Writes Bindings Output Cluster Ordered Keys Structured.'));

console.log('\nan ordinary article is left alone');
{
  const article = [
    { kind: 'heading', level: 2, text: 'Getting the source' },
    { kind: 'paragraph', text: 'First, clone the repository to your machine. It takes a minute on a slow line.' },
    { kind: 'code', text: 'git clone https://example.test/project.git' },
    { kind: 'paragraph', text: 'Step two' },
    { kind: 'paragraph', text: 'Then build it with the usual command, and wait for the tests to finish.' },
    { kind: 'paragraph', text: 'That is all there is to it; the rest of this article explains why it works.' },
  ];
  check('nothing is removed from an article that only mentions a clone command', tidyCatalogPage(article) === article);
  const plain = [{ kind: 'paragraph', text: 'One.' }, { kind: 'paragraph', text: 'Two.' }];
  check('a short page without counters is untouched', tidyCatalogPage(plain) === plain);
}

console.log('\ntext of boxes that touch');
{
  const el = dom.window.document.createElement('div');
  el.innerHTML = '<a href="#">A title</a><span>189 points</span><span>53 comments</span>';
  check('a space is put where two boxes met', textWithGaps(el) === 'A title 189 points 53 comments');
  el.innerHTML = '<span class="dropcap">O</span>nce upon a time, H<sub>2</sub>O and <b>bo</b>ld.';
  check('a drop cap, a lowered figure and bold inside a word stay joined', textWithGaps(el) === 'Once upon a time, H2O and bold.');
  el.innerHTML = '<span>Already</span> <span>spaced</span>';
  check('no second space is added', textWithGaps(el) === 'Already spaced');
}

// ---------------------------------------------------------------------------
console.log('\nfile cards: an icon or a box');
{
  const board = newWhiteboard();
  const card = { ...newWhiteboardItem('file', 40, 40), text: 'Notes/Plan.md' };
  check('a new file card is an icon, at an icon\'s size', card.view === 'icon' && card.width === FILE_ICON_SIZE.width && card.height === FILE_ICON_SIZE.height);
  board.items.push(card, { ...newWhiteboardItem('file', 300, 40), text: 'Photo.png', view: 'preview', width: 420, height: 340 });
  const saved = serializeWhiteboard(board);
  const read = parseWhiteboard(saved);
  check('the choice is saved and read back', !!read && read.items[0].view === 'icon' && read.items[1].view === 'preview' && read.items[1].width === 420);
  const data = JSON.parse(saved);
  check('the board is saved in the format that knows file cards', data.version === 6);
  const older = JSON.parse(saved);
  for (const item of older.items) delete item.view;
  older.items[0].width = 260; older.items[0].height = 200;
  const fromOlder = parseWhiteboard(JSON.stringify(older));
  check('a file card saved before the choice existed opens as an icon', !!fromOlder && fromOlder.items[0].view === 'icon' && fromOlder.items[0].width === FILE_ICON_SIZE.width && fromOlder.items[0].height === FILE_ICON_SIZE.height);
  const wrong = JSON.parse(saved);
  wrong.items[0].view = 'window';
  check('an unknown view is refused', parseWhiteboard(JSON.stringify(wrong)) === null);
  const onText = JSON.parse(saved);
  onText.items.push({ ...JSON.parse(JSON.stringify(onText.items[0])), id: 'other', type: 'text', text: 'hello', view: 'icon' });
  check('a view on anything but a file card is refused', parseWhiteboard(JSON.stringify(onText)) === null);
}

console.log('\npictures get room');
{
  const wide = pictureCardSize(1920, 1080);
  check('a large picture is shown large, in its own shape', wide.width === 570 && Math.abs((wide.width - 10) / (wide.height - 44) - 1920 / 1080) < 0.02);
  const tall = pictureCardSize(800, 2000);
  check('a tall picture is fitted by its height', tall.height === 464 && tall.width < 200);
  const small = pictureCardSize(64, 64);
  check('a tiny picture is brought up to a size that can be made out', small.width >= 200 && small.height >= 200);
  const exact = pictureCardSize(400, 300);
  check('a medium picture is shown at its own size', exact.width === 410 && exact.height === 344);
  check('no size at all still gives a usable card', pictureCardSize(0, 0).width === 360);
  check('every size is one a board accepts', [wide, tall, small, exact].every((size) => size.width >= 160 && size.width <= 1600 && size.height >= 110 && size.height <= 1200));
}

// ---------------------------------------------------------------------------
console.log('\nfiles opened from outside Comet');
check('a file is found in the workspace that holds it', workspaceOfFile('C:\\Users\\Ann\\Notes\\Plans\\Trip.comet-whiteboard', ['D:\\Other', 'C:\\Users\\Ann\\Notes']) === 'C:\\Users\\Ann\\Notes');
check('Windows paths match whatever their case and slashes', workspaceOfFile('c:/users/ann/notes/Trip.comet-todo', ['C:\\Users\\Ann\\Notes\\']) === 'C:\\Users\\Ann\\Notes\\');
check('the innermost workspace wins', workspaceOfFile('/home/ann/notes/work/a.comet-todo', ['/home/ann/notes', '/home/ann/notes/work']) === '/home/ann/notes/work');
check('a folder that only starts the same is not the workspace', workspaceOfFile('/home/ann/notes-old/a.comet-todo', ['/home/ann/notes']) === '');
check('elsewhere case matters', workspaceOfFile('/home/ann/Notes/a.comet-todo', ['/home/ann/notes']) === '');
check('the sample workspace never claims a file', workspaceOfFile('/home/ann/a.comet-todo', ['comet-sample://vault']) === '');
check('the same file under two spellings is the same', samePath('C:\\Notes\\A.md', 'c:/notes/a.md') && !samePath('/notes/A.md', '/notes/a.md'));
check('the folder of a file', folderOfFile('C:\\Notes\\Plans\\Trip.comet-todo') === 'C:\\Notes\\Plans' && folderOfFile('/home/ann/a.md') === '/home/ann' && folderOfFile('a.md') === '');

console.log('\nfeeds and links are arranged like every other list');
check('moving the first after the last', movedInList(['a', 'b', 'c', 'd'], 0, 3, true).join('') === 'bcda');
check('moving the last before the first', movedInList(['a', 'b', 'c', 'd'], 3, 0, false).join('') === 'dabc');

console.log(failures ? `\n${failures} check(s) failed` : '\nevery check passed');
if (failures) process.exit(1);
