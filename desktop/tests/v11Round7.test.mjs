/**
 * Comet 1.1, seventh round: tags, pins, favorites, the order of files, calendar
 * events, RSS feeds, brain view positions and keyboard shortcuts travel with a
 * synced workspace; and the strip on top of a file on the whiteboard is the
 * same strip as on every other box.
 *
 * Two devices are played here: each has its own storage, its own folder for
 * the workspace (at a different path) and its own clock reading. "Sync" does
 * what the sync between computers does to a file: a file changed on one side
 * is copied to the other; one changed on both is replaced by the later one.
 */
import { readFileSync } from 'node:fs';

let failures = 0, checks = 0;
const check = (name, ok) => { checks++; if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (path) => readFileSync(path, 'utf8');

const portable = await import('../../shared/ts/portable.ts');
const { canon, sum, noteLocal, mergeRemote, fileRecords, serializeDoc, parseDoc, prune, settle, REMOVAL_MEMORY_MS } = portable;
const { readCurrencies, saveCurrencies } = await import('../../shared/ts/currency.ts');
const { createWorkspaceData, DATA_FILES, DATA_KINDS, kindsOfPaths } = await import('../src/utils/workspaceData.ts');
const { readWorkspaceMeta, saveWorkspaceMeta } = await import('../src/utils/workspaceMeta.ts');
const { readCalendar, saveCalendar } = await import('../src/utils/calendar.ts');
const { readRssState, saveRssState } = await import('../src/utils/rss.ts');
const { readGraphLayout, saveGraphLayout } = await import('../src/utils/graphLayout.ts');
const { readSettings, saveSettings } = await import('../src/utils/settings.ts');
const { DEFAULT_SHORTCUTS } = await import('../src/utils/shortcuts.ts');

// ---------------------------------------------------------------------------
console.log('\nputting two versions of a file together');
{
  check('equal values give equal text and an equal fingerprint, whatever the order of their keys', canon({ b: 1, a: [2, { d: 3, c: 4 }] }) === canon({ a: [2, { c: 4, d: 3 }], b: 1 }) && sum({ b: 1, a: 2 }) === sum({ a: 2, b: 1 }) && sum({ a: 1 }) !== sum({ a: 2 }) && sum(null).length === 16);

  let known = noteLocal({}, { a: 1, b: 2 }, 100);
  check('what is new on this device is marked with the time', known.changed && known.known.a.at === 100 && known.known.b.at === 100);
  check('nothing changed means nothing to do', !noteLocal(known.known, { a: 1, b: 2 }, 200).changed);
  const edited = noteLocal(known.known, { a: 5 }, 300);
  check('a change and a removal are both noticed', edited.changed && edited.known.a.at === 300 && edited.known.b.gone === true && edited.known.b.at === 300);
  check('a clock that went backwards still gives a later time than before', noteLocal(edited.known, { a: 6 }, 10).known.a.at === 301);
  check('the file says what is there and what was removed', same(fileRecords(edited.known, { a: 5 }, 300), { a: { at: 300, value: 5 }, b: { at: 300, gone: true } }));

  // one device has a and b, the other removed b later and added c
  const mine = noteLocal({}, { a: 1, b: 2 }, 100).known;
  const merged = mergeRemote(mine, { a: 1, b: 2 }, { a: { at: 100, value: 1 }, b: { at: 150, gone: true }, c: { at: 120, value: 3 } }, 200);
  check('a later removal removes, a record only the other has is added', merged.arrived && same(merged.records, { a: 1, c: 3 }) && merged.known.b.gone === true);
  const older = mergeRemote(noteLocal({}, { a: 9 }, 500).known, { a: 9 }, { a: { at: 400, value: 1 } }, 600);
  check('an older version of a record changes nothing', !older.arrived && same(older.records, { a: 9 }));
  const back = mergeRemote(noteLocal(noteLocal({}, { a: 1 }, 100).known, {}, 200).known, {}, { a: { at: 300, value: 7 } }, 400);
  check('a record changed after it was removed here comes back', back.arrived && same(back.records, { a: 7 }));
  const stays = mergeRemote(noteLocal(noteLocal({}, { a: 1 }, 100).known, {}, 300).known, {}, { a: { at: 200, value: 7 } }, 400);
  check('a record removed here after the other device last changed it stays removed', !stays.arrived && same(stays.records, {}));

  // Two devices change one record in the very same millisecond: both must still settle on one of the two.
  const left = noteLocal({}, { a: 'left' }, 700).known, right = noteLocal({}, { a: 'right' }, 700).known;
  const atLeft = mergeRemote(left, { a: 'left' }, fileRecords(right, { a: 'right' }, 700), 800), atRight = mergeRemote(right, { a: 'right' }, fileRecords(left, { a: 'left' }, 700), 800);
  check('the same record changed at the same moment on two devices ends up the same on both', same(atLeft.records, atRight.records) && atLeft.arrived !== atRight.arrived);
  const removedHere = noteLocal(noteLocal({}, { a: 1 }, 100).known, {}, 700).known;
  check('removed and changed at the same moment: removed, on both', same(mergeRemote(removedHere, {}, { a: { at: 700, value: 2 } }, 800).records, {}) && same(mergeRemote({ a: { at: 700, sum: sum(2) } }, { a: 2 }, { a: { at: 700, gone: true } }, 800).records, {}));
  check('a removal is remembered for over a year and then forgotten', REMOVAL_MEMORY_MS > 365 * 86_400_000 && !('a' in prune({ a: { at: 1, sum: '', gone: true } }, REMOVAL_MEMORY_MS + 2)) && 'a' in prune({ a: { at: 1, sum: '', gone: true } }, REMOVAL_MEMORY_MS));
  const kept = settle({ a: { at: 5, sum: sum('x') }, b: { at: 5, sum: sum('y') } }, { a: 'x', b: 'y' }, { a: 'x' });
  check('a record the store did not take keeps travelling as it arrived, and is not taken for a removal', same(kept.b, { at: 5, sum: '', value: 'y' }) && !noteLocal(kept, { a: 'x' }, 9).changed && same(fileRecords(kept, { a: 'x' }, 9).b, { at: 5, value: 'y' }));

  const text = serializeDoc('calendar', { z: { at: 2, value: { b: 1, a: 2 } }, a: { at: 1, gone: true } });
  check('a file is written the same way each time and read back as written', text === serializeDoc('calendar', { a: { at: 1, gone: true }, z: { at: 2, value: { a: 2, b: 1 } } }) && same(parseDoc('calendar', text), { status: 'ready', records: { a: { at: 1, gone: true }, z: { at: 2, value: { a: 2, b: 1 } } } }));
  check('a file of another kind, a newer version or a damaged one is not used', [serializeDoc('feeds', {}), text.replace('"version": 1', '"version": 2'), '{', '[]', ''].every((raw) => parseDoc('calendar', raw).status === 'invalid'));
  check('a record that makes no sense is skipped and the rest is used', same(parseDoc('calendar', JSON.stringify({ format: 'comet-workspace-data', kind: 'calendar', version: 1, records: { ok: { at: 3, value: 1 }, bad: { at: 'x', value: 1 }, worse: 5, none: { at: 4 } } })).records, { ok: { at: 3, value: 1 } }));

  // Three devices change, remove and sync at random; in the end they all hold the same.
  let seed = 12345;
  const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let agreed = 0, runs = 0;
  for (let run = 0; run < 60; run += 1) {
    const devices = [0, 1, 2].map(() => ({ known: {}, current: {}, file: {} }));
    let clock = 1000;
    const save = (device) => { clock += 1 + random(3); device.known = noteLocal(device.known, device.current, clock).known; device.file = fileRecords(device.known, device.current, clock); };
    const receive = (device, file) => { save(device); const result = mergeRemote(device.known, device.current, file, clock); device.known = result.known; device.current = result.records; device.file = fileRecords(device.known, device.current, clock); };
    for (let step = 0; step < 40; step += 1) {
      const device = devices[random(3)], key = `k${random(5)}`, what = random(4);
      if (what === 0) { delete device.current[key]; save(device); }
      else if (what === 3) receive(device, devices[random(3)].file);
      else { device.current[key] = random(1000); save(device); }
    }
    for (let round = 0; round < 2; round += 1) for (const to of devices) for (const from of devices) if (to !== from) receive(to, from.file);
    runs += 1;
    if (devices.every((device) => canon(device.current) === canon(devices[0].current) && canon(device.file) === canon(devices[0].file))) agreed += 1;
  }
  check('three devices that change, remove and sync in any order end up holding the same', agreed === runs && runs === 60);
}

// ---------------------------------------------------------------------------
// Two devices.
let clock = 1_800_000_000_000;
const tick = (ms = 1000) => { clock += ms; };
function device(name, vault) {
  const memory = new Map();
  const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => { memory.set(key, String(value)); }, removeItem: (key) => { memory.delete(key); } };
  const self = { name, vault, memory, storage, files: new Map(), stamps: new Map(), writes: 0, arrived: [], poked: 0 };
  self.use = () => { globalThis.window = { localStorage: storage }; globalThis.localStorage = storage; };
  self.data = createWorkspaceData({
    read: async (_vault, names) => Object.fromEntries(names.map((file) => [file, self.files.get(file) ?? null])),
    write: async (_vault, file, text) => { self.files.set(file, text); self.stamps.set(file, clock); self.writes += 1; },
    now: () => clock,
    store: () => storage,
  }, { delay: 0, wrote: () => { self.poked += 1; }, arrived: (kind) => { self.arrived.push(kind); } });
  /** Do something on this device, as the app would: change a store, say so, and let the file be written. */
  self.does = async (kind, change) => { tick(); self.use(); change(self.vault); self.data.touched(kind, self.vault); await self.data.flush(); };
  self.opens = async () => { tick(); self.use(); await self.data.open(self.vault); await self.data.flush(); };
  return self;
}
/** What the sync between two computers does to the files of `.comet`. */
const agreedOn = new Map();
async function sync(a, b) {
  tick();
  for (const file of new Set([...a.files.keys(), ...b.files.keys()])) {
    const mine = a.files.get(file), theirs = b.files.get(file), base = agreedOn.get(file);
    if (mine === theirs) { agreedOn.set(file, mine); continue; }
    const take = (to, from) => { to.files.set(file, from.files.get(file)); to.stamps.set(file, from.stamps.get(file)); };
    const changed = [];
    if (theirs === undefined || theirs === base) { take(b, a); changed.push(b); }
    else if (mine === undefined || mine === base) { take(a, b); changed.push(a); }
    else if ((a.stamps.get(file) ?? 0) >= (b.stamps.get(file) ?? 0)) { take(b, a); changed.push(b); }
    else { take(a, b); changed.push(a); }
    agreedOn.set(file, a.files.get(file));
    // each computer tells its window which files changed
    for (const target of changed) { target.use(); await target.data.filesChanged(target.vault, kindsOfPaths([`${target.vault}/.comet/${file}`])); await target.data.flush(); }
  }
}
/** Sync until nothing moves any more. */
async function settleBoth(a, b) {
  for (let round = 0; round < 6; round += 1) {
    await sync(a, b);
    if ([...new Set([...a.files.keys(), ...b.files.keys()])].every((file) => a.files.get(file) === b.files.get(file))) return round + 1;
  }
  return 99;
}
const on = (target, work) => { target.use(); return work(target.vault); };

