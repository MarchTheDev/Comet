/**
 * Comet Mobile: the parts that decide things without drawing anything. Names
 * and places of files, where the person is in the app, favorites and pins,
 * what a note is read as, and the stand-in device the browser preview uses.
 */
import { afterRename as navAfterRename, backFrom, begin, closeTab, goneWith, here, open, stepTo, without } from '../src/nav.ts';
import { glideTime, restingPlace } from '../src/drawers.ts';
import { follow } from '../src/tabSwipe.ts';
import { flatten, onPhoto, whiten } from '../src/scan.ts';
import { directionOf, moveUnit, removeUnit } from '../src/padActions.ts';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Schema } from '@tiptap/pm/model';
import { extensionOf, fileKind, freeName, isWithin, joinPath, kindLabel, nameOf, nameProblem, parentOf, shownTitle, sizeText, titleOf, whenText } from '../src/paths.ts';
import { afterRemoval, afterRename, markedIn, marksOf, organizationKind, readOrganization, saveOrganization, tagsIn, withMarks } from '../src/organization.ts';
import { inDeviceWords, placeOf } from '../src/device.ts';
import { treeRows } from '../src/graph.ts';
import { iconOf, ordersIn, withIcon, withOrder } from '../src/organization.ts';
import { standInDevice } from '../src/standIn.ts';
import { createData } from '../src/data.ts';
import { NoteView, forReading, pictureInWorkspace } from '../src/NoteView.tsx';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { firstDeviceName } from '../src/App.tsx';
import { parseDoc } from '../../shared/ts/portable.ts';
import { parseBlocks } from '../../shared/ts/markdown.ts';

let failures = 0;
const check = (name, ok) => { if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
{
  const html = renderToStaticMarkup(createElement(NoteView, { text: '> [!tip]- Early\n> Go **now**.\n\n> [!bug]\n\n## [!goal] Plan\n\nSee [!idea]{this} here\n\n> plain', path: '', onLink() {}, loadPicture() {} }));
  check('callouts are drawn in a preview, a plain quote stays one', !html.includes('[!') && html.includes('comet-callout-title">Early</p><p>Go <strong>now</strong>.') && html.includes('comet-callout-title">Bug</p>') && html.includes('comet-callout-word') && html.includes('<blockquote>plain</blockquote>'));
}
// the same whatever order the keys were written in
const plain = (value) => (Array.isArray(value) ? value.map(plain) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, plain(value[key])])) : value);
const same = (a, b) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));
const memory = () => { const held = new Map(); return { getItem: (key) => (held.has(key) ? held.get(key) : null), setItem: (key, value) => { held.set(key, String(value)); }, held }; };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

