// Pictures, PDFs and media in a note, and the paths that lead to files.
import { JSDOM } from 'jsdom';
import { mediaKind, newNoteFileFolder, noteFilePlace, documentKind, shownKind, pageNumbers, readMedia, writeMedia, writePages } from '../../shared/ts/noteMedia.ts';
import { linkForPath, noteAsset } from '../src/utils/noteMedia.tsx';
import { findKnownPaths, findSystemPaths } from '../src/utils/systemPaths.ts';
import { workspaceMentionItems } from '../src/utils/triggerItems.ts';
import { freeFilePath } from '../src/utils/vault.ts';

const check = (name, ok) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('\nfiles shown in a note');
const read = readMedia('../a%20b.pdf#page=2-5,8&min', 'Plan|420');
check('the pages, the width and a folded player are read from the Markdown and written back the same', same(read, { file: '../a%20b.pdf', pages: '2-5,8', folded: true, label: 'Plan', width: 420 }) && same(writeMedia(read), { src: '../a%20b.pdf#page=2-5,8&min', alt: 'Plan|420' }));
check('an ordinary picture is left as it was written', same(writeMedia(readMedia('x.png', 'a | b')), { src: 'x.png', alt: 'a | b' }) && readMedia('data:image/png;base64,AA#x', '').file.endsWith('#x'));
check('the ending of the name says what is shown', ['a.PNG', 'b.pdf#page=2', 'c.mp4', 'd.mp3', 'e.md'].map(mediaKind).join() === 'image,pdf,video,audio,');
check('documents of the workspace can be shown too, and an old .xls or a program can not', ['a%20b.flowchart#min', 'b.mindmap', 'c.edgeless', 'd.comet-todo', 'e.xlsx', 'f.md', 'g.xls', 'h.exe'].map(documentKind).join() === 'flowchart,mindmap,board,todo,sheet,note,,' && shownKind('a.png') === 'image');
check('pages are kept inside the document, once each and in order', same(pageNumbers('8, 2-4,3,99', 9), [2, 3, 4, 8]) && same(pageNumbers('5-3', 4), [3, 4]) && pageNumbers('nonsense', 3).length === 3 && pageNumbers('1-999999999', 3).length === 3 && writePages([2, 3, 4, 8]) === '2-4,8');