const desk = device('Desk', '/home/ann/Notes'), laptop = device('Laptop', 'C:/Users/Ann/Documents/Notes');
const tag = (id, name, color = '#aa3355') => ({ id, name, color });

console.log('\ntags, pins, favorites and the order of files');
{
  await desk.opens(); await laptop.opens();
  check('a workspace with nothing to carry gets no files', desk.files.size === 0 && laptop.files.size === 0 && desk.writes === 0);

  await desk.does('organization', (vault) => saveWorkspaceMeta(vault, {
    tags: [tag('t-work', 'Work'), tag('t-home', 'Home', '#225588')],
    items: { [`${vault}/plan.md`]: { tags: ['t-work'], pinned: true, favorite: false }, [`${vault}/trips/rome.md`]: { tags: ['t-home', 't-work'], pinned: false, favorite: true } },
    order: { [vault]: [`${vault}/trips`, `${vault}/plan.md`], [`${vault}/trips`]: [`${vault}/trips/rome.md`] },
  }));
  const file = desk.files.get('organization.json') ?? '';
  check('they are written to a file in the workspace, and the sync is asked to send it', file.includes('"comet-workspace-data"') && file.includes('"kind": "organization"') && desk.poked === 1);
  check('files are named by their place in the workspace, never by where the workspace is on this device', file.includes('"item:trips/rome.md"') && file.includes('"order:"') && !file.includes('/home/ann'));
  check('a file is tagged by the name of the tag, so two devices need not agree on anything else', file.includes('"tag:work"') && !file.includes('"t-work"') && !file.includes('t-home'));

  await sync(desk, laptop);
  const there = on(laptop, readWorkspaceMeta), root = laptop.vault;
  check('the other device gets the tags', same(there.tags.map((item) => [item.name, item.color]), [['Home', '#225588'], ['Work', '#aa3355']]));
  const idOf = (meta, name) => meta.tags.find((item) => item.name === name)?.id;
  check('and the pins, favorites and tags of each file, at its own paths', same(there.items[`${root}/plan.md`], { tags: [idOf(there, 'Work')], pinned: true, favorite: false }) && there.items[`${root}/trips/rome.md`].favorite && there.items[`${root}/trips/rome.md`].tags.length === 2);
  check('and the order the files were put in', same(there.order[root], [`${root}/trips`, `${root}/plan.md`]) && same(there.order[`${root}/trips`], [`${root}/trips/rome.md`]));
  check('the window is told, so it shows them at once', same(laptop.arrived, ['organization']));
  check('what arrived is not sent back as if it were a change', laptop.files.get('organization.json') === desk.files.get('organization.json') && laptop.writes === 0);

  // Both change something different before the next sync.
  await desk.does('organization', (vault) => { const meta = readWorkspaceMeta(vault); saveWorkspaceMeta(vault, { ...meta, items: { ...meta.items, [`${vault}/ideas.md`]: { tags: [], pinned: true, favorite: false } } }); });
  await laptop.does('organization', (vault) => { const meta = readWorkspaceMeta(vault); saveWorkspaceMeta(vault, { ...meta, tags: [...meta.tags, tag('t-urgent', 'Urgent', '#cc0000')], items: { ...meta.items, [`${vault}/plan.md`]: { ...meta.items[`${vault}/plan.md`], favorite: true } } }); });
  const rounds = await settleBoth(desk, laptop);
  const a = on(desk, readWorkspaceMeta), b = on(laptop, readWorkspaceMeta);
  check('changes made on both devices between two syncs are all kept', a.items['/home/ann/Notes/ideas.md']?.pinned && b.items[`${root}/ideas.md`]?.pinned && a.items['/home/ann/Notes/plan.md'].favorite && a.items['/home/ann/Notes/plan.md'].pinned && a.tags.some((item) => item.name === 'Urgent') && b.tags.length === 3);
  check('and the two devices settle on the same file within two syncs', rounds <= 2 && desk.files.get('organization.json') === laptop.files.get('organization.json'));
  check('this device keeps its own ids for its tags', idOf(a, 'Work') === 't-work' && idOf(b, 'Urgent') === 't-urgent');

  // Removals travel and do not come back.
  await desk.does('organization', (vault) => { const meta = readWorkspaceMeta(vault); const items = { ...meta.items }; delete items[`${vault}/ideas.md`]; saveWorkspaceMeta(vault, { ...meta, tags: meta.tags.filter((item) => item.name !== 'Home'), items: Object.fromEntries(Object.entries(items).map(([path, item]) => [path, { ...item, tags: item.tags.filter((id) => id !== 't-home') }])) }); });
  await settleBoth(desk, laptop);
  const after = on(laptop, readWorkspaceMeta);
  check('an unpinned file and a deleted tag are gone on the other device too', !after.items[`${root}/ideas.md`] && !after.tags.some((item) => item.name === 'Home') && after.items[`${root}/trips/rome.md`].tags.length === 1);
  await laptop.does('organization', (vault) => { const meta = readWorkspaceMeta(vault); saveWorkspaceMeta(vault, { ...meta, items: { ...meta.items, [`${vault}/later.md`]: { tags: [], pinned: false, favorite: true } } }); });
  await settleBoth(desk, laptop);
  check('and they stay gone when the other device changes something else afterwards', !on(desk, readWorkspaceMeta).tags.some((item) => item.name === 'Home') && !on(desk, readWorkspaceMeta).items['/home/ann/Notes/ideas.md'] && on(desk, readWorkspaceMeta).items['/home/ann/Notes/later.md'].favorite);

  // The same tag made on both devices is one tag.
  await desk.does('organization', (vault) => { const meta = readWorkspaceMeta(vault); saveWorkspaceMeta(vault, { ...meta, tags: [...meta.tags, tag('d-read', 'Reading', '#111111')], items: { ...meta.items, [`${vault}/a.md`]: { tags: ['d-read'], pinned: false, favorite: false } } }); });
  await laptop.does('organization', (vault) => { const meta = readWorkspaceMeta(vault); saveWorkspaceMeta(vault, { ...meta, tags: [...meta.tags, tag('l-read', 'reading', '#222222')], items: { ...meta.items, [`${vault}/b.md`]: { tags: ['l-read'], pinned: false, favorite: false } } }); });
  await settleBoth(desk, laptop);
  const one = on(desk, readWorkspaceMeta), two = on(laptop, readWorkspaceMeta);
  const reading = (meta) => meta.tags.filter((item) => item.name.toLowerCase() === 'reading');
  check('a tag with the same name made on both devices becomes one tag, with the files of both', reading(one).length === 1 && reading(two).length === 1 && reading(one)[0].color === reading(two)[0].color && same(one.items['/home/ann/Notes/b.md'].tags, [reading(one)[0].id]) && same(two.items[`${root}/a.md`].tags, [reading(two)[0].id]));

  const writes = [desk.writes, laptop.writes];
  await desk.opens(); await laptop.opens(); await sync(desk, laptop);
  check('opening the workspace again, with nothing changed, writes nothing', same([desk.writes, laptop.writes], writes));
}

