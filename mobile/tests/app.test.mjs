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
  globalThis.Node = window.Node; globalThis.HTMLElement = window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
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
  const tap = async (label, selector) => { const element = find(label, selector); if (!element) throw new Error(`nothing to tap called "${label}"`); await act(async () => { element.click(); }); await settle(); };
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
  const title = () => all('.bar-title h1').map((heading) => heading.textContent);
  const rows = () => all('.row-title').map((row) => row.textContent);
  const text = () => all('.pane').map((pane) => pane.textContent).join('\n');
  const close = async () => { await act(async () => root.unmount()); window.close(); delete globalThis.IS_REACT_ACT_ENVIRONMENT; };
  return { device, window, settle, all, find, tap, type, submit, systemBack, title, rows, text, close, events, send: (event) => act(async () => { tell(event); }) };
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: reading, ticking and writing a note');
{
  const app = await start();
  const { device } = app;
  check('the app opens on the workspaces of this device', app.title().join() === 'Comet' && app.rows().join() === 'Journal,Notes');
  await app.tap('Notes', '.row-main');
  check('a workspace lists its folders and files, pinned ones first', app.title().join() === 'Notes' && app.rows().slice(-5).join('|') === 'Welcome|Trips|Ideas|Kitchen plan|Shopping.txt');
  check('favorites are at the top, wherever they are in the workspace', app.all('.section').map((item) => item.textContent).join() === 'Favorites,Everything' && app.rows()[0] === 'Rome');
  check('Comet\'s own folder is never listed', !app.rows().some((row) => row.startsWith('.')) && !app.text().includes('organization.json'));
  await app.tap('Welcome', '.row-main');
  check('a note opens for reading, drawn from its Markdown', app.title().join() === 'Welcome' && app.all('.note-reading h1')[0]?.textContent === 'Welcome to Comet Mobile' && app.all('.note-reading blockquote').length === 1 && app.all('.note-reading strong')[0]?.textContent === 'Sync');
  check('nothing of the Markdown\'s own signs is left on the page', !app.all('.note-reading')[0].textContent.includes('**') && !app.all('.note-reading')[0].textContent.includes('- ['));
  const boxes = () => app.all('.note-task input');
  check('tasks are boxes: one done, two not', boxes().map((box) => box.checked).join() === 'true,false,false');
  await act(async () => { boxes()[1].click(); });
  await app.settle(60);
  check('ticking a box changes the file, and only that line', (await device.read('Notes', 'Welcome.md')).includes('- [x] Open a note\n- [x] Tick this box\n- [ ] Pair with Comet') && boxes().map((box) => box.checked).join() === 'true,true,false');

  await app.tap('Edit');
  const editor = app.all('textarea.note-editor')[0];
  check('the pencil opens the note\'s own text for writing', !!editor && editor.value.startsWith('# Welcome to Comet Mobile'));
  await app.type(editor, `${editor.value}\nA line typed on the phone.\n`);
  check('what is typed is not lost while it waits to be saved', app.text().includes('Saving…'));
  await app.send({ kind: 'flush', id: 7 });
  await app.settle(40);
  check('a sync that is about to read the files gets what was typed first', (await device.read('Notes', 'Welcome.md')).endsWith('A line typed on the phone.\n'));
  await app.type(editor, `${editor.value}More.\n`);
  await app.tap('Done');
  await app.settle(40);
  check('"Done" saves at once and shows the note for reading again', (await device.read('Notes', 'Welcome.md')).endsWith('More.\n') && app.all('.note-reading').length === 1 && app.text().includes('Saved'));

  // a sync brings another version of the open note
  await device.write('Notes', 'Welcome.md', '# Changed on the computer\n');
  await app.send({ kind: 'changed', workspace: 'Notes', paths: ['Welcome.md'] });
  await app.settle(40);
  check('a note a sync changed while it is open shows the new text', app.all('.note-reading h1')[0]?.textContent === 'Changed on the computer');
  await app.tap('Edit');
  await app.type(app.all('textarea.note-editor')[0], '# Being typed here\n');
  await device.write('Notes', 'Welcome.md', '# Changed again on the computer\n');
  await app.send({ kind: 'changed', workspace: 'Notes', paths: ['Welcome.md'] });
  await app.settle(80);
  const copies = (await device.list('Notes', '')).filter((item) => item.name.includes('conflict'));
  check('when it changed elsewhere while being typed here, both versions are kept', copies.length === 1 && await device.read('Notes', copies[0].path) === '# Changed again on the computer\n' && await device.read('Notes', 'Welcome.md') === '# Being typed here\n');

  // The app was put aside, a sync ran meanwhile and the page never heard of it.
  await app.tap('Done');
  await app.settle(40);
  await device.write('Notes', 'Welcome.md', '# Arrived while the phone was in a pocket\n');
  await act(async () => { document.dispatchEvent(new app.window.Event('visibilitychange')); });
  await app.settle(60);
  check('looked at again after being put aside, an open note shows what arrived meanwhile', app.all('.note-reading h1')[0]?.textContent === 'Arrived while the phone was in a pocket');
  await app.tap('Edit');
  await app.type(app.all('textarea.note-editor')[0], '# Arrived while the phone was in a pocket\nAnd one more line.\n');
  await app.tap('Done');
  await app.settle(40);
  check('and writing on goes on from that text, with no copy made', await device.read('Notes', 'Welcome.md') === '# Arrived while the phone was in a pocket\nAnd one more line.\n' && (await device.list('Notes', '')).filter((item) => item.name.includes('conflict')).length === 1);

  await app.systemBack();
  check('the system\'s back closes the note', app.title().join() === 'Notes');
  await app.systemBack();
  check('and then leaves the workspace', app.title().join() === 'Comet');
  await app.close();
}

