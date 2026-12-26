/**
 * Comet 1.1, fifth round: the Markdown view shows the lines of the Write view,
 * an endless whiteboard, file icons that can be resized, copy format that also
 * carries the kind of line, subscriptions kept with the workspace, and sync
 * between computers on the same network in place of passwords and cloud sync.
 */
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

let failures = 0, checks = 0;
const check = (name, ok) => { checks++; if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (path) => readFileSync(path, 'utf8');

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true, url: 'https://comet-round5.test/' });
for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'MutationObserver', 'getComputedStyle', 'KeyboardEvent', 'Image']) globalThis[key] = dom.window[key] ?? dom.window;
globalThis.window = dom.window;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.HTMLElement.prototype.attachEvent = function (name, listener) { this.addEventListener(name.replace(/^on/, ''), listener); };
dom.window.HTMLElement.prototype.detachEvent = function (name, listener) { this.removeEventListener(name.replace(/^on/, ''), listener); };

// ---------------------------------------------------------------------------
console.log('\nthe Markdown view shows the same lines as the Write view');
{
  const { toLineView, fromLineView } = await import('../src/utils/lineView.ts');
  check('two paragraphs are shown on two lines, and a line left empty stays one empty line', toLineView('one\n\ntwo\n\n\nfour') === 'one\ntwo\n\nfour');
  check('what is typed line by line is stored as Markdown other apps read the same way', fromLineView('one\ntwo\n\nfour') === 'one\n\ntwo\n\n\nfour');
  const notes = ['', 'one', 'one\n\ntwo', '# Title\n\ntext\n\n- a\n- b\n\n> quote\n\nend', 'a\n\n\n\nb', '```\ncode\n\nmore\n```\n\nafter', 'text\n\n```js\nlet a = 1;\n```', '- a\n\n- b\n', '\n\nlead', 'trail\n\n', '| a | b |\n| - | - |\n| 1 | 2 |\n\nafter', 'tab\tline\n\n    indented\n\nend', 'ü ö 🙂\n\n日本語'];
  check('showing a note and storing it again gives back exactly the note', notes.every((note) => fromLineView(toLineView(note)) === note));
  check('lines inside a code block are left as they are', toLineView('```\na\n\nb\n```') === '```\na\n\nb\n```' && fromLineView('```\na\n\nb\n```') === '```\na\n\nb\n```');
  let seed = 7; const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pieces = ['a', 'b c', '', '', '# h', '- x', '> q', '```', '    i', '1. n', '\t', ' '];
  // Whatever is typed in the Markdown view must come back as typed, or the text would move under the cursor.
  let steady = true;
  for (let n = 0; n < 4000 && steady; n++) {
    const typed = Array.from({ length: 1 + Math.floor(next() * 12) }, () => pieces[Math.floor(next() * pieces.length)]).join('\n');
    steady = toLineView(fromLineView(typed)) === typed;
  }
  check('4,000 made-up texts typed in the Markdown view are shown again exactly as typed', steady);
  const app = read('src/App.tsx');
  check('the Markdown view is wired to that view of the text', app.includes('toLineView(') && app.includes('fromLineView('));
}

// ---------------------------------------------------------------------------
console.log('\nan endless whiteboard and file icons of any size');
{
  const { boardRoom, newWhiteboard, newWhiteboardItem, parseWhiteboard, serializeWhiteboard, FILE_ICON_SIZE } = await import('../src/utils/whiteboard.ts');
  const { TODO_MAX_COORD } = await import('../src/utils/todo.ts');
  const { resizeWhiteboardItem } = await import('../src/Whiteboard.tsx');
  const start = boardRoom({ left: 0, top: 0, width: 1200, height: 800 }, 1);
  const moved = boardRoom({ left: 9000, top: 7000, width: 1200, height: 800 }, 1);
  check('the board always reaches a screen past what the window shows', start.width >= 2400 && start.height >= 1600);
  check('moving across the board makes more of it, so no edge is reached', moved.width >= 9000 + 2400 && moved.height >= 7000 + 1600);
  const far = boardRoom({ left: 1e9, top: 1e9, width: 1200, height: 800 }, 1), small = boardRoom({ left: 0, top: 0, width: 1200, height: 800 }, 0.5);
  check('up to the far limit of the file format, and further when zoomed out', far.width === TODO_MAX_COORD && far.height === TODO_MAX_COORD && small.width === start.width * 2);
  const icon = { ...newWhiteboardItem('file', 40, 40), text: 'Notes.md', view: 'icon', width: FILE_ICON_SIZE.width, height: FILE_ICON_SIZE.height };
  const larger = { ...icon, ...resizeWhiteboardItem(icon, 'se', 193, 173) };
  check('a file icon can be made larger from a corner', larger.width === 353 && larger.height === 301 && larger.x === 40 && larger.y === 40);
  const tiny = resizeWhiteboardItem(icon, 'se', -500, -500);
  check('and not smaller than something that can still be read', tiny.width === 160 && tiny.height === 110);
  const kept = parseWhiteboard(serializeWhiteboard({ ...newWhiteboard(), items: [larger] })).items[0];
  check('the size of an icon is saved with the board', kept.width === 353 && kept.height === 301 && kept.view === 'icon');
  const css = read('src/index.css');
  check('the retired hint bar of copy format is gone', !css.includes('.format-hint'));
}

