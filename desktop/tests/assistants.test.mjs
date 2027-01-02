// What src-tauri/src/mcp.rs writes is read here by Comet's own readers, and an open file is not lost when an assistant changes it.
// The files in fixtures/assistants are made by: COMET_MCP_FIXTURES=<this folder>/fixtures/assistants cargo test --lib mcp
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFlowchart, readFlowchartFile } from '../../shared/ts/flowchart.ts';
import { parseOutline } from '../../shared/ts/mindMap.ts';
import { itemMarks, tagOfRecord } from '../../shared/ts/organization.ts';
import { parseDoc } from '../../shared/ts/portable.ts';
import { parseTodo } from '../../shared/ts/todo.ts';
import { joinPath } from '../src/utils/vault.ts';
import { createNote, listVault, noteOnDisk, readNote, saveNote, writeNote } from '../src/utils/vaultBridge.ts';
import { SAMPLE_ROOT } from '../src/utils/sampleVault.ts';

const made = (name) => readFileSync(`tests/fixtures/assistants/${name}`, 'utf8');

// --- its files ---
const chart = parseFlowchart(readFlowchartFile(made('Chart.flowchart')).body);
assert.deepEqual(chart.steps.map(({ text, kind }) => [text, kind]), [['No "power"?', 'question'], ['Check <PSU> & cable', 'step']]);
assert.deepEqual(chart.arrows.map(({ from, to, text }) => [from, to, text]), [['s1', 's2', 'Yes']]);
const map = parseOutline(made('Map.mindmap').replace(/^```mindmap\n|\n```\n$/g, ''));
assert.deepEqual([map.text, map.children.map((branch) => branch.text), map.children[0].children[0].text], ['Ports', ['Web', 'DNS'], '80']);
const board = parseTodo(made('Board.comet-todo'));
assert.ok(board, 'a board Comet takes whole');
assert.deepEqual(board.tasks.map(({ text, done }) => [text, done]), [['Study', true], ['Rest', false], ['Quiz', false], ['Exam', false]]);
assert.equal(board.tasks[0].categoryId, board.tasks[2].categoryId);
const { status, records } = parseDoc('organization', made('organization.json'));
assert.equal(status, 'ready');
assert.deepEqual(itemMarks(records['item:Map.mindmap'].value).tags, ['core 1', 'exam']);
assert.equal(tagOfRecord('tag:exam', records['tag:exam'].value).name, 'Exam');

// --- a file changed by another program while it is written here ---
const path = joinPath(SAMPLE_ROOT, 'Shared.md');
await createNote(SAMPLE_ROOT, path, 'one');
noteOnDisk(path, await readNote(SAMPLE_ROOT, path));
assert.equal(await saveNote(SAMPLE_ROOT, path, 'one two'), null);
assert.equal(await saveNote(SAMPLE_ROOT, path, 'one two three'), null, 'its own saves are no change from elsewhere');
await writeNote(SAMPLE_ROOT, path, 'by Comet itself');
assert.equal(await saveNote(SAMPLE_ROOT, path, 'typed'), null);
noteOnDisk(path, 'what was read before the other program wrote');
const copy = await saveNote(SAMPLE_ROOT, path, 'typed on');
assert.match(copy, /Shared \(conflict outside Comet, .+\)\.md$/);
assert.equal(await readNote(SAMPLE_ROOT, copy), 'typed');
assert.equal(await readNote(SAMPLE_ROOT, path), 'typed on');
assert.equal(await saveNote(SAMPLE_ROOT, path, 'typed on and on'), null, 'kept once');
assert.equal((await listVault(SAMPLE_ROOT)).filter((entry) => entry.name.startsWith('Shared (conflict')).length, 1);
console.log('assistants: ok');
