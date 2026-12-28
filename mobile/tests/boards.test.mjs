/**
 * Comet Mobile 0.3: what decides things about boards, the map of a workspace,
 * the settings and the icons, without drawing anything.
 */
import { readFileSync } from 'node:fs';
import { boardBounds, cardTodos, clearOf, withCopy, sizeOf, strokesAt, withStroke, todoGroups, todoTally, withCardTodos, withItemAt, withNewCard, withNewTask, withSubtask, withTask, withoutItem, withoutTask } from '../src/boards.ts';
import { linkTarget } from '../src/FilePage.tsx';
import { linksOf, MAP_MOST, treeRows, workspaceMap } from '../src/graph.ts';
import { dayText, latest } from '../src/HomePage.tsx';
import { DEFAULTS, isDark, NOTE_SIZES, readSettings, saveSettings, THEMES } from '../src/settings.ts';
import { THEME_LOOKS } from '../src/SettingsPage.tsx';
import { markOf } from '../src/SiteIcon.tsx';
import { standInDevice } from '../src/standIn.ts';
import { zoomToFit, zoomToRead } from '../src/zoomView.ts';
import { newTodoDocument, parseTodo, serializeTodo, TODO_MAX_COORD } from '../../shared/ts/todo.ts';
import { newWhiteboard, parseWhiteboard, serializeWhiteboard, strokeOutline } from '../../shared/ts/whiteboard.ts';

let failures = 0;
const check = (name, ok) => { if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const memory = () => { const kept = new Map(); return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: (key) => { kept.delete(key); } }; };
const entry = (path, dir = false, modified = 0) => ({ name: path.slice(path.lastIndexOf('/') + 1), path, dir, size: 0, modified });

console.log('\nthe sample boards are boards the desktop app reads');
{
  const device = standInDevice(memory());
  const todo = parseTodo(await device.read('Notes', 'Before the trip.comet-todo'));
  const white = parseWhiteboard(await device.read('Notes', 'Kitchen plan.comet-whiteboard'));
  check('the sample to-do board', todo?.tasks.length === 4 && todo.categories.length === 2 && todo.connections.length === 1);
  check('the sample whiteboard', white?.items.length === 4 && white.connections.length === 2 && white.strokes.length === 1);
  check('written again, both read back the same', JSON.stringify(parseTodo(serializeTodo(todo))) === JSON.stringify(todo) && JSON.stringify(parseWhiteboard(serializeWhiteboard(white))) === JSON.stringify(white));
}

console.log('\nchanging a to-do board');
{
  let board = newTodoDocument();
  check('an empty board has one group, with nothing in it', todoGroups(board).length === 1 && todoGroups(board)[0].category === null && todoTally(board) === 'Nothing to do yet');
  board = withNewTask(board, '  Water the plants  ');
  board = withNewTask(board, 'Feed the cat');
  check('a new to-do is trimmed, and each lies under the last on the computer\'s board', board.tasks.map((task) => task.text).join() === 'Water the plants,Feed the cat' && board.tasks[1].y - board.tasks[0].y === 250 && board.tasks[0].x === board.tasks[1].x);
  check('nothing is added for no words', withNewTask(board, '   ') === board);
  check('a to-do never lies beyond the board\'s far edge', withNewTask({ ...board, tasks: [{ ...board.tasks[0], y: TODO_MAX_COORD }] }, 'x').tasks[1].y === TODO_MAX_COORD);
  board = { ...board, categories: [{ id: 'c', title: 'Home', color: '#8bc49f' }], connections: [{ from: board.tasks[0].id, to: board.tasks[1].id, color: '#9c9fe1' }] };
  board = withTask(board, board.tasks[0].id, { categoryId: 'c', done: true });
  board = withNewTask(board, 'Sweep', 'c');
  const groups = todoGroups(board);
  check('to-dos are grouped by category, those without one first, done ones last', groups.map((group) => group.category?.title ?? '').join() === ',Home' && groups[1].tasks.map((task) => task.text).join() === 'Sweep,Water the plants' && todoTally(board) === '1 of 3 done');
  check('a to-do whose category is gone is shown with those that have none', todoGroups({ ...board, categories: [] })[0].tasks.length === 3);
  board = withSubtask(board, board.tasks[1].id, 'Buy food');
  check('a step is added to its to-do', board.tasks[1].subtasks.map((step) => step.text).join() === 'Buy food' && withSubtask(board, 'nobody', 'x') === board);
  const fewer = withoutTask(board, board.tasks[0].id);
  check('a removed to-do takes its lines with it', fewer.tasks.length === 2 && fewer.connections.length === 0);
  check('every change leaves a board the desktop app reads', parseTodo(serializeTodo(board)) !== null && parseTodo(serializeTodo(fewer)) !== null);
  check('all done says so', todoTally({ ...board, tasks: board.tasks.map((task) => ({ ...task, done: true })) }) === 'All 3 done');
}