// ---------------------------------------------------------------------------
console.log('\ndragging a row shows no see-through copy');
{
  const { hideDragGhost } = await import('../src/utils/arrange.ts');
  const calls = [];
  check('the drag is given an empty picture', hideDragGhost({ setDragImage: (...args) => calls.push(args) }) === true && calls.length === 1 && calls[0][1] === 0 && calls[0][2] === 0);
  check('a drag that offers no way to set it is left alone', hideDragGhost(null) === false && hideDragGhost({}) === false && hideDragGhost({ setDragImage() { throw new Error('no'); } }) === false);
  check('the sidebar uses it when a row is picked up', /hideDragGhost\(/.test(read('src/App.tsx')));
}

// ---------------------------------------------------------------------------
console.log('\ncopy format carries the kind of line too');
{
  const { Editor } = await import('@tiptap/core');
  const { default: StarterKit } = await import('@tiptap/starter-kit');
  const { Markdown } = await import('@tiptap/markdown');
  const { noteBlockExtensions } = await import('../src/utils/noteExtensions.ts');
  const { richTextExtensions } = await import('../src/utils/richText.ts');
  const { copyFormat, copyBlockFormat, applyFormat, wordRangeAt } = await import('../src/utils/formatPainter.ts');
  const extensions = [StarterKit.configure({ paragraph: false, codeBlock: false, bulletList: false, orderedList: false, link: false }), ...noteBlockExtensions, ...richTextExtensions, Markdown];
  const make = (markdown) => new Editor({ element: document.createElement('div'), extensions, content: markdown, contentType: 'markdown' });
  const find = (editor, text) => { let at = -1; editor.state.doc.descendants((node, pos) => { if (at < 0 && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text) + 1; }); return at; };
  const paint = (markdown, from, to) => {
    const editor = make(markdown);
    editor.commands.setTextSelection(find(editor, from));
    const marks = copyFormat(editor), block = copyBlockFormat(editor);
    applyFormat(editor, marks, wordRangeAt(editor, find(editor, to)), block);
    const result = editor.getMarkdown().trim();
    editor.commands.undo();
    const undone = editor.getMarkdown() === make(markdown).getMarkdown();
    editor.destroy();
    return { result, undone };
  };
  const heading = paint('## **Head** line\n\nplain target here', 'Head', 'target');
  check('a heading with bold makes the clicked line a heading and the word bold', /^## plain \*\*target\*\* here$/m.test(heading.result));
  check('one undo takes all of it back', heading.undone);
  const list = paint('- dot one\n- dot two\n\nplain target here', 'dot one', 'target');
  check('a list line makes the clicked line a list line', /^- plain target here$/m.test(list.result) && list.undone);
  const quote = paint('> quoted text\n\nplain target here', 'quoted', 'target');
  check('a quote makes the clicked line a quote', /^> plain target here$/m.test(quote.result) && quote.undone);
  const plain = paint('plain **bold** source\n\n## A heading target', 'bold', 'target');
  check('from ordinary text only the look of the letters is carried: a heading stays a heading', /^## A heading \*\*target\*\*$/m.test(plain.result) && plain.undone);
  const code = paint('## Head\n\n```\ncode target\n```', 'Head', 'target');
  check('a code block is never turned into something else', code.result.includes('```\ncode target\n```'));
}

// ---------------------------------------------------------------------------
console.log('\npasswords and cloud sync are gone');
{
  const gone = ['src/PasswordsView.tsx', 'src/PasswordSettings.tsx', 'src/utils/passwords.ts', 'src/utils/passwordBackup.ts', 'src/utils/toolPasswords.ts', 'src/data/eff-long-words.txt', 'src-tauri/src/password_backup.rs',
    'src/RcloneSettings.tsx', 'src/GoogleSettings.tsx', 'src/utils/useRcloneSync.ts', 'src/utils/rcloneBinding.ts', 'src/utils/incrementalSync.ts', 'src/utils/useIncrementalDrive.ts', 'src/utils/pauseCloud.ts', 'src/utils/googleCalendar.ts', 'src/licenses/rclone.txt',
    'src-tauri/src/google.rs', 'src-tauri/src/rclone_sync/mod.rs', 'src-tauri/src/workspace_archive.rs'];
  check('their files are no longer part of Comet', gone.every((path) => !existsSync(path)));
  const app = read('src/App.tsx'), settings = read('src/SettingsPage.tsx'), tools = read('src/ToolsView.tsx'), lib = read('src-tauri/src/lib.rs');
  check('the window, the settings and the tools no longer mention passwords', ![app, settings, tools].some((source) => /password/i.test(source)));
  check('the desktop app has no password or cloud commands left', !/password_|rclone_|google_/.test(lib) && !/rclone/i.test(read('src-tauri/build.rs')));
  check('no build step fetches the old sync program', !/rclone/i.test(read('../.github/workflows/checks.yml')) && !/rclone/i.test(read('../.github/workflows/release.yml')));
  check('passwords saved by an older version are left where they are, not erased', !/comet:password-vault/.test(app));
}

// ---------------------------------------------------------------------------
console.log('\nsubscriptions');
{
  const S = await import('../src/utils/subscriptions.ts');
  const { brandIconForName, siteForName } = await import('../src/utils/siteIcons.ts');
  const { isAppData, APP_FOLDER } = await import('../src/utils/vaultBridge.ts');
  const { calendarIcs } = await import('../src/utils/calendar.ts');
  const days = (date, cycle, from, to) => S.paymentDays({ date, cycle }, from, to);
  check('a payment on the 31st falls on the last day of shorter months', same(days('2026-01-31', 'monthly', '2026-02-01', '2026-04-30'), ['2026-02-28', '2026-03-31', '2026-04-30']));
  check('a yearly payment on 29 February falls on the 28th in other years', same(days('2024-02-29', 'yearly', '2025-01-01', '2028-12-31'), ['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']));
  check('weekly, quarterly, half-yearly and one-time payments fall on the right days', same(days('2026-03-10', 'weekly', '2026-03-01', '2026-03-31'), ['2026-03-10', '2026-03-17', '2026-03-24', '2026-03-31'])
    && same(days('2026-03-10', 'quarterly', '2026-01-01', '2026-12-31'), ['2026-03-10', '2026-06-10', '2026-09-10', '2026-12-10'])
    && same(days('2026-03-10', 'halfyearly', '2026-01-01', '2027-03-31'), ['2026-03-10', '2026-09-10', '2027-03-10'])
    && same(days('2026-03-10', 'once', '2026-01-01', '2026-12-31'), ['2026-03-10']));
  check('nothing is due before the first payment', same(days('2026-06-01', 'monthly', '2026-01-01', '2026-05-31'), []));
  check('the next payment is found from today, and a one-time payment in the past has none', S.nextPayment({ date: '2026-01-15', cycle: 'monthly' }, '2026-12-21') === '2027-01-15' && S.nextPayment({ date: '2026-01-15', cycle: 'once' }, '2026-12-21') === null && S.nextPayment({ date: '2026-12-21', cycle: 'yearly' }, '2026-12-21') === '2026-12-21' && S.daysUntil('2026-12-24', '2026-12-21') === 3);
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  check('every cycle is brought to a cost per month', S.monthlyCost({ amount: 120, cycle: 'yearly' }) === 10 && S.monthlyCost({ amount: 30, cycle: 'quarterly' }) === 10 && S.monthlyCost({ amount: 60, cycle: 'halfyearly' }) === 10 && near(S.monthlyCost({ amount: 5, cycle: 'weekly' }), 5 * 52 / 12) && S.monthlyCost({ amount: 9, cycle: 'once' }) === 0);
  const netflix = { ...S.blankSubscription('2026-01-05'), name: 'Netflix', amount: 13.99 }, cloud = { ...S.blankSubscription('2026-02-01', 'USD'), name: 'Storage', amount: 120, cycle: 'yearly' };
  const totals = S.subscriptionTotals([netflix, cloud]);
  check('totals are kept apart per currency, never converted', totals.length === 2 && totals[0].currency === 'EUR' && near(totals[0].monthly, 13.99) && near(totals[0].yearly, 167.88) && totals[1].currency === 'USD' && near(totals[1].monthly, 10) && near(totals[1].yearly, 120));
  check('amounts are read with a comma or a dot; anything unclear is refused', S.parseAmount('13,99') === 13.99 && S.parseAmount(' 12.5 ') === 12.5 && S.parseAmount('0') === 0 && S.parseAmount('1.234,50') === null && S.parseAmount('abc') === null && S.parseAmount('-3') === null);
  const text = S.serializeSubscriptions([netflix, cloud]), back = S.parseSubscriptions(text);
  check('the list is stored as a readable file and read back the same', JSON.parse(text).format === 'comet-subscriptions' && JSON.parse(text).version === 1 && back.status === 'ready' && same(back.subscriptions, [netflix, cloud]));
  check('a file that is not a subscriptions list is never taken for an empty one', S.parseSubscriptions('{}').status === 'invalid' && S.parseSubscriptions('[1').status === 'invalid' && S.parseSubscriptions(text.replace('"version": 1', '"version": 2')).status === 'invalid' && S.parseSubscriptions('').status === 'ready');
  check('entries with an unknown cycle, a negative amount, a date that does not exist or an oversized field are refused', S.validSubscription(netflix) && !S.validSubscription({ ...netflix, cycle: 'daily' }) && !S.validSubscription({ ...netflix, amount: -1 }) && !S.validSubscription({ ...netflix, date: '2026-02-30' }) && !S.validSubscription({ ...netflix, website: 'x'.repeat(5000) }));
  check('the file lives in the workspace, in Comet\'s own folder', S.subscriptionsPath('/home/me/Notes') === '/home/me/Notes/.comet/subscriptions.json' && APP_FOLDER === '.comet' && S.MAX_SUBSCRIPTIONS === 500);
  check('that folder is kept out of the file list, wherever the workspace is', isAppData('/v', '/v/.comet') && isAppData('/v', '/v/.comet/subscriptions.json') && isAppData('/v/', '/v/.comet') && isAppData('C:\\v', 'C:\\v\\.comet\\s.json') && !isAppData('/v', '/v/.cometary/a.md') && !isAppData('/v', '/v/notes/.comet/a.md') && !isAppData('/v', '/other/.comet'));
  check('well-known services get their own mark from the name, on word boundaries only', brandIconForName('Netflix')?.slug === 'netflix' && brandIconForName('netflix premium')?.slug === 'netflix' && brandIconForName('Spotify Family')?.slug === 'spotify' && brandIconForName('My Netflixer') === null && brandIconForName('Corner bakery') === null && brandIconForName('') === null);
  check('the website that was typed is the one asked for an icon; an unknown name asks nobody', siteForName('Netflix', 'https://example.org/x') === 'https://example.org/x' && siteForName('Corner bakery') === '');
  const events = S.subscriptionEvents([netflix], '2026-03-01', '2026-03-31');
  check('payments appear on the calendar as events that cannot be mistaken for typed ones', events.length === 1 && events[0].date === '2026-03-05' && events[0].title.startsWith('Netflix') && events[0].title.includes('13.99') && S.isSubscriptionEvent(events[0]) && !S.isSubscriptionEvent({ id: 'abc' }));
  const lines = S.subscriptionIcsLines([{ ...netflix, date: '2026-01-31' }, { ...cloud, cycle: 'once' }, { ...cloud, date: '2024-02-29' }], '20261221T100000Z');
  check('the calendar export repeats each subscription, month ends included', lines.includes('RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1') && lines.includes('RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1') && lines.filter((line) => line.startsWith('RRULE')).length === 2 && lines.filter((line) => line === 'BEGIN:VEVENT').length === 3);
  const ics = calendarIcs([], () => ['BEGIN:VEVENT', 'END:VEVENT']).split('\r\n');
  check('and puts them inside the calendar file', ics[0] === 'BEGIN:VCALENDAR' && ics.indexOf('BEGIN:VEVENT') > 0 && ics.indexOf('END:VCALENDAR') > ics.indexOf('END:VEVENT'));
  const { DEFAULT_SETTINGS } = await import('../src/utils/settings.ts');
  check('payments on the calendar are off until asked for', DEFAULT_SETTINGS.subscriptionsOnCalendar === false && DEFAULT_SETTINGS.subscriptionIconsOnline === true);
  check('a good number of ways to pay and currencies are offered', S.PAYMENT_METHODS.length >= 25 && new Set(S.PAYMENT_METHODS.map((method) => method.id)).size === S.PAYMENT_METHODS.length && S.CURRENCIES.includes('EUR') && S.paymentMethod('no-such-way') === S.PAYMENT_METHODS[0]);
  const order = S.sortByNextPayment([{ ...netflix, date: '2026-01-25' }, { ...cloud, cycle: 'once', date: '2020-01-01' }, { ...netflix, id: 'z', date: '2026-01-22' }], '2026-12-21').map((item) => item.date);
  check('the list is in the order the payments come, finished ones last', same(order, ['2026-01-22', '2026-01-25', '2020-01-01']));
}

// ---------------------------------------------------------------------------
console.log('\nsync between computers: what the window does');
{
  const L = await import('../../shared/ts/lanSync.ts');
  check('a code is tidied as it is typed, in any case, with or without dashes', L.tidyCode('k7qm2hxp9rtd') === 'K7QM-2HXP-9RTD' && L.tidyCode('K7QM-2hxp 9rtd') === 'K7QM-2HXP-9RTD' && L.tidyCode('k7q') === 'K7Q' && L.tidyCode('k7qm2') === 'K7QM-2' && L.tidyCode('k7qm2hxp9rtdEXTRA') === 'K7QM-2HXP-9RTD');
  check('letters that are never in a code (0, 1, I, O) are not accepted', L.tidyCode('0O1I') === '' && !L.codeComplete('K7QM-2HXP-9RT') && L.codeComplete('k7qm2hxp9rtd'));
  const rust = read('../shared/sync/src/lib.rs') + read('src-tauri/src/lan_sync.rs');
  check('the window and the desktop app agree on the letters, the length and the port', rust.includes('b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"') && /const CODE_LENGTH: usize = 12;/.test(rust) && new RegExp(`const PORT: u16 = ${L.SYNC_PORT};`).test(rust) && L.CODE_LENGTH === 12);
  check('the time a code is still good reads as minutes and seconds', L.countdown(541) === '9:01' && L.countdown(59) === '0:59' && L.countdown(-4) === '0:00');
  check('the port is only named when it is not the usual one', L.shownAddress({ address: '192.168.1.14', port: 47820 }) === '192.168.1.14' && L.shownAddress({ address: '192.168.1.14', port: 50001 }) === '192.168.1.14:50001' && L.shownAddress({ address: '', port: 47820 }) === '');
  const now = Date.UTC(2026, 11, 21, 12);
  check('times are said in words', L.sinceText(0, now) === 'never' && L.sinceText(now - 10_000, now) === 'just now' && L.sinceText(now - 60_000, now) === 'a minute ago' && L.sinceText(now - 190_000, now) === '3 minutes ago' && L.sinceText(now - 3_600_000, now) === 'an hour ago' && L.sinceText(now - 86_400_000, now) === 'yesterday' && L.sinceText(now - 3 * 86_400_000, now) === '3 days ago');
  const status = L.parseSyncStatus({ enabled: true, running: true, discovery: true, id: 'a', name: 'Desk', address: '192.168.1.14', port: 47820, peers: [{ id: 'b', name: 'Laptop', online: true, address: '192.168.1.20:47820', synced: now - 190_000 }, { name: 'no id' }, 7], found: [{ id: 'd', name: '', address: '192.168.1.44:47820' }],
    shares: [{ id: '1', name: 'Notes', path: 'C:\\Users\\me\\Notes', state: 'idle', message: '', notes: ['a.md: later', 5], synced: now - 190_000 }, { id: '2', name: 'Work', path: '/w', state: 'weird', message: 7, notes: 'x', synced: -1 }], pairing: { code: 'K7QM-2HXP-9RTD', seconds: 541 }, replaced: '/kept' });
  check('what the desktop app reports is read without trusting its shape', status.peers.length === 1 && status.found[0].name === 'Another computer' && status.shares[0].notes.length === 1 && status.shares[1].state === 'idle' && status.shares[1].message === '' && status.shares[1].notes.length === 0 && status.shares[1].synced === 0 && status.pairing.code === 'K7QM-2HXP-9RTD' && L.parseSyncStatus(null) === null && L.parseSyncStatus('x') === null && L.parseSyncStatus({}).peers.length === 0 && L.parseSyncStatus({}).pairing === null);
  check('the open workspace is recognised however its folder is written', L.shareAt(status, 'C:/Users/me/Notes/')?.id === '1' && L.shareAt(status, 'C:\\Users\\me\\Notes')?.id === '1' && L.shareAt(status, '/w/')?.id === '2' && !L.shareAt(status, '/w/inner') && !L.shareAt(status, '') && !L.shareAt(null, '/w'));
  const line = (share, extra = {}) => L.shareLine({ ...status.shares[0], ...share }, { ...status, ...extra }, now);
  check('each workspace says in one line how it is doing', line({}) === 'Up to date. Synced 3 minutes ago.' && line({ state: 'syncing' }) === 'Syncing…' && line({ state: 'error', message: 'The folder is empty.' }) === 'The folder is empty.' && line({}, { enabled: false }) === 'Sync is turned off.' && line({}, { peers: [] }).startsWith('Pair another computer') && line({ synced: 0 }) === 'Waiting for its first sync.' && line({ synced: 0 }, { peers: [{ ...status.peers[0], online: false }] }).includes('come online') && line({ message: 'Waiting for Laptop.' }) === 'Waiting for Laptop.');
  check('a file a sync changed is matched to the open file on Windows too', L.touchedBy(['C:\\Users\\me\\Notes\\sub/Plan.md'], 'C:\\Users\\me\\Notes\\sub\\Plan.md') && L.touchedBy(['/w/a.md', '/w/b.md'], '/w/b.md') && !L.touchedBy(['/w/a.md'], '/w/a.md.bak') && !L.touchedBy(['/w/a.md'], ''));
  const when = new Date(2026, 11, 21, 14, 3, 5);
  check('the version from another computer is kept under a name that says so', L.conflictCopyPath('/w/notes/Plan.md', when) === '/w/notes/Plan (conflict from another computer, 2026-12-21 14.03.05).md' && L.conflictCopyPath('C:\\w\\Plan.md', when) === 'C:\\w\\Plan (conflict from another computer, 2026-12-21 14.03.05).md' && L.conflictCopyPath('/w/README', when) === '/w/README (conflict from another computer, 2026-12-21 14.03.05)' && L.conflictCopyPath('/w/.hidden', when) === '/w/.hidden (conflict from another computer, 2026-12-21 14.03.05)');
  check('the time zone is given as minutes ahead of UTC', L.timeZoneMinutes({ getTimezoneOffset: () => -60 }) === 60 && L.timeZoneMinutes({ getTimezoneOffset: () => 300 }) === -300);
  check('remote workspaces are read with the place they already have here', same(L.parseRemoteWorkspaces([{ id: '1', name: 'Notes', here: '/n' }, { id: '2', name: '', here: null }, { name: 'no id' }, 3]), [{ id: '1', name: 'Notes', here: '/n' }, { id: '2', name: 'Workspace', here: null }]) && same(L.parseRemoteWorkspaces('x'), []));

  const { SaveQueue } = await import('../src/utils/saveQueue.ts');
  const written = []; const queue = new SaveQueue(async (path, content) => { written.push([path, content]); }, () => {}, () => {}, 5);
  queue.queue('/w/a.md', 'typed');
  const before = queue.unsaved; await queue.flushAll();
  check('Comet knows which file still has something typed that is not saved', before === '/w/a.md' && queue.unsaved === null && same(written, [['/w/a.md', 'typed']]));

  const app = read('src/App.tsx'), lib = read('src-tauri/src/lib.rs');
  const commands = ['lan_sync_status', 'lan_sync_set_enabled', 'lan_sync_set_name', 'lan_sync_pair_start', 'lan_sync_pair_stop', 'lan_sync_pair', 'lan_sync_forget', 'lan_sync_share', 'lan_sync_remote', 'lan_sync_join', 'lan_sync_now', 'lan_sync_poke', 'lan_sync_flushed', 'lan_sync_open_replaced', 'lan_sync_replaced', 'lan_sync_set_replaced', 'lan_sync_clear_replaced'];
  const page = read('src/SyncSettings.tsx');
  check('every command the window calls exists in the desktop app', commands.every((command) => lib.includes(`lan_sync::${command}`) && rust.includes(`fn ${command}(`)) && [...new Set([...(page + app).matchAll(/"(lan_sync_[a-z_]+)"/g)].map((match) => match[1]))].every((command) => commands.includes(command)));
  check('what is being typed is saved before a sync reads the folder, and the sync is told', /listen<[^>]*>\("lan-sync-flush"/.test(app) && app.includes('invoke("lan_sync_flushed"') && rust.includes('"lan-sync-flush"'));
  check('files a sync changed are shown again, and text typed meanwhile is never thrown away', /listen<[^>]*>\("lan-sync-changed"/.test(app) && app.includes('saveQueue.current!.unsaved === open') && app.includes('await keepBoth(open') && app.includes('await keepBoth(beside') && app.includes('conflictCopyPath(file') && rust.includes('"lan-sync-changed"'));
  check('a save asks for a sync soon', app.includes('invoke("lan_sync_poke"') && /writeNote\(vault, path, value\); pokeSync\(vault\)/.test(app));
}

// ---------------------------------------------------------------------------
console.log('\nsync between computers: the settings page');
{
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { SyncSettings } = await import('../src/SyncSettings.tsx');
  const state = { enabled: false, running: false, discovery: false, id: 'a'.repeat(32), name: 'Desk', address: '192.168.1.14', port: 47820, peers: [], found: [], shares: [], pairing: null, replaced: '/kept' };
  const calls = []; let tell = () => {}; let folder = '/home/me/Documents'; const opened = [];
  const bridge = {
    async call(command, args = {}) {
      calls.push([command, args]);
      if (command === 'lan_sync_set_enabled') { state.enabled = args.on; state.running = args.on; state.discovery = args.on; }
      if (command === 'lan_sync_set_name') state.name = args.name;
      if (command === 'lan_sync_pair_start') state.pairing = { code: 'K7QM-2HXP-9RTD', seconds: 600 };
      if (command === 'lan_sync_pair_stop') state.pairing = null;
      if (command === 'lan_sync_pair') { if (args.code !== 'K7QM-2HXP-9RTD') throw "That code didn't match the one on the other computer."; state.peers = [{ id: 'b'.repeat(32), name: 'Laptop', online: true, address: args.address, synced: 0 }]; state.found = []; return 'Laptop'; }
      if (command === 'lan_sync_forget') state.peers = state.peers.filter((peer) => peer.id !== args.peer);
      if (command === 'lan_sync_share') state.shares = args.on ? [{ id: '1'.repeat(32), name: 'Notes', path: args.path, state: 'idle', message: '', notes: [], synced: 0 }] : state.shares.filter((share) => share.path !== args.path);
      if (command === 'lan_sync_remote') return [{ id: '9'.repeat(32), name: 'Recipes', here: null }];
      if (command === 'lan_sync_join') return `${args.folder}/Recipes`;
      if (command === 'lan_sync_now') return 1;
      return JSON.parse(JSON.stringify(state));
    },
    watch(onStatus) { tell = onStatus; return () => { tell = () => {}; }; },
    async chooseFolder() { return folder; },
  };
  const root = createRoot(document.getElementById('root'));
  const settle = async () => { for (let n = 0; n < 6; n++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
  const render = async (props = {}) => { await act(async () => root.render(React.createElement(SyncSettings, { desktop: true, workspace: '/home/me/Notes', workspaceName: 'Notes', onOpenWorkspace: (path) => opened.push(path), bridge, ...props }))); await settle(); };
  const button = (text) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === text);
  const click = async (element) => { if (!element) throw new Error('missing element'); await act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }))); await settle(); };
  const type = async (element, value) => { await act(async () => { element.focus(); Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(element, value); const property = new dom.window.Event('propertychange', { bubbles: true }); Object.defineProperty(property, 'propertyName', { value: 'value' }); element.dispatchEvent(property); element.dispatchEvent(new dom.window.Event('input', { bubbles: true })); element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); }); await settle(); };
  const said = (text) => document.body.textContent.includes(text);
  const called = (command) => calls.filter((call) => call[0] === command);

  await render({ desktop: false });
  check('in the browser sample the page says sync belongs to the desktop app, and asks it nothing', said('desktop app') && calls.length === 0);
  await render();
  check('the page tells the desktop app this computer\'s time zone', called('lan_sync_status').length > 0 && typeof called('lan_sync_status')[0][1].zone === 'number');
  check('sync is off until it is turned on, and nothing else is offered meanwhile', document.querySelector('[role="switch"]').checked === false && !button('Show a code') && !said('Workspaces') && said('nothing is sent over the internet'));
  await click(document.querySelector('[role="switch"]'));
  check('turning it on brings the computers and the workspaces', same(called('lan_sync_set_enabled').at(-1)[1], { on: true }) && !!button('Show a code') && !!button('Type a code') && said('Sync this workspace'));
  await click(button('Show a code'));
  check('a code is shown with the address to type on the other computer', document.querySelector('.sync-code').textContent === 'K7QM-2HXP-9RTD' && said('10:00') && said('192.168.1.14') && !button('Type a code'));
  await click(button('Hide the code'));
  check('the code can be withdrawn', called('lan_sync_pair_stop').length === 1 && !document.querySelector('.sync-code') && !!button('Show a code'));

  state.found = [{ id: 'b'.repeat(32), name: 'Laptop', address: '192.168.1.20:47820' }];
  await act(async () => tell(JSON.parse(JSON.stringify(state)))); await settle();
  await click(button('Type a code'));
  const address = () => document.querySelector('form .sync-input:not(.sync-code-input)'), code = () => document.querySelector('.sync-code-input');
  check('the only computer found on the network is already chosen', address().value === '192.168.1.20:47820' && document.querySelector('.sync-found-item').getAttribute('aria-pressed') === 'true');
  check('pairing waits for a whole code', button('Pair').disabled === true);
  await type(code(), 'aaaa-bbbb-cccc');
  check('the code is tidied while it is typed', code().value === 'AAAA-BBBB-CCCC' && button('Pair').disabled === false);
  await click(button('Pair'));
  check('a wrong code is said where the code was typed, and nothing is paired', document.querySelector('form [role="alert"]')?.textContent.includes("didn't match") && state.peers.length === 0 && !!code());
  await type(code(), 'k7qm2hxp9rtd');
  await click(button('Pair'));
  check('the right code pairs the computer', same(called('lan_sync_pair').at(-1)[1], { address: '192.168.1.20:47820', code: 'K7QM-2HXP-9RTD' }) && said('Paired with Laptop') && document.querySelector('[aria-label="Paired computers"]').textContent.includes('Laptop') && !code());

  const share = document.querySelector('[aria-labelledby="sync-this-label"]');
  await click(share);
  check('the open workspace is offered to the paired computers', same(called('lan_sync_share').at(-1)[1], { path: '/home/me/Notes', on: true }) && document.querySelector('[aria-label="Synced workspaces"]').textContent.includes('open now') && said('Waiting for its first sync.'));
  await click(button('Sync now'));
  check('a sync can be asked for at once', called('lan_sync_now').length === 1);

  await click(button('Get a workspace'));
  check('the workspaces of the other computer are listed', same(called('lan_sync_remote').at(-1)[1], { peer: 'b'.repeat(32) }) && said('Workspaces on Laptop') && said('Recipes') && said('Not on this computer yet.'));
  check('joining it with the open workspace is not offered when that one already syncs', ![...document.querySelectorAll('button')].some((item) => item.textContent.includes('Join it with')));
  folder = null;
  await click([...document.querySelectorAll('button')].find((item) => item.textContent.includes('Put it in a folder')));
  check('choosing no folder changes nothing', called('lan_sync_join').length === 0);
  folder = '/home/me/Documents';
  await click([...document.querySelectorAll('button')].find((item) => item.textContent.includes('Put it in a folder')));
  check('it is put in a new folder inside the chosen one', same(called('lan_sync_join').at(-1)[1], { share: '9'.repeat(32), name: 'Recipes', folder: '/home/me/Documents', merge: false }) && said('is now kept in /home/me/Documents/Recipes'));
  await click(button('Open it'));
  check('and can be opened from there', same(opened, ['/home/me/Documents/Recipes']));
  await click(button('Close'));

  await click(button('Forget'));
  check('forgetting a computer asks first and says what happens to the files', called('lan_sync_forget').length === 0 && said('Files stay where they are on both') && !!button('Forget it') && !!button('Keep'));
  await click(button('Keep'));
  check('keeping it changes nothing', called('lan_sync_forget').length === 0 && !button('Forget it'));
  await click(button('Forget'));
  await click(button('Forget it'));
  check('forgetting it stops the sync with that computer', same(called('lan_sync_forget').at(-1)[1], { peer: 'b'.repeat(32) }) && !document.querySelector('[aria-label="Paired computers"]'));
  await click(button('Stop syncing'));
  check('a workspace can stop syncing; the switch to sync it comes back', same(called('lan_sync_share').at(-1)[1], { path: '/home/me/Notes', on: false }) && !!document.querySelector('[aria-labelledby="sync-this-label"]'));
  await click(button('Open the folder'));
  check('the files a sync replaced can be looked at', called('lan_sync_open_replaced').length === 1 && said('30 days'));

  state.shares = [{ id: '2'.repeat(32), name: 'Work', path: '/home/me/Work', state: 'error', message: 'The folder for this workspace is empty here. Nothing was removed.', notes: ['a.md: it changed during the sync'], synced: 0 }];
  state.peers = [{ id: 'b'.repeat(32), name: 'Laptop', online: false, address: '192.168.1.20:47820', synced: 0 }];
  await act(async () => tell(JSON.parse(JSON.stringify(state)))); await settle();
  check('a sync that did not finish says why, as an alert', document.querySelector('.sync-share.is-error [role="alert"]')?.textContent.includes('Nothing was removed') && said('1 file was left for the next sync'));
  check('another synced workspace on this computer can be opened from the list', !!button('Open') && said('Not on the network right now'));
  await render({ workspace: '' });
  check('the sample workspace is not offered for syncing', said("can't be synced") && !document.querySelector('[aria-labelledby="sync-this-label"]'));
  state.running = false;
  await act(async () => tell(JSON.parse(JSON.stringify(state)))); await settle();
  check('when Comet cannot listen on the network it says so', document.querySelector('.sync-problem[role="alert"]')?.textContent.includes("couldn't start listening"));
  await act(async () => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
}

dom.window.close();
console.log(`  ${checks - failures}/${checks} round five checks passed`);
globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
