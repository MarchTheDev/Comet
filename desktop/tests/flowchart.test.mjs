/** Flowcharts: the text they are kept in, what is done to them, where everything stands, and the block in a note. */
import { JSDOM } from 'jsdom';
import { addStep, answersLeft, arrangeAgain, arrowId, branchOff, flowchartFence, flowchartOfLines, flowchartWords, FLOWCHART_START, formatFlowchart, insertStep, isPlaced, join, keepPlaces, layoutFlowchart, leadArrow, makeRoom, parseFlowchart, pointOn, readFlowchartFile, removeArrow, removeStep, setKind, stepAt, STEP_KINDS, turnArrow } from '../../shared/ts/flowchart.ts';
import { displayEntryName } from '../src/utils/vault.ts';
import { fileKind, fileKindLabel, isPageFile } from '../src/utils/fileTypes.ts';

let checks = 0, failures = 0;
const check = (name, ok) => { checks += 1; if (!ok) failures += 1; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`); };
/** The same, whatever order its fields are in. */
const same = (a, b) => { const plain = (value) => (Array.isArray(value) ? value.map(plain) : value && typeof value === 'object' ? Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)).map(([key, one]) => [key, plain(one)]) : value); return JSON.stringify(plain(a)) === JSON.stringify(plain(b)); };
const lines = (chart) => chart.arrows.map((arrow) => `${arrow.from}${arrow.text ? `-${arrow.text}-` : '-'}${arrow.to}`).join(' ');

console.log('\nflowcharts: the text');
{
  const written = parseFlowchart('graph TD\n  a([Start]) --> b{Works?}; b -->|Yes| c[Done]\n  b -- No --> d[/Input/] --> b');
  check('Mermaid written by hand is read, with its shapes and answers', lines(written) === 'a-b b-Yes-c b-No-d d-b' && written.steps.map((step) => step.kind).join() === 'end,question,step,input');
  check('and says the same after being written and read again', JSON.stringify(parseFlowchart(formatFlowchart(written))) === JSON.stringify(written));
  const odd = { way: 'right', steps: [{ id: 's1', text: 'Say "no" #1; <b> & `x` | [y] {z} --> &amp; ```', kind: 'question' }, { id: 's2', text: 'è 日本 #35;', kind: 'end' }], arrows: [{ from: 's1', to: 's2', text: 'a|b "c"' }] };
  check('no words of a step can break it', JSON.stringify(parseFlowchart(formatFlowchart(odd))) === JSON.stringify(odd));
  const left = ['', 'sequenceDiagram\n  A->>B: hi', 'flowchart TD', 'flowchart BT\n a-->b', 'flowchart TD\n a-->b\n style a fill:#f00', 'flowchart TD\n %% words\n a-->b', 'flowchart TD\n a==>b', 'flowchart TD\n a & b --> c', 'flowchart TD\n subgraph x\n a-->b\n end', 'flowchart TD\n a(((x)))-->b', 'flowchart TD\n a-->a', 'flowchart TD\n a>x]', 'flowchart TD\n a[/x\\]', 'flowchart TD\n a:::big --> b', 'flowchart TD\n a --o b'];
  check('anything Comet does not draw is left alone', left.every((text) => parseFlowchart(text) === null));
  const all = parseFlowchart('graph LR\n a[(Data)] --- b[[Part]] -.->|maybe| c{{Ready}} -.- d((Round))\n d -. so .-> a');
  check('every shape and every kind of line is read', all.steps.map((step) => step.kind).join() === 'data,part,ready,circle' && all.arrows.map((arrow) => `${arrow.text}${arrow.dashed ? '~' : ''}${arrow.open ? '|' : ''}`).join() === '|,maybe~,~|,so~');
  check('and written so that it is read again', JSON.stringify(parseFlowchart(formatFlowchart(all))) === JSON.stringify(all));
  const placed = parseFlowchart('flowchart TD\n a-->b\n %% comet a 0 0, b -40 120, a>b l t, gone 3 3, b x 1');
  check('places given by hand are kept in a line that Mermaid passes over', placed.steps[1].x === -40 && placed.arrows[0].out === 'l' && placed.arrows[0].into === 't' && JSON.stringify(parseFlowchart(formatFlowchart(placed))) === JSON.stringify(placed));
  const noted = parseFlowchart('flowchart TD\n a["Call<br>Ask <b>who</b><br/><br/>#quot;now#quot;"]-->b["Two<br>lines"]\n %% comet a note -, b x');
  check('a note is the rest of a label, only where the chart says so', noted.steps[0].text === 'Call' && noted.steps[0].note === 'Ask <b>who</b>\n\n"now"' && noted.steps[0].shut && noted.steps[1].text === 'Two lines' && !('note' in noted.steps[1]));
  check('and is read as it was written, whatever is in it, also with places', same(parseFlowchart(formatFlowchart(noted)), noted) && (() => { const chart = { way: 'down', steps: [{ id: 's1', text: 'A', kind: 'question', x: 3, y: -4, note: 'x <br> "y" | %% [z]\n#1; `' }, { id: 's2', text: 'B', kind: 'end', x: 0, y: 90 }], arrows: [{ from: 's1', to: 's2', text: 'Yes', out: 'b' }] }; return same(parseFlowchart(formatFlowchart(chart)), chart); })());
  check('words that begin or end with a stroke are words', ['and/', '/x/', 'C:\\', '\\'].every((words) => { const chart = { way: 'down', steps: [{ id: 's1', text: 'A', kind: 'question', note: words }, { id: 's2', text: words, kind: 'step' }], arrows: [] }; return same(parseFlowchart(formatFlowchart(chart)), chart); }));
  const room = parseFlowchart('flowchart TD\n a-->b\n a-->c\n %% comet a 0 0, b 0 100, c 120 5'), small = { width: 80, height: 40 }, large = { width: 120, height: 100 };
  makeRoom(room, 'a', small, large);
  check('a step that grows by its note moves the others out of its way', room.steps.map(({ x, y }) => `${x} ${y}`).join() === '0 30,0 160,140 5');
  makeRoom(room, 'a', large, small);
  check('and they come back when it is minimized', room.steps.map(({ x, y }) => `${x} ${y}`).join() === '0 0,0 100,120 5');
  check('a file is the fence a note holds, and an empty one is a new chart', readFlowchartFile(flowchartFence('outline', FLOWCHART_START))?.options === 'outline' && readFlowchartFile('')?.body === FLOWCHART_START && readFlowchartFile('hello') === null);
  check('and it is a kind of file with a name of its own', fileKind('A.flowchart') === 'flowchart' && fileKindLabel('A.flowchart') === 'Flowchart' && isPageFile('A.flowchart') && displayEntryName('A.flowchart') === 'A');
}