console.log('\na phone: making, renaming, marking and removing');
{
  const app = await start();
  const { device } = app;
  await app.tap('Notes', '.row-main');
  await app.tap('New');
  await app.tap('Note', '.choice');
  await app.type(app.all('.sheet input')[0], 'Groceries');
  await app.submit();
  check('a new note is a Markdown file, opened for writing at once', await device.read('Notes', 'Groceries.md') === '' && app.title().join() === 'Groceries' && app.all('textarea.note-editor').length === 1);
  await app.type(app.all('textarea.note-editor')[0], '- [ ] eggs\n');
  await app.tap('Back');
  await app.settle(40);
  check('leaving a note saves it', await device.read('Notes', 'Groceries.md') === '- [ ] eggs\n' && app.rows().includes('Groceries'));

  await app.tap('New');
  await app.tap('Note', '.choice');
  await app.type(app.all('.sheet input')[0], 'groceries');
  await app.submit();
  check('a second note with the same title is refused, with the reason', app.all('.problem')[0]?.textContent.includes('already') && await device.read('Notes', 'Groceries.md') === '- [ ] eggs\n');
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
  check('and opens it', app.title().join() === 'Groceries' && app.all('.note-task').length === 1);
  await app.tap('Back'); await app.tap('Back');

  await app.tap('Kitchen plan', '.row-main');
  check('a file Comet Mobile can\'t open says so, and that it is kept and synced', app.text().includes("can't open a whiteboard yet") && app.text().includes('synced like every other file') && await device.read('Notes', 'Kitchen plan.comet-whiteboard') === '{}');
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
  await app.tap('Sync');
  check('sync is off until the person turns it on', app.find('Sync on this device', '[role=switch]').getAttribute('aria-checked') === 'false' && !app.text().includes('Computers'));
  check('the page says that nothing leaves the network', app.text().includes('nothing is sent over the internet'));
  await app.tap('Sync on this device', '[role=switch]');
  check('turned on, it offers to pair and lists the workspaces here', app.find('Sync on this device', '[role=switch]').getAttribute('aria-checked') === 'true' && !!app.find('Type a code') && !!app.find('Sync Notes', '[role=switch]'));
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
  check('and it can be opened from there', app.title().join() === 'Recipes' && app.rows().join() === 'Focaccia,Pesto');
  await app.systemBack();
  check('from where the system\'s back leads to the workspaces', app.title().join() === 'Comet' && app.rows().includes('Recipes'));
  await app.close();
}

console.log('\na tablet: the lists beside the open note');
{
  const app = await start({ wide: true });
  check('both are on the page: the workspaces, and a place for the open note', app.title().join() === 'Comet' && app.text().includes('Nothing open'));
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
  check('and closes the note last', app.title().join() === 'Comet' && app.text().includes('Nothing open'));
  await app.tap('Settings');
  check('settings say which version this is and where the files are', app.text().includes('Comet Mobile 0.') && app.text().includes('Where your files are'));
  await app.tap('Dark', '[role=radio]');
  check('the appearance is applied and remembered', document.documentElement.dataset.theme === 'dark' && app.window.localStorage.getItem('comet-mobile:theme') === 'dark');
  await app.close();
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('\na phone: the parts of the app, one tap away');
{
  const app = await start();
  const { device } = app;
  const tabs = () => app.all('.tab').map((tab) => tab.textContent);
  const on = () => app.all('.tab[aria-current=page]').map((tab) => tab.textContent).join();
  check('the five parts are along the bottom, and the app opens on the first', tabs().join() === 'Home,Feeds,Calendar,Tools,More' && on() === 'Home');
  await app.tap('Tools', '.tab');
  check('a tap goes to a part', on() === 'Tools' && app.title().join() === 'Tools' && app.all('.tool-card strong').map((card) => card.textContent).join() === 'Calculator,Dates,Percent & tax,Unit converter,Subscriptions');
  await app.systemBack();
  check('the system\'s back leads home from a part', on() === 'Home' && app.title().join() === 'Comet');
  await app.tap('Notes', '.row-main');
  await app.tap('Trips', '.row-main');
  await app.tap('Home', '.tab');
  check('a tap on the part one is in goes to its beginning', app.title().join() === 'Comet');
  await app.tap('Notes', '.row-main');
  await app.tap('More', '.tab');
  await app.systemBack();
  check('back from another part leads home, whatever was open before', on() === 'Home' && app.title().join() === 'Comet');
  await app.tap('Feeds', '.tab'); await app.tap('Calendar', '.tab'); await app.tap('Tools', '.tab');
  await app.systemBack();
  check('and it is one step however many parts were looked at', on() === 'Home');
  await app.tap('Notes', '.row-main');
  await app.tap('Welcome', '.row-main');
  check('the parts step aside while something is open, so the whole window is for it', app.all('.tab').length === 0 && app.title().join() === 'Welcome');
  await app.systemBack();
  check('and are back afterwards', app.all('.tab').length === 5);
  await app.tap('More', '.tab');
  check('sync and settings are under "More"', app.rows().join() === 'Sync,Settings');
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
  await app.submit();
  await app.settle(60);
  check('changing one changes the file', JSON.parse(await device.read('Journal', '.comet/subscriptions.json')).subscriptions[0].amount === 12);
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
  check('back leads home from there', app.title().join() === 'Comet' && app.text().includes('Nothing open'));
  await app.close();
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