console.log('\nchanging a whiteboard');
{
  let board = newWhiteboard();
  check('an empty board takes no room', boardBounds(board) === null && zoomToFit(null, { width: 360, height: 600 }, 0.2) === 1);
  const text = withNewCard(board, 'text', { x: 500, y: 400 });
  board = text.board;
  const card = board.items[0];
  check('a new card has its middle where it was asked for', card.type === 'text' && card.x + card.width / 2 === 500 && card.y + card.height / 2 === 400);
  check('near the corner it stays on the board', withNewCard(newWhiteboard(), 'todo', { x: 10, y: 10 }).board.items[0].x === 0);
  const todo = withNewCard(board, 'todo', { x: 900, y: 400 });
  board = todo.board;
  board = withCardTodos(board, todo.id, [{ id: '', text: 'First', done: false }, { id: '', text: 'Second', done: true }, { id: 'kept', text: 'Third', done: false }, { id: '', text: '   ', done: false }]);
  const list = board.items[1];
  check('the first to-do of a card is the card\'s own text, the others are listed after it', list.text === 'First' && list.done === false && list.todos.map((item) => item.text).join() === 'Second,Third' && list.todos[1].id === 'kept' && list.todos[0].id.length > 0);
  check('and they are read back in that order', cardTodos(list).map((item) => `${item.text}:${item.done}`).join() === 'First:false,Second:true,Third:false');
  check('a card with no to-dos left is empty', withCardTodos(board, todo.id, []).items[1].text === '' && cardTodos(withCardTodos(board, todo.id, []).items[1]).length === 0);
  board = { ...board, connections: [{ from: text.id, to: todo.id, color: '#9c9fe1' }], strokes: [{ id: 's', color: '#e78383', width: 4, points: [{ x: 1500, y: 20 }, { x: 1600, y: 900 }] }] };
  const bounds = boardBounds(board);
  check('the room a board takes counts cards and pen strokes', bounds.left === card.x && bounds.top === 20 && bounds.right === 1600 && bounds.bottom === 900);
  {
    const one = withNewCard(newWhiteboard(), 'todo', { x: 300, y: 300 }), two = withNewCard(one.board, 'text', { x: 310, y: 320 }), free = clearOf(two.board, two.id), [first, second] = free.items;
    check('a card made with the button lies under what is there, covering nothing', second.y >= first.y + first.height && second.x === two.board.items[1].x);
    const filled = withCardTodos(free, first.id, [{ id: 'a', text: 'One', done: false }, { id: 'b', text: 'Two', done: true }]), copied = withCopy(filled, first.id), copy = copied.board.items.at(-1);
    check('a copy of a card is a card of its own, in a file that can be read', copy.id !== first.id && copy.text === 'One' && copy.todos[0].text === 'Two' && copy.todos[0].id !== 'b' && parseWhiteboard(serializeWhiteboard(copied.board))?.items.length === 3);
  }
  check('it opens near enough to read, and whole only when that fits', zoomToRead(bounds, { width: 360, height: 600 }) === 0.85 && zoomToRead({ left: 0, top: 0, right: 100, bottom: 100 }, { width: 360, height: 600 }) === 1);
  check('a board is shown whole, never larger than life, never smaller than can be read', zoomToFit(bounds, { width: 360, height: 600 }, 0.2) < 0.4 && zoomToFit({ left: 0, top: 0, right: 100, bottom: 100 }, { width: 360, height: 600 }, 0.2) === 1 && zoomToFit({ left: 0, top: 0, right: 90000, bottom: 100 }, { width: 360, height: 600 }, 0.2) === 0.2);
  const moved = withItemAt(board, text.id, -40.4, 123.6);
  check('a card is put down on whole numbers, and never off the board', moved.items[0].x === 0 && moved.items[0].y === 124 && withItemAt(board, text.id, 1e9, 5).items[0].x === TODO_MAX_COORD);
  const fewer = withoutItem(board, text.id);
  check('a removed card takes its lines with it and leaves the pen strokes', fewer.items.length === 1 && fewer.connections.length === 0 && fewer.strokes.length === 1);
  check('every change leaves a board the desktop app reads', [board, moved, fewer].every((item) => parseWhiteboard(serializeWhiteboard(item)) !== null));
  let full = newWhiteboard();
  full = { ...full, items: Array.from({ length: 1000 }, (_, index) => ({ ...card, id: `i${index}` })) };
  check('a full board takes no more', withNewCard(full, 'text', { x: 0, y: 0 }) === null);
}

