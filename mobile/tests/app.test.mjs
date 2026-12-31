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
import { drawingIn } from '../../shared/ts/drawingFile.ts';
import { flowchartFence, FLOWCHART_START } from '../../shared/ts/flowchart.ts';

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
  const shown = (element) => { for (let node = element; node && node !== document.body; node = node.parentElement) if (node.hidden || node.hasAttribute('inert')) return false; return true; };
  const all = (selector) => [...document.querySelectorAll(selector)].filter(shown);
  const find = (label, selector = 'button') => all(selector).find((element) => element.getAttribute('aria-label') === label || element.textContent.trim() === label) ?? all(selector).find((element) => (element.getAttribute('aria-label') ?? element.textContent.trim()).startsWith(label) || element.textContent.trim().startsWith(label));
  const tap = async (label, selector) => {
    const element = find(label, selector);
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
  const systemForward = async () => { await act(async () => { window.history.forward(); await sleep(20); }); await settle(); };
  const systemBack = async () => { await act(async () => { window.history.back(); await sleep(20); }); await settle(); };
  const title = () => all('.stage .bar-title h1, .cover-text h1').map((heading) => heading.textContent);
  /** The note that is open, as its editor; `write` does to it what typing would. */
  const note = () => all('.note-rich')[0]?.editor;
  const write = async (change) => { await act(async () => { change(note()); }); };
  /** The drawer at the left, where everything is found; on a tablet it stands there already. */
  const drawer = async () => { if (all('.side.is-left').length) return; while (find('Back to ')) await tap('Back to '); await tap('Sidebar'); };
  /** Work in that workspace, and leave the drawer with its files open. */
  const into = async (workspace) => { await drawer(); await tap('Workspace: '); await tap(workspace, '.choice'); };
  /** Open a file or a folder of the drawer. */
  const line = async (name) => { await drawer(); await tap(name, '.line-main'); };
  const part = async (name) => { await drawer(); await tap(name, name === 'Settings' ? 'button' : '.part'); };
  /** Write in the note that is open. */
  const edit = async () => { await tap('More'); await tap('Edit', '.choice'); };
  /** What the drawer lists among all the files, and among the favorites. */
  const files = () => all('.tree .line-name').map((name) => name.textContent);
  const starred = () => all('.side-group:not(.tree) > .line .line-name').map((name) => name.textContent);
  const rows = () => all('.row-title').map((row) => row.textContent);
  const text = () => all('.page, .sheet').map((page) => page.textContent).join('\n');
  const close = async () => { await act(async () => root.unmount()); window.close(); delete globalThis.IS_REACT_ACT_ENVIRONMENT; };
  return { device, window, settle, all, find, tap, type, submit, systemBack, systemForward, title, rows, text, close, events, note, write, into, drawer, line, part, files, starred, edit, send: (event) => act(async () => { tell(event); }) };
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: reading, ticking and writing a note');
{
  const app = await start();
  const { device } = app;
  check('the app opens on home, where making something is one tap away', app.title().join() === 'Comet' && app.all('.hub-card').map((card) => card.textContent).join() === "New note,Today's note,Edgeless,To-do board");
  check('home keeps the notes last worked on one tap away', app.rows().slice(0, 3).join() === 'Welcome,Ideas,Rome');
  check('home greets by the time of day', /^Good (morning|afternoon|evening)|^Still up/.test(app.all('.cover-text p')[0]?.textContent ?? ''));
  check('the drawers are put away, and not there for a screen reader', app.files().length === 0 && app.all('.side').length === 0);
  await app.into('Notes');
  check('the drawer lists the files of the workspace as a tree, pinned ones first', app.files().join('|') === 'Welcome|Trips|Before the trip|Ideas|Kitchen plan|Shopping.txt');
  check('while it is in, the page behind it can\'t be reached', app.title().length === 0);
  check('favorites are listed wherever they are in the workspace', app.starred().join() === 'Rome');
  check('and the tags, closed until asked for', app.all('.tag-group > .part').map((head) => head.textContent).join() === 'Travel1,Home1' && app.all('.tag-group .line').length === 0);
  await app.tap('Travel1', '.part'); await app.tap('Home1', '.part');
  check('a tag opens to what has it', app.all('.tag-group .line-name').map((name) => name.textContent).join() === 'Rome,Shopping.txt');
  await app.tap('Travel1', '.part'); await app.tap('Home1', '.part');
  check('Comet\'s own folder is never listed', !app.files().some((name) => name.startsWith('.')));
  await app.line('Welcome');
  const page = () => app.all('.note-rich')[0];
  check('a note opens for reading, drawn from its Markdown', app.title().join() === 'Welcome' && page().querySelector('h1')?.textContent === 'Welcome to Comet Mobile' && page().querySelectorAll('blockquote').length === 1 && page().querySelector('strong')?.textContent === 'Sync');
  check('nothing of the Markdown\'s own signs is left on the page', !page().textContent.includes('**') && !page().textContent.includes('- ['));
  check('while reading, nothing can be typed and no row of buttons is shown', page().getAttribute('contenteditable') === 'false' && app.all('.formats').length === 0);
  check('opening it puts the drawer away', app.all('.side').length === 0 && !!app.find('Sidebar'));
  const before = await device.read('Notes', 'Welcome.md');
  const boxes = () => [...page().querySelectorAll('input[type=checkbox]')];
  check('tasks are boxes: one done, two not', boxes().map((box) => box.checked).join() === 'true,false,false');
  await act(async () => { boxes()[1].checked = true; boxes()[1].dispatchEvent(new app.window.Event('change', { bubbles: true })); });
  await app.settle(60);
  await app.send({ kind: 'flush', id: 1 });
  await app.settle(40);
  check('a box can be ticked while reading, and the file is changed', (await device.read('Notes', 'Welcome.md')).includes('- [x] Open a note\n- [x] Tick this box\n- [ ] Pair with Comet') && boxes().map((box) => box.checked).join() === 'true,true,false');
  check('and nothing else in the file is', (await device.read('Notes', 'Welcome.md')).replace('- [x] Tick this box', '- [ ] Tick this box').trim() === before.trim());

  await app.edit();
  check('the pencil opens the note for writing, with a row of buttons for the shape of the text', page().getAttribute('contenteditable') === 'true' && app.all('.formats .format').map((button) => button.getAttribute('aria-label')).join() === 'Put in,Gamepad,Link,Link a note,Undo,Redo,Shape of the text,Insert,Done');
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
  await app.edit();
  await app.write((note) => note.chain().setTextSelection({ from: note.state.doc.content.size - 6, to: note.state.doc.content.size - 1 }).run());
  await app.tap('Shape of the text');
  check('the keys that shape the text take the keyboard\'s place', app.all('.keys-page').length === 1 && page().getAttribute('inputmode') === 'none');
  await app.tap('Text size');
  check('the sizes are offered by name', app.all('.menu .choice').map((choice) => choice.textContent).join() === 'Small,Normal,Large,Larger,Huge');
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
  await app.edit();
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
  await app.edit();
  await app.write((note) => note.commands.insertContentAt(note.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'And one more line.' }] }));
  await app.tap('Done');
  await app.settle(40);
  check('and writing on goes on from that text, with no copy made', /^# Arrived while the phone was in a pocket\n+And one more line\.\n*$/.test(await device.read('Notes', 'Welcome.md')) && (await device.list('Notes', '')).filter((item) => item.name.includes('conflict')).length === 1);

  await app.systemBack();
  check('the system\'s back brings the sidebar over the file, which stays open', app.all('.side.is-left').length === 1 && app.title().join() !== 'Comet');
  await app.systemBack();
  check('with the drawer in, going back only puts that away', app.all('.side').length === 0 && app.title().join() !== 'Comet');
  await app.line('Welcome');
  await app.tap('Search');
  await app.systemBack();
  check('and so it does with the search', app.all('.quick').length === 0 && app.title().join() === 'Welcome');
  await app.close();
}

