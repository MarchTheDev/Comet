/**
 * Comet Mobile, used: the whole app is drawn in a pretend window with the
 * stand-in device behind it, and tapped and typed in the way a person would.
 * What is checked is what ends up in the files, not only what is on the page.
 */
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App.tsx';
import { standInDevice } from '../src/standIn.ts';
import { parseDoc } from '../../shared/ts/portable.ts';
import { parseTodo } from '../../shared/ts/todo.ts';
import { parseWhiteboard } from '../../shared/ts/whiteboard.ts';
import { SWIPE_FAR_ENOUGH } from '../src/SwipeBack.tsx';

let failures = 0;
const check = (name, ok) => { if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function start({ wide = false } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'https://comet-mobile.test/' });
  const { window } = dom;
  // React takes this pretend window for an old browser and asks for these.
  window.HTMLElement.prototype.attachEvent = function (name, listener) { this.addEventListener(name.replace(/^on/, ''), listener); };
  window.HTMLElement.prototype.detachEvent = function (name, listener) { this.removeEventListener(name.replace(/^on/, ''), listener); };
  window.matchMedia = (query) => ({ matches: wide && query.includes('min-width'), media: query, addEventListener() {}, removeEventListener() {} });
  globalThis.window = window; globalThis.document = window.document; globalThis.localStorage = window.localStorage; globalThis.matchMedia = window.matchMedia;
  globalThis.Node = window.Node; globalThis.HTMLElement = window.HTMLElement; globalThis.Element = window.Element; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // The note editor asks the window for these.
  globalThis.MutationObserver = window.MutationObserver; globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window); globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
  // The pretend window lays nothing out: a stretch of text has no place on it.
  window.Range.prototype.getClientRects = () => [];
  window.Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  const device = standInDevice(window.localStorage);
  const events = [];
  const listen = device.listen.bind(device);
  let tell = () => {};
  device.listen = (listener) => { tell = listener; return listen(listener); };
  const root = createRoot(document.getElementById('root'));
  const settle = async (ms = 30) => { await act(async () => { await sleep(ms); }); };
  await act(async () => root.render(React.createElement(App, { device })));
  await settle();
  const shown = (element) => { for (let node = element; node && node !== document.body; node = node.parentElement) if (node.hidden) return false; return true; };
  const all = (selector) => [...document.querySelectorAll(selector)].filter(shown);
  const find = (label, selector = 'button') => all(selector).find((element) => element.getAttribute('aria-label') === label || element.textContent.trim() === label) ?? all(selector).find((element) => element.textContent.trim().startsWith(label));
  const tap = async (label, selector) => {
    const element = find(label, selector);
    // A phone draws no back button by default: going back is the system's own, so "tap Back" goes back that way.
    if (!element && label === 'Back') { await systemBack(); return; }
    if (!element) throw new Error(`nothing to tap called "${label}"`);
    await act(async () => { element.click(); }); await settle();
  };
  const type = async (element, value) => {
    const proto = element instanceof window.HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    // React takes the pretend window for an old browser, which tells of typing in this way.
    await act(async () => { element.focus(); });
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
      const told = new window.Event('propertychange', { bubbles: true });
      Object.defineProperty(told, 'propertyName', { value: 'value' });
      element.dispatchEvent(told);
    });
  };
  const submit = async () => { const form = all('form').at(-1); await act(async () => { form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); }); await settle(); };
  const systemBack = async () => { await act(async () => { window.history.back(); await sleep(20); }); await settle(); };
  const title = () => all('.bar-title h1, .cover-text h1').map((heading) => heading.textContent);
  /** The note that is open, as its editor; `write` does to it what typing would. */
  const note = () => all('.note-rich')[0]?.editor;
  const write = async (change) => { await act(async () => { change(note()); }); };
  /** From home to the list of workspaces, and into one. */
  const into = async (workspace) => { await tap('Workspaces', '.tab'); if (workspace) await tap(workspace, '.row-main'); };
  const rows = () => all('.row-title').map((row) => row.textContent);
  const text = () => all('.pane').map((pane) => pane.textContent).join('\n');
  const close = async () => { await act(async () => root.unmount()); window.close(); delete globalThis.IS_REACT_ACT_ENVIRONMENT; };
  return { device, window, settle, all, find, tap, type, submit, systemBack, title, rows, text, close, events, note, write, into, send: (event) => act(async () => { tell(event); }) };
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: reading, ticking and writing a note');
{
  const app = await start();
  const { device } = app;
  check('the app opens on home, which leads to the four parts', app.title().join() === 'Comet' && app.all('.hub-card strong').map((card) => card.textContent).join() === 'Workspaces,Feeds,Calendar,Tools' && app.all('.hub-card')[0].textContent.includes('2 workspaces'));
  check('home keeps the notes last worked on one tap away', app.rows().slice(0, 3).join() === 'Welcome,Ideas,Rome');
  check('home greets by the time of day', /^Good (morning|afternoon|evening)|^Still up/.test(app.all('.cover-text p')[0]?.textContent ?? ''));
  await app.tap('Workspaces', '.hub-card');
  check('the workspaces of this device are a part of their own', app.title().join() === 'Workspaces' && app.rows().join() === 'Journal,Notes' && app.all('.tab.is-on')[0]?.textContent === 'Workspaces');
  await app.tap('Notes', '.row-main');
  check('a workspace lists its folders and files, pinned ones first', app.title().join() === 'Notes' && app.rows().slice(-6).join('|') === 'Welcome|Trips|Before the trip|Ideas|Kitchen plan|Shopping.txt');
  check('favorites are at the top, wherever they are in the workspace', app.all('.section').map((item) => item.textContent).join() === 'Favorites,Everything' && app.rows()[0] === 'Rome');
  check('Comet\'s own folder is never listed', !app.rows().some((row) => row.startsWith('.')) && !app.text().includes('organization.json'));
  await app.tap('Welcome', '.row-main');
  const page = () => app.all('.note-rich')[0];
  check('a note opens for reading, drawn from its Markdown', app.title().join() === 'Welcome' && page().querySelector('h1')?.textContent === 'Welcome to Comet Mobile' && page().querySelectorAll('blockquote').length === 1 && page().querySelector('strong')?.textContent === 'Sync');
  check('nothing of the Markdown\'s own signs is left on the page', !page().textContent.includes('**') && !page().textContent.includes('- ['));
  check('while reading, nothing can be typed and no row of buttons is shown', page().getAttribute('contenteditable') === 'false' && app.all('.formats').length === 0);
  check('a phone draws no back button: the system\'s own back goes back', !app.find('Back'));
  const before = await device.read('Notes', 'Welcome.md');
  const boxes = () => [...page().querySelectorAll('input[type=checkbox]')];
  check('tasks are boxes: one done, two not', boxes().map((box) => box.checked).join() === 'true,false,false');
  await act(async () => { boxes()[1].checked = true; boxes()[1].dispatchEvent(new app.window.Event('change', { bubbles: true })); });
  await app.settle(60);
  await app.send({ kind: 'flush', id: 1 });
  await app.settle(40);
  check('a box can be ticked while reading, and the file is changed', (await device.read('Notes', 'Welcome.md')).includes('- [x] Open a note\n- [x] Tick this box\n- [ ] Pair with Comet') && boxes().map((box) => box.checked).join() === 'true,true,false');
  check('and nothing else in the file is', (await device.read('Notes', 'Welcome.md')).replace('- [x] Tick this box', '- [ ] Tick this box').trim() === before.trim());

  await app.tap('Edit');
  check('the pencil opens the note for writing, with a row of buttons for the shape of the text', page().getAttribute('contenteditable') === 'true' && app.all('.formats .format').map((button) => button.getAttribute('aria-label')).join() === 'Bold,Italic,Text size,Text colour,Highlight,Heading,List,To-do list,Strike through,Code,Insert table,Insert divider,Undo,Redo');
  await app.write((note) => note.commands.insertContentAt(note.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'A line typed on the phone.' }] }));
  check('what is typed is not lost while it waits to be saved', app.text().includes('Saving…'));
  await app.send({ kind: 'flush', id: 7 });
  await app.settle(40);
  check('a sync that is about to read the files gets what was typed first', (await device.read('Notes', 'Welcome.md')).trimEnd().endsWith('A line typed on the phone.'));
  await app.write((note) => note.commands.insertContentAt(note.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'More.' }] }));
  await app.tap('Done');
  await app.settle(40);
  check('"Done" saves at once and shows the note for reading again', (await device.read('Notes', 'Welcome.md')).trimEnd().endsWith('More.') && page().getAttribute('contenteditable') === 'false' && app.text().includes('Saved'));

  // size and colour
  await app.tap('Edit');
  await app.write((note) => note.chain().setTextSelection({ from: note.state.doc.content.size - 6, to: note.state.doc.content.size - 1 }).run());
  await app.tap('Text size');
  check('the sizes are offered by name', app.all('.sheet .choice').map((choice) => choice.textContent).join() === 'Small,Normal,Large,Larger,Huge');
  await app.tap('Large', '.choice');
  await app.tap('Text colour');
  await app.tap('Colour #78b5cf');
  await app.tap('Done');
  await app.settle(40);
  const styled = await device.read('Notes', 'Welcome.md');
  check('the size and the colour given to a word are written into the note', /font-size: 20px/.test(styled) && /color: #78b5cf/i.test(styled) && page().querySelector('span[style*="20px"]')?.textContent === 'More.');
  check('in the way the desktop app writes them, so it reads them back', styled.includes('<span style="'));

  // a sync brings another version of the open note
  await device.write('Notes', 'Welcome.md', '# Changed on the computer\n');
  await app.send({ kind: 'changed', workspace: 'Notes', paths: ['Welcome.md'] });
  await app.settle(40);
  check('a note a sync changed while it is open shows the new text', page().querySelector('h1')?.textContent === 'Changed on the computer');
  await app.tap('Edit');
  await app.write((note) => note.commands.setContent('# Being typed here', { contentType: 'markdown' }));
  await device.write('Notes', 'Welcome.md', '# Changed again on the computer\n');
  await app.send({ kind: 'changed', workspace: 'Notes', paths: ['Welcome.md'] });
  await app.settle(80);
  const copies = (await device.list('Notes', '')).filter((item) => item.name.includes('conflict'));
  check('when it changed elsewhere while being typed here, both versions are kept', copies.length === 1 && await device.read('Notes', copies[0].path) === '# Changed again on the computer\n' && (await device.read('Notes', 'Welcome.md')).trim() === '# Being typed here');

  // The app was put aside, a sync ran meanwhile and the page never heard of it.
  await app.tap('Done');
  await app.settle(40);
  await device.write('Notes', 'Welcome.md', '# Arrived while the phone was in a pocket\n');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.settle(60);
  check('looked at again after being put aside, an open note shows what arrived meanwhile', page().querySelector('h1')?.textContent === 'Arrived while the phone was in a pocket');
  await app.tap('Edit');
  await app.write((note) => note.commands.insertContentAt(note.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'And one more line.' }] }));
  await app.tap('Done');
  await app.settle(40);
  check('and writing on goes on from that text, with no copy made', /^# Arrived while the phone was in a pocket\n+And one more line\.\n*$/.test(await device.read('Notes', 'Welcome.md')) && (await device.list('Notes', '')).filter((item) => item.name.includes('conflict')).length === 1);

  await app.systemBack();
  check('the system\'s back closes the note', app.title().join() === 'Notes');
  await app.systemBack();
  check('then leaves the workspace', app.title().join() === 'Workspaces');
  await app.systemBack();
  check('and from the workspaces leads home', app.title().join() === 'Comet' && app.all('.tab.is-on')[0]?.textContent === 'Home');
  await app.tap('Settings', '.row-main');
  await app.tap('Show a back button', '[role=switch]');
  check('a back button can be brought back on a phone', Boolean(app.find('Back')));
  await app.tap('Show a back button', '[role=switch]');
  check('and taken away again, leaving the back to the system', !app.find('Back'));
  await app.systemBack();
  check('home leads to search in one tap', Boolean(app.find('Search notes, files and tags', '.home-search')));
  await app.tap('Search notes, files and tags', '.home-search');
  check('and search opens over the workspace', app.title().join() === 'Search');
  await app.systemBack();
  await app.close();
}

