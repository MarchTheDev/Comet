/** Flowcharts: the text they are kept in, what is done to them, where everything stands, and the block in a note. */
import { JSDOM } from 'jsdom';
import { addStep, arrowId, branchOff, flowchartFence, flowchartOfLines, FLOWCHART_START, formatFlowchart, insertStep, join, layoutFlowchart, moveStep, parseFlowchart, readFlowchartFile, removeArrow, removeStep, setKind, stepAt } from '../../shared/ts/flowchart.ts';
import { displayEntryName } from '../src/utils/vault.ts';
import { fileKind, fileKindLabel, isPageFile } from '../src/utils/fileTypes.ts';

let checks = 0, failures = 0;
const check = (name, ok) => { checks += 1; if (!ok) failures += 1; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`); };
const lines = (chart) => chart.arrows.map((arrow) => `${arrow.from}${arrow.text ? `-${arrow.text}-` : '-'}${arrow.to}`).join(' ');

console.log('\nflowcharts: the text');
{
  const written = parseFlowchart('graph TD\n  a([Start]) --> b{Works?}; b -->|Yes| c[Done]\n  b -- No --> d[/Input/] --> b');
  check('Mermaid written by hand is read, with its shapes and answers', lines(written) === 'a-b b-Yes-c b-No-d d-b' && written.steps.map((step) => step.kind).join() === 'end,question,step,input');
  check('and says the same after being written and read again', JSON.stringify(parseFlowchart(formatFlowchart(written))) === JSON.stringify(written));
  const odd = { way: 'right', steps: [{ id: 's1', text: 'Say "no" #1; <b> & `x` | [y] {z} --> &amp; ```', kind: 'question' }, { id: 's2', text: 'è 日本 #35;', kind: 'end' }], arrows: [{ from: 's1', to: 's2', text: 'a|b "c"' }] };
  check('no words of a step can break it', JSON.stringify(parseFlowchart(formatFlowchart(odd))) === JSON.stringify(odd));
  const left = ['', 'sequenceDiagram\n  A->>B: hi', 'flowchart TD', 'flowchart BT\n a-->b', 'flowchart TD\n a-->b\n style a fill:#f00', 'flowchart TD\n %% words\n a-->b', 'flowchart TD\n a-.->b', 'flowchart TD\n a & b --> c', 'flowchart TD\n subgraph x\n a-->b\n end', 'flowchart TD\n a((x))-->b', 'flowchart TD\n a-->a', 'flowchart TD\n a[[x]]', 'flowchart TD\n a[/x\\]', 'flowchart TD\n a:::big --> b', 'flowchart TD\n a --- b'];
  check('anything Comet does not draw is left alone', left.every((text) => parseFlowchart(text) === null));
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
  check('a step made a question gets its answers: Yes where it led, No somewhere new', lines(chart).endsWith('s4-Yes-s2 s4-No-s5'));
  removeStep(chart, 's4');
  check('and taking it away takes the answer nobody wrote along', !stepAt(chart, 's5') && lines(chart) === 's1-s2 s2-Yes-s3');
  chart = parseFlowchart('flowchart TD\na-->b\nb-->c');
  removeStep(chart, 'b');
  check('without a step, what came before leads on to what came after', lines(chart) === 'a-c');
  check('the last step stays', removeStep(chart, 'a') && !removeStep(chart, 'c') && chart.steps.length === 1);
  chart = fresh();
  check('two steps are joined once, and none to itself', join(chart, 's3', 's1') && !join(chart, 's3', 's1') && !join(chart, 's1', 's1'));
  removeArrow(chart, 's3>s1');
  moveStep(chart, 's3', 's4');
  check('one answer dropped on the other changes places with it', lines(chart) === 's1-s2 s2-No-s4 s2-Yes-s3 s4-s2');
  chart = parseFlowchart('flowchart TD\na-->b\nb-->c\nc-->d');
  moveStep(chart, 'c', 'a>b');
  check('a step dropped on an arrow stands in it', lines(chart) === 'a-c b-d c-b');
  const made = flowchartOfLines(['Wake up', 'Coffee?', 'Work']);
  check('lines of a note become steps, one that asks a question', lines(made) === 's1-s2 s2-Yes-s3 s2-No-s4' && made.steps[1].kind === 'question');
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
  let apart = true, inside = true, whole = true;
  for (let round = 0; round < 250; round += 1) {
    const chart = { way: round % 2 ? 'right' : 'down', steps: [{ id: 's1', text: 'S', kind: 'end' }], arrows: [] };
    for (let n = 2 + chance(14); n > 0; n -= 1) {
      const any = () => chart.steps[chance(chart.steps.length)].id;
      const what = chance(7);
      if (what < 2) addStep(chart, any()); else if (what === 2) branchOff(chart, any()); else if (what === 3) setKind(chart, any(), 'question'); else if (what === 4) join(chart, any(), any());
      else if (what === 5 && chart.arrows.length) insertStep(chart, arrowId(chart.arrows[chance(chart.arrows.length)]), branchOff(chart, '')); else moveStep(chart, any(), any());
    }
    const layout = layoutFlowchart(chart, size(chart));
    const steps = layout.cards.filter((card) => !card.id.includes('>'));
    for (const [index, a] of steps.entries()) for (const b of steps.slice(index + 1)) if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) apart = false;
    if (layout.cards.some((card) => card.x < -1 || card.y < -1 || card.x + card.width > layout.width + 1 || card.y + card.height > layout.height + 1) || layout.links.some((link) => /NaN|undefined|Infinity/.test(link.path))) inside = false;
    if (layout.links.length !== chart.arrows.length || JSON.stringify(parseFlowchart(formatFlowchart(chart))) !== JSON.stringify(chart)) whole = false;
  }
  check('no step stands on another', apart);
  check('nothing sticks out', inside);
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
  const answering = document.activeElement.closest('[data-mindmap-card]')?.dataset.mindmapCard;
  type('Ship'); key('Enter'); key('Enter');
  const text = note.getMarkdown();
  check('Shift+Enter asks a question, and Enter goes on to its first answer', answering === 's6' && text.includes('s5{"Ship it?"}') && text.includes('s6["Ship"]') && text.includes('s5 -->|"Yes"| s6') && text.includes('s5 -->|"No"| s7'));
  check('an unnamed step ends the writing', document.activeElement === card('s6') && !card('s8'));
  card('s2>s4').focus(); key('Enter'); type('Not yet'); key('Enter');
  check('an arrow is written on the same way', note.getMarkdown().includes('s2 -->|"Not yet"| s4') && document.activeElement === card('s2>s4'));
  key('Delete');
  check('and removed', !card('s2>s4') && document.activeElement === card('s2'));
  key('z', { ctrlKey: true });
  check('and brought back', Boolean(card('s2>s4')));
  let saved = null;
  dom.window.addEventListener('comet-save-mind-map', (event) => { saved = event.detail; }, { once: true });
  note.view.dom.querySelector('.comet-mindmap-keep').click();
  check('it can be handed over as a file of its own', saved?.ending === '.flowchart' && saved.name === 'Does it work' && readFlowchartFile(saved.text) !== null);
  note.destroy();
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
console.log(`  ${checks - failures}/${checks} checks passed`);