console.log('\na phone: the gamepad');
{
  const app = await start();
  const { device } = app;
  await device.write('Notes', 'Pad.md', 'First\n\nSecond\n\n- one\n- two\n');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.into('Notes');
  await app.line('Pad');
  await app.edit();
  const order = () => { const found = []; app.note().state.doc.descendants((node) => { if (node.isTextblock && node.textContent) found.push(node.textContent); }); return found.join(); };
  const caret = () => { const { $head } = app.note().state.selection; return `${$head.parent.textContent}:${$head.parentOffset}`; };
  const into = (text, offset) => app.write((note) => { note.state.doc.descendants((node, pos) => { if (node.isTextblock && node.textContent === text) note.commands.setTextSelection(pos + 1 + offset); }); });
  await into('Second', 2);
  const menu = () => document.querySelector('.comet-trigger-menu');
  const written = () => app.note().state.doc.textContent;
  const before = written();
  await app.tap('Link a note');
  const shown = !!menu() && written() === before;
  await app.tap('Link a note');
  check('the link button opens the notes to link and closes them again, writing nothing', shown && !menu() && written() === before);
  await app.tap('Gamepad');
  check('the gamepad has a pad for the line, a pad for the caret, and keys between', app.all('.pad').map((pad) => pad.getAttribute('aria-label')).join() === 'Move the line,Move the caret' && app.all('.pads-middle .key').map((key) => key.getAttribute('aria-label')).join() === 'List,Numbered list,To-do list,Quote,Callout,Code block,Equation,Put in,Table');
  await app.tap('Line up');
  check('the left pad moves the line, with the caret in it', order() === 'Second,First,one,two' && caret() === 'Second:2');
  await app.tap('Line up');
  check('and stops at the top', order() === 'Second,First,one,two');
  await app.tap('Caret right');
  check('the right pad moves the caret', caret() === 'Second:3');
  await into('two', 0);
  await app.tap('Line in');
  await app.send({ kind: 'flush', id: 3 }); await app.settle(40);
  check('sideways the left pad indents an item of a list, and the file has it', /- one\n\s+- two/.test(await device.read('Notes', 'Pad.md')));
  await into('First', 1);
  await app.tap('Select', '.pads-side .key');
  check('"Select" turns the pads into the two ends of the selection', app.all('.pad').map((pad) => pad.getAttribute('aria-label')).join() === 'Start of the selection,End of the selection' && !!app.find('Copy'));
  await app.tap('End right'); await app.tap('End right'); await app.tap('Start left');
  check('each moves its own end', app.note().state.doc.textBetween(app.note().state.selection.from, app.note().state.selection.to) === 'Fir');
  await app.tap('Delete the selection');
  check('and what is selected can be deleted', order().includes('st,'));
  await app.tap('Select', '.pads-side .key');
  await app.tap('Delete the line');
  check('without a selection the bin takes the whole line', order() === 'Second,one,two');
  await into('Second', 0);
  await app.tap('Table', '.key');
  await app.write((note) => { note.state.doc.descendants((node, pos) => { if (node.type.name === 'table') { note.commands.setTextSelection(pos + 4); return false; } }); });
  await app.settle();
  check('in a table the keys are the table\'s', !!app.find('Add a row') && !!app.find('Row down') && order().startsWith('Second,'));
  const size = () => { let rows = 0; app.note().state.doc.descendants((node) => { if (node.type.name === 'tableRow') rows += 1; }); return rows; };
  await app.tap('Add a row');
  check('and do what they say', size() === 4);
  await app.close();
}

