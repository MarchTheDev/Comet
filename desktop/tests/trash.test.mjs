import { sampleVault, SAMPLE_ROOT as vault } from '../src/utils/sampleVault.ts';
import { noteSurfacePath } from '../src/utils/noteSurface.ts';
import { newWhiteboard, parseWhiteboard, serializeWhiteboard } from '../src/utils/whiteboard.ts';
import { withNoteCard } from '../src/utils/noteSurface.ts';
import { listVault } from '../src/utils/vaultBridge.ts';
import { emptyWorkspaceMeta, itemMeta, removeMeta, updateItem } from '../src/utils/workspaceMeta.ts';
import { clearOldTrash, freeName, listTrash, moveToTrash, restoredMarks, restoreFromTrash, TRASH_DAYS } from '../src/utils/trash.ts';

let failures = 0;
function check(name, ok) {
  if (ok) console.log(`  ok   ${name}`);
  else { failures += 1; console.log(`  FAIL ${name}`); }
}
const has = async (place) => (await listVault(vault)).some((entry) => entry.path === `${vault}/${place}`);

console.log('\nthe trash');
const note = `${vault}/Notes/Ideas.md`, text = sampleVault.read(note);
sampleVault.createNote(noteSurfacePath(vault, note), serializeWhiteboard(withNoteCard(newWhiteboard(), 'Notes/Ideas.md')));
let meta = updateItem({ ...emptyWorkspaceMeta(), tags: [{ id: 't', name: 'Work', color: '#112233' }] }, note, { tags: ['t', 'gone'], favorite: true });

await moveToTrash(vault, `${vault}/Notes`, meta);
meta = removeMeta(meta, `${vault}/Notes`);
check('a deleted folder leaves the workspace', !(await has('Notes')) && !(await has('Notes/Ideas.md')));
let [item] = await listTrash(vault);
check('and is in the trash, once, with its place', (await listTrash(vault)).length === 1 && item.name === 'Notes' && item.kind === 'folder' && item.place === 'Notes');
let place = await restoreFromTrash(vault, item);
meta = restoredMarks(vault, item, place, meta);
check('it comes back whole', place === `${vault}/Notes` && sampleVault.read(note) === text && (await listTrash(vault)).length === 0);
check('with its tags and favorites, but no tag deleted since', itemMeta(meta, note).favorite && itemMeta(meta, note).tags.join() === 't');
check('and with the edgeless of its notes', !!parseWhiteboard(sampleVault.read(noteSurfacePath(vault, note))));

await moveToTrash(vault, note, meta);
sampleVault.createNote(note, 'a new one');
[item] = await listTrash(vault);
place = await restoreFromTrash(vault, item);
check('a name taken since is left alone', place === `${vault}/Notes/Ideas 2.md` && sampleVault.read(note) === 'a new one' && sampleVault.read(place) === text);
check('and the edgeless follows the new name', parseWhiteboard(sampleVault.read(noteSurfacePath(vault, place))).items.some((card) => card.text === 'Notes/Ideas 2.md'));

await moveToTrash(vault, note, meta);
sampleVault.remove(`${vault}/Notes`);
[item] = await listTrash(vault);
check('a folder gone since is made again', (await restoreFromTrash(vault, item)) === note && await has('Notes'));

await moveToTrash(vault, note, meta);
await clearOldTrash(vault);
check('what was just deleted stays', (await listTrash(vault)).length === 1);
await clearOldTrash(vault, Date.now() + (TRASH_DAYS + 1) * 86_400_000);
check('what is older than the days it is kept goes for good', (await listTrash(vault)).length === 0 && !sampleVault.list().some((entry) => entry.path.includes('.Trash/')));
check('free names keep the ending', freeName('a.b.md', 'file', (name) => name === 'a.b.md') === 'a.b 2.md' && freeName('v1.0', 'folder', (name) => name === 'v1.0') === 'v1.0 2');

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