console.log('\na phone: making, renaming, marking and removing');
{
  const app = await start();
  const { device } = app;
  await app.into('Notes');
  await app.tap('New');
  check('a note, a to-do board, an edgeless or a folder can be made', app.all('.sheet .choice').map((choice) => choice.textContent).join() === 'Note,To-do board,Edgeless,Folder');
  await app.tap('Note', '.choice');
  await app.type(app.all('.sheet input')[0], 'Groceries');
  await app.submit();
  check('a new note is a Markdown file, opened for writing at once', await device.read('Notes', 'Groceries.md') === '' && app.title().join() === 'Groceries' && app.all('.note-rich')[0]?.getAttribute('contenteditable') === 'true');
  const rich = app.all('.note-rich')[0];
  // The words are drawn on the block (::before, from data-ghost), not put
  // into the line, so nothing has to be taken out of the note's text.
  const ghosts = rich ? [...rich.querySelectorAll('.comet-ghost-block')].map((ghost) => ghost.getAttribute('data-ghost') ?? '') : [];
  check('an empty note holds nothing: no words stand where the person\'s will', rich.textContent === '' && app.all('.note-host [placeholder], .note-host [data-placeholder], .note-host .is-empty, .note-host .is-editor-empty').length === 0);
  check('an empty block shows ghost words, drawn only: start writing', ghosts.join(' ').includes('Start writing'));
  await app.write((note) => note.commands.setContent('- [ ] eggs', { contentType: 'markdown' }));
  await app.tap('Back');
  await app.settle(40);
  check('leaving a note saves it', (await device.read('Notes', 'Groceries.md')).trim() === '- [ ] eggs' && app.rows().includes('Groceries'));

  await app.tap('New');
  await app.tap('Note', '.choice');
  await app.type(app.all('.sheet input')[0], 'groceries');
  await app.submit();
  check('a second note with the same title is refused, with the reason', app.all('.problem')[0]?.textContent.includes('already') && (await device.read('Notes', 'Groceries.md')).trim() === '- [ ] eggs');
  await app.type(app.all('.sheet input')[0], 'a:b');
  await app.submit();
  check('a name a computer could not hold is refused', app.all('.problem')[0]?.textContent.includes("can't contain"));
  await app.tap('Cancel');

  await app.tap('More for Groceries.md', '.row-more').catch(() => app.tap('More for Groceries', '.row-more'));
  await app.tap('Add to favorites', '.choice');
  await app.settle(900);
  const doc = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('a favorite set on the phone is in the workspace\'s file, for the sync to carry', doc.status === 'ready' && doc.records['item:Groceries.md']?.value?.favorite === true && doc.records['item:Trips/Rome.md']?.value?.favorite === true);
  check('and is shown among the favorites', app.rows().slice(0, 2).join() === 'Groceries,Rome');

  await app.tap('More for Trips', '.row-more');
  await app.tap('Rename', '.choice');
  await app.type(app.all('.sheet input')[0], 'Journeys');
  await app.submit();
  await app.settle(900);
  const moved = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('renaming a folder moves its files', await device.read('Notes', 'Journeys/Rome.md') !== null && await device.read('Notes', 'Trips/Rome.md') === null && app.rows().includes('Journeys'));
  check('and the favorite inside it stays a favorite, here and in the file', app.rows().slice(0, 2).join() === 'Groceries,Rome' && moved.records['item:Journeys/Rome.md']?.value?.favorite === true && !moved.records['item:Trips/Rome.md']?.value);

  await app.tap('Journeys', '.row-main');
  await app.tap('Rome', '.row-main');
  check('a note deep in the workspace says where it is', app.all('.bar-title p')[0]?.textContent === 'Notes › Journeys');
  await app.tap('More');
  await app.tap('Delete', '.choice');
  check('deleting asks first, and says what happens', app.all('.sheet-text')[0]?.textContent.includes('for good'));
  await app.tap('Delete', '.button');
  await app.settle(900);
  const after = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('a deleted note is gone, its page is left, and its favorite is forgotten', await device.read('Notes', 'Journeys/Rome.md') === null && app.title().join() === 'Journeys' && !after.records['item:Journeys/Rome.md']?.value);
  await app.systemBack();
  check('the system\'s back still goes one step at a time afterwards', app.title().join() === 'Notes');

  await app.tap('Search');
  await app.type(app.all('.search-field input')[0], 'eggs');
  await app.settle(320);
  check('search finds a note by its text and shows the line', app.rows().join() === 'Groceries' && app.all('.row-meta')[0]?.textContent.includes('eggs'));
  await app.tap('Groceries', '.row-main');
  check('and opens it', app.title().join() === 'Groceries' && app.all('.note-rich input[type=checkbox]').length === 1);
  await app.tap('Back'); await app.tap('Back');

  await device.createNote('Notes', 'Archive.zip', 'PK');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.settle(40);
  await app.tap('Archive.zip', '.row-main');
  check('a file Comet Mobile can\'t open says so, and that it is kept and synced', app.text().includes("can't open this kind of file") && app.text().includes('synced like every other file') && await device.read('Notes', 'Archive.zip') === 'PK');
  await app.tap('Back'); await app.tap('Back');

  await app.tap('New workspace');
  await app.type(app.all('.sheet input')[0], 'Work');
  await app.submit();
  check('a new workspace is made and opened', app.title().join() === 'Work' && (await device.workspaces()).some((item) => item.name === 'Work') && app.text().includes('Nothing here yet'));
  await app.tap('Back');
  await app.tap('More for Work', '.row-more');
  await app.tap('Remove from this device', '.choice');
  await app.tap('Remove', '.button');
  check('and removed again, after asking', !(await device.workspaces()).some((item) => item.name === 'Work') && app.rows().join() === 'Journal,Notes');
  await app.close();
}