console.log('\nflowcharts: changing one');
{
  const fresh = () => parseFlowchart(FLOWCHART_START);
  let chart = fresh();
  addStep(chart, 's1');
  check('a new step goes between a step and what followed it', lines(chart) === 's5-s2 s2-Yes-s3 s2-No-s4 s4-s2 s1-s5');
  chart = fresh();
  const third = addStep(chart, 's2');
  check('after a question it is another answer', chart.arrows.some((arrow) => arrow.from === 's2' && arrow.to === third && !arrow.text) && chart.arrows.length === 5);
  chart = fresh();
  setKind(chart, 's4', 'question');
  check('a step made a question is asked nothing more: Yes and No are only offered', lines(chart) === lines(fresh()) && answersLeft(chart, 's4').join() === 'Yes,No' && answersLeft(chart, 's2').length === 0);
  branchOff(chart, 's4', 'New', 'step', 'Yes');
  check('and one that was taken is not offered again', answersLeft(chart, 's4').join() === 'No');
  chart = parseFlowchart('flowchart TD\na-->b\nb-->c');
  removeStep(chart, 'b');
  check('without a step, what came before leads on to what came after', lines(chart) === 'a-c');
  check('the last step stays', removeStep(chart, 'a') && !removeStep(chart, 'c') && chart.steps.length === 1);
  chart = fresh();
  check('two steps are joined once, and none to itself', join(chart, 's3', 's1') && !join(chart, 's3', 's1') && !join(chart, 's1', 's1'));
  chart = fresh();
  const point = pointOn(chart, 's4>s2', 10, 20);
  join(chart, 's3', point);
  check('an arrow runs into another one at a point on it, which has no words', chart.arrows.find((arrow) => arrow.from === 's4').open && !chart.arrows.find((arrow) => arrow.from === point).open && flowchartWords(chart).includes('Done, then Does it work?') && same(parseFlowchart(formatFlowchart(chart)).arrows, chart.arrows));
  removeArrow(chart, `s3>${point}`);
  check('and the line is whole again when that arrow goes', lines(chart).split(' ').sort().join(' ') === lines(fresh()).split(' ').sort().join(' ') && !chart.arrows.some((arrow) => arrow.open) && chart.steps.length === 4);
  chart = fresh();
  check('an arrow is led to another step, but not twice to the same one or to its own beginning', leadArrow(chart, 's2>s3', 'to', 's1', 'r') === 's2>s1' && chart.arrows[1].into === 'r' && !leadArrow(chart, 's2>s1', 'to', 's4') && !leadArrow(chart, 's2>s1', 'to', 's2'));
  check('and turned round', turnArrow(chart, 's1>s2') === '' && turnArrow(chart, 's4>s2') === '' && turnArrow(fresh(), 's2>s3') === 's3>s2');
  const made = flowchartOfLines(['Wake up', 'Coffee?', 'Work']);
  check('lines of a note become steps, one that asks a question', lines(made) === 's1-s2 s2-s3' && made.steps[1].kind === 'question');
}

