import { JSDOM } from 'jsdom';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { endFind, findState, FindInNote, replaceAllMatches, replaceMatch, setFind, stepFind } from '../src/utils/findInNote.ts';
import { findBacklinks } from '../src/utils/backlinks.ts';
import { readOpenTabs, saveOpenTabs } from '../src/utils/session.ts';
import { keepPlace, movePlaces, readPlace, rememberPlaces, savePlaces } from '../../shared/ts/lastPlace.ts';
import { sampleVault, SAMPLE_ROOT } from '../src/utils/sampleVault.ts';

let failures = 0;
function check(name, ok) { if (ok) console.log(`  ok   ${name}`); else { failures += 1; console.log(`  FAIL ${name}`); } }

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'https://comet-open.test/' });
for (const name of ['window', 'document', 'Node', 'HTMLElement', 'Element', 'MutationObserver', 'getComputedStyle', 'localStorage']) globalThis[name] = name === 'window' ? dom.window : dom.window[name];
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

console.log('\nfind and replace in a note');
{
  const editor = new Editor({ element: document.createElement('div'), extensions: [StarterKit, FindInNote], content: '<p>Rome, r<strong>om</strong>e and İ rome.</p><p>ro</p><p>me (a.b)</p>' });
  const html = editor.getHTML(), words = () => findState(editor).matches.map(({ from, to }) => editor.state.doc.textBetween(from, to));
  setFind(editor, 'rome');
  check('it finds words in any case, across bold, and not across two paragraphs', words().join('|') === 'Rome|rome|rome');
  check('marking them changes nothing in the note', editor.getHTML() === html);
  stepFind(editor, -1);
  check('going back from the first match arrives at the last', findState(editor).at === 2);
  setFind(editor, 'Rome', true);
  check('match case leaves the others out', words().join('|') === 'Rome');
  setFind(editor, '(a.b)');
  check('signs are looked for as they are typed', words().join('|') === '(a.b)');
  setFind(editor, 'rome');
  replaceMatch(editor, 'Rome, Italy');
  check('replacing goes on to the next match, past the words just written', editor.getText().startsWith('Rome, Italy, rome') && findState(editor).at === 1);
  check('replacing all says how many there were', replaceAllMatches(editor, '') === 3 && !/rome/i.test(editor.getText()));
  editor.commands.undo();
  check('one undo takes all of them back', (editor.getText().match(/rome/gi) ?? []).length === 3);
  endFind(editor, false);
  check('closing takes the marks away', findState(editor).matches.length === 0);
  editor.destroy();
}

console.log('\nthe notes that link to a note');
{
  const at = (name) => `${SAMPLE_ROOT}/${name}`;
  sampleVault.createNote(at('Rome Trip (2026).md'), '# Rome\n[me](Rome%20Trip%20(2026).md)');
  sampleVault.createNote(at('Plans.md'), '# Plans\n\n- [ ] **Book** [Rome](Rome%20Trip%20(2026).md) soon');
  sampleVault.createNote(at('Wiki.md'), 'See [[Rome Trip (2026)]].');
  sampleVault.createNote(at('Only words.md'), 'Rome Trip (2026) without a link');
  const found = await findBacklinks(SAMPLE_ROOT, at('Rome Trip (2026).md'), sampleVault.list());
  check('links and wiki links count; a mention and a link to itself do not', found.map((link) => link.path).join('|') === `${at('Plans.md')}|${at('Wiki.md')}`);
  check('the line around the link is shown without its marks', found[0]?.line === 'Book Rome soon' && found[1]?.line === 'See Rome Trip (2026).');
}

console.log('\n[[ asks for a note');
{
  const { CometTriggerMenus } = await import('../../shared/ts/triggerMenus.ts');
  const getMentions = () => ['Rome', 'Italy'].map((label) => ({ id: label, label, detail: '', href: `${label}.md`, glyph: '' }));
  const editor = new Editor({ element: document.createElement('div'), extensions: [StarterKit, CometTriggerMenus.configure({ getMentions })] });
  const asked = (before, after = '') => {
    editor.commands.setContent(`<p>${before}${after}</p>`);
    editor.commands.setTextSelection(1 + before.length);
    editor.view.dispatch(editor.state.tr.insertText(' ').delete(1 + before.length, 2 + before.length));
    const active = editor.state['cometTriggerMenus$']?.active;
    return active ? `${active.items.map((item) => item.label).join()} ${active.from}-${active.to}` : '';
  };
  check('two brackets list the notes, without dates', asked('a [[') === 'Rome,Italy 3-5');
  check('and letters narrow them', asked('a [[it') === 'Italy 3-7');
  check('between closed brackets the closing ones are replaced too', asked('a [[it', ']] b') === 'Italy 3-9');
  check('a finished name is left alone', asked('a [[Rome]]') === '' && asked('a [[Rome', ']]') === '' && asked('a [[Ro', 'me]]') === '');
  editor.destroy();
}