console.log('\nnames and places of files');
check('a place is joined from a folder and a name', joinPath('', 'a.md') === 'a.md' && joinPath('Trips', 'Rome.md') === 'Trips/Rome.md');
check('the folder, name, ending and title of a place', parentOf('Trips/Rome.md') === 'Trips' && parentOf('a.md') === '' && nameOf('Trips/Rome.md') === 'Rome.md' && extensionOf('A.MD') === 'md' && extensionOf('.hidden') === '' && titleOf('x/Rome.final.md') === 'Rome.final');
check('"Trips2" is not inside "Trips"', isWithin('Trips/Rome.md', 'Trips') && isWithin('Trips', 'Trips') && !isWithin('Trips2/a.md', 'Trips'));
check('kinds of files', fileKind('a.md') === 'note' && fileKind('a.markdown') === 'note' && fileKind('a.txt') === 'text' && fileKind('a.PNG') === 'image' && fileKind('b.comet-todo') === 'todo' && fileKind('b.comet-whiteboard') === 'whiteboard' && fileKind('a.pdf') === 'pdf' && fileKind('a.MOV') === 'video' && fileKind('a.mp3') === 'audio' && fileKind('a.zip') === 'other' && fileKind('README') === 'other');
check('Comet\'s own kinds are shown without their ending, other files with it', shownTitle('a/Rome.md') === 'Rome' && shownTitle('Kitchen plan.comet-whiteboard') === 'Kitchen plan' && shownTitle('b.comet-todo') === 'b' && shownTitle('Shopping.txt') === 'Shopping.txt' && shownTitle('a/README') === 'README');
check('kinds in words', kindLabel('b.comet-whiteboard') === 'Edgeless' && kindLabel('b.canva') === 'Edgeless' && kindLabel('b.edgeless') === 'Edgeless' && kindLabel('a.pdf') === 'PDF document' && kindLabel('a.zip') === 'ZIP file' && kindLabel('README') === 'File');
for (const good of ['Note.md', 'a b', 'über.txt', '日記.md', 'x.tar.gz', 'COM0', 'CONSOLE.md']) check(`"${good}" can be a name`, nameProblem(good) === '');
for (const bad of ['', '   ', '.hidden', 'a/b', 'a\\b', 'a:b', 'what?', 'tab\there', 'end.', 'end ', ' start', 'CON', 'con.txt', 'LPT1', 'com9.md', 'x'.repeat(201)]) check(`${JSON.stringify(bad.slice(0, 12))} can't be a name`, nameProblem(bad) !== '');
check('a free name counts up, whatever the capitals', freeName([], 'Untitled', '.md') === 'Untitled.md' && freeName(['untitled.md', 'Untitled 2.md'], 'Untitled', '.md') === 'Untitled 3.md');
check('sizes in words', sizeText(12) === '12 B' && sizeText(2048) === '2 KB' && sizeText(5 * 1024 * 1024) === '5.0 MB' && sizeText(50 * 1024 * 1024) === '50 MB');
{
  const now = new Date(2026, 5, 17, 12, 0).getTime();
  check('when a file was changed: yesterday, then the weekday', whenText(new Date(2026, 5, 16, 23, 59).getTime(), now) === 'Yesterday' && whenText(0, now) === '' && /\w+day/.test(whenText(new Date(2026, 5, 13, 9, 0).getTime(), now)));
}
check('a full path on the device is a workspace and a place in it', same(placeOf('/data/Documents', '/data/Documents/Notes/Trips/Rome.md'), { workspace: 'Notes', path: 'Trips/Rome.md' }) && same(placeOf('/data/Documents/', '/data/Documents/Notes'), { workspace: 'Notes', path: '' }));
check('a path outside the folder of the workspaces is in none', placeOf('/data/Documents', '/data/Documents-other/Notes/a.md') === null && placeOf('/data/Documents', '/data/Documents') === null && placeOf('/data/Documents', '/elsewhere/a.md') === null);
check('what the sync says about "this computer" is said about this device', inDeviceWords("That workspace folder can't be found on this computer.") === "That workspace folder can't be found on this device." && inDeviceWords('This computer is not paired. The other computer is.') === 'This device is not paired. The other computer is.');