console.log('\nflowcharts: where everything stands');
{
  const size = (chart) => (id) => { const step = stepAt(chart, id); return step ? { width: step.kind === 'question' ? 160 : 84 + (step.text.length % 5) * 20, height: step.kind === 'question' ? 60 : 38 } : { width: 34, height: 20 }; };
  const start = parseFlowchart(FLOWCHART_START), at = new Map(layoutFlowchart(start, size(start)).cards.map((card) => [card.id, card]));
  const middle = (id) => at.get(id).x + at.get(id).width / 2;
  check('Yes to the left, No to the right, the question over the middle of both', middle('s3') < middle('s2') && middle('s4') > middle('s2') && Math.abs((middle('s3') + middle('s4')) / 2 - middle('s2')) < 2 && Math.abs(middle('s1') - middle('s2')) < 1);
  start.way = 'right';
  const right = new Map(layoutFlowchart(start, size(start)).cards.map((card) => [card.id, card]));
  check('one that grows to the right is turned', right.get('s3').x > right.get('s2').x && right.get('s3').y < right.get('s4').y);

  // Many charts made by chance: nothing on top of anything, everything inside, always the same.
  let seed = 7; const chance = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  let apart = true, inside = true, whole = true, still = true, through = 0, ways = 0;
  for (let round = 0; round < 250; round += 1) {
    const chart = { way: round % 2 ? 'right' : 'down', steps: [{ id: 's1', text: 'S', kind: 'end' }], arrows: [] };
    for (let n = 2 + chance(14); n > 0; n -= 1) {
      const any = () => chart.steps[chance(chart.steps.length)].id;
      const what = chance(6);
      if (what < 2) addStep(chart, any()); else if (what === 2) branchOff(chart, any()); else if (what === 3) setKind(chart, any(), STEP_KINDS[chance(8)]); else if (what === 4) join(chart, any(), any());
      else if (chart.arrows.length) insertStep(chart, arrowId(chart.arrows[chance(chart.arrows.length)]), branchOff(chart, ''));
    }
    const layout = layoutFlowchart(chart, size(chart));
    const steps = layout.cards.filter((card) => !card.id.includes('>'));
    for (const [index, a] of steps.entries()) for (const b of steps.slice(index + 1)) if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) apart = false;
    if (layout.cards.some((card) => card.x < -1 || card.y < -1 || card.x + card.width > layout.width + 1 || card.y + card.height > layout.height + 1) || layout.links.some((link) => /NaN|undefined|Infinity/.test(link.path))) inside = false;
    if (layout.links.length !== chart.arrows.length || !same(parseFlowchart(formatFlowchart(chart)), chart)) whole = false;
    // The same one with its places kept, then one more step put in by itself.
    keepPlaces(chart, layout);
    const kept = layoutFlowchart(chart, size(chart));
    const from = (cards, origin, id) => { const card = cards.find((one) => one.id === id); return [card.x + card.width / 2 - origin.x, card.y + card.height / 2 - origin.y]; };
    if (chart.steps.some(({ id }) => { const [x, y] = from(layout.cards, layout.origin, id), [a, b] = from(kept.cards, kept.origin, id); return Math.hypot(x - a, y - b) > 1.5; })) still = false;
    addStep(chart, chart.steps[chance(chart.steps.length)].id);
    const grown = layoutFlowchart(chart, size(chart)), boxes = grown.cards.filter((card) => !card.id.includes('>'));
    for (const [index, a] of boxes.entries()) for (const b of boxes.slice(index + 1)) if (a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1) apart = false;
    if (grown.links.length !== chart.arrows.length || grown.links.some((link) => /NaN|undefined|Infinity/.test(link.path)) || grown.cards.some((card) => card.x < -1 || card.y < -1 || card.x + card.width > grown.width + 1 || card.y + card.height > grown.height + 1)) inside = false;
    for (const link of grown.links) {
      ways += 1;
      if (boxes.some((box) => link.points.slice(1).some((b, index) => { const a = link.points[index]; return Math.max(a[0], b[0]) > box.x + 2 && Math.min(a[0], b[0]) < box.x + box.width - 2 && Math.max(a[1], b[1]) > box.y + 2 && Math.min(a[1], b[1]) < box.y + box.height - 2; }))) through += 1;
    }
    if (!same(parseFlowchart(formatFlowchart(chart)), chart)) whole = false;
    arrangeAgain(chart, chart.way);
    if (isPlaced(chart)) whole = false;
  }
  check('no step stands on another', apart);
  check('nothing sticks out', inside);
  check('a chart whose places are kept looks as it did', still);
  console.log(`       ${through} of ${ways} arrows cross a step`);
  check('arrows go round the steps', through / ways < 0.02);
  check('every arrow is drawn, and the chart survives being saved', whole);
}

