/** Mind maps, flowcharts and tables copied whole, and pasted into another document. */
import { JSDOM } from 'jsdom';
import { addChart, arrowId, FLOWCHART_START, flowchartFence, formatFlowchart, parseFlowchart } from '../../shared/ts/flowchart.ts';

let checks = 0, failures = 0;
const check = (name, ok) => { checks += 1; if (!ok) failures += 1; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`); };

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'http://localhost' });
for (const key of ['document', 'Node', 'HTMLElement', 'HTMLTextAreaElement', 'Element', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'DOMRect', 'Range', 'MutationObserver', 'DOMParser', 'getComputedStyle']) globalThis[key] = dom.window[key];
globalThis.window = dom.window;
globalThis.ClipboardEvent = dom.window.ClipboardEvent ?? dom.window.Event;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
let clipboard = '';
Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText: async (text) => { clipboard = text; } } });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const { Editor } = await import('@tiptap/core');
const { default: StarterKit } = await import('@tiptap/starter-kit');
const { Markdown } = await import('@tiptap/markdown');
const { cometLinkExtension, noteBlockExtensions, NOTE_KIT } = await import('../src/utils/noteExtensions.ts');
const { CometMindMap } = await import('../../shared/ts/mindMapView.ts');
const { CometFlowchart } = await import('../../shared/ts/flowchartView.ts');
const { blockMarkdown, copiedWhole, pasteWords, tableColumns } = await import('../../shared/ts/copyBlocks.ts');
const { newWhiteboard, newWhiteboardItem, serializeWhiteboard } = await import('../../shared/ts/whiteboard.ts');

const open = (content) => new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: [StarterKit.configure(NOTE_KIT), cometLinkExtension, ...noteBlockExtensions, CometMindMap, CometFlowchart, Markdown], content, contentType: 'markdown' });
const into = (text, content = 'Before') => { const note = open(content); note.commands.focus('end'); pasteWords(note.view, text); return note; };
const copy = async (note) => { note.view.dom.querySelector('.comet-mindmap-copy').click(); await new Promise((done) => setTimeout(done)); return clipboard; };
const pasteOn = (note, card, text) => {
  note.view.dom.querySelector(`[data-mindmap-card="${card}"]`).focus();
  const event = new dom.window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: (type) => (type === 'text/plain' ? text : ''), setData() {}, files: [] } });
  document.activeElement.dispatchEvent(event);
  return note.getMarkdown();
};

console.log('\ncopied whole, and pasted');
const MAP = '```mindmap outline\nTrip[^1]\n  Rome\n    > two days\n  Pisa\n[^1]: in May\n```', CHART = flowchartFence('outline', FLOWCHART_START);
const TABLE = '| a[^1] | b |\n| :--- | ---: |\n| **1** | 2 |';
{
  const map = await copy(open(MAP)), pasted = into(map);
  check('a mind map goes into another note with its look, notes and footnotes', map === MAP.replace('outline', 'right outline') && pasted.getMarkdown().includes(map) && pasted.getMarkdown().startsWith('Before') && pasted.view.dom.querySelectorAll('.comet-mindmap-card').length === 3);
  const two = open(''); two.commands.setContent('<p>One<br>Two</p><p>Three</p>'); two.commands.setTextSelection(3); pasteWords(two.view, map);
  check('it goes under the line it is pasted on, and takes the place of an empty one', two.getMarkdown() === `One\n\n${map}\n\nTwo\n\nThree` && into(map, '').getMarkdown().trim() === map);
  check('pasted again it is there twice', (() => { const note = into(map); pasteWords(note.view, map); return note.view.dom.querySelectorAll('.comet-mindmap').length === 2; })());
  check('and can be taken back in one step', pasted.commands.undo() && pasted.getMarkdown().trim() === 'Before');
  const chart = await copy(open(CHART));
  check('a map that is chosen stays when something is pasted', (() => { const note = open(MAP); note.commands.setNodeSelection(0); pasteWords(note.view, CHART); return note.getMarkdown().indexOf('mermaid') > note.getMarkdown().indexOf('mindmap') && note.view.dom.querySelectorAll('.comet-mindmap').length === 2; })());
  check('so does a flowchart', chart === CHART && into(chart).getMarkdown().includes(CHART));
  check('what was copied is known where the clipboard may not be read', copiedWhole() === chart);
  const note = open(`${TABLE}\n\nx[^2]\n\n[^1]: one\n[^2]: two`), table = blockMarkdown(note, note.state.doc.firstChild);
  check('a table is copied with the footnotes it points at, and only those', table.includes('[^1]: one') && !table.includes('two') && tableColumns(table) === 2);
  const there = into(table, 'Before[^1]\n\n[^1]: mine').getMarkdown();
  check('they join those of the other note under names of their own', there.includes('| a[^2]') && there.includes('[^1]: mine') && there.includes('[^2]: one') && there.includes('**1**'));
  check('the columns keep their sides', /\| -+: \|/.test(there));
  const cell = open('| a | b |\n| --- | --- |\n| c | d |');
  cell.commands.setTextSelection(3); pasteWords(cell.view, '| 1 | 2 |\n| --- | --- |\n| 3 | 4 |');
  check('a table pasted in a table fills its cells', cell.view.dom.querySelectorAll('table').length === 1 && cell.view.dom.querySelector('th').textContent === '1' && cell.view.dom.querySelectorAll('td')[1].textContent === '4');
  cell.commands.setTextSelection(3); pasteWords(cell.view, MAP);
  check('a mind map is not put in a cell, which a file could not hold', !cell.view.dom.querySelector('.comet-mindmap'));
  const plain = open('Before'); plain.commands.focus('end'); plain.view.pasteText(CHART);
  check('pasted as plain text it stays text', !plain.view.dom.querySelector('.comet-mindmap'));
  check('other words are pasted as they are', ['a | b', '| a', '```js\n1\n```', `${CHART}\nmore`, '{"a":1}'].every((text) => { const other = into(text); return !other.view.dom.querySelector('.comet-mindmap, table, pre') && other.state.doc.textContent.startsWith('Before'); }));
  const board = serializeWhiteboard({ ...newWhiteboard(), items: [{ ...newWhiteboardItem('text', 0, 300), text: TABLE.replace('[^1]', '') }, { ...newWhiteboardItem('text', 0, 0), text: MAP }] });
  const both = into(board).view.dom;
  check('cards copied on an edgeless are blocks in a note', both.querySelector('.comet-mindmap') && both.querySelector('table') && both.querySelector('.comet-mindmap').compareDocumentPosition(both.querySelector('table')) === 4);

  const onMap = pasteOn(open('```mindmap\nA[^1]\n[^1]: mine\n```'), '0', map);
  check('pasted on a card of a map it is a branch there, footnotes and all', onMap.includes('A[^1]\n  Trip[^2]\n    Rome\n      > two days\n    Pisa') && onMap.includes('[^2]: in May'));
  check('a flowchart pasted there is its steps', pasteOn(open('```mindmap\nA\n```'), '0', CHART).includes('A\n  Start\n  Does it work?\n  Done\n  Fix it'));
  const twice = parseFlowchart(/```mermaid[^\n]*\n([\s\S]*?)\n```/.exec(pasteOn(open(CHART), 's1', CHART))[1]);
  check('a flowchart pasted on a flowchart stands beside it, arrows and all', twice.steps.length === 8 && twice.arrows.length === 8 && twice.arrows.slice(4).map(arrowId).join() === 's5>s6,s6>s7,s6>s8,s8>s6');
  const placed = parseFlowchart('flowchart TD\n a-->b\n %% comet a 0 0, b 0 100, a>b l t'), more = parseFlowchart(formatFlowchart(placed));
  check('with places given by hand it goes under what is there', addChart(placed, more) === 's3' && placed.steps[2].y === 220 && placed.steps[3].y === 320 && placed.arrows[1].out === 'l');
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
console.log(`  ${checks - failures}/${checks} checks passed`);