console.log('\nwhere the person is');
{
  const file = (path) => ({ kind: 'file', workspace: 'Notes', path });
  const names = (places) => places.map((place) => place.route.path ?? place.route.kind).join();
  const first = begin();
  check('the app starts at home, with nowhere to go back to', here(first).kind === 'home' && first.at === 0 && stepTo(first, -1) === first);
  let nav = open(first, file('Trips/Rome.md'));
  nav = open(nav, file('Trips/Packing.md'));
  check('what is opened takes the place of what was seen, a step further', names(nav.tabs) === 'Trips/Packing.md' && names(nav.trail) === 'home,Trips/Rome.md,Trips/Packing.md' && nav.at === 2);
  check('opening what is seen already changes nothing', open(nav, file('Trips/Packing.md')) === nav);
  const feed = open(open(open(first, { kind: 'feeds' }), { kind: 'articles', feed: 'x' }), { kind: 'article', id: '1' });
  check('back from an article is its feed, from there the feeds, and from there nowhere', backFrom(feed).feed === 'x' && backFrom(stepTo(feed, 2)).kind === 'feeds' && backFrom(stepTo(feed, 1)) === null);
  check('a page below another leads to it wherever the person came from, and a file to home, not to the file before', backFrom(open(nav, { kind: 'tool', tool: 'dates' })).kind === 'tools' && backFrom(nav).kind === 'home' && backFrom(first) === null);
  const back = stepTo(nav, 1);
  check('back and forward walk the same trail', here(back).path === 'Trips/Rome.md' && here(stepTo(back, 2)).path === 'Trips/Packing.md' && back.trail.length === 3);
  check('a step to somewhere else ends the way forward', names(open(back, { kind: 'tools' }).trail) === 'home,Trips/Rome.md,tools');
  const two = open(nav, file('Ideas.md'), true);
  check('in a tab of its own, the other stays', names(two.tabs) === 'Trips/Packing.md,Ideas.md' && two.tab === 1);
  check('opening something a tab already has goes to that tab', open(two, file('Trips/Packing.md')).tab === 0 && open(two, file('Trips/Packing.md')).tabs.length === 2);
  check('a closed tab gives way to its neighbour, and the last one to home', here(closeTab(two, 1)).path === 'Trips/Packing.md' && here(closeTab(closeTab(two, 1), 0)).kind === 'home');
  check('closing a tab that is not seen leaves the seen one', here(closeTab(two, 0)).path === 'Ideas.md' && closeTab(two, 0).at === two.at);
  const renamed = navAfterRename(two, 'Notes', 'Trips', 'Journeys');
  check('renaming a folder keeps its files open, here and on the way back', names(renamed.tabs) === 'Journeys/Packing.md,Ideas.md' && names(renamed.trail) === 'home,Journeys/Rome.md,Journeys/Packing.md,Ideas.md');
  check('renaming in another workspace changes nothing here', same(navAfterRename(two, 'Journal', 'Trips', 'X'), two));
  check('a removed folder takes the places inside it with it, a workspace all of its own', goneWith(file('Trips/Rome.md'), 'Notes', 'Trips') && !goneWith(file('Ideas.md'), 'Notes', 'Trips') && goneWith({ kind: 'brain', workspace: 'Notes' }, 'Notes', '') && !goneWith(file('Ideas.md'), 'Journal', '') && !goneWith({ kind: 'sync' }, 'Notes', ''));
  const less = without(nav, (route) => goneWith(route, 'Notes', 'Trips'));
  check('without them, what was before is seen', here(less).kind === 'home' && less.at === 0 && less.trail.length === 1 && less.tabs.length === 1);
  check('swiping to another tab the page goes with the finger, and gives only a little where there is none', follow(-120, 400, true) === -120 && follow(900, 400, true) === 400 && follow(120, 400, false) > 0 && follow(120, 400, false) < 40);
  {
    const corners = [{ x: 20, y: 10 }, { x: 90, y: 25 }, { x: 80, y: 95 }, { x: 5, y: 80 }], at = onPhoto(corners), near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
    check('a scanned page has its corners where they were put', near(at(0, 0), corners[0]) && near(at(1, 0), corners[1]) && near(at(1, 1), corners[2]) && near(at(0, 1), corners[3]));
    // Grey paper, darker to the right, with a black line down its middle.
    const width = 100, height = 60, data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.fill(Math.abs(x - 50) < 3 ? 20 : 210 - x / 3, (y * width + x) * 4, (y * width + x) * 4 + 3);
    const page = flatten({ data, width, height }, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }]), clean = whiten(page), light = (x) => clean.data[(30 * width + x) * 4];
    check('its paper comes out white, shadow and all, and its ink stays dark', page.width === 100 && page.height === 60 && light(10) === 255 && light(90) === 255 && light(50) < 40);
  }
  check('and goes the rest of the way as fast as it was thrown, within reason', glideTime(200, 2) === 260 && glideTime(300, 9) === 160 && glideTime(300, 0.1) === 380 && glideTime(200, -2) === 340);
  check('a drawer comes to rest where it was going, not where it was let go', restingPlace(60, 0, [0, 300]) === 0 && restingPlace(60, 1, [0, 300]) === 300 && restingPlace(250, -1, [0, 300]) === 0);
}

