/**
 * Comet Mobile: what is read from the web, and what is kept of the calendar
 * and the feeds. A feed is text a stranger wrote, so the checks here are
 * mostly about what does NOT get through.
 */
import { JSDOM } from 'jsdom';
import { articleBlocks, discoverFeed, fetchFeed, marked, parseFeed, plainText, readKept, saveKept, webAddress, withFetched, withoutOthers, NOTHING_KEPT } from '../src/feedReader.ts';
import { MAX_FEEDS, readEvents, readFeeds, removeEvent, removeFeed, saveEvent, saveFeed } from '../src/stores.ts';
import { normalizeFeedUrl } from '../../shared/ts/feedAddress.ts';
import { back, historySteps, atTab, tabOf, START, pushList, openDetail } from '../src/nav.ts';

let failures = 0;
const check = (name, ok) => { if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const memory = (room = Infinity) => { const held = new Map(); return { getItem: (key) => (held.has(key) ? held.get(key) : null), setItem: (key, value) => { if (String(value).length > room) throw new Error('no room'); held.set(key, String(value)); }, held }; };
globalThis.DOMParser = new JSDOM('').window.DOMParser;

console.log('\nreading a feed');
{
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>The  Daily &amp; Co</title><link>https://site.example/</link>
    <item><title>First &lt;b&gt;post&lt;/b&gt;</title><link>/posts/1</link><guid>id-1</guid><pubDate>Tue, 03 Mar 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Short &lt;i&gt;text&lt;/i&gt;.&lt;/p&gt;</description><content:encoded><![CDATA[<p>The whole text.</p>]]></content:encoded></item>
    <item><title>Second</title><link>javascript:alert(1)</link><guid>id-2</guid><description>Plain</description></item>
    <item><description>Only a description here, no title at all.</description><link>https://site.example/posts/3</link></item></channel></rss>`;
  const feed = parseFeed(rss, 'https://site.example/feed.xml');
  check('RSS: the title, the site, and every item', feed?.title === 'The Daily & Co' && feed.siteUrl === 'https://site.example/' && feed.articles.length === 3);
  const [first, second, third] = feed.articles;
  check('a title is plain text, whatever marks the site put in it', first.title === 'First post' && first.summary === 'Short text.' && first.html === '<p>The whole text.</p>');
  check('a link is made whole from the feed\'s address', first.link === 'https://site.example/posts/1' && first.date === Date.parse('2026-03-03T10:00:00Z'));
  check('a link that is not a web address is dropped', second.link === '' && second.date === 0);
  check('an item without a title is named by its text', third.title.startsWith('Only a description here'));
  check('the same item has the same id each time it is fetched, and items differ', parseFeed(rss, 'https://site.example/feed.xml').articles[0].id === first.id && new Set(feed.articles.map((item) => item.id)).size === 3);

  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom site</title><link rel="self" href="https://a.example/atom.xml"/><link rel="alternate" href="https://a.example/"/>
    <entry><title type="html">An &amp;amp; entry</title><link rel="alternate" href="https://a.example/e1"/><id>tag:a.example,2026:1</id><updated>2026-03-01T08:00:00Z</updated><summary>Sum</summary><content type="html">&lt;p&gt;Body&lt;/p&gt;</content></entry></feed>`;
  const parsedAtom = parseFeed(atom, 'https://a.example/atom.xml');
  check('Atom: the site is the alternate link, not the feed itself', parsedAtom?.title === 'Atom site' && parsedAtom.siteUrl === 'https://a.example/' && parsedAtom.articles[0].link === 'https://a.example/e1' && parsedAtom.articles[0].date === Date.parse('2026-03-01T08:00:00Z') && parsedAtom.articles[0].html.includes('Body'));

  const json = JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title: 'J', home_page_url: 'https://j.example/', items: [{ id: '1', url: 'https://j.example/1', title: 'One', content_html: '<p>Hi</p>', date_published: '2026-02-01T00:00:00Z', image: 'https://j.example/p.png' }] });
  const parsedJson = parseFeed(json, 'https://j.example/feed.json');
  check('JSON Feed', parsedJson?.title === 'J' && parsedJson.articles.length === 1 && parsedJson.articles[0].title === 'One' && parsedJson.articles[0].image === 'https://j.example/p.png');

  check('what is not a feed is not taken for one', parseFeed('<html><body><p>A page</p></body></html>', 'https://x.example/') === null && parseFeed('{"a":1}', 'https://x.example/') === null && parseFeed('', 'https://x.example/') === null);
  const many = `<rss><channel><title>Many</title>${Array.from({ length: 90 }, (_, index) => `<item><title>T${index}</title><guid>${index}</guid></item>`).join('')}</channel></rss>`;
  check('a feed with very many items gives the first forty', parseFeed(many, 'https://m.example/f').articles.length === 40);

  check('a page says where its feed is', discoverFeed('<html><head><link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>', 'https://p.example/blog/') === 'https://p.example/feed.xml' && discoverFeed('<html><head></head></html>', 'https://p.example/') === '' && discoverFeed('<link rel="alternate" type="application/atom+xml" href="javascript:alert(1)">', 'https://p.example/') === '');

  const pages = { 'https://p.example/': { finalUrl: 'https://www.p.example/', contentType: 'text/html', body: '<link rel="alternate" type="application/rss+xml" href="/feed.xml">' }, 'https://www.p.example/feed.xml': { finalUrl: 'https://www.p.example/feed.xml', contentType: 'application/rss+xml', body: many } };
  const asked = [];
  const device = { fetchText: async (url) => { asked.push(url); if (!pages[url]) throw new Error('not there'); return pages[url]; } };
  const found = await fetchFeed(device, 'https://p.example/');
  check('following a site: its page is asked for the feed, from where the page really is', found.url === 'https://www.p.example/feed.xml' && found.feed.title === 'Many' && asked.join() === 'https://p.example/,https://www.p.example/feed.xml');
  const none = await fetchFeed({ fetchText: async (url) => ({ finalUrl: url, contentType: 'text/html', body: '<p>nothing</p>' }) }, 'https://q.example/').then(() => '', (error) => error.message);
  check('a site without a feed says so', none === 'No feed was found at that address.');
  check('addresses are tidied the way the desktop tidies them', normalizeFeedUrl('example.com') === normalizeFeedUrl('https://example.com') && normalizeFeedUrl('not an address') === null && normalizeFeedUrl('javascript:alert(1)') === null);
}

console.log('\nan article is never drawn as the site wrote it');
{
  const base = 'https://s.example/posts/1';
  const blocks = articleBlocks(`<h1>Head</h1><p onclick="steal()">Some <b>bold</b>, <em>slanted</em> and <code>code</code> with a <a href="/next" onclick="x()">link</a>.</p>
    <script>alert(1)</script><style>p{display:none}</style><iframe src="https://evil.example"></iframe><form action="/x"><input name="a"></form><svg><script>1</script></svg>
    <ul><li>One</li><li>Two</li></ul><ol><li>A</li></ol><blockquote><p>Said</p></blockquote><pre>line 1\n  line 2</pre><hr>
    <img src="/pic.png" alt="A  picture"><img src="https://t.example/count.gif" width="1" height="1"><img src="javascript:alert(1)"><img src="data:image/png;base64,AAAA">
    <a href="javascript:alert(1)">bad</a> <a href="data:text/html,<script>1</script>">worse</a>`, base);
  const texts = blocks.filter((block) => block.kind === 'text');
  const all = JSON.stringify(blocks);
  check('scripts, styles, frames and forms leave nothing behind', !all.includes('alert') && !all.includes('display:none') && !all.includes('evil.example') && !all.includes('steal'));
  check('only text, pieces of code, pictures and rules come out', blocks.every((block) => ['text', 'pre', 'image', 'rule'].includes(block.kind)) && blocks.every((block) => Object.keys(block).every((key) => ['kind', 'level', 'quote', 'bullet', 'runs', 'text', 'src', 'alt'].includes(key))));
  check('a heading, and marks inside a paragraph', texts[0].level === 2 && texts[0].runs[0].text === 'Head' && texts[1].runs.some((run) => run.bold && run.text === 'bold') && texts[1].runs.some((run) => run.italic && run.text === 'slanted') && texts[1].runs.some((run) => run.code && run.text === 'code'));
  check('a link is a whole web address', texts[1].runs.find((run) => run.href)?.href === 'https://s.example/next');
  check('a link that is not a web address is plain text', texts.flatMap((block) => block.runs).filter((run) => run.text === 'bad' || run.text === 'worse').every((run) => !run.href));
  check('list items keep their marks, quotes are quotes', texts.filter((block) => block.bullet).map((block) => `${block.bullet}${block.runs[0].text}`).join() === '•One,•Two,1.A' && texts.find((block) => block.quote)?.runs[0].text === 'Said');
  check('code keeps its lines', blocks.find((block) => block.kind === 'pre')?.text === 'line 1\n  line 2' && blocks.some((block) => block.kind === 'rule'));
  const pictures = blocks.filter((block) => block.kind === 'image');
  check('a picture is a web address; a counting dot, a script and a data address are not pictures', pictures.length === 1 && pictures[0].src === 'https://s.example/pic.png' && pictures[0].alt === 'A picture');
  check('nothing at all gives nothing', articleBlocks('', base).length === 0 && articleBlocks('   ', base).length === 0);
  check('text is plain', plainText('<p>a <b>b</b>&amp;c</p>') === 'a b&c' && plainText('no marks') === 'no marks');
  check('two paragraphs are not run together into one word', plainText('<p>One.</p><h2>Two</h2><ul><li>three</li><li>four</li></ul>line<br>next') === 'One. Two three four line next');
  check('only http and https are web addresses', webAddress('/a', 'https://x.example/b/') === 'https://x.example/a' && webAddress('file:///etc/passwd', '') === '' && webAddress('javascript:1', 'https://x.example') === '' && webAddress('', 'https://x.example') === '');
}

console.log('\nwhat is kept of the articles on this device');
{
  const article = (id, feed, date, html = '<p>x</p>') => ({ id, feed, title: id, link: '', date, summary: '', html, image: '' });
  let kept = withFetched(NOTHING_KEPT, 'f1', [article('a', 'f1', 3), article('b', 'f1', 2)], 100);
  kept = { ...kept, read: marked(kept.read, 'a', true), saved: marked(kept.saved, 'b', true) };
  kept = withFetched(kept, 'f1', [article('c', 'f1', 4), article('a', 'f1', 3, '')], 200);
  check('fetched again: new ones are added, read and saved marks stay, the text fetched before stays', kept.articles.map((item) => item.id).sort().join() === 'a,b,c' && kept.read.join() === 'a' && kept.saved.join() === 'b' && kept.articles.find((item) => item.id === 'a').html === '<p>x</p>' && kept.fetched.f1 === 200);
  const flood = withFetched(kept, 'f1', Array.from({ length: 60 }, (_, index) => article(`n${index}`, 'f1', 1000 + index)), 300);
  check('only the newest are kept, and a saved one however old', flood.articles.length === 41 && flood.articles.some((item) => item.id === 'b') && !flood.articles.some((item) => item.id === 'a') && flood.read.length === 0);
  kept = withFetched(kept, 'f2', [article('z', 'f2', 9)], 300);
  const fewer = withoutOthers(kept, ['f2']);
  check('a feed no longer followed takes its articles with it', fewer.articles.map((item) => item.id).join() === 'z' && fewer.read.length === 0 && fewer.saved.length === 0 && Object.keys(fewer.fetched).join() === 'f2' && withoutOthers(fewer, ['f2']) === fewer);
  check('marking twice is marking once', marked(marked([], 'a', true), 'a', true).join() === 'a' && marked(['a', 'b'], 'a', false).join() === 'b');
  const store = memory();
  saveKept('W', kept, store);
  check('it is there next time', JSON.stringify(readKept('W', store)) === JSON.stringify(kept) && readKept('Other', store) === NOTHING_KEPT);
  store.held.set('comet-mobile:articles:v1:W', '{broken');
  check('what can\'t be read is nothing, not a failure', readKept('W', store) === NOTHING_KEPT);
  const big = withFetched(NOTHING_KEPT, 'f', Array.from({ length: 30 }, (_, index) => article(`a${index}`, 'f', index, 'x'.repeat(2000))), 1);
  const tight = memory(40_000);
  saveKept('W', big, tight);
  const back = readKept('W', tight);
  check('with little room the text of the older ones goes first, never the list', back.articles.length === 30 && back.articles.filter((item) => item.html).length === 15 && back.articles.find((item) => item.id === 'a29').html.length === 2000 && back.articles.find((item) => item.id === 'a0').html === '');
}

console.log('\nthe calendar and the feeds of a workspace');
{
  const store = memory();
  check('a workspace with nothing kept has no events and no feeds', readEvents('W', store)?.length === 0 && readFeeds('W', store)?.length === 0);
  check('an event is kept', saveEvent('W', { id: 'e1', title: 'Dentist', date: '2026-03-04', time: '14:30', notes: '' }, store) && readEvents('W', store).map((event) => `${event.title} ${event.date} ${event.time}`).join() === 'Dentist 2026-03-04 14:30');
  check('one that is not an event is refused', !saveEvent('W', { id: 'e2', title: 'Bad', date: '2026-13-40', time: '', notes: '' }, store) && readEvents('W', store).length === 1);
  saveEvent('W', { id: 'e1', title: 'Dentist, moved', date: '2026-03-05', time: '', notes: 'n' }, store);
  check('changing one keeps it one', readEvents('W', store).length === 1 && readEvents('W', store)[0].title === 'Dentist, moved' && readEvents('Other', store).length === 0);
  check('it is kept as one record for each event, the shape the workspace\'s calendar file is merged from', JSON.parse(store.held.get('comet-mobile:calendar:v1:W'))['event:e1']?.title === 'Dentist, moved');
  check('an event is removed', removeEvent('W', 'e1', store) && readEvents('W', store).length === 0 && !('event:e1' in JSON.parse(store.held.get('comet-mobile:calendar:v1:W'))));

  const feed = (url, name) => ({ url, name, siteUrl: '', color: '' });
  check('feeds are kept in the order they were followed', saveFeed('W', feed('https://b.example/f', 'B'), store) && saveFeed('W', feed('https://a.example/f', 'A'), store) && readFeeds('W', store).map((item) => item.name).join() === 'B,A');
  saveFeed('W', feed('https://b.example/f', 'B renamed'), store);
  check('renaming one keeps its place', readFeeds('W', store).map((item) => item.name).join() === 'B renamed,A');
  check('one is let go', removeFeed('W', 'https://b.example/f', store) && readFeeds('W', store).map((item) => item.name).join() === 'A');
  const full = memory();
  for (let index = 0; index < MAX_FEEDS; index++) saveFeed('W', feed(`https://f${index}.example/f`, `F${index}`), full);
  check('there is an end to how many are followed', readFeeds('W', full).length === MAX_FEEDS && !saveFeed('W', feed('https://one-more.example/f', 'More'), full) && readFeeds('W', full).length === MAX_FEEDS);
  store.held.set('comet-mobile:feeds:v1:Broken', '{nope');
  check('what can\'t be read is said to be unreadable, never taken for empty', readFeeds('Broken', store) === null && !saveFeed('Broken', feed('https://x.example/f', 'X'), store));
}

console.log('\nthe parts of the app, and the way back');
{
  const tools = atTab('tools');
  check('each part begins at its own first page', tabOf(tools) === 'tools' && tabOf(START) === 'home' && tabOf(atTab('notes')) === 'notes' && tabOf(pushList(atTab('notes'), { kind: 'brain', workspace: 'W' })) === 'notes' && tabOf(pushList(atTab('feeds'), { kind: 'articles', feed: '' })) === 'feeds');
  check('back from the first page of another part leads home; from home it stays', JSON.stringify(back(tools, false)) === JSON.stringify(START) && back(START, false) === START);
  const open = openDetail(tools, { kind: 'tool', tool: 'calculator' }).nav;
  check('back closes what is open first', JSON.stringify(back(open, false)) === JSON.stringify(tools));
  check('the steps of history: none at home, one more in another part', historySteps(START) === 0 && historySteps(tools) === 1 && historySteps(open) === 2 && historySteps(pushList(atTab('notes'), { kind: 'folder', workspace: 'W', folder: '' })) === 2);
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