console.log('\na phone: making, renaming, marking and removing');
{
  const app = await start();
  const { device } = app;
  const named = () => app.all('textarea.note-title')[0];
  const leave = async () => { await act(async () => { named().blur(); }); await app.settle(40); };
  await app.into('Notes');
  await app.systemBack();
  await app.tap('New');
  check('a note, an edgeless, a to-do board or a folder can be made', app.all('.new-kind').map((kind) => kind.getAttribute('aria-label')).join() === "New note,New edgeless,New to-do board,New mind map,New flowchart,New folder,New from a template,Today's note,Bring in files");
  await app.tap('New note', '.new-kind');
  check('a new note is a Markdown file, opened for writing at once, with its name ready to be written over', await device.read('Notes', 'Untitled.md') === '' && app.title().join() === 'Untitled' && app.all('.note-rich')[0]?.getAttribute('contenteditable') === 'true' && document.activeElement === named());
  await app.type(named(), 'Groceries');
  await leave();
  check('the title is the name of the file', await device.read('Notes', 'Groceries.md') === '' && await device.read('Notes', 'Untitled.md') === null && app.title().join() === 'Groceries');
  const rich = app.all('.note-rich')[0];
  // The words are drawn on the block (::before, from data-ghost), not put
  // into the line, so nothing has to be taken out of the note's text.
  const ghosts = rich ? [...rich.querySelectorAll('.comet-ghost-block')].map((ghost) => ghost.getAttribute('data-ghost') ?? '') : [];
  check('an empty note holds nothing: no words stand where the person\'s will', rich.textContent === '' && app.all('.note-host [placeholder], .note-host [data-placeholder], .note-host .is-empty, .note-host .is-editor-empty').length === 0);
  check('an empty block shows ghost words, drawn only: start writing', ghosts.join(' ').includes('Start writing'));
  await app.write((note) => note.commands.setContent('- [ ] eggs', { contentType: 'markdown' }));
  await app.type(named(), 'Shopping list');
  await leave();
  check('renamed while something is still to be saved, the text goes along and nothing is left behind', (await device.read('Notes', 'Shopping list.md')).trim() === '- [ ] eggs' && await device.read('Notes', 'Groceries.md') === null);
  await app.write((note) => note.commands.setContent('- [ ] eggs and milk', { contentType: 'markdown' }));
  await app.systemBack();
  await app.systemBack(); // the drawer, which going back from a file opens
  await app.settle(900);
  check('what was written is saved, with the file still open', (await device.read('Notes', 'Shopping list.md')).trim() === '- [ ] eggs and milk' && app.title().join() === 'Shopping list' && await device.read('Notes', 'Groceries.md') === null);

  await app.tap('New'); await app.tap('New note', '.new-kind');
  await app.type(named(), 'shopping list'); await leave();
  check('a second note with the same title is refused, with the reason', app.all('.toast')[0]?.textContent.includes('already') && app.title().join() === 'Untitled' && named().value === 'Untitled');
  await app.type(named(), 'a:b'); await leave();
  check('a name a computer could not hold is refused', app.all('.toast')[0]?.textContent.includes("can't contain") && app.title().join() === 'Untitled');

  await app.drawer();
  await app.tap('More for Shopping list');
  await app.tap('Add to favorites', '.choice');
  await app.settle(900);
  const doc = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('a favorite set on the phone is in the workspace\'s file, for the sync to carry', doc.status === 'ready' && doc.records['item:Shopping list.md']?.value?.favorite === true && doc.records['item:Trips/Rome.md']?.value?.favorite === true);
  const favorites = async () => app.starred().slice().sort().join();
  check('and is shown among the favorites', await favorites() === 'Rome,Shopping list');

  await app.tap('More for Trips');
  await app.tap('Rename', '.choice');
  await app.type(app.all('.sheet input')[0], 'Journeys');
  await app.submit();
  await app.settle(900);
  const moved = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('renaming a folder moves its files', await device.read('Notes', 'Journeys/Rome.md') !== null && await device.read('Notes', 'Trips/Rome.md') === null && app.files().includes('Journeys'));
  check('and a note that links into it still leads there', (await device.read('Notes', 'Welcome.md')).includes('](Journeys/') && !(await device.read('Notes', 'Welcome.md')).includes('](Trips/'));
  check('and the favorite inside it stays a favorite, here and in the file', await favorites() === 'Rome,Shopping list' && moved.records['item:Journeys/Rome.md']?.value?.favorite === true && !moved.records['item:Trips/Rome.md']?.value);

  await app.tap('More for Shopping list');
  await app.tap('Move to another folder', '.choice');
  check('a note can be moved to another folder, chosen in a window of them', app.all('.folder-name').map((folder) => folder.textContent).join() === 'Notes,Journeys' && app.find('Move here').disabled);
  await app.tap('Journeys', '.folder-name');
  await app.tap('Move here');
  await app.settle(900);
  check('and it is there, still a favorite', (await device.read('Notes', 'Journeys/Shopping list.md')).trim() === '- [ ] eggs and milk' && await device.read('Notes', 'Shopping list.md') === null && await favorites() === 'Rome,Shopping list');

  await app.line('Journeys');
  await app.line('Rome');
  check('a note deep in the workspace says where it is', app.all('.stage .note-where')[0]?.textContent === 'Notes › Journeys');
  await app.tap('More');
  await app.tap('Delete', '.choice');
  check('deleting asks first, and says what happens', app.all('.sheet-text')[0]?.textContent.includes('for good'));
  await app.tap('Delete', '.sheet .button');
  await app.settle(900);
  const after = parseDoc('organization', await device.read('Notes', '.comet/organization.json'));
  check('a deleted note is gone, its page is left, and its favorite is forgotten', await device.read('Notes', 'Journeys/Rome.md') === null && app.title().join() === 'Untitled' && !after.records['item:Journeys/Rome.md']?.value);
  await app.systemBack();
  await app.settle(450);
  await app.systemBack();
  check('the system\'s back still goes one step at a time afterwards', app.all('.side').length === 0 && app.title().join() === 'Untitled');

  const found = () => app.all('.quick-item strong').map((item) => item.textContent);
  await app.tap('Search');
  check('before anything is typed, the search offers what was last worked on', ['Untitled', 'Shopping list', 'Welcome'].includes(found()[0]));
  await app.type(app.all('.quick input')[0], 'eggs');
  await app.settle(320);
  check('search finds a note by its text and shows the line, and offers to make one', found().join() === 'Shopping list,New note "eggs"' && app.all('.quick-item small')[0]?.textContent.includes('eggs'));
  await app.tap('Shopping list', '.quick-item');
  check('and opens it', app.title().join() === 'Shopping list' && app.all('.note-rich input[type=checkbox]').length === 1);
  await app.tap('Search');
  await app.type(app.all('.quick input')[0], 'calend');
  await app.settle(320);
  await app.submit();
  check('the same field leads to the parts of the app', app.title().join() === 'Calendar');

  await device.createNote('Notes', 'Archive.zip', 'PK');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.settle(40);
  await app.line('Archive.zip');
  check('a file Comet Mobile can\'t open says so, and that it is kept and synced', app.text().includes("can't open this kind of file") && app.text().includes('synced like every other file') && await device.read('Notes', 'Archive.zip') === 'PK');

  await app.drawer();
  await app.tap('Workspace: ');
  await app.tap('Manage workspaces', '.choice');
  check('the workspaces of this device have a page of their own', app.title().join() === 'Workspaces' && app.rows().join() === 'Journal,Notes');
  await app.tap('New workspace');
  await app.type(app.all('.sheet input')[0], 'Work');
  await app.submit();
  check('a new workspace is made and worked in', (await device.workspaces()).some((item) => item.name === 'Work') && !!app.find('Workspace: Work') && app.all('.side')[0].textContent.includes('Nothing here yet'));
  await app.tap('Workspace: ');
  await app.tap('Manage workspaces', '.choice');
  await app.tap('More for Work', '.row-more');
  await app.tap('Remove from this device', '.choice');
  await app.tap('Remove', '.sheet .button');
  check('and removed again, after asking', !(await device.workspaces()).some((item) => item.name === 'Work') && app.rows().join() === 'Journal,Notes');
  await app.close();
}

console.log('\na phone: sync with a computer');
{
  const app = await start();
  const { device } = app;
  await app.drawer();
  await app.tap('Sync is off');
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
  check('and it can be opened from there', !!app.find('Workspace: Recipes') && app.files().join() === 'Focaccia,Pesto');
  await app.close();
}

console.log('\na tablet: the drawers beside the page');
{
  const app = await start({ wide: true });
  const tabs = () => app.all('.strip-tab [role=tab]').map((tab) => tab.textContent).join();
  check('the workspace stands beside home', app.title().join() === 'Comet' && app.all('.side.is-left').length === 1 && tabs() === 'Home');
  await app.into('Notes');
  await app.line('Welcome');
  check('opening a note leaves the files where they are', app.title().join() === 'Welcome' && app.files().includes('Ideas') && app.all('.line.is-on .line-name')[0]?.textContent === 'Welcome' && tabs() === 'Welcome');
  await app.tap('More for Ideas');
  await app.tap('Open in a new tab', '.choice');
  check('another can be opened in a tab beside it', tabs() === 'Welcome,Ideas' && app.title().join() === 'Ideas');
  await app.tap('Welcome', '[role=tab]');
  check('and a tap on a tab goes to it', app.title().join() === 'Welcome');
  await app.tap('Outline and links');
  await app.settle(60);
  const about = () => app.all('.side.is-right')[0]?.textContent ?? '';
  check('the drawer at the right has the outline and the links of the note', app.all('.panel-heading').map((head) => head.textContent).join() === 'Welcome to Comet Mobile' && /Links to.*Rome.*Ideas/.test(about()));
  await app.tap('Sidebar');
  check('either can be put away', app.files().length === 0 && about() !== '');
  await app.tap('Sidebar');
  await app.tap('Close Welcome');
  check('a closed tab gives way to its neighbour', tabs() === 'Ideas' && app.title().join() === 'Ideas');
  await app.systemBack();
  check('and the way back off a file brings the sidebar, not the file before', app.all('.side.is-left').length === 1 && app.title().join() === 'Ideas');
  await app.close();
}