console.log('\nthe gamepad');
{
  check('a finger on a pad goes to the nearest of four ways', directionOf(10, 3) === 'right' && directionOf(-10, 3) === 'left' && directionOf(2, -9) === 'up' && directionOf(2, 9) === 'down');
  const schema = new Schema({ nodes: { doc: { content: 'block+' }, text: {}, paragraph: { content: 'text*', group: 'block' }, blockquote: { content: 'block+', group: 'block' }, bulletList: { content: 'listItem+', group: 'block' }, listItem: { content: 'paragraph block*' } } });
  const p = (text) => schema.node('paragraph', null, text ? [schema.text(text)] : []), li = (...inside) => schema.node('listItem', null, inside.map((one) => (typeof one === 'string' ? p(one) : one))), ul = (...items) => schema.node('bulletList', null, items), quote = (...inside) => schema.node('blockquote', null, inside);
  const told = (node) => (node.isTextblock ? node.textContent : `${{ doc: '', bulletList: 'ul', listItem: '-', blockquote: '>' }[node.type.name]}(${node.content.content.map(told).join(' ')})`);
  const at = (blocks, text) => { const doc = schema.node('doc', null, blocks); let pos = 0; doc.descendants((node, where) => { if (node.isTextblock && node.textContent === text) pos = where + 1; }); return EditorState.create({ doc, selection: TextSelection.create(doc, pos + 1) }); };
  const goes = (blocks, text, way) => { const tr = moveUnit(at(blocks, text), way); if (!tr) return null; tr.doc.check(); return tr.selection.$head.parent.textContent === text && tr.selection.$head.parentOffset === 1 ? told(tr.doc) : 'the caret was lost'; };
  check('a paragraph goes past its neighbour', goes([p('aa'), p('bb')], 'bb', -1) === '(bb aa)' && goes([p('aa'), p('bb')], 'aa', 1) === '(bb aa)');
  check('and nowhere at the end', goes([p('aa'), p('bb')], 'aa', -1) === null);
  check('an item goes past its neighbour in the list', goes([ul(li('aa'), li('bb'))], 'bb', -1) === '(ul(-(bb) -(aa)))');
  check('a nested item leaves its list beside the one it was in', goes([ul(li('aa', ul(li('bb'), li('cc'))))], 'bb', -1) === '(ul(-(bb) -(aa ul(-(cc)))))' && goes([ul(li('aa', ul(li('bb'))))], 'bb', 1) === '(ul(-(aa) -(bb)))');
  check('an item leaves its list past what stands next to it', goes([p('aa'), ul(li('bb'), li('cc'))], 'bb', -1) === '(ul(-(bb)) aa ul(-(cc)))');
  check('a line leaves a quote at its edge', goes([quote(p('aa'), p('bb'))], 'bb', 1) === '(>(aa) bb)');
  check('the bin takes the caret\'s line and no other', told(removeUnit(at([ul(li('aa'), li('bb'))], 'aa')).doc) === '(ul(-(bb)))' && told(removeUnit(at([p('aa'), p('bb')], 'bb')).doc) === '(aa)');
}