console.log('\npaths to files');
const kept = `${newNoteFileFolder()}/My photo.png`;
const vault = '/home/marco/My notes', file = (path) => ({ path: `${vault}/${path}`, name: path.split('/').pop(), kind: 'file' });
const entries = [{ path: `${vault}/Big trips`, name: 'Big trips', kind: 'folder' }, file('Big trips/Rome trip.md'), file('Big trips/Rome'), file('Attachments/My photo.png'), file('Home.md')];
const where = { vault, note: `${vault}/Home.md`, entries };
check('a Comet path that is pasted becomes a link, spaces and all', same(linkForPath(where, 'Big trips/Rome trip.md'), { href: 'Big%20trips/Rome%20trip.md', label: 'Rome trip' }));
check('so does the full path of a file of the workspace, in quotes too', linkForPath(where, `"${vault}/Attachments/My photo.png"`).href === 'Attachments/My%20photo.png');
check('a path elsewhere on the computer keeps its spaces as a file: address', linkForPath(where, 'C:\\My docs\\a (1).pdf').href === 'file:///C:/My%20docs/a%20%281%29.pdf');
check('words, a lone folder name and web addresses are pasted as they are', ['hello there', 'Big trips', 'https://example.com/a b', '', 'a/b'].every((text) => linkForPath(where, text) === null));
const known = new Map(entries.map((entry) => [entry.path.slice(vault.length + 1), entry.path]));
const places = (text) => findKnownPaths(text, vault, known).map((hit) => [text.slice(hit.start, hit.end), hit.path.slice(vault.length + 1)]);
check('a place written in a sentence ends where the file does', same(places('See Big trips/Rome trip.md, then (Big trips/Rome) now'), [['Big trips/Rome trip.md', 'Big trips/Rome trip.md'], ['Big trips/Rome', 'Big trips/Rome']]));
check('also by its full path, and nothing is made up', same(places(`at ${vault}/Attachments/My photo.png today`), [[`${vault}/Attachments/My photo.png`, 'Attachments/My photo.png']]) && !places('this and/or that, Big trips/Paris').length);
check('on Windows as well', findKnownPaths('C:\\My notes\\Big trips\\Rome trip.md', 'C:\\My notes', new Map([['Big trips/Rome trip.md', 'x']]))[0]?.path === 'x');
check('a path alone on its line keeps its spaces; in a sentence it ends at the first', findSystemPaths('C:\\Users\\me\\My docs\\Rome trip.pdf')[0].path === 'C:\\Users\\me\\My docs\\Rome trip.pdf' && findSystemPaths('/home/me is where it is')[0].path === '/home/me' && findSystemPaths('/home/a.txt and /home/b.txt').length === 2 && findSystemPaths('/home/a.txt and b.txt')[0].path === '/home/a.txt');
const own = `../${kept.replace(' ', '%20')}`;
check('a file of a note has a folder of its own, and is known by its place', noteFilePlace(kept) === kept && noteFilePlace(`C:\\Notes\\${kept.replace(/\//g, '\\')}`) === kept && newNoteFileFolder() !== newNoteFileFolder() && !noteFilePlace('.comet/files/x.png') && !noteFilePlace('.comet/files/../../x.png') && !noteFilePlace('a/x.png'));
check('it is found from wherever its note is moved to, also when the workspace has a file of that name', [`${vault}/Home.md`, `${vault}/a/b/c.md`, `${vault}/Big trips/Rome trip.md`].every((note) => noteAsset({ vault, note, entries }, own) === `${vault}/${kept}` && noteAsset({ vault, note, entries }, `${own}#page=2`) === `${vault}/${kept}`));
check('a file that was moved is found by its name, unless two have it', noteAsset(where, 'Old/My%20photo.png') === `${vault}/Attachments/My photo.png` && noteAsset({ ...where, entries: [...entries, file('B/My photo.png')] }, 'Old/My%20photo.png') === `${vault}/Old/My photo.png` && noteAsset(where, '../../etc/x.png') === null);
check('the pages of a PDF are no part of its name', noteAsset({ ...where, entries: [file('a.pdf')] }, 'a.pdf#page=3') === `${vault}/a.pdf`);
check('a name that is taken gets a number before its ending', freeFilePath(vault, 'Home.md', entries).endsWith('/Home 2.md') && freeFilePath(vault, 'x.png', entries).endsWith('/x.png'));
check('any file can be mentioned, notes first', same(workspaceMentionItems(entries, null, `${vault}/x.md`, vault).map((item) => item.label), ['Rome trip', 'Home', 'Rome', 'My photo.png']));