console.log('\na tablet: the settings');
{
  const app = await start({ wide: true });
  await app.part('Settings');
  check('settings say which version this is and where the files are', app.title().join() === 'Settings' && /Comet Mobile \d+\.\d+/.test(app.text()) && app.text().includes('Where your files are'));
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
  await app.tap('The Matterhorn at the top of Home', '[role=switch]');
  check('animations are on, and remembered as such', kept().animations === true && document.documentElement.dataset.animations === 'on');
  await app.part('Home');
  check('the mountain at the top of home can be taken away', app.all('.cover.has-mountain').length === 0 && app.all('.cover').length === 1 && kept().mountain === false);
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: a to-do board');
{
  const app = await start();
  const { device } = app;
  const board = async () => parseTodo(await device.read('Notes', 'Before the trip.comet-todo'));
  await app.into('Notes');
  await app.line('Before the trip');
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
  await app.systemBack();
  await app.tap('New');
  await app.tap('New to-do board', '.new-kind');
  check('a new to-do board is a file the desktop app opens', parseTodo(await device.read('Notes', 'To-do.comet-todo'))?.tasks.length === 0 && app.title().join() === 'To-do' && app.text().includes('Nothing to do yet'));
  await app.close();
}

console.log('\na phone: a whiteboard');
{
  const app = await start();
  const { device } = app;
  const board = async () => parseWhiteboard(await device.read('Notes', 'Kitchen plan.comet-whiteboard'));
  await app.into('Notes');
  await app.line('Kitchen plan');
  const cards = () => app.all('.card-on-board');
  const before = await board();
  check('a whiteboard shows its cards where they lie', app.title().join() === 'Kitchen plan' && cards().length === 4 && cards()[0].style.left === '60px' && cards()[0].style.top === '60px' && cards()[0].style.width === '260px');
  check('text is drawn from its Markdown, to-dos as boxes, shapes with their words', cards()[0].querySelector('strong')?.textContent === 'Kitchen' && cards()[1].querySelectorAll('.tick').length === 3 && cards()[2].textContent === 'Oven' && cards()[3].querySelector('.card-shape[data-filled]') !== null);
  check('the lines between cards and the pen strokes are drawn', app.all('.board-lines path[d]').length === 3);
  check('opening a board changes nothing in its file', JSON.stringify(await board()) === JSON.stringify(before));
  await app.tap('Done: Two bar stools', '.tick');
  await app.settle(40);
  const ticked = (await board()).items[1];
  check('a to-do on a card is ticked, the way the desktop app keeps it', ticked.text === 'Measure the wall' && !ticked.done && ticked.todos.map((entry) => `${entry.text}:${entry.done}`).join() === 'Order the worktop:true,Two bar stools:true');
  await act(async () => { cards()[1].click(); });
  check('a tap chooses a card and offers what can be done with it', cards()[1].classList.contains('is-chosen') && app.all('.card-bar button').map((button) => button.getAttribute('aria-label')).join() === 'Edit,Colour,Duplicate,Delete');
  await act(async () => { cards()[1].click(); });
  const lines = () => app.all('.card-on-board textarea');
  const press = (key) => act(async () => { document.activeElement.dispatchEvent(Object.assign(new app.window.Event('keydown', { bubbles: true, cancelable: true }), { key })); });
  check('another tap writes in it, right where it lies, with the caret in its last line', cards()[1].classList.contains('is-editing') && app.all('.sheet').length === 0 && lines().length === 3 && document.activeElement === lines()[2]);
  await press('Enter');
  check('Enter makes the next line', lines().length === 4 && document.activeElement === lines()[3]);
  await app.type(lines()[3], 'A lamp');
  await press('Enter'); await press('Backspace');
  check('and rubbing out an empty one goes back', lines().length === 4 && document.activeElement === lines()[3]);
  await app.type(app.find('Title', 'input'), 'Still to buy');
  await app.tap('Done', '.board-bar .button');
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
  check('a chosen card follows the finger', scale > 0 && near(Number.parseFloat(cards()[1].style.left), 400 + 60 / scale) && near(Number.parseFloat(cards()[1].style.top), 40 + 30 / scale) && cards()[1].classList.contains('is-moving'));
  await act(async () => { cards()[1].dispatchEvent(pointer('pointerup', 160, 130)); });
  await app.settle(40);
  const moved = (await board()).items[1];
  check('and is put down where the finger leaves it', near(moved.x, 400 + 60 / scale) && near(moved.y, 40 + 30 / scale) && Number.isInteger(moved.x) && (await board()).connections.length === 2);
  await act(async () => { cards()[2].dispatchEvent(pointer('pointerdown', 100, 100)); cards()[2].dispatchEvent(pointer('pointermove', 300, 300)); cards()[2].dispatchEvent(pointer('pointerup', 300, 300)); });
  await app.settle(40);
  check('a card that is not chosen stays where it is: a finger on it moves across the board', (await board()).items[2].x === 120);
  await app.tap('Delete', '.card-bar button');
  await app.settle(40);
  const without = await board();
  check('a deleted card takes its lines with it', without.items.length === 3 && without.connections.map((edge) => edge.to).join() === 'oven' && without.strokes.length === 1);
  await app.tap('Add text');
  check('a new card of text opens to be written', app.all('.card-on-board .note-rich')[0]?.getAttribute('contenteditable') === 'true');
  await act(async () => { app.all('.card-on-board .note-rich')[0].editor.commands.setContent('Ask the **plumber**', { contentType: 'markdown' }); });
  await app.tap('Done', '.format');
  await app.settle(900);
  const written = await board();
  check('and what is written is on the board, in a file the desktop app reads', written?.items.length === 4 && written.items.at(-1).type === 'text' && written.items.at(-1).text.trim() === 'Ask the **plumber**' && cards().at(-1).querySelector('strong')?.textContent === 'plumber');
  check('the zoom has buttons, for hands that can\'t pinch', !!app.find('Smaller') && !!app.find('Larger') && !!app.find('Show the whole surface'));
  const zoom = () => app.find('Show the whole surface').textContent;
  const was = zoom();
  await app.tap('Smaller');
  check('and they make the board smaller and larger', Number.parseInt(zoom(), 10) < Number.parseInt(was, 10));
  const view = () => app.all('.board-view')[0];
  const pencil = (type, x, y, pressure, kind = 'pen') => { const event = new app.window.Event(type, { bubbles: true, cancelable: true }); Object.assign(event, { pointerId: 9, pointerType: kind, clientX: x, clientY: y, button: 0, buttons: 1, pressure, isPrimary: true, getCoalescedEvents: () => [] }); return event; };
  const draw = async (kind, ...points) => { for (const [index, [x, y, pressure]] of points.entries()) await act(async () => { view().dispatchEvent(pencil(index ? 'pointermove' : 'pointerdown', x, y, pressure, kind)); }); await act(async () => { view().dispatchEvent(pencil('pointerup', ...points.at(-1).slice(0, 2), 0, kind)); }); await app.settle(900); };
  const strokes = (await board()).strokes.length;
  await draw('pen', [500, 500, 0.2], [530, 520, 0.6], [570, 520, 0.9]);
  const drawn = (await board()).strokes;
  check('a pencil draws without choosing a tool, and how hard it was pressed is kept in the file', drawn.length === strokes + 1 && drawn.at(-1).points.every((point) => typeof point.p === 'number') && drawn.at(-1).points[0].p < drawn.at(-1).points.at(-1).p);
  await app.tap('Undo');
  await app.settle(900);
  check('and it can be undone', (await board()).strokes.length === strokes);
  await app.systemBack();
  await app.tap('New');
  await app.tap('New edgeless', '.new-kind');
  check('a new edgeless is a file the desktop app opens', parseWhiteboard(await device.read('Notes', 'Edgeless.edgeless'))?.items.length === 0 && app.title().join() === 'Edgeless' && app.text().includes('Nothing on this surface yet'));
  const onIt = async () => parseWhiteboard(await device.read('Notes', 'Edgeless.edgeless')).items;
  await app.tap('Add a flowchart');
  check('a flowchart is put on it and drawn on over the whole screen', app.all('.board-drawing .comet-mindmap-card').length === 4);
  await app.tap('Done', '.board-drawing-top .button');
  await app.settle(900);
  check('and lies there as the card a computer draws', !app.all('.board-drawing').length && app.all('.card-drawing .comet-mindmap-card').length === 4 && (await onIt())[0].type === 'text' && drawingIn((await onIt())[0].text) === 'flowchart');
  await device.createNote('Notes', 'Plan.flowchart', flowchartFence('', FLOWCHART_START));
  await app.tap('Add something else'); await app.tap('File', '.choice'); await app.settle(80);
  await app.tap('Plan', '.folder-row'); await app.settle(1000);
  const file = async () => (await onIt()).at(-1);
  check('a flowchart file is put on it in full', (await file()).type === 'file' && (await file()).text === 'Plan.flowchart' && (await file()).view === 'preview' && app.all('.card-on-board.is-file .comet-mindmap-card').length === 4);
  await app.tap('Show as an icon', '.card-bar button'); await app.settle(900);
  check('and is made an icon', (await file()).view === 'icon' && (await file()).width === 160 && !app.all('.card-on-board.is-file .comet-mindmap-card').length);
  await app.tap('Show in full', '.card-bar button'); await app.settle(900);
  check('and shown in full again', (await file()).view === 'preview' && (await file()).width > 160);
  await app.tap('Edit', '.card-bar button'); await app.settle(80);
  check('it is drawn on without leaving the board', app.all('.board-drawing .comet-mindmap-card').length === 4 && app.title().join() === 'Edgeless');
  await act(async () => { app.window.dispatchEvent(new app.window.CustomEvent('comet-save-mind-map', { detail: { text: flowchartFence('', FLOWCHART_START), name: 'Does it work?', ending: '.flowchart' } })); });
  await app.settle(80);
  check('a drawing is copied into a file of its own', (await device.read('Notes', 'Does it work.flowchart'))?.startsWith('```mermaid'));
  await app.close();
}

console.log('\na phone: a workspace as a tree, and as a map');
{
  const app = await start();
  await app.into('Notes');
  await app.line('Trips');
  check('a folder opens in place', app.files().join('|') === 'Welcome|Trips|Packing|Rome|Before the trip|Ideas|Kitchen plan|Shopping.txt' && app.all('.tree .line')[2].style.paddingLeft === '28px');
  await app.tap('Close all folders');
  check('all can be closed at once', !app.files().includes('Rome'));
  await app.tap('Open all folders');
  check('and opened', app.files().includes('Rome'));
  await app.tap('Sort by last change');
  check('the list can go by the last change', app.files().join('|') === 'Welcome|Trips|Rome|Packing|Ideas|Shopping.txt|Kitchen plan|Before the trip');
  await app.line('Rome');
  check('a file opens from the tree', app.title().join() === 'Rome');
  await app.drawer();
  await app.tap('See it as a map');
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

console.log('\na phone: swiping, and the icons of sites');
{
  const app = await start();
  const { device } = app;
  await app.into('Notes');
  await app.line('Welcome');
  const touch = (type, x, y) => Object.assign(new app.window.Event(type, { bubbles: true, cancelable: true }), { touches: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] });
  const swipe = async (far, down = 0) => {
    const page = document.querySelector('.stage .note-rich');
    for (const [type, share] of [['touchstart', 0], ['touchmove', 0.5], ['touchmove', 1], ['touchend', 1]]) await act(async () => { page.dispatchEvent(touch(type, 200 + far * share, 300 + down * share)); await sleep(40); });
    await app.settle();
  };
  const side = () => app.all('.side').map((item) => item.getAttribute('aria-label')).join();
  await swipe(30);
  check('a short pull leaves the page where it is', side() === '');
  await swipe(40, 200);
  check('and so does reading on', side() === '');
  await swipe(220);
  check('a swipe to the right pulls in the files', side() === 'Workspace');
  await swipe(-220);
  check('back again, it puts them away', side() === '');
  await swipe(-220);
  check('a swipe to the left pulls in what is known about the note', side() === 'About this note');
  await app.systemBack();
  check('and going back puts it away', side() === '' && app.title().join() === 'Welcome');

  await app.drawer(); await app.tap('More for Ideas'); await app.tap('Open in a new tab', '.choice');
  const along = async (far) => { const dock = document.querySelector('.dock'); for (const [type, share] of [['touchstart', 0], ['touchmove', 0.5], ['touchmove', 1], ['touchend', 1]]) await act(async () => { dock.dispatchEvent(touch(type, 200 + far * share, 800)); await sleep(30); }); await app.settle(320); };
  await along(250);
  check('a swipe along the bar at the bottom goes to the tab beside this one', app.title().join() === 'Welcome' && side() === '');
  await along(250);
  check('and before the first there is none', app.title().join() === 'Welcome');
  await along(-250);
  check('the other way it goes back', app.title().join() === 'Ideas');
  await along(250);

  await app.edit();
  const writing = () => document.documentElement.classList.contains('is-writing');
  const pull = async (from, to) => { const place = document.querySelector('.stage .note-rich'), scroll = document.querySelector('.stage .note-scroll'); scroll.scrollTop = from; await act(async () => { place.focus(); place.dispatchEvent(touch('touchstart', 200, 300)); }); scroll.scrollTop = to; await act(async () => { place.dispatchEvent(touch('touchmove', 200, 300)); place.dispatchEvent(touch('touchend', 200, 300)); }); await app.settle(); };
  await pull(300, 380);
  check('reading on while writing keeps the keyboard', writing());
  await pull(300, 200);
  check('scrolling up puts it away, and the bar at the bottom is back', !writing() && app.all('.note-rich')[0].getAttribute('contenteditable') === 'false');

  await device.write('Notes', '.comet/subscriptions.json', JSON.stringify({ format: 'comet-subscriptions', version: 1, subscriptions: [
    { id: 's1', name: 'Netflix', website: '', amount: 12.99, currency: 'EUR', cycle: 'monthly', date: '2026-01-05', payment: '', notes: '' },
    { id: 's2', name: 'Gym', website: 'https://palestra-milano.it', amount: 40, currency: 'EUR', cycle: 'monthly', date: '2026-01-10', payment: '', notes: '' },
    { id: 's3', name: 'Rent', website: '', amount: 900, currency: 'EUR', cycle: 'monthly', date: '2026-01-01', payment: '', notes: '' },
  ] }));
  await app.part('Subscriptions');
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
console.log('\na phone: the parts of the app, and what is open at once');
{
  const app = await start();
  await app.drawer();
  check('every part of the app is in the drawer', app.all('.part').map((part) => part.textContent).join() === 'Home,Calendar,Feeds,Subscriptions,Templates,Tools' && !!app.find('Settings') && !!app.find('Sync is off'));
  await app.part('Tools');
  check('a tap goes to a part', app.title().join() === 'Tools' && app.all('.tool-card strong').map((card) => card.textContent).join() === 'Calculator,Dates,Percent & tax,Unit converter,Currency exchange');
  await app.part('Feeds'); await app.part('Calendar');
  await app.systemBack();
  check('the way back goes one step at a time', app.title().join() === 'Feeds');
  await app.systemForward();
  check('and so does the way forward', app.title().join() === 'Calendar');
  check('the bar at the bottom has no arrows, and what makes something new in its middle', app.all('.dock button').map((button) => button.getAttribute('aria-label')).join() === 'Search,New,Open pages: 1');
  await app.part('Tools'); await app.tap('Dates', '.tool-card');
  check('a page below another has the way back to it at its top', app.title().join() === 'Dates' && !!app.find('Back to Tools') && !app.find('Sidebar'));
  await app.tap('Search'); await app.type(app.all('.quick-field input')[0], 'Calendar'); await app.settle(250); await app.tap('Calendar', '.quick-item'); await app.systemBack(); await app.tap('Back to Tools');
  check('and it leads there', app.title().join() === 'Tools' && !!app.find('Sidebar'));
  await app.part('Home');

  // --- templates, and going back over the edge ---
  await app.device.write('Notes', 'Templates/Meeting.md', '# Agenda\n\n- [ ] Who comes\n');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); }); await app.settle();
  await app.into('Notes');
  check('the templates are not among the files', app.files().length > 0 && !app.files().includes('Templates'));
  await app.systemBack(); await app.tap('Search');
  check('nor among what was last worked on', app.all('.quick-text').length > 0 && !app.all('.quick-text').some((found) => found.textContent.includes('Meeting')));
  await app.systemBack();
  await app.part('Templates');
  check('they have a place of their own', app.title().join() === 'Templates' && app.rows().join() === 'Meeting');
  await app.tap('Meeting', '.row-main');
  check('where one is opened like any note, with the way back to them', app.title().join() === 'Meeting' && !!app.find('Back to Templates'));
  await app.tap('New'); await app.tap('New from a template', '.new-kind'); await app.tap('Meeting', '.choice');
  check('a new note begins as its template does, among the files', await app.device.read('Notes', 'Meeting.md') === '# Agenda\n\n- [ ] Who comes\n' && !!app.find('Sidebar'));
  const swipe = async (from, to) => {
    const at = app.all('.stage .page')[0];
    const touch = (type, x) => { const event = new app.window.Event(type, { bubbles: true, cancelable: true }), point = { clientX: x, clientY: 300 }; Object.assign(event, { touches: type === 'touchend' ? [] : [point], changedTouches: [point] }); at.dispatchEvent(event); };
    await act(async () => { touch('touchstart', from); for (const part of [0.2, 0.5, 1]) { touch('touchmove', from + (to - from) * part); await sleep(5); } });
    const under = !!document.querySelector('.beside.is-under');
    await act(async () => { touch('touchend', to); await sleep(450); }); await app.settle();
    return under;
  };
  const seen = await swipe(6, 300);
  check('a swipe from the edge of a file brings the sidebar, and no other page is seen on the way', !seen && app.all('.side.is-left').length === 1);
  await app.systemBack();
  check('and closing it, the file is still there', app.all('.side').length === 0 && app.title().join() !== 'Comet');
  await app.part('Templates'); await app.tap('Meeting', '.row-main');
  await swipe(6, 300);
  check('from a page below another it leads to the page above', app.title().join() === 'Templates');
  await swipe(6, 300);
  check('and from there it brings in the sidebar, as a swipe from anywhere else does', app.all('.side.is-left').length === 1);
  await app.part('Home');
  await app.into('Notes');
  await app.tap('More for Welcome');
  await app.tap('Open in a new tab', '.choice');
  check('a second page can be open at once', app.title().join() === 'Welcome' && !!app.find('Open pages: 2'));
  await app.tap('Open pages: 2');
  check('what is open is shown as cards', app.all('.tab-card-title').map((card) => card.textContent).join() === 'Home,Welcome' && document.querySelector('.tab-card:last-of-type .note-reading') !== null);
  await app.tap('Close Home');
  check('and can be closed there', app.all('.tab-card-title').map((card) => card.textContent).join() === 'Welcome');
  await app.tap('Done', '.tabs-foot button');
  const hold = async (label) => { const button = app.find(label); await act(async () => { button.dispatchEvent(new app.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); button.click(); }); await app.settle(); };
  const asked = () => app.all('.menu .choice').map((choice) => choice.textContent).join();
  await hold('Open pages: 1');
  check('holding the count offers what was closed again', asked() === 'New note in a new tab,Open another page,Reopen the last closed page,Pages before this one,Close this page');
  await app.tap('Reopen the last closed page', '.choice');
  check('and opens it in a tab of its own', app.title().join() === 'Comet' && !!app.find('Open pages: 2'));
  await hold('Open pages: 2'); await app.tap('Pages before this one', '.choice');
  check('the pages looked at before are listed', asked().startsWith('Welcome,'));
  await app.tap('Welcome', '.choice'); await app.settle(40);
  check('and goes there', app.title().join() === 'Welcome');
  await app.tap('Open pages: 2'); await app.tap('Close Home'); await app.tap('Done', '.tabs-foot button');

  await app.tap('More');
  check('the menu of a note has what is done most on top, and what can\'t be undone last', app.all('.menu-quick .choice').map((choice) => choice.textContent).join() === 'Edit,Find,Favorite' && asked().endsWith('Copy as Markdown,Rename,Move to another folder,Delete'));
  await app.tap('Find', '.choice');
  await app.type(app.all('.find input')[0], 'comet'); await app.settle();
  check('words can be found in a note', app.all('.find-count')[0].textContent === '1 of 3');
  await app.tap('The one before');
  check('from one to the next, around the ends', app.all('.find-count')[0].textContent === '3 of 3');
  await app.type(app.all('.find input')[0], 'planned in rome'); await app.settle();
  check('also where a part of them is a link', app.all('.find-count')[0].textContent === '1 of 1');
  await app.tap('Stop finding');
  check('and the top of the page is back', app.all('.find').length === 0);
  const left = app.window.localStorage.getItem('comet-mobile:open');
  check('what is open is remembered for the next time', left === JSON.stringify({ tabs: [{ kind: 'file', workspace: 'Notes', path: 'Welcome.md' }], tab: 0 }));
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: the tools');
{
  const app = await start();
  const { device } = app;
  await app.part('Tools');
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

  await app.tap('Currency exchange', '.tool-card');
  await app.type(field('To amount'), '11,6');
  check('either side of the converter can be typed in', field('From amount').value === '10.00' && app.all('.money-favorites output').map((item) => item.textContent).join() === '10.00,11.60,8.70');
  await app.tap('To: US Dollar');
  await app.type(field('Find a currency'), 'yen');
  await app.tap('Favorite: Japanese Yen');
  await app.tap('Japanese Yen', '.money-list button');
  await app.tap('Favorite: British Pound');
  await app.systemBack();
  await app.tap('Currency exchange', '.tool-card');
  check('the pair and the starred currencies are there again', app.all('.money-pick .money-code').map((item) => item.textContent).join() === 'EUR,JPY' && app.all('.money-favorites .row-title').map((item) => item.textContent).join() === 'Euro,US Dollar,Japanese Yen');
  await app.systemBack();

  await app.tap('Dates', '.tool-card');
  await app.type(field('From'), '2026-03-02');
  await app.type(field('To'), '2026-03-16');
  check('days and weekdays between two dates', app.all('.result strong').slice(0, 2).map((item) => item.textContent).join() === '14,10');
  await app.systemBack();

  // subscriptions are a file of the workspace, the same one the desktop reads
  await app.part('Subscriptions');
  check('subscriptions belong to a workspace, and say which', app.title().join() === 'Subscriptions' && app.all('.stage .bar-title p')[0]?.textContent === 'Journal' && app.text().includes('No subscriptions yet'));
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
  await app.part('Calendar');
  const today = new Date();
  check('the calendar opens on this month, with today chosen', app.title().join() === 'Calendar' && app.all('.day').length % 7 === 0 && app.all('.day.is-today.is-chosen span')[0]?.textContent === String(today.getDate()) && app.text().includes('Nothing on this day.'));
  const shown = () => app.all('.day.is-chosen span')[0]?.textContent + '|' + app.all('.day').map((day) => day.textContent).join();
  const swipe = async (from, to) => {
    for (const [type, x] of [['touchstart', from], ['touchend', to]]) await act(async () => { const at = [{ clientX: x, clientY: 300 }]; app.all('.month')[0].dispatchEvent(new app.window.TouchEvent(type, { bubbles: true, touches: type === 'touchstart' ? at : [], changedTouches: at })); });
    await app.settle();
  };
  const before = shown();
  await swipe(300, 100);
  const after = shown();
  await swipe(100, 300);
  check('a swipe across the month turns to the next one, and back', after !== before && shown().split('|')[1] === before.split('|')[1]);
  await app.tap('Today');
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
  await app.part('Feeds');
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
console.log('\na phone: mind maps');
{
  const app = await start();
  await app.device.write('Notes', 'Plan.mindmap', '```mindmap\nHoliday\n  Flights\n```\n');
  await app.device.write('Notes', 'Zed.md', 'Before\n\n```mindmap\nHoliday\n  Hotel\n```\n');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); }); await app.settle();
  await app.into('Notes');
  const cards = () => app.all('[data-mindmap-card] .comet-mindmap-text').map((card) => card.textContent).sort().join();
  await app.line('Plan'); await app.settle(60);
  check('a mind map file is drawn as its map', app.title().join() === 'Plan' && cards() === 'Flights,Holiday');
  await app.line('Zed'); await app.settle(60);
  check('and so is the map written inside a note', cards() === 'Holiday,Hotel' && !app.text().includes('mindmap'));
  await app.tap('New'); await app.tap('New mind map', '.new-kind'); await app.settle(80);
  check('a new mind map is made as the desktop app makes one', app.title().join() === 'Mind map' && (await app.device.read('Notes', 'Mind map.mindmap'))?.startsWith('```mindmap'));
  check('and has buttons for what a keyboard would do', !!app.find('Rename the chosen card') && !!app.find('Remove the chosen branch'));
  await app.tap('New'); await app.tap('New flowchart', '.new-kind'); await app.settle(80);
  check('and so is a flowchart, with its steps and answers', app.title().join() === 'Flowchart' && cards().includes('Does it work?') && cards().includes('Yes') && (await app.device.read('Notes', 'Flowchart.flowchart'))?.startsWith('```mermaid\nflowchart TD'));
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: making a file in a folder');
{
  const app = await start();
  await app.into('Notes');
  await app.tap('New in this workspace'); await app.tap('Folder', '.new-where');
  const listed = () => app.all('.folder-tree .folder-row').map((row) => row.textContent);
  const shut = listed();
  await app.tap('Trips', '.folder-name');
  check('a folder of the folder window opens to show its files', !shut.includes('Rome') && listed().includes('Rome'));
  await app.tap('Choose');
  await app.tap('New note', '.new-kind'); await app.settle(80);
  check('a new file is made in the folder chosen for it', await app.device.read('Notes', 'Trips/Untitled.md') !== null);
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: embeds, and what @ can link to');
{
  const app = await start();
  const { device } = app;
  device.fetchText = async (url) => ({ finalUrl: url, contentType: 'text/html', body: '<title>ignored</title><meta property="og:title" content="A page about comets"><meta property="og:image" content="/c.png">' });
  await device.write('Notes', 'Links.md', 'Watch https://youtu.be/dQw4w9WgXcQ\n\n[read](https://example.com/comets)\n');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.into('Notes');
  await app.line('Links');
  await app.settle(120);
  const all = (selector) => [...document.querySelectorAll(selector)];
  check('a video link has its player under it', all('.note-embed iframe').map((frame) => frame.src).join() === 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1');
  check('and a page a card of its title and picture', all('.note-embed-card strong').map((title) => title.textContent).join() === 'A page about comets' && all('.note-embed-card img').map((image) => image.src).join() === 'https://example.com/c.png');
  check('the note itself is as it was', (await device.read('Notes', 'Links.md')).includes('[read](https://example.com/comets)'));
  await app.edit();
  const paragraphs = () => { const found = []; app.note().state.doc.forEach((node) => found.push(node.textContent)); return found; };
  await act(async () => { document.querySelector('.note-embed .embed-spot.is-below').dispatchEvent(new app.window.MouseEvent('click', { bubbles: true })); });
  await app.settle(40);
  check('a tap under a box writes there', app.note().state.selection.$head.parent.content.size === 0 && paragraphs()[1] === '');
  await app.tap('Link a note');
  const offered = document.querySelector('.comet-trigger-menu')?.textContent ?? '';
  check('@ offers every file, not only notes and not only the first few', ['Welcome', 'Rome', 'Kitchen plan', 'Before the trip', 'Shopping.txt'].every((name) => offered.includes(name)));
  await app.tap('Link a note');
  await act(async () => { app.note().commands.insertContent(' @trip béfore'); });
  await app.settle(40);
  check('a file is found by its words in any order, whatever their accents', document.querySelector('.comet-trigger-label')?.textContent === 'Before the trip');
  await act(async () => { app.note().commands.undo(); });

  await app.tap('Link');
  const [words, address] = app.all('.sheet input');
  await app.type(words, 'The page'); await app.type(address, 'example.net/page');
  await app.tap('Save');
  await app.settle(80);
  check('a link is made from its words and a bare address', (await device.read('Notes', 'Links.md')).includes('[The page](https://example.net/page)') || (app.note().getMarkdown()).includes('[The page](https://example.net/page)'));
  const made = [...document.querySelectorAll('.note-rich a')].find((link) => link.textContent === 'The page');
  await act(async () => { made.dispatchEvent(new app.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  await app.settle(40);
  check('a link tapped while writing asks what to do with it', ['Open in browser', 'Copy the address', 'Edit the link'].every((label) => app.find(label)));
  await app.tap('Edit the link');
  await app.settle(40);
  check('and it can be changed from there', app.all('.sheet input').map((input) => input.value).join() === 'The page,https://example.net/page');
  await app.close();
}
{
  const app = await start();
  const { device } = app, opened = [];
  device.openUrl = async (url) => { opened.push(url); };
  await device.write('Notes', 'Cards.edgeless', JSON.stringify({ format: 'comet-whiteboard', version: 1, items: [{ id: 'a', type: 'text', x: 40, y: 40, done: false, color: '#78b5cf', image: '', text: 'See [the page](https://example.org/a) and [Rome](../Trips/Rome.md)' }], connections: [] }));
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.into('Notes');
  await app.line('Cards');
  await app.settle(120);
  const links = app.all('.card-on-board .note-link');
  check('a card has its links, and a box under them', links.map((link) => link.textContent).join() === 'the page,Rome' && app.all('.card-on-board .note-embed-card').length === 1);
  await act(async () => { links[0].dispatchEvent(new app.window.MouseEvent('click', { bubbles: true })); });
  await app.tap('Open in browser');
  check('a tapped link can be opened in the browser', opened.join() === 'https://example.org/a');
  await device.write('Notes', 'Lists.edgeless', JSON.stringify({ format: 'comet-whiteboard', version: 1, items: [
    { id: 't', type: 'todo', x: 40, y: 40, done: false, color: '#78b5cf', image: '', text: 'Read [Site](https://site.link)' },
    { id: 'b', type: 'text', x: 40, y: 240, done: false, color: '#78b5cf', image: '', text: '**[Bold](https://site.link/b)** and www.example.org.' }], connections: [] }));
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.into('Notes');
  await app.line('Lists');
  await app.settle(120);
  check('links are links in to-do rows and inside bold words too', app.all('.card-on-board .note-link').map((link) => link.textContent).join() === 'Site,Bold,www.example.org');
  const before = document.querySelector('.board-layer').style.transform;
  await app.tap('Larger');
  const after = document.querySelector('.board-layer').style.transform;
  check('the surface is made larger on the page at once, and says so', after !== before && document.querySelector('[aria-label="Show the whole surface"]').textContent === `${Math.round(Number(after.slice(6, -1)) * 100)}%`);
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: making and changing callout types');
{
  const app = await start();
  const { device } = app;
  await device.write('Notes', 'Soup.md', '> [!recipe] Soup\n> Hot.\n\n[!recipe]{again}\n');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.into('Notes'); await app.part('Settings'); await app.tap('Callouts', '.row-main'); await app.settle(60);
  const kept = () => JSON.parse(app.window.localStorage.getItem('comet:callouts:v1') ?? '{}');
  check('settings lead to the types, and a word of the notes without one is offered', app.title().join() === 'Callouts' && app.rows()[0] === '[!recipe]' && app.rows().includes('Tip'));
  await app.tap('[!recipe]', '.row-main');
  const field = (label) => app.all('.stage input').find((input) => input.getAttribute('aria-label') === label);
  await app.type(field('Name'), 'Dish'); await app.type(field('Other words for it'), 'food, bug');
  await app.type(field('Name'), 'Birthday'); check('the icon follows the name until one is chosen', app.all('.callout-icons .is-on')[0]?.getAttribute('aria-label') === 'cake'); await app.type(field('Name'), 'Dish');
  check('a word that another type has is told', app.text().includes('“bug” already means Bug') && !kept()['callout:recipe']);
  await app.tap('Colour #d63b5c'); await app.tap('flag'); await app.submit();
  check('a new type is kept under the word the notes have, and the list is back', app.title().join() === 'Callouts' && app.rows()[0] === 'Dish' && JSON.stringify(kept()) === '{"callout:recipe":{"name":"Dish","also":["food"],"icon":"flag","color":"#d63b5c"}}');
  await app.send({ kind: 'flush', id: 1 }); await app.settle(60);
  check('it goes along with the workspace, for the computers', JSON.parse(await device.read('Notes', '.comet/callouts.json')).records['callout:recipe'].value.name === 'Dish');
  await app.tap('Dish', '.row-main'); await app.settle(60);
  check('the notes that use it are listed', app.text().includes('Used in 1 note') && app.text().includes('2 times'));
  await app.type(field('Name'), 'Dishes');
  check('a change is kept at once', kept()['callout:recipe'].name === 'Dishes');
  await app.tap('Delete type');
  check('it can be deleted, and the note stays as it is', !kept()['callout:recipe'] && app.title().join() === 'Callouts' && app.rows()[0] === '[!recipe]' && (await device.read('Notes', 'Soup.md')).startsWith('> [!recipe] Soup'));
  await app.line('Soup'); await app.edit();
  await act(async () => { app.all('.comet-callout-icon')[0].click(); });
  await act(async () => { [...document.querySelectorAll('.comet-callout-menu button')].at(-1).click(); }); await app.settle();
  check('the menu of a callout leads to its type', app.title().join() === 'New callout type' && field('Name').value === 'Recipe');
  await app.close();
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