console.log('\nfavorites, pins and tags');
{
  const store = memory();
  check('a workspace with nothing remembered has no marks', same(readOrganization('Notes', store), {}));
  let records = withMarks({}, 'Trips/Rome.md', { tags: ['travel'], pinned: false, favorite: true });
  records = withMarks(records, 'a.md', { tags: [], pinned: true, favorite: false });
  records['tag:travel'] = { name: 'Travel', color: '#3b82f6' };
  records['order:'] = ['a.md', 'Trips'];
  records['order:Trips'] = ['Trips/Rome.md'];
  records['later:thing'] = { kept: true };
  check('marks are read back', marksOf(records, 'Trips/Rome.md').favorite && marksOf(records, 'a.md').pinned && !marksOf(records, 'none.md').favorite);
  check('a file with no mark left has no record', !('item:a.md' in withMarks(records, 'a.md', { tags: [], pinned: false, favorite: false })));
  check('tags are found', tagsIn(records).get('travel')?.name === 'Travel' && tagsIn(records).size === 1);
  check('everything with a mark is listed by its place', same(markedIn(records).map((item) => item.path), ['a.md', 'Trips/Rome.md']));
  const moved = afterRename(records, 'Trips', 'Journeys');
  check('renaming a folder takes the marks of what is in it along', marksOf(moved, 'Journeys/Rome.md').favorite && !('item:Trips/Rome.md' in moved));
  check('and the order a computer keeps for it', same(moved['order:'], ['a.md', 'Journeys']) && same(moved['order:Journeys'], ['Journeys/Rome.md']) && !('order:Trips' in moved));
  check('records Comet Mobile does not know are kept as they are', same(moved['later:thing'], { kept: true }) && same(moved['tag:travel'], records['tag:travel']));
  const gone = afterRemoval(records, 'Trips');
  check('removing a folder forgets the marks of what was in it', !('item:Trips/Rome.md' in gone) && !('order:Trips' in gone) && same(gone['order:'], ['a.md']) && marksOf(gone, 'a.md').pinned && same(gone['later:thing'], { kept: true }));
  check('saved marks are read back from the store', saveOrganization('Notes', records, store) && same(readOrganization('Notes', store), records));
  check('each workspace has its own', same(readOrganization('Journal', store), {}));
  store.setItem('comet-mobile:organization:v1:Broken', '{not json');
  check('a store that can\'t be read is "unknown", never "empty"', readOrganization('Broken', store) === null && readOrganization('Notes', undefined) === null && organizationKind(store).read('Broken') === null);
}

console.log('\nwhat a note is read as');
{
  check('the desktop editor\'s non-breaking spaces and tags are not shown', forReading('a&nbsp;b&amp;nbsp;c\u00a0d <u>e</u> <span style="color:red">f</span><br>g') === 'a b c d e f g');
  check('ordinary text is left alone', forReading('1 < 2 & 3 > 2, <b>bold</b>') === '1 < 2 & 3 > 2, <b>bold</b>');
  check('a picture beside the note is a file of the workspace', pictureInWorkspace('Trips/Rome.md', 'photo.png') === 'Trips/photo.png' && pictureInWorkspace('Rome.md', './img/a%20b.png') === 'img/a b.png' && pictureInWorkspace('Trips/Rome.md', '../cover.jpg') === 'cover.jpg' && pictureInWorkspace('Trips/Rome.md', '/cover.jpg') === 'cover.jpg');
  check('a picture on the web is never fetched', pictureInWorkspace('a.md', 'https://example.org/a.png') === null && pictureInWorkspace('a.md', '//example.org/a.png') === null && pictureInWorkspace('a.md', 'data:image/png;base64,AAAA') === null && pictureInWorkspace('a.md', 'file:///etc/passwd') === null);
  check('a picture can\'t be named out of the workspace', pictureInWorkspace('a.md', '../../secret.png') === null && pictureInWorkspace('Trips/a.md', '../../x.png') === null);
  const blocks = parseBlocks('# Title\n\n- [ ] one\n- [x] two\n\ntext');
  check('the parser shared with the desktop reads headings and tasks', blocks[0].kind === 'h' && blocks.some((block) => block.kind === 'ul' && block.items.length === 2 && block.items[0].box && block.items[1].done));
}

