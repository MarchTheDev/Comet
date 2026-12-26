/** What Ctrl+K offers, how a new note gets its name, and how a list is sorted and filtered. */
import { filterEntries, matchesCommand, sortEntries } from '../src/utils/listing.ts';
import { freePath, isUntitled, nameFromText } from '../src/utils/vault.ts';
import { SaveQueue } from '../src/utils/saveQueue.ts';
import { createSampleVault, SAMPLE_ROOT } from '../src/utils/sampleVault.ts';

let failures = 0;
const check = (name, ok) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failures++; };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const file = (path, modified) => ({ path, name: path.split('/').pop(), kind: 'file', modified });
const folder = (path) => ({ path, name: path.split('/').pop(), kind: 'folder' });

console.log('\nsorting and filtering a list');
{
  const list = [file('/v/b.md', 30), folder('/v/z'), file('/v/a.png', 10), file('/v/c.md')];
  const names = (sort) => sortEntries(list, sort, (entry) => entry.modified ?? 0).map((entry) => entry.name).join(' ');
  check('my order is left as it is', names('manual') === 'b.md z a.png c.md');
  check('by name, folders come first', names('name') === 'z a.png b.md c.md');
  check('newest first, unknown dates last', names('newest') === 'b.md a.png c.md z');
  check('oldest first, unknown dates still last', names('oldest') === 'a.png b.md c.md z');
  const meta = { tags: [], order: {}, items: { '/v/b.md': { tags: ['t'], pinned: false, favorite: false } } };
  const shown = (type, tag) => filterEntries(list, meta, type, tag).map((entry) => entry.name).join(' ');
  check('type and tag narrow the list, together too', shown('markdown', '') === 'b.md c.md' && shown('folder', '') === 'z' && shown('', 't') === 'b.md' && shown('image', 't') === '');
}

console.log('\ncommands and names');
{
  const command = { label: 'Date calculator', keywords: 'tool' };
  check('each typed word starts a word of the command', matchesCommand('cal', command) && matchesCommand('calc date', command) && !matchesCommand('ate', command) && !matchesCommand('date trip', command));
  check('a first line becomes a name the file system takes', nameFromText(' ..What: a/b? ') === 'What a b' && nameFromText('???') === '' && nameFromText('CON') === 'CON note' && [...nameFromText('é'.repeat(200))].length === 60);
  check('a taken name gets a number, whatever its case', freePath('/v', 'Trip', '.md', [file('/v/trip.md'), file('/v/Trip 2.md')]) === '/v/Trip 3.md');
  check('only the notes Comet named are untitled', isUntitled('/v/Untitled.md') && isUntitled('C:\\v\\Untitled 2.md') && !isUntitled('/v/My Untitled.md') && !isUntitled('/v/Untitled plan.md'));
}

console.log('\nnaming a note while it is being typed in');
{
  const disk = new Map([['old', '']]), errors = [];
  const queue = new SaveQueue(async (path, text) => { if (!disk.has(path)) throw new Error(`no ${path}`); disk.set(path, text); }, () => {}, (error) => errors.push(error), 5);
  queue.queue('old', 'one');
  const moved = queue.move('old', 'new', async () => { await wait(40); disk.set('new', disk.get('old')); disk.delete('old'); });
  await wait(10); queue.queue('old', 'one two'); // taken up for writing during the rename
  await wait(20); queue.queue('old', 'one two three');
  await moved; await queue.flushAll();
  check('what is typed during the rename lands in the renamed file', disk.get('new') === 'one two three' && !disk.has('old') && errors.length === 0);
  let refused = false;
  await queue.move('new', 'x', async () => { throw new Error('taken'); }).catch(() => { refused = true; });
  queue.queue('new', 'four'); await queue.flushAll();
  check('a rename that fails leaves saving as it was', refused && disk.get('new') === 'four');
}

console.log('\nthe sample knows when its files changed');
{
  const sample = createSampleVault(), at = (name) => sample.list().find((entry) => entry.name === name)?.modified;
  sample.createNote(`${SAMPLE_ROOT}/Untitled.md`, '');
  sample.rename(`${SAMPLE_ROOT}/Untitled.md`, `${SAMPLE_ROOT}/Trip.md`);
  check('and keeps that through a rename', at('Trip.md') > 0 && at('Ideas.md') === undefined);
}

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
