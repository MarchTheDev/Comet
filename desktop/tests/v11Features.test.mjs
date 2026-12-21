/**
 * Comet 1.1: feed repairs, struck to-do text, saved Markdown without stray
 * spaces, the connector dot during a resize, expand / collapse all, Brain view
 * highlighting and the window's own buttons.
 */
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';

let failures = 0;
const check = (name, ok) => {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}`);
  }
};

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  pretendToBeVisual: true,
  url: 'https://comet-v11.test/',
});
for (const key of ['window', 'document', 'localStorage', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'XMLSerializer']) {
  globalThis[key] = dom.window[key] ?? dom.window;
}
globalThis.window = dom.window;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.SVGSVGElement.prototype.createSVGPoint = function () {
  return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } };
};
dom.window.SVGSVGElement.prototype.getScreenCTM = () => ({ inverse: () => ({}) });

const { parseFeedDocument, feedUrlCandidatesFromHtml } = await import('../src/utils/rss.ts');
const { splitStruckText } = await import('../src/utils/inlineLinks.ts');
const { cleanNoteMarkdown } = await import('../../shared/ts/markdown.ts');
const { trackConnectorDots } = await import('../src/utils/connectorDot.ts');
const { desktopOs } = await import('../src/utils/windowChrome.ts');
const { WindowControls } = await import('../src/WindowControls.tsx');
const { BrainExplore, TreeExplore } = await import('../src/ExploreViews.tsx');
const css = readFileSync('src/index.css', 'utf8');

// ---------------------------------------------------------------------------
console.log('\nfeeds that used to fail');
{
  const headline = 'Free tool addresses years-old NVIDIA laptop GPU throttling issue';
  const link = 'https://videocardz.com/newz/free-tool-addresses-years-old-nvidia-laptop-gpu-throttling-issue';
  const newsFeed = (cdataEnd) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>VideoCardz.com</title><link>https://videocardz.com/</link><description>News</description>
<item><title>${headline}</title><link>${link}</link>
<description><![CDATA[<img src="https://cdn.videocardz.com/1/2026/12/FIX-850x442.webp" /><br/><br/>Keep on reading: <a href="${link}">${headline}</a>${cdataEnd}</description>
<pubDate>Sun, 20 Dec 2026 17:30:39 +0000</pubDate><guid>${link}</guid></item>
</channel></rss>`;
  let broken = null;
  try { broken = parseFeedDocument(newsFeed(']]>]]>'), 'https://videocardz.com/rss-feed'); } catch { broken = null; }
  const item = broken?.items?.[0];
  check('a feed whose text sections are closed twice still loads', !!item && item.title === headline && item.url === link);
  check('its picture is kept', !!item && /FIX-850x442\.webp$/.test(item.imageUrl ?? ''));
  check('"Keep on reading: <headline>" is not shown as the article text', !!item && !/Keep on reading/i.test(item.summary ?? '') && !/\]\]>/.test(JSON.stringify(item)));
  const fine = parseFeedDocument(newsFeed(']]>'), 'https://videocardz.com/rss-feed');
  check('the same feed written correctly reads the same', JSON.stringify(fine.items[0]) === JSON.stringify(item));

  const repoFeed = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Best GitHub Repos</title><link>https://bestgithubrepositories.com/</link><description>Repos</description>