console.log('\nthe name a device gets the first time');
check('an iPhone', firstDeviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5, 390) === 'iPhone');
check('an iPad, also when it says it is a Mac', firstDeviceName('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 5, 820) === 'iPad' && firstDeviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, 820) === 'iPad');
check('an Android phone and tablet', firstDeviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari', 5, 412) === 'Android phone' && firstDeviceName('Mozilla/5.0 (Linux; Android 14; SM-X710) Safari', 5, 800) === 'Android tablet');

console.log('\nthe stand-in device (browser preview)');
{
  const store = memory();
  let now = 1_800_000_000_000;
  const device = standInDevice(store, () => now);
  check('it has the sample workspaces', same((await device.workspaces()).map((item) => item.name), ['Journal', 'Notes']));
  const top = await device.list('Notes', '');
  check('folders come first, and Comet\'s own folder is not listed', top[0].name === 'Trips' && top[0].dir && !top.some((item) => item.name.startsWith('.')));
  check('entries are named by their place inside the workspace', same((await device.list('Notes', 'Trips')).map((item) => item.path), ['Trips/Packing.md', 'Trips/Rome.md']));
  check('a folder that is not there fails, rather than looking empty', await device.list('Notes', 'Nowhere').then(() => false, () => true));
  check('a file that is not there reads as null', await device.read('Notes', 'none.md') === null && typeof (await device.read('Notes', 'Welcome.md')) === 'string');
  await device.createNote('Notes', 'New.md', 'hello');
  check('a new note never replaces a file', await device.createNote('Notes', 'New.md', 'other').then(() => false, () => true) && await device.read('Notes', 'New.md') === 'hello');
  check('a name that could not be synced is refused', await device.createNote('Notes', 'a:b.md', '').then(() => false, () => true) && await device.createFolder('Notes', 'CON').then(() => false, () => true));
  check('renaming a folder moves what is in it', await device.rename('Notes', 'Trips', 'Journeys') === 'Journeys' && await device.read('Notes', 'Journeys/Rome.md') !== null && await device.read('Notes', 'Trips/Rome.md') === null);
  check('renaming onto a name that is taken is refused', await device.rename('Notes', 'New.md', 'Ideas.md').then(() => false, () => true));
  check('search finds names and text, and needs every word', same((await device.search('Notes', 'rome')).map((hit) => hit.path).sort(), ['Journeys/Packing.md', 'Journeys/Rome.md', 'Welcome.md']) && (await device.search('Notes', 'pantheon friday')).length === 1 && (await device.search('Notes', 'pantheon zebra')).length === 0 && (await device.search('Notes', '  ')).length === 0);
  await device.remove('Notes', 'Journeys');
  check('removing a folder removes what is in it', await device.read('Notes', 'Journeys/Rome.md') === null && !(await device.list('Notes', '')).some((item) => item.name === 'Journeys'));
  const again = standInDevice(store, () => now);
  check('what was changed is still there when the preview is opened again', await again.read('Notes', 'New.md') === 'hello');

  check('sync is off until it is turned on', (await device.syncStatus()).enabled === false);
  const heard = [];
  const stop = device.listen((event) => heard.push(event));
  await device.syncEnable(true);
  check('turning it on is told to the window', heard.at(-1)?.kind === 'status' && heard.at(-1).status.enabled && heard.at(-1).status.found.length === 1);
  check('a wrong code does not pair', await device.pair('192.168.1.20', 'AAAA-BBBB-CCCC').then(() => false, () => true) && (await device.syncStatus()).peers.length === 0);
  check('the right code pairs', await device.pair('192.168.1.20', 'K7QM-2HXP-9RTD') === 'Desk' && (await device.syncStatus()).peers[0].name === 'Desk');
  await device.share('Notes', true);
  check('a workspace turned on is listed with its folder', (await device.syncStatus()).shares[0].path === `${device.home}/Notes`);
  const remote = await device.remote('b'.repeat(32));
  check('the other computer\'s workspace is not here yet', remote[0].name === 'Recipes' && remote[0].here === null);
  check('getting it brings its files under the name chosen', await device.join(remote[0].id, 'Cooking') === 'Cooking' && await device.read('Cooking', 'Focaccia.md') !== null && (await device.remote('b'.repeat(32)))[0].here === `${device.home}/Cooking`);
  check('the same workspace can\'t be brought a second time', await device.join(remote[0].id, 'Again').then(() => false, () => true));
  await device.removeWorkspace('Cooking');
  check('removing a workspace stops its sync', !(await device.syncStatus()).shares.some((share) => share.path.endsWith('/Cooking')) && !(await device.workspaces()).some((item) => item.name === 'Cooking'));
  await device.write('Journal', 'Focaccia.md', 'mine');
  check('joined with a workspace here, the files of both are kept and one already here is not replaced', await device.join(remote[0].id, 'Recipes', 'Journal') === 'Journal' && await device.read('Journal', 'Focaccia.md') === 'mine' && await device.read('Journal', 'Pesto.md') !== null && await device.read('Journal', 'Monday.md') !== null);
  stop();
}

console.log('\nfavorites and pins travel in the workspace\'s own file');
{
  const store = memory(), files = memory();
  const device = standInDevice(files, () => Date.now());
  let arrivals = 0;
  const data = createData(device, () => { arrivals += 1; }, { delay: 5, store });
  await data.open('Notes');
  const held = readOrganization('Notes', store);
  check('opening a workspace reads the marks a computer wrote into it', marksOf(held, 'Trips/Rome.md').favorite && marksOf(held, 'Welcome.md').pinned && tagsIn(held).get('travel')?.name === 'Travel' && arrivals === 1);

  saveOrganization('Notes', withMarks(held, 'Ideas.md', { tags: [], pinned: false, favorite: true }), store);
  data.touched('Notes');
  await data.flush();
  const doc = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('a favorite set here is written to the file, in the form the desktop app reads', doc.status === 'ready' && same(doc.records['item:Ideas.md']?.value, { tags: [], pinned: false, favorite: true }));
  check('what the computer wrote is still in the file', same(doc.records['item:Trips/Rome.md']?.value, { tags: ['travel'], pinned: false, favorite: true }) && same(doc.records['tag:home']?.value, { name: 'Home', color: '#22c55e' }));

  // a computer changes the file: it unpins Welcome, stars Shopping, and orders the files, which Comet Mobile does not show
  const theirs = JSON.parse(await device.read('Notes', '.comet/organization.json'));
  const at = Date.now() + 1000;
  theirs.records['item:Welcome.md'] = { at, gone: true };
  theirs.records['item:Shopping.txt'] = { at, value: { tags: ['home'], pinned: false, favorite: true } };
  theirs.records['order:'] = { at, value: ['Ideas.md', 'Welcome.md'] };
  await device.write('Notes', '.comet/organization.json', JSON.stringify(theirs));
  await data.filesChanged('Notes', ['.comet/organization.json']);
  const after = readOrganization('Notes', store);
  check('a change a computer made arrives here', !marksOf(after, 'Welcome.md').pinned && marksOf(after, 'Shopping.txt').favorite && marksOf(after, 'Ideas.md').favorite && arrivals === 2);
  check('what Comet Mobile does not show is kept on the device', same(after['order:'], ['Ideas.md', 'Welcome.md']));
  await data.filesChanged('Notes', ['Welcome.md', 'Trips/Rome.md']);
  check('a sync that changed only notes does not touch the marks', arrivals === 2);

  saveOrganization('Notes', withMarks(after, 'Ideas.md', { tags: [], pinned: true, favorite: true }), store);
  data.touched('Notes');
  await data.flush();
  const last = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('and is still in the file after the next change made here', same(last.records['order:']?.value, ['Ideas.md', 'Welcome.md']) && last.records['item:Ideas.md'].value.pinned === true);

  await device.write('Notes', '.comet/organization.json', '{"format":"comet-workspace-data","kind":"organization","version":99,"records":{}}');
  await data.filesChanged('Notes', ['.comet/organization.json']);
  saveOrganization('Notes', withMarks(readOrganization('Notes', store), 'Ideas.md', { tags: [], pinned: false, favorite: false }), store);
  data.touched('Notes');
  await data.flush();
  await sleep(10);
  check('a file written by a newer Comet is left exactly as it is', (await device.read('Notes', '.comet/organization.json')).includes('"version":99'));
}

{
  const entry = (path, dir = false) => ({ path, dir, modified: 0 });
  const entries = [entry('b.md'), entry('a.md'), entry('Zoo', true), entry('c.md')];
  const records = withIcon(withOrder({}, '', ['c.md', 'b.md']), '📚');
  const listed = treeRows(entries, new Set(), new Set(), false, ordersIn(records)).map((row) => row.entry.path).join();
  check('files are listed as on the desktop: in the order dragged, then folders and names', listed === 'c.md,b.md,Zoo,a.md');
  check('the icon of a workspace is read from the file that travels with it', iconOf(records) === '📚' && iconOf({}) === '');
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