console.log('\nflowcharts: in a note');
{
  const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
  for (const name of ['window', 'document', 'HTMLElement', 'HTMLTextAreaElement', 'Element', 'Node', 'MutationObserver', 'DOMParser', 'KeyboardEvent']) globalThis[name] = name === 'window' ? dom.window : dom.window[name];
  globalThis.getComputedStyle = dom.window.getComputedStyle;
  globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  const { Editor } = await import('@tiptap/core');
  const StarterKit = (await import('@tiptap/starter-kit')).default;
  const { Markdown } = await import('@tiptap/markdown');
  const { CometFlowchart, CometMindMap, cometLinkExtension, noteBlockExtensions } = await import('../src/utils/noteExtensions.ts');
  const make = (content) => new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), cometLinkExtension, ...noteBlockExtensions, CometMindMap, CometFlowchart, Markdown],
    content, contentType: 'markdown',
  });
  const code = '```mermaid\nsequenceDiagram\n  A->>B: hi\n```';
  const other = make(code);
  check('a Mermaid drawing of another kind stays the code it is', other.getJSON().content[0].type === 'codeBlock' && other.getMarkdown().trim() === code);
  other.destroy();
  const note = make(`Before\n\n${flowchartFence('outline', FLOWCHART_START)}\n\nAfter`);
  check('a flowchart is drawn, and saved as it was', note.view.dom.querySelectorAll('.comet-mindmap-card').length === 4 && note.getMarkdown().trim() === `Before\n\n${flowchartFence('outline', FLOWCHART_START)}\n\nAfter`);
  const card = (id) => note.view.dom.querySelector(`[data-mindmap-card="${id}"]`);
  const key = (name, more = {}) => document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }));
  const type = (words) => { document.activeElement.value = words; document.activeElement.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  card('s3').focus(); key('Enter', { shiftKey: true }); type('Ship it?'); key('Enter');
  const next = document.activeElement.closest('[data-mindmap-card]')?.dataset.mindmapCard;
  type('Ship'); key('Enter'); key('Enter');
  const text = note.getMarkdown();
  check('Shift+Enter asks a question, and Enter goes on from it without an answer', next === 's6' && text.includes('s5{"Ship it?"}') && text.includes('s6["Ship"]') && text.includes('s5 --> s6'));
  check('an unnamed step ends the writing', document.activeElement === card('s6') && !card('s7'));
  card('s5').querySelector('[data-said="No"]').click(); type('Wait'); key('Escape');
  check('No is one press away, and offered only once', note.getMarkdown().includes('s5 -->|"No"| s7') && card('s5').querySelector('[data-said="No"]').hidden && !card('s5').querySelector('[data-said="Yes"]').hidden);
  card('s7').querySelector('[data-out="r"]').click(); type('Beside'); key('Escape');
  check('a step added on a side stands there, and every place is kept', /%% comet .*s7>s8 r -/.test(note.getMarkdown()));
  note.view.dom.querySelector('[data-way="down"]').click();
  check('one press arranges it again', !note.getMarkdown().includes('%% comet') && card('s8'));
  const whole = note.view.dom.querySelectorAll('.comet-mindmap-card').length, untouched = note.getMarkdown();
  card('s4').focus(); key('Enter', { ctrlKey: true }); type('Now and/');
  check('a chart stays whole while a stroke is typed in a note', note.view.dom.querySelectorAll('.comet-mindmap-card').length === whole);
  type(''); key('Escape');
  check('and a note that was opened and left empty changes nothing', note.getMarkdown() === untouched);
  card('s4').focus(); key('Enter', { ctrlKey: true }); type('Ask Anna\nfirst');
  check('Ctrl+Enter writes a note under the words of a step, with lines of its own', note.getMarkdown().includes('s4["Fix it<br>Ask Anna<br>first"]') && note.getMarkdown().includes('%% comet s4 note'));
  key('Escape'); card('s4').querySelector('.comet-mindmap-note-sign').click();
  check('it is put away behind its sign, and that is kept', document.activeElement === card('s4') && card('s4').classList.contains('is-shut') && note.getMarkdown().includes('%% comet s4 note -'));
  key('Enter', { ctrlKey: true }); type(''); key('Escape');
  check('and emptied, it is gone', !card('s4').querySelector('.comet-mindmap-note') && note.getMarkdown().includes('s4["Fix it"]') && !note.getMarkdown().includes('%% comet'));
  card('s2>s4').focus(); key('Enter'); type('Not yet'); key('Enter');
  check('an arrow is written on the same way', note.getMarkdown().includes('s2 -->|"Not yet"| s4') && document.activeElement === card('s2>s4'));
  key('Delete');
  check('and removed', !card('s2>s4') && document.activeElement === card('s2'));
  key('z', { ctrlKey: true });
  check('and brought back', Boolean(card('s2>s4')));
  // Drawing it all again for every key made large charts lag.
  const lines = () => [...note.view.dom.querySelectorAll('.comet-mindmap-links > path, .comet-flow-hits > path')], drawn = lines(), words = card('s4').querySelector('.comet-mindmap-text').firstChild;
  card('s2').focus(); key('F2'); type('Is it right'); key('Enter');
  check('writing in one step leaves the other steps and the lines on the page as they are', note.getMarkdown().includes('Is it right') && drawn.length > 2 && lines().every((line, index) => line === drawn[index]) && card('s4').querySelector('.comet-mindmap-text').firstChild === words);
  key('z', { ctrlKey: true });
  let saved = null;
  dom.window.addEventListener('comet-save-mind-map', (event) => { saved = event.detail; }, { once: true });
  note.view.dom.querySelector('.comet-mindmap-keep').click();
  check('it can be handed over as a file of its own', saved?.ending === '.flowchart' && saved.name === 'Does it work' && readFlowchartFile(saved.text) !== null);
  note.destroy();

  const { showDrawing, showDrawingInNote, drawingCardSize } = await import('../../shared/ts/drawingView.ts');
  const { drawingIn, mapScale, withMapScale } = await import('../../shared/ts/drawingFile.ts');
  const place = document.body.appendChild(document.createElement('div')), fence = flowchartFence('outline', FLOWCHART_START);
  const away = showDrawing(place, 'flowchart', fence);
  check('a flowchart file is drawn to be looked at, with nothing to press', place.querySelectorAll('.comet-mindmap-card').length === 4 && place.querySelector('.comet-mindmap').classList.contains('is-read-only'));
  away();
  check('and taken away again', !place.childElementCount);
  const gone = showDrawingInNote(place, 'flowchart', fence), map = place.querySelector('.comet-mindmap-map'), percent = place.querySelector('.comet-mindmap-percent');
  const zoom = (label) => { place.querySelector(`[aria-label="${label}"]`).click(); return `${percent.textContent} ${map.classList.contains('is-zoomed')}`; };
  check('in a note it is whole at first, made larger with a button, and whole again with another', percent.textContent === '100%' && zoom('Zoom in') === '130% true' && zoom('Show all of it') === '100% false');
  gone();
  const big = drawingCardSize({ width: 2000, height: 1000 }, { width: 24, height: 78 });
  check('on the edgeless it has its own size, or a smaller one when it is large', drawingCardSize({ width: 400, height: 300 }, { width: 24, height: 78 }).width === 424 && big.width === 760 && big.height < 620);
  check('a card that is a drawing and nothing else is known, with how large it is shown', drawingIn(fence) === 'flowchart' && drawingIn(`${fence}\nmore`) === null && mapScale(withMapScale(fence, 1.5)) === 1.5 && withMapScale(withMapScale(fence, 1.5), 1) === fence);
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
console.log(`  ${checks - failures}/${checks} checks passed`);