console.log('\n[[names]] of notes');
{
  const { noteBlockExtensions, NOTE_KIT, cometLinkExtension } = await import('../src/utils/noteExtensions.ts');
  const { noteNameLinks, noteNamed, notesByName, renameInText } = await import('../../shared/ts/noteNames.ts');
  const { followFiles } = await import('../../shared/ts/followFiles.ts');
  const { graphEdges } = await import('../src/utils/graph.ts');
  const { Markdown } = await import('@tiptap/markdown');
  const byName = notesByName(['/v/Rome.md', '/v/a_b_.md', '/v/C# basics.md', '/v/x/Twice.md', '/v/y/Twice.md']);
  const editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: [StarterKit.configure(NOTE_KIT), cometLinkExtension, ...noteBlockExtensions, noteNameLinks(() => (inside) => noteNamed(inside, byName)), Markdown], content: '', contentType: 'markdown' });
  const back = (text) => { editor.commands.setContent(text, { contentType: 'markdown' }); return editor.getMarkdown(); };
  const all = ['See [[Rome]] now', '[[_a_]] and [[a_b_|other *words*]] and [[A & B]]', '- [[Rome#Day one]]', '**[[Rome]]** ![[picture.png]]', '`[[Rome]]`', '[\\[1\\]](https://example.org/a)'];
  check('are saved as they are written', all.every((text) => back(text) === text) || console.log(all.map(back)));
  check('the backslashes of an older Comet go', back('See \\[\\[Rome\\]\\] now') === 'See [[Rome]] now');
  check('other brackets keep theirs', back('a \\[b\\] c') === 'a \\[b\\] c');
  back('[[Rome]] [[rome|there]] [[C# basics]] [[Rome#Day]] [[Twice]] [[Nobody]] `[[Rome]]`');
  check('lead to the one note of that name', [...editor.view.dom.querySelectorAll('a')].map((link) => link.getAttribute('href')).join() === '/v/Rome.md,/v/Rome.md,/v/C# basics.md,/v/Rome.md');
  editor.destroy();
  const entries = ['One.md', 'Two.md'].map((name) => ({ path: `/v/${name}`, name, kind: 'file' }));
  check('count as links, with an older Comet\'s backslashes too', graphEdges('/v', entries, { '/v/One.md': '\\[\\[Two\\]\\]', '/v/Two.md': '[[one|x]]' }).filter((edge) => edge.kind === 'link').length === 2);
  check('follow a note with another name', renameInText('[[rome]] [[Rome|a]] [[Rome#Day|b]] [[Romeo]]', 'Rome', 'Roma') === '[[Roma]] [[Roma|a]] [[Roma#Day|b]] [[Romeo]]');
  const files = { 'A.md': '[[Old]] `[[Old]]`', 'B.md': 'none' }, io = { read: async (place) => files[place] ?? null, write: async (place, text) => { files[place] = text; } };
  await followFiles(io, ['A.md', 'B.md', 'New.md', 'x/Old.md'], 'Old.md', 'New.md');
  check('but not when two notes had the old name', files['A.md'] === '[[Old]] `[[Old]]`');
  check('in the file only where it was the one', (await followFiles(io, ['A.md', 'B.md', 'New.md'], 'Old.md', 'New.md')).join() === 'A.md' && files['A.md'] === '[[New]] `[[Old]]`');
}

console.log('\nthe open tabs, remembered');
{
  const open = { vault: '/work', tabs: [{ view: 'all', path: '' }, { view: 'note', path: '/work/a.md' }], active: 1, side: '/work/b.md' };
  saveOpenTabs(open);
  check('they come back as they were', JSON.stringify(readOpenTabs()) === JSON.stringify(open));
  saveOpenTabs({ ...open, tabs: [{ view: 'note', path: '/elsewhere/a.md' }], active: 0 });
  check('a place outside the workspace is not opened', readOpenTabs() === null);
  saveOpenTabs(null);
  check('and nothing is kept when reopening is off', readOpenTabs() === null);
}

console.log('\nwhere a document was left');
{
  const kept = () => Object.keys(JSON.parse(localStorage.getItem('comet:places:v1') ?? '{}'));
  keepPlace('/work/a.md', { top: 900, block: 12, part: 0.5 }); keepPlace('/work/a.pdf\npage', { page: 7 }); savePlaces();
  check('a place is kept on this device', readPlace('/work/a.md')?.block === 12 && kept().length === 2);
  movePlaces((path) => path.replace('/work/', '/home/'));
  check('a renamed file keeps its places', readPlace('/home/a.md')?.top === 900 && readPlace('/home/a.pdf\npage')?.page === 7 && !readPlace('/work/a.md'));
  rememberPlaces(false); keepPlace('/work/b.md', { top: 5 });
  check('turned off, nothing is kept and everything opens at its start', readPlace('/home/a.md') === undefined);
  rememberPlaces(true);
  check('and what was looked at meanwhile is not known', readPlace('/work/b.md') === undefined);
  for (let index = 0; index < 600; index += 1) keepPlace(`/work/${index}.md`, { top: index + 1 });
  savePlaces();
  check('the oldest places are let go', kept().length === 500 && !readPlace('/home/a.md') && readPlace('/work/599.md')?.top === 600);
}
globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
