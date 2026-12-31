/** Notes and edgeless keep what they show and link to when a file gets another name or place. */
import { followFiles, followInText } from '../../shared/ts/followFiles.ts';
import { newWhiteboardItem, parseWhiteboard, serializeWhiteboard } from '../../shared/ts/whiteboard.ts';

let checks = 0, failures = 0;
const same = (label, got, wanted) => {
  checks += 1;
  const ok = got === wanted;
  if (!ok) failures += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       got    ${JSON.stringify(got)}\n       wanted ${JSON.stringify(wanted)}`}`);
};
console.log('\nfiles that are followed');

const there = new Set(['Work', 'Work/New (v2).flowchart', 'Work/Rome.md', 'Home.md']), known = (place) => there.has(place);
const renamed = (text) => followInText(text, 'Home.md', 'Home.md', 'Work/Old.flowchart', 'Work/New (v2).flowchart', known);
same('a flowchart shown in a note, minimized, with a width', renamed('a\n\n![Old|420](Work/Old.flowchart#min)\n\nb'), 'a\n\n![New (v2)|420](Work/New%20%28v2%29.flowchart#min)\n\nb');
same('words of one\'s own stay', renamed('see [the plan](<Work/Old.flowchart> "x")'), 'see [the plan](Work/New%20%28v2%29.flowchart "x")');
same('a link in the box of a flowchart too', renamed('```mermaid\nflowchart TD\n  a["[plan](Work/Old.flowchart)"]\n```'), '```mermaid\nflowchart TD\n  a["[plan](Work/New%20%28v2%29.flowchart)"]\n```');
const others = '`[x](Work/Old.flowchart)` [y](Work/Rome.md) [z](https://a.b/Work/Old.flowchart) [m](Old.flowchart)\n\n```js\n[x](Work/Old.flowchart)\n```\n';
same('code, other files and web addresses are left alone', renamed(others), others);
same('after code it goes on', renamed('```js\na\n```\n[x](Work/Old.flowchart)'), '```js\na\n```\n[x](Work/New%20%28v2%29.flowchart)');
same('back again gives the same text', followInText(renamed('![Old](Work/Old.flowchart)'), 'Home.md', 'Home.md', 'Work/New (v2).flowchart', 'Work/Old.flowchart', (place) => place === 'Work/Old.flowchart'), '![Old](Work/Old.flowchart)');
const moved = new Set(['Trips', 'Trips/Home.md', 'Work/Rome.md', 'Work/Plan.flowchart']);
same('a note that moves keeps its own ways', followInText('![Plan](Work/Plan.flowchart) [Rome](Work/Rome) [gone](Nowhere.md) [top](#top)', 'Home.md', 'Trips/Home.md', 'Home.md', 'Trips/Home.md', (place) => moved.has(place)), '![Plan](../Work/Plan.flowchart) [Rome](../Work/Rome) [gone](Nowhere.md) [top](#top)');

const board = serializeWhiteboard({ ...parseWhiteboard(''), format: 'comet-whiteboard', items: [
  { ...newWhiteboardItem('file', 100, 100), text: 'Work/Maps/Old.mindmap', view: 'preview' }, { ...newWhiteboardItem('text', 500, 100), text: '[Old](Maps/Old.mindmap)' }], connections: [], strokes: [] });
const files = { 'Home.md': 'nothing here', 'Work/Plan.edgeless': board, 'Work/Atlas/Old.mindmap': '```mindmap\nOld\n```\n', 'Work/Atlas/In.md': '![Old](Old.mindmap)' };
const written = await followFiles({ read: async (place) => files[place] ?? null, write: async (place, text) => { files[place] = text; } }, [...Object.keys(files), 'Work', 'Work/Atlas', 'Missing.md'], 'Work/Maps', 'Work/Atlas');
same('a folder with another name: only what leads into it is written', written.join(), 'Work/Plan.edgeless');
same('its cards and the links in its boxes are followed', parseWhiteboard(files['Work/Plan.edgeless'])?.items.map((item) => item.text).join(), 'Work/Atlas/Old.mindmap,[Old](Atlas/Old.mindmap)');

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
console.log(`  ${checks - failures}/${checks} checks passed`);