console.log('\na phone: sync with a computer');
{
  const app = await start();
  const { device } = app;
  await app.tap('Sync', '.row-main');
  check('sync is off until the person turns it on', app.find('Sync on this device', '[role=switch]').getAttribute('aria-checked') === 'false' && !app.text().includes('Computers'));
  check('the page says that nothing leaves the network', app.text().includes('nothing is sent over the internet'));
  await app.tap('Sync on this device', '[role=switch]');
  check('turned on, it offers to pair and lists the workspaces here', app.find('Sync on this device', '[role=switch]').getAttribute('aria-checked') === 'true' && !!app.find('Type a code') && !!app.find('Sync Notes', '[role=switch]'));
  {
    const card = () => app.all('.section').find((item) => item.textContent === 'Replaced files')?.nextElementSibling;
    check('what a sync replaced here is counted, with the room it takes', card()?.textContent.includes('Put aside right now: 3 files, 184 KB') && card().textContent.includes('30 days') && card().textContent.includes('500 MB'));
    const fields = () => [...card().querySelectorAll('select')];
    check('how long and how much is kept is chosen from a few', fields().length === 2 && [...fields()[0].options].map((option) => option.textContent).join() === '1 day,7 days,30 days,90 days' && fields()[0].value === '30' && fields()[1].value === '500');
    await act(async () => { fields()[0].value = '7'; fields()[0].dispatchEvent(new app.window.Event('change', { bubbles: true })); }); await app.settle();
    check('and the choice is given to the device', (await device.replaced()).days === 7 && (await device.replaced()).megabytes === 500 && card().textContent.includes('stays for 7 days'));
    await app.tap('Remove them now');
    check('removing them asks first, and says the workspaces are not touched', app.text().includes('Remove the replaced files?') && app.text().includes('not touched') && (await device.replaced()).files === 3);
    await app.tap('Keep them');
    check('kept when the answer is no', (await device.replaced()).files === 3 && !app.text().includes('Remove the replaced files?'));
    await app.tap('Remove them now'); await app.tap('Remove them for good');
    check('and gone when it is yes, with nothing left to remove', (await device.replaced()).files === 0 && card().textContent.includes('Nothing is put aside right now.') && !app.find('Remove them now'));
  }
  await app.tap('Type a code');
  check('a computer found on the network is offered, and chosen when it is the only one', app.all('.found-item').length === 1 && app.all('.panel input')[0].value === '192.168.1.20:47820');
  await app.type(app.all('.code-input')[0], 'aaaa bbbb cccc');
  check('a code is tidied into groups as it is typed', app.all('.code-input')[0].value === 'AAAA-BBBB-CCCC');
  await app.submit();
  check('a wrong code is refused, with the reason, and pairs nothing', app.all('.problem')[0]?.textContent.includes("didn't match") && (await device.syncStatus()).peers.length === 0);
  await app.type(app.all('.code-input')[0], 'k7qm2hxp9rtd');
  await app.submit();
  check('the right code pairs', (await device.syncStatus()).peers.length === 1 && app.text().includes('Paired with Desk') && app.text().includes('On the network now'));
  await app.tap('Sync Notes', '[role=switch]');
  check('a workspace is turned on for sync', (await device.syncStatus()).shares.some((share) => share.path === `${device.home}/Notes`) && app.find('Sync Notes', '[role=switch]').getAttribute('aria-checked') === 'true');
  await app.tap('Get a workspace');
  check('the computer\'s workspaces are listed', app.all('.sheet strong')[0]?.textContent === 'Recipes' && app.text().includes('Not on this device yet'));
  await app.tap('Get it');
  check('getting one brings it to this device', (await device.workspaces()).some((item) => item.name === 'Recipes') && app.all('.good').some((item) => item.textContent.includes('is now on this device')) && !!app.find('Open'));
  await app.tap('Open');
  check('and it can be opened from there, among the workspaces', app.title().join() === 'Recipes' && app.rows().join() === 'Focaccia,Pesto' && app.all('.tab.is-on')[0]?.textContent === 'Workspaces');
  await app.systemBack();
  check('from where the system\'s back leads to the workspaces', app.title().join() === 'Workspaces' && app.rows().includes('Recipes'));
  await app.systemBack();
  check('and then home', app.title().join() === 'Comet');
  await app.close();
}