console.log('\ncalendar events');
{
  const event = (id, title, date = '2027-03-01') => ({ id, title, date, time: '', notes: '' });
  await desk.does('calendar', (vault) => saveCalendar(vault, [event('e1', 'Dentist'), event('e2', 'Rent')]));
  await sync(desk, laptop);
  check('events appear on the other device', same(on(laptop, readCalendar).events.map((item) => item.title), ['Dentist', 'Rent']) && laptop.arrived.includes('calendar'));
  await desk.does('calendar', (vault) => saveCalendar(vault, [...readCalendar(vault).events, event('e3', 'Flight')]));
  await laptop.does('calendar', (vault) => saveCalendar(vault, [...readCalendar(vault).events.filter((item) => item.id !== 'e2'), event('e4', 'Birthday')]));
  await settleBoth(desk, laptop);
  const titles = (target) => on(target, readCalendar).events.map((item) => item.title).sort();
  check('an event added on each device, and one removed, between two syncs: both get all of it', same(titles(desk), ['Birthday', 'Dentist', 'Flight']) && same(titles(laptop), ['Birthday', 'Dentist', 'Flight']));
  await desk.does('calendar', (vault) => saveCalendar(vault, readCalendar(vault).events.map((item) => (item.id === 'e1' ? { ...item, title: 'Dentist, 9:00' } : item))));
  await laptop.does('calendar', (vault) => saveCalendar(vault, readCalendar(vault).events.map((item) => (item.id === 'e1' ? { ...item, title: 'Dentist, moved' } : item))));
  await settleBoth(desk, laptop);
  check('the same event changed on both: the later change stands on both', titles(desk).includes('Dentist, moved') && same(titles(desk), titles(laptop)) && titles(desk).length === 3);
  await desk.does('calendar', (vault) => saveCalendar(vault, readCalendar(vault).events.filter((item) => item.id !== 'e3')));
  await laptop.does('calendar', (vault) => saveCalendar(vault, readCalendar(vault).events.map((item) => (item.id === 'e3' ? { ...item, notes: 'gate 12' } : item))));
  await settleBoth(desk, laptop);
  check('removed on one and changed later on the other: the later change stands, the event is kept', on(desk, readCalendar).events.find((item) => item.id === 'e3')?.notes === 'gate 12' && same(titles(desk), titles(laptop)));

  // A file that can't be understood is left alone, and so is this device's calendar.
  const good = desk.files.get('calendar.json');
  for (const [label, damaged] of [['written by a newer Comet', good.replace('"version": 1', '"version": 9')], ['damaged', good.slice(0, 40)]]) {
    desk.files.set('calendar.json', damaged);
    const before = titles(desk), writes = desk.writes;
    desk.use(); await desk.data.filesChanged(desk.vault, ['calendar']);
    await desk.does('calendar', (vault) => saveCalendar(vault, [...readCalendar(vault).events, event(`x-${label}`, `Kept (${label})`)]));
    check(`a calendar file ${label} is left exactly as it is, and the events here stay`, desk.files.get('calendar.json') === damaged && desk.writes === writes && titles(desk).length === before.length + 1);
  }
  desk.files.set('calendar.json', good);
  await desk.opens();
  check('once the file is readable again, what was added meanwhile is written to it', desk.files.get('calendar.json').includes('Kept (damaged)') && desk.files.get('calendar.json').includes('Kept (written by a newer Comet)'));
  await settleBoth(desk, laptop);

  // Storage on one device that can't be read must never empty the other device.
  const key = [...laptop.memory.keys()].find((name) => name.startsWith('comet:calendar:'));
  const saved = laptop.memory.get(key), fileBefore = laptop.files.get('calendar.json');
  laptop.memory.set(key, '{broken');
  await laptop.opens();
  check('a calendar that can\'t be read on this device removes nothing anywhere', laptop.files.get('calendar.json') === fileBefore && laptop.memory.get(key) === '{broken');
  laptop.memory.set(key, saved);
  const metaKey = [...laptop.memory.keys()].find((name) => name.startsWith('comet:workspace-meta:'));
  const metaSaved = laptop.memory.get(metaKey), orgBefore = laptop.files.get('organization.json');
  laptop.memory.set(metaKey, 'not json');
  await laptop.opens();
  check('tags and pins that can\'t be read on this device remove nothing anywhere', laptop.files.get('organization.json') === orgBefore && laptop.memory.get(metaKey) === 'not json');
  laptop.memory.set(metaKey, metaSaved);
}