console.log('\npictures read from Markdown');
{
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'https://comet-media.test/' });
  const names = ['window', 'document', 'Node', 'HTMLElement', 'Element', 'MutationObserver', 'DOMParser', 'getComputedStyle', 'CustomEvent', 'Event', 'MouseEvent', 'KeyboardEvent', 'navigator'];
  const before = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const name of names) Object.defineProperty(globalThis, name, { value: name === 'window' ? dom.window : dom.window[name], configurable: true, writable: true });
  const { Editor } = await import('@tiptap/core');
  const { default: StarterKit } = await import('@tiptap/starter-kit');
  const { Markdown } = await import('@tiptap/markdown');
  const { noteBlockExtensions } = await import('../../shared/ts/noteExtensions.ts');
  const { noteMedia } = await import('../src/utils/noteMedia.tsx');
  const editorFor = (content) => new Editor({ content, contentType: 'markdown', extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false }), ...noteBlockExtensions, noteMedia(() => ({ vault, note: `${vault}/Home.md` })), Markdown] });
  const valid = (editor) => { try { editor.state.doc.check(); return true; } catch { return false; } };
  const samples = ['a\n\n![x|300](y.png)\n\nb', 'one ![x](y.png) two', '- ![x](y.png)\n- b', '> ![x](y.png)', '# T ![x](y.png)', '- [ ] a ![x](y.pdf#page=2)'];
  const editors = samples.map(editorFor);
  check('a picture is a block of its own wherever it is written, and the note is sound', editors.every(valid));
  check('it is saved as it was, and reads back the same', editors[0].getMarkdown() === samples[0] && editors.every((editor) => { const again = editorFor(editor.getMarkdown()), ok = again.getMarkdown() === editor.getMarkdown() && editor.getMarkdown().includes('![x'); again.destroy(); return ok; }));
  const editor = editors[0], at = editor.state.doc.child(0).nodeSize;
  editor.commands.setNodeSelection(at); editor.view.dispatch(editor.state.tr.replaceSelectionWith(editor.schema.nodes.paragraph.create(null, editor.schema.text('oops'))));
  const gone = !editor.getMarkdown().includes('y.png');
  editor.commands.undo();
  check('one replaced by words comes back with undo', gone && editor.getMarkdown() === samples[0]);
  for (const one of editors) one.destroy();
  const { CometTriggerMenus } = await import('../../shared/ts/triggerMenus.ts');
  const mentions = [{ id: '1', label: 'Rome', href: 'Rome.md' }, { id: '2', label: 'Plan [v1]', href: 'Work/Plan%20(v1).flowchart' }, { id: '3', label: 'Old', href: 'Old.exe' }];
  const typing = (content) => {
    const element = document.body.appendChild(document.createElement('div'));
    const editor = new Editor({ element, content, contentType: 'markdown', extensions: [StarterKit.configure({ paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false }), ...noteBlockExtensions, noteMedia(() => ({ vault, note: `${vault}/Home.md` })), CometTriggerMenus.configure({ getMentions: () => mentions }), Markdown] });
    const type = (text) => { for (const sign of text) editor.view.dispatch(editor.state.tr.insertText(sign)); };
    const key = (name) => editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, new window.KeyboardEvent('keydown', { key: name })));
    const rows = () => [...document.querySelectorAll('.comet-trigger-label')].map((row) => row.textContent).join();
    return { editor, type, key, rows };
  };
  {
    const { editor, type, key, rows } = typing('');
    type('@');
    const all = rows();
    key('Tab');
    check('@ can show a file instead of linking to it: only those Comet can draw, notes last', all.endsWith('Rome,Plan [v1],Old') && rows() === 'Plan [v1],Rome');
    type('zz');
    const none = rows() === '' && document.querySelector('.comet-trigger-none');
    editor.view.dispatch(editor.state.tr.delete(editor.state.selection.from - 2, editor.state.selection.from));
    type('plan'); key('Enter');
    check('a typing slip does not lose the choice, and the file stands on the empty line', none && valid(editor) && editor.getMarkdown().trim() === '![Plan v1](Work/Plan%20%28v1%29.flowchart)');
    editor.destroy();
  }
  {
    const { editor, type, key } = typing('- one');
    editor.commands.setTextSelection(editor.state.doc.content.size - 3);
    type(' @rome'); key('Tab'); key('Enter');
    check('under a line with words, and in a list too, the words stay', valid(editor) && /one[^]*!\[Rome\]\(Rome\.md\)/.test(editor.getMarkdown()));
    editor.destroy();
  }
  {
    const { editor, type, key } = typing('');
    type('@rome'); key('Enter');
    check('Enter alone still makes a link', editor.getMarkdown().trim() === '[Rome](Rome.md)');
    editor.destroy();
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  for (const [name, was] of before) if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name];
}