<item><title>hoppscotch/hoppscotch: Open Source API Development Ecosystem</title><link>https://bestgithubrepositories.com/hoppscotch/hoppscotch</link><guid>https://bestgithubrepositories.com/hoppscotch/hoppscotch</guid><pubDate>Sun, 20 Dec 2026 12:00:00 +0000</pubDate><category>Developer Tools</category><description>Open Source API Development Ecosystem</description></item>
<item><title>shakacode/react_on_rails: React on Rails integrates React</title><link>https://bestgithubrepositories.com/shakacode/react_on_rails</link><guid>https://bestgithubrepositories.com/shakacode/react_on_rails</guid><pubDate>Sun, 20 Dec 2026 12:00:00 +0000</pubDate><description>React on Rails integrates React</description></item>
</channel></rss>`;
  const repos = parseFeedDocument(repoFeed, 'https://bestgithubrepositories.com/feed.xml');
  check('items that share one publication time are all kept', repos.items.length === 2 && new Set(repos.items.map((entry) => entry.guid)).size === 2);
  check('a description that only repeats the headline is not shown twice', repos.items.every((entry) => !(entry.summary ?? '').trim()));

  const candidates = feedUrlCandidatesFromHtml(
    '<html><head></head><body><a href="/about">About</a><a href="https://videocardz.com/rss-feed">RSS</a><a href="https://elsewhere.example/feed">x</a></body></html>',
    'https://videocardz.com/',
  );
  check('a site address leads to the feed that the page links to', candidates[0] === 'https://videocardz.com/rss-feed');
  check('feeds are only looked for on the same site', candidates.length <= 10 && candidates.every((url) => new URL(url).hostname === 'videocardz.com'));
  check('the usual feed addresses are tried too', candidates.includes('https://videocardz.com/feed.xml'));
}

// ---------------------------------------------------------------------------
console.log('\nstruck text in whiteboard to-dos');
{
  const pieces = splitStruckText('buy ~~milk~~ and ~~two eggs~~ today');
  check('words between ~~ are struck and the marks are hidden', pieces.map((piece) => `${piece.struck ? 'S' : 'T'}:${piece.text}`).join('|') === 'T:buy |S:milk|T: and |S:two eggs|T: today');
  check('each piece knows where its text sits in what is saved', pieces.every((piece) => 'buy ~~milk~~ and ~~two eggs~~ today'.slice(piece.start, piece.start + piece.text.length) === piece.text));
  check('an offset moves every position', splitStruckText('a ~~b~~', 10)[1].start === 14);
  check('unfinished or empty marks stay as typed', splitStruckText('~~ open').every((piece) => !piece.struck) && splitStruckText('~~~~').every((piece) => !piece.struck) && splitStruckText('a ~~ b ~~ c').every((piece) => !piece.struck));
  check('plain text is one piece', JSON.stringify(splitStruckText('plain')) === JSON.stringify([{ text: 'plain', start: 0, struck: false }]));
}

// ---------------------------------------------------------------------------
console.log('\nsaved Markdown');
{
  check('a space left at the end of a paragraph is not saved', cleanNoteMarkdown('one two \n\nthree') === 'one two\n\nthree');
  check('a space at the very end is not saved', cleanNoteMarkdown('last line ') === 'last line');
  check('a line break inside a paragraph is kept', cleanNoteMarkdown('a  \nb') === 'a  \nb');
  check('spaces inside a code block are kept', cleanNoteMarkdown('```\ncode  \n  \n```') === '```\ncode  \n  \n```');
  check('text without stray spaces is untouched', cleanNoteMarkdown('# Title\n\n- a\n- b') === '# Title\n\n- a\n- b');
}

// ---------------------------------------------------------------------------
console.log('\nconnector dot while a card is resized');
{
  const stage = document.createElement('div');
  stage.innerHTML = '<article class="whiteboard-item"><button class="todo-connect-dot"></button><span class="whiteboard-resize"></span><p class="body">text</p></article>';
  document.body.append(stage);
  const stop = trackConnectorDots(stage, '.whiteboard-item', { resizeHandles: '.whiteboard-resize' });
  const pointer = (type) => new dom.window.MouseEvent(type, { bubbles: true, button: 0 });
  stage.querySelector('.body').dispatchEvent(pointer('pointerdown'));
  check('pressing inside a card does not hide the dot', !stage.classList.contains('is-resizing-card'));
  dom.window.dispatchEvent(pointer('pointerup'));
  stage.querySelector('.whiteboard-resize').dispatchEvent(pointer('pointerdown'));
  check('the dot is put away while a resize handle is held', stage.classList.contains('is-resizing-card'));
  dom.window.dispatchEvent(pointer('pointerup'));
  check('and comes back when the handle is let go', !stage.classList.contains('is-resizing-card'));
  stage.querySelector('.whiteboard-resize').dispatchEvent(pointer('pointerdown'));
  stop();
  check('stopping the tracker clears the state', !stage.classList.contains('is-resizing-card'));
  check('the hidden state has a style', /\.todo-canvas\.is-resizing-card \.todo-connect-dot \{[^}]*opacity: 0/.test(css));
  stage.remove();
}

// ---------------------------------------------------------------------------
console.log('\nexpand all and collapse all');
const root = createRoot(document.getElementById('root'));
const event = (type, options = {}) => new dom.window.MouseEvent(type, { bubbles: true, button: 0, ...options });
const fire = async (element, e) => act(async () => element.dispatchEvent(e));
const button = (label) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === label);
const vault = 'comet-sample://vault';
const deep = { name: 'Deep.md', path: `${vault}/A/B/Deep.md`, kind: 'file', children: [] };
const inner = { name: 'B', path: `${vault}/A/B`, kind: 'folder', children: [deep] };
const outer = { name: 'A', path: `${vault}/A`, kind: 'folder', children: [inner] };
const loose = { name: 'Loose.md', path: `${vault}/Loose.md`, kind: 'file', children: [] };
const common = { vault, name: 'Workspace', onOpen() {}, onActivate() {}, onClearSelection() {}, selectedPaths: new Set() };
{
  await act(async () => root.render(React.createElement(TreeExplore, { ...common, tree: [outer, loose], dropIndicator: null, dropGroup: '', onDragStart() {}, onDragOverNode() {}, onDropNode() {} })));
  check('Tree view has both buttons', !!button('Expand all') && !!button('Collapse all'));
  await fire(button('Expand all'), event('click'));
  check('Expand all opens every folder, however deep', !!document.querySelector(`[data-map-path="${deep.path}"]`) && !!document.querySelector(`[data-map-path="${loose.path}"]`));
  check('with everything open, Expand all has nothing left to do', button('Expand all').disabled && !button('Collapse all').disabled);
  await fire(button('Collapse all'), event('click'));
  check('Collapse all closes every folder', !document.querySelector(`[data-map-path="${outer.path}"]`) && button('Collapse all').disabled && !button('Expand all').disabled);
}
{
  await act(async () => root.render(React.createElement(BrainExplore, { ...common, entries: [outer, inner, deep, loose] })));
  const shown = () => [...document.querySelectorAll('[data-graph-path]')].map((node) => node.getAttribute('data-graph-path'));
  check('Brain view starts with folders closed', !shown().includes(deep.path) && shown().includes(outer.path));
  await fire(button('Expand all'), event('click'));
  check('Expand all reveals what is inside every folder', shown().includes(inner.path) && shown().includes(deep.path));
  await fire(button('Collapse all'), event('click'));
  check('Collapse all hides it again', !shown().includes(inner.path) && !shown().includes(deep.path) && shown().includes(loose.path));

  console.log('\nBrain view highlighting');
  await fire(button('Expand all'), event('click'));
  const node = (path) => document.querySelector(`[data-graph-path="${path}"]`);
  const enter = (element) => fire(element, new dom.window.MouseEvent('pointerover', { bubbles: true }));
  await enter(node(inner.path));
  const lit = [...document.querySelectorAll('.brain-node.is-lit')].map((item) => item.getAttribute('data-graph-path')).sort();
  check('pointing at a node lights it and what it is joined to', JSON.stringify(lit) === JSON.stringify([outer.path, inner.path, deep.path].sort()));
  check('nothing else is lit', !node(loose.path).classList.contains('is-lit') && !document.querySelector('.brain-root.is-lit'));
  check('only the lines that touch it are lit', document.querySelectorAll('.brain-edges line.is-lit').length === 2 && document.querySelectorAll('.brain-edges line').length > 2);
  check('the rest is dimmed by one class on the graph', !!document.querySelector('.brain-graph.has-hover') && /\.brain-graph\.has-hover \.brain-node:not\(\.is-lit\)/.test(css));
  await fire(node(inner.path), new dom.window.MouseEvent('pointerout', { bubbles: true }));
  check('moving away puts everything back', !document.querySelector('.is-lit') && !document.querySelector('.brain-graph.has-hover'));
}

// ---------------------------------------------------------------------------
console.log('\nwindow buttons');
{
  check('Windows is told apart from other desktops', desktopOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)') === 'windows' && desktopOs('Mozilla/5.0 (X11; Linux x86_64)') === 'linux' && desktopOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') === 'other');
  await act(async () => root.render(React.createElement(WindowControls, {})));
  check('nothing is drawn where the desktop draws the frame', !document.querySelector('.window-controls'));
  await act(async () => root.render(React.createElement(WindowControls, { show: true })));
  const labels = [...document.querySelectorAll('.window-controls button')].map((item) => item.getAttribute('aria-label'));
  check('minimize, maximize and close are drawn, in that order', JSON.stringify(labels) === JSON.stringify(['Minimize', 'Maximize', 'Close']));
  check('every glyph is the same 10 by 10 drawing', [...document.querySelectorAll('.window-controls svg')].every((glyph) => glyph.getAttribute('viewBox') === '0 0 10 10' && glyph.getAttribute('stroke-width') === '1'));
  check('the buttons are 46 px wide and never start a window drag', /\.window-controls \{[^}]*app-region: no-drag/.test(css) && /\.window-controls button \{[^}]*width: 46px/.test(css));
  check('close turns red under the pointer', /\.window-controls \.window-close:hover \{[^}]*#c42b1c/.test(css));
  const capabilities = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8')).permissions;
  check('the window may be dragged, minimized, maximized and closed from the page', ['start-dragging', 'minimize', 'toggle-maximize', 'is-maximized', 'close'].every((name) => capabilities.includes(`core:window:allow-${name}`)));
  const rust = readFileSync('src-tauri/src/lib.rs', 'utf8');
  check('the frame is removed on Windows only', /#\[cfg\(target_os = "windows"\)\]\s+if let Some\(window\) = app\.get_webview_window\("main"\) \{\s+let _ = window\.set_shadow\(true\);\s+let _ = window\.set_decorations\(false\);/.test(rust));
  const app = readFileSync('src/App.tsx', 'utf8');
  check('the top bar is the part of the window that drags it', /className=\{`app-topbar\$\{customTitleBar \? " is-title-bar" : ""\}`\} data-tauri-drag-region=\{customTitleBar \|\| undefined\}/.test(app) && app.includes('<WindowControls show={customTitleBar} />'));
}

await act(async () => root.unmount());
if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