console.log('\nRSS feeds');
{
  const feed = (id, name, url) => ({ id, name, url, siteUrl: '', feedIconUrl: '', icon: { kind: 'auto' }, color: '', lastFetchedAt: '2027-01-01T00:00:00.000Z', lastError: '' });
  const article = (feedId, n) => ({ id: `${feedId}::${n}`, feedId, title: `Story ${n}`, url: `https://example.com/${feedId}/${n}`, author: '', publishedAt: '2027-01-01T00:00:00.000Z', summary: '', blocks: [], imageUrl: '' });
  await desk.does('feeds', (vault) => saveRssState(vault, { feeds: [feed('d1', 'Example', 'https://example.com/feed.xml'), feed('d2', 'News', 'https://news.example.org/rss')], articles: [article('d1', 1), article('d2', 1)], readIds: ['d1::1'], savedIds: [] }));
  const stored = on(desk, readRssState);
  check('(the feeds were stored as the test expects)', stored.status === 'ready' && stored.state.feeds.length === 2 && stored.state.articles.length === 2);
  const file = desk.files.get('feeds.json') ?? '';
  check('the file lists the feeds, by address, and their order', file.includes('"feed:https://example.com/feed.xml"') && file.includes('"feed-order"'));
  check('what was fetched and what was read stays on the device', !file.includes('Story 1') && !file.includes('lastFetchedAt') && !file.includes('d1::1'));
  await sync(desk, laptop);
  const there = on(laptop, readRssState).state;
  check('the other device gets the feeds, in the same order, ready to be fetched', same(there.feeds.map((item) => [item.name, item.url, item.lastFetchedAt]), [['Example', 'https://example.com/feed.xml', ''], ['News', 'https://news.example.org/rss', '']]) && there.articles.length === 0);

  // The laptop fetches, reads, and adds a feed; the desk adds the same address under another name, and one more.
  await laptop.does('feeds', (vault) => { const state = readRssState(vault).state; const id = state.feeds[0].id; saveRssState(vault, { ...state, feeds: [...state.feeds, feed('l3', 'Blog', 'https://blog.example.net/atom')], articles: [article(id, 7)], readIds: [`${id}::7`], savedIds: [] }); });
  await desk.does('feeds', (vault) => { const state = readRssState(vault).state; saveRssState(vault, { ...state, feeds: [...state.feeds, feed('d3', 'The Blog', 'https://blog.example.net/atom'), feed('d4', 'Comics', 'https://comics.example.com/rss')] }); });
  await settleBoth(desk, laptop);
  const a = on(desk, readRssState).state, b = on(laptop, readRssState).state;
  check('the same address added on both devices is one feed on each', a.feeds.length === 4 && b.feeds.length === 4 && same(a.feeds.map((item) => item.url).sort(), b.feeds.map((item) => item.url).sort()) && a.feeds.filter((item) => item.url.includes('blog')).length === 1);
  check('with one name for it on both', a.feeds.find((item) => item.url.includes('blog')).name === b.feeds.find((item) => item.url.includes('blog')).name);
  check('each device keeps what it fetched and read', a.articles.length === 2 && a.readIds.includes('d1::1') && b.articles.length === 1 && b.readIds.length === 1);

  await desk.does('feeds', (vault) => { const state = readRssState(vault).state; saveRssState(vault, { ...state, feeds: [...state.feeds.filter((item) => item.id !== 'd1')].reverse(), articles: state.articles.filter((item) => item.feedId !== 'd1') }); });
  await settleBoth(desk, laptop);
  const gone = on(laptop, readRssState).state;
  check('a feed removed on one device is removed on the other, with what was fetched from it', gone.feeds.length === 3 && !gone.feeds.some((item) => item.url === 'https://example.com/feed.xml') && gone.articles.length === 0);
  check('and a new order of the feeds is taken over', same(gone.feeds.map((item) => item.url), on(desk, readRssState).state.feeds.map((item) => item.url)));
  await laptop.does('feeds', (vault) => { const state = readRssState(vault).state; saveRssState(vault, { ...state, feeds: state.feeds.map((item) => ({ ...item, lastFetchedAt: '2027-02-02T00:00:00.000Z' })) }); });
  check('fetching the feeds again is not a change to send', laptop.files.get('feeds.json') === desk.files.get('feeds.json'));
}