console.log('\na tablet: the lists beside the open note');
{
  const app = await start({ wide: true });
  check('home takes the whole width', app.title().join() === 'Comet' && app.all('.app.is-solo').length === 1);
  await app.into();
  check('both are on the page: the workspaces, and a place for the open note', app.title().join() === 'Workspaces' && app.text().includes('Nothing open'));
  await app.tap('Notes', '.row-main');
  await app.tap('Welcome', '.row-main');
  check('opening a note leaves the list where it is', app.title().join() === 'Notes,Welcome' && app.rows().includes('Ideas') && app.all('.row.is-selected .row-title')[0]?.textContent === 'Welcome');
  await app.tap('Trips', '.row-main');
  check('going into a folder keeps the note open', app.title().join() === 'Trips,Welcome');
  await app.tap('Rome', '.row-main');
  check('another note takes its place', app.title().join() === 'Trips,Rome');
  await app.systemBack();
  check('back goes up in the list first', app.title().join() === 'Notes,Rome');
  await app.systemBack(); await app.systemBack();
  check('and closes the note last', app.title().join() === 'Workspaces' && app.text().includes('Nothing open'));
  await app.tap('Home', '.tab');
  await app.tap('Settings', '.row-main');
  check('settings open beside home, and say which version this is and where the files are', app.title().join() === 'Comet,Settings' && app.text().includes('Comet Mobile 0.') && app.text().includes('Where your files are'));
  const kept = () => JSON.parse(app.window.localStorage.getItem('comet-mobile:settings'));
  check('every theme of the desktop app is offered', app.all('.theme .theme-name').map((name) => name.firstChild.textContent).join() === 'Like the system,Light,Dark,Emerald,Rubellite,Navy,Light (coral),Blue,Sakura,Matcha,Ember,Gothic,Frog,Nightjar,Onyx');
  await app.tap('Dark', '[role=radio]');
  check('a theme is applied and remembered', document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.palette === '' && kept().theme === 'dark');
  await app.tap('Sakura', '[role=radio]');
  check('a theme with colours of its own is light or dark as it is made', document.documentElement.dataset.theme === 'light' && document.documentElement.dataset.palette === 'sakura' && kept().theme === 'sakura');
  await app.tap('Onyx', '[role=radio]');
  check('and another takes its place', document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.palette === 'onyx');
  await app.tap('Large', '[role=radio]');
  check('the size of a note\'s text is set for every note', document.documentElement.style.getPropertyValue('--note-size') === '19px' && kept().noteSize === 19);
  check('the mountain is at the top of home', app.all('.cover.has-mountain').length === 1);
  await app.tap('The Matterhorn at the top of Home', '[role=switch]');
  check('and can be taken away', app.all('.cover.has-mountain').length === 0 && app.all('.cover').length === 1 && kept().mountain === false);
  await app.tap('Swipe from the left edge to go back', '[role=switch]');
  check('swiping back can be turned off', kept().swipeBack === false && app.all('.swipe-edge').length === 0);
  check('animations are on, and remembered as such', kept().animations === true && document.documentElement.dataset.animations === 'on');
  await app.tap('Show a back button', '[role=switch]');
  check('whether a phone shows a back button is kept, though a tablet always does', kept().showBackButton === true);
  await app.tap('Show a back button', '[role=switch]');
  check('and the choice kept either way', kept().showBackButton === false);
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: a to-do board');
{
  const app = await start();
  const { device } = app;
  const board = async () => parseTodo(await device.read('Notes', 'Before the trip.comet-todo'));
  await app.into('Notes');
  await app.tap('Before the trip', '.row-main');
  check('a to-do board opens as a list under its categories', app.title().join() === 'Before the trip' && app.all('.todo .section').map((item) => item.textContent).join() === 'No category,Rome,Home' && app.rows().join('|') === "Charge the camera|Find a hotel near Campo de' Fiori|Book the train|Water the plants");
  check('what is done is at the end of its group, and the board says how far it is', app.all('.todo-row.is-done .row-title').map((row) => row.textContent).join() === 'Book the train' && app.text().includes('1 of 4 done'));
  const before = await board();
  await app.tap('Done: Water the plants', '.tick');
  await app.settle(40);
  const ticked = await board();
  check('a tick is written to the file', ticked?.tasks.find((task) => task.id === 't3').done === true && app.text().includes('2 of 4 done'));
  check('and nothing else about the board changes: where the cards lie on a computer, and their lines', JSON.stringify({ ...ticked, tasks: ticked.tasks.map((task) => ({ ...task, done: false })) }) === JSON.stringify({ ...before, tasks: before.tasks.map((task) => ({ ...task, done: false })) }));
  await app.tap('Rome', '.chip');
  await app.type(app.find('New to-do', 'input'), 'Buy a guide book');
  await app.submit();
  await app.settle(40);
  const added = await board();
  const fresh = added.tasks.at(-1);
  check('a new to-do goes into the category chosen', fresh.text === 'Buy a guide book' && fresh.categoryId === 'c1' && !fresh.done && app.rows().includes('Buy a guide book'));
  check('and lies under every card on the computer\'s board, covering none', fresh.y > Math.max(...before.tasks.map((task) => task.y)) && added.tasks.length === 5);
  await app.tap("Find a hotel near Campo de' Fiori", '.row-main');
  check('a to-do opens with its notes and its steps', app.find('Notes', 'textarea, input')?.value === 'Two nights, quiet side.' && app.all('.steps li span').map((step) => step.textContent).join() === 'Ask Anna,Compare three');
  await app.tap('Done: Compare three', '.tick');
  await app.type(app.find('New step', 'input'), 'Book it');
  await app.submit();
  await app.tap('Home', '.sheet .chip');
  await app.tap('Done', '.sheet .button');
  await app.settle(40);
  const changed = (await board()).tasks.find((task) => task.id === 't2');
  check('steps are ticked and added, and the to-do moved to another category', changed.subtasks.map((step) => `${step.text}:${step.done}`).join() === 'Ask Anna:true,Compare three:true,Book it:false' && changed.categoryId === 'c2');
  await app.tap('New category');
  await app.type(app.all('.sheet input')[0], 'Later');
  await app.submit();
  await app.settle(40);
  check('a category is made', (await board()).categories.map((category) => category.title).join() === 'Rome,Home,Later' && app.all('.todo .section').some((item) => item.textContent === 'Later'));
  await app.tap('Remove the done ones');
  await app.tap('Remove', '.sheet .button');
  await app.settle(40);
  const cleared = await board();
  check('the done ones are removed after asking, with the lines that led to them', cleared.tasks.map((task) => task.id).join() === `t2,t4,${fresh.id}` && cleared.connections.length === 0);
  await device.write('Notes', 'Before the trip.comet-todo', '{"format":"comet-todo","version":99}');
  await app.send({ kind: 'changed', workspace: 'Notes', paths: ['Before the trip.comet-todo'] });
  await app.settle(40);
  check('a board this version can\'t read says so and is left untouched', app.text().includes("can't be read") && await device.read('Notes', 'Before the trip.comet-todo') === '{"format":"comet-todo","version":99}');
  await app.tap('Back');
  await app.tap('New');
  await app.tap('To-do board', '.choice');
  await app.type(app.all('.sheet input')[0], 'Weekend');
  await app.submit();
  check('a new to-do board is a file the desktop app opens', parseTodo(await device.read('Notes', 'Weekend.comet-todo'))?.tasks.length === 0 && app.title().join() === 'Weekend' && app.text().includes('Nothing to do yet'));
  await app.close();
}

console.log('\na phone: a whiteboard');
{
  const app = await start();
  const { device } = app;
  const board = async () => parseWhiteboard(await device.read('Notes', 'Kitchen plan.comet-whiteboard'));
  await app.into('Notes');
  await app.tap('Kitchen plan', '.row-main');
  const cards = () => app.all('.card-on-board');
  const before = await board();
  check('a whiteboard shows its cards where they lie', app.title().join() === 'Kitchen plan' && cards().length === 4 && cards()[0].style.left === '60px' && cards()[0].style.top === '60px' && cards()[0].style.width === '260px');
  check('text is drawn from its Markdown, to-dos as boxes, shapes with their words', cards()[0].querySelector('strong')?.textContent === 'Kitchen' && cards()[1].querySelectorAll('.tick').length === 3 && cards()[2].textContent === 'Oven' && cards()[3].querySelector('.card-shape[data-filled]') !== null);
  check('the lines between cards and the pen strokes are drawn', app.all('.board-lines path').length === 3);
  check('opening a board changes nothing in its file', JSON.stringify(await board()) === JSON.stringify(before));
  await app.tap('Done: Two bar stools', '.tick');
  await app.settle(40);
  const ticked = (await board()).items[1];
  check('a to-do on a card is ticked, the way the desktop app keeps it', ticked.text === 'Measure the wall' && !ticked.done && ticked.todos.map((entry) => `${entry.text}:${entry.done}`).join() === 'Order the worktop:true,Two bar stools:true');
  await act(async () => { cards()[1].click(); });
  check('a tap chooses a card and offers what can be done with it', cards()[1].classList.contains('is-chosen') && app.all('.board-bar .button').map((button) => button.textContent).join() === 'Edit,Colour,Delete');
  await app.tap('Edit');
  await app.type(app.find('New to-do', 'input'), 'A lamp');
  await app.submit();
  await app.type(app.find('Title', 'input'), 'Still to buy');
  await app.tap('Done', '.sheet .button');
  await app.settle(900);
  const edited = (await board()).items[1];
  check('a card\'s to-dos and its title are changed', edited.title === 'Still to buy' && edited.todos.at(-1).text === 'A lamp' && edited.todos.length === 3 && edited.text === 'Measure the wall');
  await app.tap('Colour');
  await app.tap('Colour #e78383');
  await app.settle(40);
  check('and its colour', (await board()).items[1].color === '#e78383');
  // dragged with a finger
  const pointer = (type, x, y) => { const event = new app.window.Event(type, { bubbles: true, cancelable: true }); Object.assign(event, { pointerId: 1, clientX: x, clientY: y, button: 0 }); return event; };
  await act(async () => { cards()[1].dispatchEvent(pointer('pointerdown', 100, 100)); });
  await act(async () => { cards()[1].dispatchEvent(pointer('pointermove', 160, 130)); });
  // The board is shown smaller than life, so a finger's way is a longer way on the board.
  const scale = Number.parseInt(app.find('Show the whole surface').textContent, 10) / 100;
  const near = (value, wanted) => Math.abs(value - wanted) <= 2;
  check('a chosen card follows the finger', scale > 0 && scale <= 1 && near(Number.parseFloat(cards()[1].style.left), 400 + 60 / scale) && near(Number.parseFloat(cards()[1].style.top), 40 + 30 / scale) && cards()[1].classList.contains('is-moving'));
  await act(async () => { cards()[1].dispatchEvent(pointer('pointerup', 160, 130)); });
  await app.settle(40);
  const moved = (await board()).items[1];
  check('and is put down where the finger leaves it', near(moved.x, 400 + 60 / scale) && near(moved.y, 40 + 30 / scale) && Number.isInteger(moved.x) && (await board()).connections.length === 2);
  await act(async () => { cards()[2].dispatchEvent(pointer('pointerdown', 100, 100)); cards()[2].dispatchEvent(pointer('pointermove', 300, 300)); cards()[2].dispatchEvent(pointer('pointerup', 300, 300)); });
  await app.settle(40);
  check('a card that is not chosen stays where it is: a finger on it moves across the board', (await board()).items[2].x === 120);
  await app.tap('Delete', '.board-bar .button');
  await app.settle(40);
  const without = await board();
  check('a deleted card takes its lines with it', without.items.length === 3 && without.connections.map((edge) => edge.to).join() === 'oven' && without.strokes.length === 1);
  await app.tap('Add to the board');
  await app.tap('Text', '.choice');
  check('a new card of text opens to be written', app.all('.sheet .note-rich')[0]?.getAttribute('contenteditable') === 'true');
  await act(async () => { app.all('.sheet .note-rich')[0].editor.commands.setContent('Ask the **plumber**', { contentType: 'markdown' }); });
  await app.tap('Done', '.sheet .button');
  await app.settle(900);
  const written = await board();
  check('and what is written is on the board, in a file the desktop app reads', written?.items.length === 4 && written.items.at(-1).type === 'text' && written.items.at(-1).text.trim() === 'Ask the **plumber**' && cards().at(-1).querySelector('strong')?.textContent === 'plumber');
  check('the zoom has buttons, for hands that can\'t pinch', !!app.find('Smaller') && !!app.find('Larger') && !!app.find('Show the whole surface'));
  const zoom = () => app.find('Show the whole surface').textContent;
  const was = zoom();
  await app.tap('Smaller');
  check('and they make the board smaller and larger', Number.parseInt(zoom(), 10) < Number.parseInt(was, 10));
  await app.tap('Back');
  await app.tap('New');
  await app.tap('Edgeless', '.choice');
  await app.type(app.all('.sheet input')[0], 'Sketch');
  await app.submit();
  check('a new edgeless is a file the desktop app opens', parseWhiteboard(await device.read('Notes', 'Sketch.edgeless'))?.items.length === 0 && app.title().join() === 'Sketch' && app.text().includes('Nothing on this surface yet'));
  await app.close();
}

console.log('\na phone: a workspace as a tree, and as a map');
{
  const app = await start();
  await app.into('Notes');
  await app.tap('The whole workspace as a tree');
  const names = () => app.all('.tree-name').map((name) => name.textContent).join('|');
  check('the tree shows the workspace with its folders closed', app.title().join() === 'Tree' && names() === 'Trips|Before the trip|Ideas|Kitchen plan|Shopping.txt|Welcome');
  await app.tap('Trips', '.tree-main');
  check('a folder opens in place', names() === 'Trips|Packing|Rome|Before the trip|Ideas|Kitchen plan|Shopping.txt|Welcome' && app.all('.tree-row')[1].style.paddingLeft === '28px');
  await app.tap('Close all').catch(() => app.tap('Open all'));
  await app.tap('Open all').catch(() => undefined);
  await app.tap('Rome', '.tree-main');
  check('a file opens from the tree', app.title().join() === 'Rome');
  await app.systemBack();
  await app.systemBack();
  check('and the way back leads to the workspace', app.title().join() === 'Notes');
  await app.tap('The workspace as a map of its notes');
  await app.settle(80);
  const nodes = () => app.all('.brain-node').map((node) => node.textContent);
  check('the map shows every folder and file around the workspace', app.title().join() === 'Brain' && nodes()[0] === 'Notes' && [...nodes()].sort().join('|') === 'Before the trip|Ideas|Kitchen plan|Notes|Packing|Rome|Shopping.txt|Trips|Welcome');
  check('notes that link to each other are joined', app.all('.brain-edge.is-link').length === 3 && app.all('.brain-edge.is-inside').length === 8 && app.text().includes('3 links between notes'));
  await app.tap('Welcome', '.brain-node');
  check('a tap chooses a point and shows what it is joined to', app.all('.brain-node.is-chosen').length === 1 && app.text().includes('Joined to 3 others') && app.all('.brain-node.is-far').length === 5 && app.all('.brain-edge.is-lit').length === 3);
  await app.tap('Open', '.board-bar .button');
  check('and it opens from there', app.title().join() === 'Welcome');
  await app.close();
}

console.log('\na phone: swiping back, and the icons of sites');
{
  const app = await start();
  const { device } = app;
  check('at home there is nothing to swipe back from', app.all('.swipe-edge').length === 0);
  await app.into('Notes');
  const strip = () => app.all('.swipe-edge')[0];
  const pointer = (type, x, y, kind = 'touch') => { const event = new app.window.Event(type, { bubbles: true, cancelable: true }); Object.assign(event, { pointerId: 5, clientX: x, clientY: y, pointerType: kind }); return event; };
  const swipe = async (far) => {
    await act(async () => { strip().dispatchEvent(pointer('pointerdown', 4, 300)); });
    await act(async () => { strip().dispatchEvent(pointer('pointermove', 4 + far / 2, 302)); });
    await act(async () => { strip().dispatchEvent(pointer('pointermove', 4 + far, 304)); });
    const hint = app.all('.swipe-hint')[0]?.className ?? '';
    await act(async () => { strip().dispatchEvent(pointer('pointerup', 4 + far, 304)); await sleep(30); });
    await app.settle();
    return hint;
  };
  check('a short pull from the left edge shows an arrow and does nothing', await swipe(SWIPE_FAR_ENOUGH - 20) === 'swipe-hint' && app.title().join() === 'Notes');
  check('a long one says it is ready, and goes back one step', await swipe(SWIPE_FAR_ENOUGH + 30) === 'swipe-hint is-ready' && app.title().join() === 'Workspaces');
  await app.tap('Notes', '.row-main');
  await app.tap('Welcome', '.row-main');
  await swipe(120);
  check('it closes an open note as the back button would', app.title().join() === 'Notes');

  await device.write('Notes', '.comet/subscriptions.json', JSON.stringify({ format: 'comet-subscriptions', version: 1, subscriptions: [
    { id: 's1', name: 'Netflix', website: '', amount: 12.99, currency: 'EUR', cycle: 'monthly', date: '2026-01-05', payment: '', notes: '' },
    { id: 's2', name: 'Gym', website: 'https://palestra-milano.it', amount: 40, currency: 'EUR', cycle: 'monthly', date: '2026-01-10', payment: '', notes: '' },
    { id: 's3', name: 'Rent', website: '', amount: 900, currency: 'EUR', cycle: 'monthly', date: '2026-01-01', payment: '', notes: '' },
  ] }));
  await app.tap('Tools', '.tab');
  await app.tap('Subscriptions', '.tool-card');
  await app.settle(60);
  const tiles = () => app.all('.rows .row-icon .tile');
  const byName = (name) => tiles()[app.rows().indexOf(name)];
  check('a well-known service has its own logo, drawn from the app', byName('Netflix')?.classList.contains('is-brand') && byName('Netflix').querySelector('svg path') !== null && byName('Netflix').querySelector('img') === null);
  check('another shows the icon of its site, asked for by host name only', byName('Gym')?.classList.contains('is-site') && /palestra-milano/.test(byName('Gym').querySelector('img')?.src ?? '') && !/40|Gym|EUR/.test(byName('Gym').querySelector('img').src) && byName('Gym').querySelector('img').getAttribute('referrerpolicy') === 'no-referrer');
  check('and one with neither shows its letter', byName('Rent')?.textContent === 'R' && byName('Rent').querySelector('img') === null);
  for (let attempt = 0; attempt < 4; attempt++) await act(async () => { byName('Gym').querySelector('img')?.dispatchEvent(new app.window.Event('error')); });
  check('an icon that can\'t be fetched gives way to the letter', byName('Gym').textContent === 'G' && byName('Gym').querySelector('img') === null);
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: the parts of the app, one tap away');
{
  const app = await start();
  const { device } = app;
  const tabs = () => app.all('.tab').map((tab) => tab.textContent);
  const on = () => app.all('.tab[aria-current=page]').map((tab) => tab.textContent).join();
  check('the five parts are along the bottom, and the app opens on the first', tabs().join() === 'Home,Workspaces,Feeds,Calendar,Tools' && on() === 'Home');
  await app.tap('Tools', '.tab');
  check('a tap goes to a part', on() === 'Tools' && app.title().join() === 'Tools' && app.all('.tool-card strong').map((card) => card.textContent).join() === 'Calculator,Dates,Percent & tax,Unit converter,Subscriptions');
  await app.systemBack();
  check('the system\'s back leads home from a part', on() === 'Home' && app.title().join() === 'Comet');
  await app.tap('Workspaces', '.tab');
  await app.tap('Notes', '.row-main');
  await app.tap('Trips', '.row-main');
  await app.tap('Feeds', '.tab');
  await app.tap('Workspaces', '.tab');
  check('a part is found again as it was left', on() === 'Workspaces' && app.title().join() === 'Trips');
  await app.systemBack();
  check('and the way back still goes one step at a time', app.title().join() === 'Notes');
  await app.tap('Trips', '.row-main');
  await app.tap('Workspaces', '.tab');
  check('a tap on the part one is in goes to its beginning', app.title().join() === 'Workspaces');
  await app.tap('Notes', '.row-main');
  await app.tap('Tools', '.tab');
  await app.systemBack();
  check('back from the first page of another part leads home', on() === 'Home' && app.title().join() === 'Comet');
  await app.tap('Feeds', '.tab'); await app.tap('Calendar', '.tab'); await app.tap('Tools', '.tab');
  await app.systemBack();
  check('and it is one step however many parts were looked at', on() === 'Home');
  await app.systemBack();
  check('at home there is nowhere further back inside the app', on() === 'Home' && app.title().join() === 'Comet');
  await app.tap('Welcome', '.row-main');
  check('a note opens from home, and the parts step aside while it is open', app.all('.tab').length === 0 && app.title().join() === 'Welcome');
  await app.systemBack();
  check('and are back afterwards', app.all('.tab').length === 5 && app.title().join() === 'Comet');
  check('sync and settings are on home', app.rows().slice(-2).join() === 'Sync,Settings');
  await app.tap('Settings', '.row-main');
  check('and open from there', app.title().join() === 'Settings' && app.text().includes('Where your files are'));
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: the tools');
{
  const app = await start();
  const { device } = app;
  await app.tap('Tools', '.tab');
  await app.tap('Calculator', '.tool-card');
  const key = async (...labels) => { for (const label of labels) await app.tap(label, '.calc-key'); };
  await key('1', '2', 'Times', '(', '3', 'Plus', '4', ')');
  check('the calculator shows the sum, and what it comes to as it is typed', app.all('.calc-sum')[0].textContent === '12×(3+4)' && app.all('.calc-preview')[0].textContent === '= 84');
  await key('Calculate');
  check('"=" gives the result and keeps the sum below', app.all('.calc-sum')[0].textContent === '84' && app.rows().join() === '= 84' && app.all('.row-meta')[0].textContent === '12×(3+4)');
  await key('Divided by', '0', 'Calculate');
  check('a sum that can\'t be worked out says why and is not lost', app.all('.calc-preview')[0].textContent.length > 3 && app.all('.calc-sum')[0].textContent === '84÷0');
  await key('Clear');
  check('"AC" clears it', app.all('.calc-sum')[0].textContent === '0');
  await app.systemBack();

  await app.tap('Percent', '.tool-card');
  const field = (label) => app.all(`input[aria-label="${label}"]`)[0];
  await app.type(field('Percent'), '15');
  await app.type(field('Of'), '80');
  check('a percentage of a number', app.all('.result strong')[0].textContent === '12');
  await app.type(field('Of'), '80,5');
  check('a comma is taken for decimals', app.all('.result strong')[0].textContent === '12.075');
  await app.systemBack();

  await app.tap('Unit converter', '.tool-card');
  await app.type(field('Amount'), '10');
  check('units are converted', /^\d/.test(app.all('.result strong')[0].textContent));
  await app.systemBack();

  await app.tap('Dates', '.tool-card');
  await app.type(field('From'), '2026-03-02');
  await app.type(field('To'), '2026-03-16');
  check('days and weekdays between two dates', app.all('.result strong').slice(0, 2).map((item) => item.textContent).join() === '14,10');
  await app.systemBack();

  // subscriptions are a file of the workspace, the same one the desktop reads
  await app.tap('Subscriptions', '.tool-card');
  check('subscriptions belong to a workspace, and say which', app.title().join() === 'Subscriptions' && app.all('.where')[0]?.textContent === 'Journal' && app.text().includes('No subscriptions yet'));
  await app.tap('Add a subscription');
  await app.submit();
  check('one without a name is refused, with the reason', app.all('[role=alert]')[0]?.textContent === 'Give it a name.');
  await app.type(field('Name'), 'Film service');
  await app.type(field('Amount'), '9,99');
  await app.submit();
  await app.settle(60);
  const file = JSON.parse(await device.read('Journal', '.comet/subscriptions.json'));
  check('a subscription is written to the workspace\'s file, as the desktop writes it', file.format === 'comet-subscriptions' && file.version === 1 && file.subscriptions.length === 1 && file.subscriptions[0].name === 'Film service' && file.subscriptions[0].amount === 9.99 && file.subscriptions[0].cycle === 'monthly');
  check('it is listed, and added up for a month and a year', app.rows().join() === 'Film service' && app.all('.result strong').map((item) => item.textContent.replace(/[^\d.,]/g, '')).join('|') === '9.99|119.88');
  await app.tap('Film service', '.row-title');
  await app.type(field('Amount'), '12');
  await app.type(field('Website (optional, only for its icon)'), ' films.example.com ');
  await app.submit();
  await app.settle(60);
  check('changing one changes the file', JSON.parse(await device.read('Journal', '.comet/subscriptions.json')).subscriptions[0].amount === 12);
  check('its site can be given, for its icon, and is kept as the desktop keeps it', JSON.parse(await device.read('Journal', '.comet/subscriptions.json')).subscriptions[0].website === 'films.example.com' && app.all('.rows .row-icon .tile.is-site img')[0]?.getAttribute('src').includes('example'));
  // the desktop adds one meanwhile, and a sync brings the file
  const held = JSON.parse(await device.read('Journal', '.comet/subscriptions.json'));
  held.subscriptions.push({ ...held.subscriptions[0], id: 'from-the-desk', name: 'Gym' });
  await device.write('Journal', '.comet/subscriptions.json', JSON.stringify(held));
  await app.send({ kind: 'changed', workspace: 'Journal', paths: ['.comet/subscriptions.json'] });
  await app.settle(60);
  check('one added on a computer is here after a sync', app.rows().slice().sort().join() === 'Film service,Gym');
  await app.tap('Film service', '.row-title');
  await app.tap('Remove');
  await app.tap('Remove', '.button.is-danger');
  await app.settle(60);
  check('removing asks first, and takes it out of the file', JSON.parse(await device.read('Journal', '.comet/subscriptions.json')).subscriptions.map((item) => item.name).join() === 'Gym');
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: the calendar');
{
  const app = await start();
  await app.tap('Calendar', '.tab');
  const today = new Date();
  check('the calendar opens on this month, with today chosen', app.title().join() === 'Calendar' && app.all('.day').length % 7 === 0 && app.all('.day.is-today.is-chosen span')[0]?.textContent === String(today.getDate()) && app.text().includes('Nothing on this day.'));
  await app.tap('New event');
  await app.submit();
  check('an event without a title is refused', app.all('[role=alert]')[0]?.textContent === 'Give the event a title.');
  await app.type(app.all('input[aria-label="Title"]')[0], 'Dentist');
  await app.type(app.all('input[aria-label="Time (optional)"]')[0], '14:30');
  await app.submit();
  check('an event is on its day, with its time', app.rows().join() === 'Dentist' && app.all('.row-meta')[0].textContent === '14:30' && app.all('.day.is-chosen i.has-events').length === 1);
  const kept = app.window.localStorage.getItem('comet-mobile:calendar:v1:Journal') ?? '';
  check('and is kept for this workspace', kept.includes('Dentist'));
  await app.settle(1500);
  const written = await app.device.read('Journal', '.comet/calendar.json');
  check('and written to the workspace\'s own calendar file, which the sync carries to the computers', !!written && written.includes('Dentist') && written.includes('14:30'));
  const month = () => app.all('.month-bar h2')[0].textContent;
  const thisMonth = month();
  await app.tap('The month after');
  check('another month is a tap away', month() !== thisMonth && app.all('.day').length % 7 === 0);
  await app.tap('Today');
  check('"Today" comes back', month() === thisMonth && app.rows().join() === 'Dentist');
  await app.tap('Dentist', '.row-main');
  await app.tap('Remove');
  check('an event is removed', app.rows().length === 0 && app.text().includes('Nothing on this day.'));
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: feeds');
{
  const app = await start();
  await app.tap('Feeds', '.tab');
  check('with no feeds yet, the page says how to begin', app.title().join() === 'Feeds' && app.text().includes('No feeds yet'));
  await app.tap('Follow a site');
  await app.type(app.all('input[aria-label="Address of the site, or of its feed"]')[0], 'not an address');
  await app.submit();
  check('what is not a web address is refused', app.all('[role=alert]')[0]?.textContent.startsWith('That is not a web address'));
  await app.type(app.all('input[aria-label="Address of the site, or of its feed"]')[0], 'nothing.example');
  await app.submit(); await app.settle(60);
  check('a site that can\'t be reached says so, and nothing is followed', app.all('[role=alert]').length === 1 && app.title().join() === 'Feeds');
  await app.type(app.all('input[aria-label="Address of the site, or of its feed"]')[0], 'journal.example');
  await app.submit(); await app.settle(80);
  check('the feed is found from the site\'s own address, and its articles are listed', app.title().join() === 'journal.example' && app.all('.article-title').map((item) => item.textContent).join('|') === 'A quiet place to write|Notes that find each other|What a week of walking taught me');
  check('none of them is read yet', app.all('.article.is-read').length === 0);
  await app.tap('A quiet place to write', '.article-title');
  const reading = app.all('.reading')[0];
  check('an article opens for reading', !!reading && reading.querySelector('h1').textContent === 'A quiet place to write' && reading.querySelector('h2')?.textContent === 'Start small' && reading.textContent.includes('One note a day'));
  check('nothing of the page it came from runs or is drawn as it came', !reading.querySelector('script, iframe, style, a, [onclick]') && !reading.innerHTML.includes('<script') && !reading.textContent.includes('alert('));
  await app.tap('Read on', '.note-link');
  check('a link in it shows its whole address before anything else', app.all('.link-address')[0]?.textContent === 'https://journal.example/more');
  await app.tap('Close');
  await app.tap('Save');
  await app.systemBack();
  check('what was opened is marked as read, the others not', app.all('.article.is-read .article-title').map((item) => item.textContent).join() === 'A quiet place to write' && app.all('.article-saved').length === 1);
  await app.systemBack();
  check('the feeds list counts what is not read', app.rows().join() === 'All articles,Saved,journal.example' && app.all('.count').map((item) => item.textContent).join() === '2,1,2');
  check('the feed is kept for this workspace, for the sync to carry', (app.window.localStorage.getItem('comet-mobile:feeds:v1:Journal') ?? '').includes('journal.example'));
  await app.tap('Saved', '.row-main');
  check('a saved article is under "Saved"', app.all('.article-title').map((item) => item.textContent).join() === 'A quiet place to write');
  await app.systemBack();
  await app.tap('More for journal.example');
  await app.tap('Mark all as read');
  check('a whole feed is marked as read', app.all('.count:not(.is-quiet)').length === 0);
  await app.tap('More for journal.example');
  await app.tap('Stop following');
  await app.tap('Stop following', '.button.is-danger');
  check('a feed is let go after asking', app.text().includes('No feeds yet') && !(app.window.localStorage.getItem('comet-mobile:feeds:v1:Journal') ?? '').includes('"url":"https://journal.example'));
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na tablet: the parts down the side');
{
  const app = await start({ wide: true });
  check('the parts are there beside the lists', app.all('.tab').length === 5 && app.title().join() === 'Comet');
  await app.tap('Tools', '.tab');
  await app.tap('Calculator', '.tool-card');
  check('a tool opens beside the list of tools, which stays', app.title().join() === 'Tools,Calculator' && app.all('.tab').length === 5 && app.all('.tool-card.is-selected strong')[0]?.textContent === 'Calculator');
  await app.tap('Calendar', '.tab');
  check('the calendar takes the whole width', app.all('.app.is-solo').length === 1 && app.title().join() === 'Calendar');
  await app.systemBack();
  check('back leads home from there, which takes the whole width as well', app.title().join() === 'Comet' && app.all('.app.is-solo').length === 1);
  await app.close();
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