console.log('\ndrawing with a pencil');
{
  const plain = { id: 'a', color: '#e78383', width: 4, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
  const pressed = { ...plain, id: 'b', points: [{ x: 0, y: 50, p: 0.1 }, { x: 100, y: 50, p: 0.9 }] };
  const board = withStroke(withStroke(newWhiteboard(), plain), pressed);
  const written = serializeWhiteboard(board), read = parseWhiteboard(written);
  check('how hard the pencil was pressed is kept in the file, as version 7', JSON.parse(written).version === 7 && read?.strokes[1].points[1].p === 0.9 && read.strokes[0].points[0].p === undefined);
  check('a board without it stays one that older versions open', JSON.parse(serializeWhiteboard(withStroke(newWhiteboard(), plain))).version < 7);
  check('a pressure that is none is refused', parseWhiteboard(written.replace('0.9', '"hard"')) === null && parseWhiteboard(written.replace('0.9', '7')) === null);
  check('a stroke with pressure is drawn as an outline, one without as a line', strokeOutline(plain) === null && /^M.*z$/.test(strokeOutline(pressed)) && !/NaN|undefined/.test(strokeOutline(pressed)));
  check('the eraser takes the strokes it touches, also between their points', strokesAt(board, { x: 50, y: 4 }, 6).join() === 'a' && strokesAt(board, { x: 50, y: 25 }, 6).length === 0 && strokesAt(board, { x: 50, y: 25 }, 30).join() === 'a,b');
  const made = withNewCard(newWhiteboard(), 'text', { x: 300, y: 300 }).board;
  const tiny = { ...made, items: [{ ...made.items[0], ...sizeOf(made.items[0], 1, 99999) }] };
  check('a card can\'t be made a size that could not be read again', parseWhiteboard(serializeWhiteboard(tiny))?.items[0].width === tiny.items[0].width);
}

console.log('\na workspace as a tree and as a map');
{
  const entries = [entry('Trips', true), entry('Trips/Rome.md'), entry('Trips/Packing.md'), entry('Ideas.md'), entry('Welcome.md'), entry('Plan.comet-whiteboard'), entry('Deep', true), entry('Deep/Down', true), entry('Deep/Down/Note.md')];
  check('a closed tree shows the top, folders first', treeRows(entries, new Set()).map((row) => row.entry.path).join() === 'Deep,Trips,Ideas.md,Plan.comet-whiteboard,Welcome.md');
  const open = treeRows(entries, new Set(['Trips', 'Deep']));
  check('an open folder shows what is in it, one step in', open.map((row) => `${row.depth}:${row.entry.name}`).join() === '0:Deep,1:Down,0:Trips,1:Packing.md,1:Rome.md,0:Ideas.md,0:Plan.comet-whiteboard,0:Welcome.md' && open[0].children === 1 && open[2].children === 2);
  const files = new Set(entries.filter((item) => !item.dir).map((item) => item.path));
  const byName = new Map([['ideas', ['Ideas.md']], ['rome', ['Trips/Rome.md']], ['twice', ['a.md', 'b.md']]]);
  check('links are found as places from the note', linksOf('Welcome.md', 'See [Rome](Trips/Rome.md) and [ideas](Ideas) and [web](https://example.org) and ![pic](Trips/Rome.md)', files, byName).join() === 'Trips/Rome.md,Ideas.md');
  check('from a folder, a place is taken from that folder', linksOf('Trips/Packing.md', '[r](Rome.md) [up](../Ideas.md) [out](../../etc/passwd)', files, byName).join() === 'Trips/Rome.md,Ideas.md');
  check('a name in double brackets finds the one note of that name, never one of two', linksOf('Welcome.md', '[[Ideas]] [[rome|the trip]] [[twice]] [[nothing]]', files, byName).join() === 'Ideas.md,Trips/Rome.md');
  check('a note never links to itself', linksOf('Ideas.md', '[me](Ideas.md) [[Ideas]]', files, byName).length === 0);
  const map = workspaceMap('Notes', entries, { 'Welcome.md': '[Rome](Trips/Rome.md) [[Ideas]]', 'Trips/Rome.md': '[back](../Welcome.md)', 'Gone.md': '[x](Ideas.md)' });
  const at = new Map(map.nodes.map((node) => [node.path, node]));
  check('the workspace is in the middle, and everything in it is a point', map.nodes[0].kind === 'workspace' && map.nodes[0].x === 0 && map.nodes[0].y === 0 && map.nodes.length === entries.length + 1 && at.get('Plan.comet-whiteboard').kind === 'whiteboard' && at.get('Trips').kind === 'folder');
  check('each is joined to the folder it is in', map.edges.filter((edge) => edge.kind === 'inside').length === entries.length && map.edges.some((edge) => edge.from === 'Deep/Down' && edge.to === 'Deep/Down/Note.md'));
  check('two notes that link to each other are joined once', map.edges.filter((edge) => edge.kind === 'link').map((edge) => [edge.from, edge.to].sort().join('>')).sort().join() === 'Ideas.md>Welcome.md,Trips/Rome.md>Welcome.md');
  const far = (node) => Math.hypot(node.x, node.y);
  check('what lies deeper lies further out', far(at.get('Trips')) < far(at.get('Trips/Rome.md')) && far(at.get('Deep')) < far(at.get('Deep/Down')) && far(at.get('Deep/Down')) < far(at.get('Deep/Down/Note.md')));
  const apart = map.nodes.every((a, i) => map.nodes.every((b, j) => i >= j || Math.hypot(a.x - b.x, a.y - b.y) > 40));
  check('no two points lie on each other, and the map knows its own room', apart && map.left < 0 && map.right > 0 && map.nodes.every((node) => node.x > map.left && node.x < map.right && node.y > map.top && node.y < map.bottom));
  check('the same workspace always gives the same map', JSON.stringify(workspaceMap('Notes', [...entries].reverse(), {}).nodes) === JSON.stringify(workspaceMap('Notes', entries, {}).nodes));
  const many = Array.from({ length: 900 }, (_, index) => entry(`n${String(index).padStart(4, '0')}.md`));
  const big = workspaceMap('Big', many, {});
  check('a very large workspace shows as much as a map can, and says how much it left out', big.nodes.length === MAP_MOST && big.leftOut === 900 - (MAP_MOST - 1));
  check('an empty workspace is a map of one point', workspaceMap('Empty', [], {}).nodes.length === 1);
}

console.log('\nhome');
{
  const found = [{ workspace: 'A', entry: entry('old.md', false, 10) }, { workspace: 'B', entry: entry('new.md', false, 30) }, { workspace: 'A', entry: entry('folder', true, 99) }, { workspace: 'A', entry: entry('pic.png', false, 50) }, { workspace: 'A', entry: entry('board.comet-todo', false, 20) }, { workspace: 'A', entry: entry('x.zip', false, 70) }];
  check('the files last worked on are the newest notes and boards, of every workspace', latest(found, 5).map((item) => item.entry.path).join() === 'new.md,board.comet-todo,old.md' && latest(found, 1).length === 1);
  check('a day is said as a person says it', dayText('2026-11-11', '2026-11-11') === 'Today' && dayText('2026-11-12', '2026-11-11') === 'Tomorrow' && dayText('2026-12-01', '2026-11-30') === 'Tomorrow' && !/Today|Tomorrow/.test(dayText('2026-11-14', '2026-11-11')));
}

console.log('\nsettings');
{
  const store = memory();
  check('with nothing kept, the app starts with what it comes with', JSON.stringify(readSettings(store)) === JSON.stringify(DEFAULTS) && DEFAULTS.start === 'last' && DEFAULTS.mountain);
  check('what is chosen is kept and read back', saveSettings({ ...DEFAULTS, theme: 'frog', noteSize: 22, mountain: false, start: 'calendar' }, store) && readSettings(store).theme === 'frog' && readSettings(store).noteSize === 22 && readSettings(store).mountain === false && readSettings(store).start === 'calendar');
  store.setItem('comet-mobile:settings', JSON.stringify({ theme: 'neon', noteSize: 400, mountain: 'yes', start: 'more' }));
  check('what can\'t be understood falls back, one setting at a time', JSON.stringify(readSettings(store)) === JSON.stringify(DEFAULTS));
  store.setItem('comet-mobile:settings', '{broken');
  check('a broken record does too', JSON.stringify(readSettings(store)) === JSON.stringify(DEFAULTS));
  const old = memory(); old.setItem('comet-mobile:theme', 'dark');
  check('the theme chosen in version 0.2 is kept', readSettings(old).theme === 'dark');
  check('a store that can\'t be written says so', saveSettings(DEFAULTS, { getItem: () => null, setItem: () => { throw new Error('full'); } }) === false);
  check('a theme is dark or light as it is made; "like the system" follows the system', isDark('onyx', false) && !isDark('sakura', true) && isDark('system', true) && !isDark('system', false));
  const desktop = readFileSync('../desktop/src/SettingsPage.tsx', 'utf8');
  const css = readFileSync('src/styles.css', 'utf8'), desktopCss = readFileSync('../desktop/src/index.css', 'utf8');
  const palettes = THEMES.map((theme) => theme.id).filter((id) => !['system', 'light', 'dark'].includes(id));
  check('every theme of the desktop app is here', palettes.length === 12 && palettes.every((id) => desktop.includes(`"${id}"`)) && [...desktopCss.matchAll(/^:root\[data-palette="([^"]+)"\] \{/gm)].every((match) => palettes.includes(match[1])));
  const value = (sheet, id, name) => new RegExp(`:root\\[data-palette="${id}"\\]\\s*\\{[^}]*${name}:\\s*([^;]+);`).exec(sheet)?.[1].trim();
  check('with the colours the desktop app gives it', palettes.every((id) => ['--canvas', '--panel', '--text', '--accent', '--border'].every((name) => value(css, id, name) && value(css, id, name) === value(desktopCss, id, name))));
  check('each has a colour for what is written on its accent', palettes.every((id) => /^#[0-9a-f]{6}$/.test(value(css, id, '--on-accent') ?? '')));
  check('and the list shows each by its own colours', palettes.every((id) => THEME_LOOKS[id]?.[0] === value(css, id, '--canvas') && THEME_LOOKS[id][3] === value(css, id, '--accent')));
  check('the sizes of a note\'s text are few and readable', NOTE_SIZES.join() === '15,17,19,22' && css.includes('font-size: var(--note-size, 17px)'));
}

console.log('\nthe mark of a service or a site');
{
  check('a well-known name has a logo the app carries, whatever the settings', markOf('Netflix', '', false).brand?.title === 'Netflix' && markOf('Spotify Premium', '', true).brand?.title === 'Spotify' && markOf('Netflix', '', false).pictures.length === 0);
  check('a site known by where it lives has one too', markOf('My code', 'https://github.com/someone', false).brand?.title === 'GitHub');
  const site = markOf('Gym', 'https://www.palestra-milano.it/soci?id=77', true);
  check('another site\'s icon is asked for by its host name alone', site.brand === null && site.pictures.length >= 1 && site.pictures.every((url) => url.startsWith('https://') && /palestra-milano/.test(url) && !url.includes('soci') && !url.includes('77') && !url.includes('Gym')));
  check('and not at all when the settings say no', markOf('Gym', 'https://www.palestra-milano.it', false).pictures.length === 0);
  check('a name with no site, an address in the house, or no address has only its letter', markOf('Rent', '', true).pictures.length === 0 && markOf('Router', 'http://192.168.1.1', true).pictures.length === 0 && markOf('Box', 'http://nas.local', true).pictures.length === 0 && markOf('Rent', '', true).brand === null);
}

console.log('\nwhere a link in a note leads');
{
  const known = new Set(['Welcome.md', 'Ideas.md', 'Trips/Rome.md', 'Trips/Packing.md', 'Trips/map.png', 'Kitchen plan.comet-whiteboard']);
  const same = (found, wanted) => JSON.stringify(found) === JSON.stringify(wanted);
  check('to a note beside it', same(linkTarget('Welcome.md', 'Ideas.md', known), { file: 'Ideas.md' }));
  check('to one in a folder, and from there back up', same(linkTarget('Welcome.md', 'Trips/Rome.md', known), { file: 'Trips/Rome.md' }) && same(linkTarget('Trips/Rome.md', '../Ideas.md', known), { file: 'Ideas.md' }) && same(linkTarget('Trips/Rome.md', 'Packing.md', known), { file: 'Trips/Packing.md' }));
  check('a note may be named without its ending, with a place in it, or with its spaces written as a web address writes them', same(linkTarget('Welcome.md', 'Ideas', known), { file: 'Ideas.md' }) && same(linkTarget('Welcome.md', 'Trips/Rome.md#food', known), { file: 'Trips/Rome.md' }) && same(linkTarget('Welcome.md', 'Kitchen%20plan.comet-whiteboard', known), { file: 'Kitchen plan.comet-whiteboard' }));
  check('to a file that belongs to a note, which no list knows, from wherever the note is', ['a.md', 'x/y/z.md'].every((note) => same(linkTarget(note, '../.comet/files/ab12cd34/Plan%20b.pdf#page=2', known), { file: '.comet/files/ab12cd34/Plan b.pdf' })));
  check('a web address is only ever shown', same(linkTarget('Welcome.md', 'https://example.com/Ideas.md', known), { address: 'https://example.com/Ideas.md' }) && same(linkTarget('Welcome.md', '//example.com/Ideas.md', known), { address: '//example.com/Ideas.md' }) && same(linkTarget('Welcome.md', 'mailto:someone@example.com', known), { address: 'mailto:someone@example.com' }));
  check('and so is a file that is not there, or a way out of the workspace', same(linkTarget('Welcome.md', 'Gone.md', known), { address: 'Gone.md' }) && same(linkTarget('Welcome.md', '../../etc/passwd', known), { address: '../../etc/passwd' }) && same(linkTarget('Welcome.md', 'file:///etc/passwd', known), { address: 'file:///etc/passwd' }));
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