console.log('\npositions in the brain view');
{
  await desk.does('layout', (vault) => saveGraphLayout(vault, { [`${vault}/plan.md`]: { x: 120, y: -40 }, [`${vault}/trips`]: { x: 300.5, y: 80 } }));
  await sync(desk, laptop);
  const root = laptop.vault;
  check('positions arrive on the other device, at its own paths', same(on(laptop, readGraphLayout), { [`${root}/plan.md`]: { x: 120, y: -40 }, [`${root}/trips`]: { x: 300.5, y: 80 } }) && laptop.arrived.includes('layout'));
  await laptop.does('layout', (vault) => saveGraphLayout(vault, { ...readGraphLayout(vault), [`${vault}/plan.md`]: { x: 5, y: 5 } }));
  await desk.does('layout', (vault) => saveGraphLayout(vault, { ...readGraphLayout(vault), [`${vault}/ideas.md`]: { x: 9, y: 9 } }));
  await settleBoth(desk, laptop);
  check('a node moved on one device and another placed on the other: both are kept', same(on(desk, readGraphLayout)['/home/ann/Notes/plan.md'], { x: 5, y: 5 }) && same(on(laptop, readGraphLayout)[`${root}/ideas.md`], { x: 9, y: 9 }) && Object.keys(on(desk, readGraphLayout)).length === 3);
  await desk.does('layout', (vault) => saveGraphLayout(vault, {}));
  await settleBoth(desk, laptop);
  check('resetting the positions on one device resets them on the other', same(on(laptop, readGraphLayout), {}));
}

console.log('\nkeyboard shortcuts');
{
  await desk.does('shortcuts', () => saveSettings({ ...readSettings(), theme: 'dark', shortcuts: { ...readSettings().shortcuts, search: 'Mod+Shift+K', capture: 'Mod+J' } }));
  const file = desk.files.get('shortcuts.json') ?? '';
  check('only the shortcuts that were changed are written, and no other setting', file.includes('"shortcut:search"') && file.includes('Mod+Shift+K') && !file.includes('shortcut:undo') && !file.includes('dark'));
  on(laptop, () => saveSettings({ ...readSettings(), theme: 'sakura' }));
  await sync(desk, laptop);
  const there = on(laptop, () => readSettings());
  check('they arrive on the other device and leave its other settings alone', there.shortcuts.search === 'Mod+Shift+K' && there.shortcuts.capture === 'Mod+J' && there.shortcuts.undo === DEFAULT_SHORTCUTS.undo && there.theme === 'sakura' && laptop.arrived.includes('shortcuts'));
  await laptop.does('shortcuts', () => saveSettings({ ...readSettings(), shortcuts: { ...readSettings().shortcuts, search: DEFAULT_SHORTCUTS.search, sidebar: 'Mod+Shift+B' } }));
  await settleBoth(desk, laptop);
  const back = on(desk, () => readSettings());
  check('a shortcut put back to what Comet starts with goes back on the other device too', back.shortcuts.search === DEFAULT_SHORTCUTS.search && back.shortcuts.sidebar === 'Mod+Shift+B' && back.shortcuts.capture === 'Mod+J' && back.theme === 'dark');
  // Shortcuts belong to the app: another workspace opened on this device gets them too.
  const second = desk.files; desk.files = new Map(); desk.vault = '/home/ann/Work';
  await desk.opens();
  check('they are written into every workspace that is opened, so each synced workspace carries them', [...desk.files.keys()].join() === 'shortcuts.json' && desk.files.get('shortcuts.json').includes('Mod+Shift+B'));
  desk.files = second; desk.vault = '/home/ann/Notes';
}

console.log('\nkept currencies');
{
  await desk.does('currencies', () => saveCurrencies(['EUR', 'JPY']));
  await settleBoth(desk, laptop);
  check('they arrive on the other device, in their order', same(on(laptop, () => readCurrencies()), ['EUR', 'JPY']) && laptop.arrived.includes('currencies'));
  await laptop.does('currencies', () => saveCurrencies(['JPY', 'CHF']));
  await settleBoth(desk, laptop);
  check('and a later change goes back', same(on(desk, () => readCurrencies()), ['JPY', 'CHF']));
}

console.log('\nhow it is wired');
{
  check('there are seven files, one for each kind of thing', same(DATA_FILES, ['organization.json', 'calendar.json', 'feeds.json', 'layout.json', 'shortcuts.json', 'currencies.json', 'callouts.json']) && DATA_KINDS.length === 7);
  check('a file a sync changed is known by its name, whichever way the path is written', same(kindsOfPaths(['/v/.comet/calendar.json', 'C:\\Notes\\.comet\\feeds.json', '.comet/layout.json']), ['calendar', 'feeds', 'layout']) && same(kindsOfPaths(['/v/calendar.json', '/v/.comet/subscriptions.json', '/v/.comet/calendar (conflict from Desk, 2027-01-01 10.00.00).json']), []));
  const tree = read('../shared/sync/src/tree.rs'), session = read('../shared/sync/src/session.rs');
  const listed = [...tree.slice(tree.indexOf('pub const MERGED_BY_APP')).split('\n')[0].matchAll(/"\.comet\/([^"]+)"/g)].map((match) => match[1]);
  check('the sync knows the same seven files as the ones Comet merges itself', same(listed, DATA_FILES));
  check('and makes no conflict copy of them: the later file takes the place and the other computer adds what it knows', /Step::Clash \{ keep_local \}, Some\(mine\), Some\(theirs\)\) if tree::merged_by_app\(path\) =>/.test(session) && session.indexOf('if tree::merged_by_app(path)') < session.indexOf('tree::conflict_name('));
  const app = read('src/App.tsx');
  check('the files are read when a workspace is opened', app.includes('useEffect(() => { void workspaceData.open(vaultPath); }, [vaultPath]);'));
  check('and again when a sync has changed them', app.includes('void workspaceData.filesChanged(vault, kindsOfPaths(paths));'));
  check('what is waiting to be written is written before a sync reads the folder', /lan-sync-flush[\s\S]{0,300}await workspaceData\.flush\(\)[\s\S]{0,200}lan_sync_flushed/.test(app));
  check('a file that was written is sent soon', app.includes('onWorkspaceDataWritten(pokeSync);'));
  check('the calendar, the feeds and the brain view show what arrived at once', ['src/CalendarView.tsx', 'src/RssView.tsx', 'src/ExploreViews.tsx'].every((path) => read(path).includes('dataBus.onArrived(')));
  const bridge = read('src/utils/vaultBridge.ts');
  check('the files are in the folder Comet keeps for itself, out of the list of files', bridge.includes('export async function readAppFiles(') && bridge.includes('joinPath(joinPath(vault, APP_FOLDER), name)'));
}

// ---------------------------------------------------------------------------
console.log('\nthe strip on top of a file on the whiteboard');
{
  const whiteboard = await import('../src/utils/whiteboard.ts');
  check('nothing scales the strip with the card any more', !('fileIconScale' in whiteboard) && !read('src/Whiteboard.tsx').includes('--file-scale') && !read('src/index.css').includes('--file-scale'));
  check('a card wide enough has room for the word "File", like the label on other boxes', whiteboard.FILE_LABEL_ROOM === 200 && whiteboard.FILE_ICON_SIZE.width < whiteboard.FILE_LABEL_ROOM);
  const css = read('src/index.css').split('\n');
  const rules = (selector) => css.filter((line) => line.startsWith(selector)).join('\n');
  const header = rules('.whiteboard-item.is-file-icon .whiteboard-item-header');
  check('the strip of a file icon sets no height and no size for its buttons: those come from the rule for every box', !/height:|font-size:|calc\(/.test(header) && !/width:|height:/.test(rules('.whiteboard-item.is-file-icon .whiteboard-item-header button')));
  const common = rules('.whiteboard-item-header {') + rules('.whiteboard-item-header{');
  check('and that rule gives every box the same strip', /height:\s*34px/.test(common));
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);
