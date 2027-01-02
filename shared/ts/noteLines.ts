/**
 * Lines inside a block.
 *
 * Enter writes the next line of the same paragraph (a hard line break), so
 * what a writer calls a line is often only a part of a block. Everything that
 * changes a line into something else — `# `, `> `, `---`, the `/` menu, the
 * bar over a selection — goes through `isolateLines` first, which gives the
 * lines in question a block of their own and leaves the rest as it was.
 */
import { Extension, InputRule, type CommandProps } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { liftListItem } from "@tiptap/pm/schema-list";
import { joinGraphFootnotes, type Footnote } from "./footnotes";
import { flowchartOfLines, formatFlowchart } from "./flowchart";
import { formatOutline, MIND_MAP_START, parseOutline } from "./mindMap";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    noteLines: {
      /** Put the selected lines in a table, one row each. False when they cannot be. */
      turnIntoTable: () => ReturnType;
      /** Make a mind map of the selected lines, the first in its centre. False when they cannot be. */
      turnIntoMindMap: () => ReturnType;
      /** The selected lines, one step after another. */
      turnIntoFlowchart: () => ReturnType;
    };
  }
}

/** The words of a line for a graph, whose numbers are written out in them, and the notes these stand for. */
const wordsWithNumbers = (line: Fragment) => line.textBetween(0, line.size, undefined, (leaf) => (leaf.type.name === "footnoteRef" ? `[^${leaf.attrs.id}]` : ""));
const footnotesOf = ({ state, editor }: CommandProps): Footnote[] => {
  const list = state.doc.lastChild;
  return list?.type.name !== "footnotes" ? [] : list.children.map((note) => ({ id: String(note.attrs.id), text: editor.markdown?.serialize({ type: "doc", content: note.toJSON().content }).trim() ?? note.textContent }));
};

const isBreak = (node: ProseMirrorNode | null | undefined) => node?.type.name === "hardBreak";
const isItem = (node: ProseMirrorNode | null | undefined) => node?.type.name === "listItem" || node?.type.name === "taskItem";
const isList = (node: ProseMirrorNode | null | undefined) => isItem(node?.firstChild);

/**
 * Give the lines from `from` to `to` a block of their own, and say where the
 * two places are afterwards. With `each`, every line gets one. Empty lines
 * just above become empty blocks, so the space left there stays. The first
 * lines of a list item are left alone: an item starts with a paragraph, whatever it is.
 */
export function isolateLines(tr: Transaction, from: number, to: number, each = false): { from: number; to: number } {
  const cuts: { pos: number; side: 1 | -1 }[] = [];
  let caret = tr.selection instanceof TextSelection && tr.selection.empty && tr.selection.head >= from && tr.selection.head <= to ? tr.selection.head : null;
  tr.doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code || (isItem(parent) && !index)) return false;
    const breaks: number[] = [];
    node.forEach((child, offset) => { if (isBreak(child)) breaks.push(pos + 1 + offset); });
    const above = breaks.filter((at) => at < from);
    let first = above.length - 1;
    while (first > 0 && above[first - 1] === above[first] - 1) first -= 1;
    if (first >= 0) for (const at of above.slice(first)) cuts.push({ pos: at, side: 1 });
    if (each) for (const at of breaks) if (at >= from && at < to) cuts.push({ pos: at, side: 1 });
    const below = breaks.find((at) => at >= to);
    if (below !== undefined) cuts.push({ pos: below, side: -1 });
    return false;
  });
  for (const { pos, side } of cuts.reverse()) {
    const done = tr.steps.length;
    tr.delete(pos, pos + 1).split(pos);
    const moved = tr.mapping.slice(done);
    from = moved.map(from, side);
    to = moved.map(to, side);
    if (caret !== null) caret = moved.map(caret, side);
  }
  // In an empty line the start of the next one is as near: left to itself, the caret went there.
  if (caret !== null && cuts.length) tr.setSelection(TextSelection.create(tr.doc, caret));
  return { from, to };
}

/** The same for what is selected, which stays selected. */
function isolateSelection(tr: Transaction, each: boolean): void {
  const { selection } = tr;
  if (selection instanceof NodeSelection) return;
  const steps = tr.steps.length;
  const { from, to } = isolateLines(tr, selection.from, selection.to, each);
  // Select all stays what it is by itself.
  if (tr.steps.length > steps && selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, from, to));
}

/** A line's own marker, typed at its start: matched on the line, not on the whole block. */
export function lineMarker(pattern: RegExp) {
  return (text: string) => {
    const index = text.lastIndexOf("\n", text.length - 2) + 1;
    const hit = pattern.exec(text.slice(index));
    return hit ? { index, text: hit[0], data: { marker: hit[1] } } : null;
  };
}

interface Line { depth: number; content: Fragment }

/** The written lines of these blocks. Null when there is something among them that is not words. */
function linesOf(blocks: Fragment): Line[] | null {
  const lines: Line[] = [];
  let onlyWords = true;
  const walk = (node: ProseMirrorNode, depth: number) => {
    if (node.isTextblock) {
      if (node.type.name === "mindMap" || node.type.name === "flowchart") { onlyWords = false; return; }
      let line: ProseMirrorNode[] = [];
      const end = () => {
        if (line.some((piece) => piece.text?.trim())) lines.push({ depth, content: Fragment.fromArray(line) });
        line = [];
      };
      node.forEach((child) => {
        if (isBreak(child)) end();
        else if (child.type.name === "footnoteRef") line.push(child);
        else if (!child.isText) onlyWords = false;
        else if (node.type.spec.code) for (const [index, text] of child.text!.split("\n").entries()) { if (index) end(); if (text) line.push(node.type.schema.text(text)); }
        else line.push(child);
      });
      end();
    } else if (node.isLeaf) {
      if (node.type.name !== "horizontalRule") onlyWords = false;
    } else if (isItem(node)) {
      node.forEach((child, _offset, index) => walk(child, index ? depth + 1 : depth));
    } else node.forEach((child) => walk(child, depth));
  };
  // What stands under a heading belongs to it.
  let under = 0;
  blocks.forEach((block) => {
    const level = block.type.name === "heading" ? Number(block.attrs.level) || 1 : 0;
    walk(block, level ? level - 1 : under);
    if (level) under = level;
  });
  return onlyWords && lines.length ? lines : null;
}

/** Replace the selected lines with one block made of them, keeping what stands around them. */
function replaceLines({ tr, dispatch }: CommandProps, make: (lines: Line[]) => ProseMirrorNode | null): number | null {
  const { from, to } = tr.selection.empty ? tr.selection : isolateLines(tr, tr.selection.from, tr.selection.to);
  const $from = tr.doc.resolve(from), $to = tr.doc.resolve(to);
  // The innermost place around all of it that holds whole blocks: the note, or a quote.
  let depth = $from.sharedDepth(to);
  while (depth > 0 && $from.node(depth).type.name !== "blockquote" && $from.node(depth).type.name !== "callout") depth -= 1;
  const around = $from.node(depth);
  const start = $from.index(depth), end = $to.indexAfter(depth);
  const blocks: ProseMirrorNode[] = [];
  for (let index = start; index < end; index += 1) blocks.push(around.child(index));
  if (!blocks.length || blocks.some((block) => block.type.name === "table")) return null;
  // Of a list, only the items that are selected.
  const before: ProseMirrorNode[] = [], after: ProseMirrorNode[] = [];
  const last = blocks.length - 1;
  const items = (list: ProseMirrorNode, first: number, past: number) => {
    const kept: ProseMirrorNode[] = [];
    for (let index = first; index < past; index += 1) kept.push(list.child(index));
    return list.copy(Fragment.fromArray(kept));
  };
  const lastList = blocks[last], past = isList(lastList) && $to.depth > depth ? $to.indexAfter(depth + 1) : lastList.childCount;
  if (isList(lastList) && past < lastList.childCount) { after.push(items(lastList, past, lastList.childCount)); blocks[last] = items(lastList, 0, past); }
  const firstList = blocks[0], skipped = isList(firstList) && $from.depth > depth ? $from.index(depth + 1) : 0;
  if (skipped > 0) { before.push(items(firstList, 0, skipped)); blocks[0] = items(firstList, skipped, firstList.childCount); }
  const lines = linesOf(Fragment.fromArray(blocks));
  const made = lines && make(lines);
  if (!made || !around.canReplaceWith(start, end, made.type)) return null;
  const at = $from.posAtIndex(start, depth);
  // A step of its own, so one undo gives the lines back and nothing more.
  if (dispatch) closeHistory(tr).replaceWith(at, $from.posAtIndex(end, depth), [...before, made, ...after]);
  return at + (before[0]?.nodeSize ?? 0);
}

/** The cells of a line: what a tab or an upright bar keeps apart. */
function cellsOf(line: Fragment): Fragment[] {
  const cells: ProseMirrorNode[][] = [[]];
  line.forEach((piece) => piece.text!.split(/\t|\s*\|\s*/).forEach((text, index) => {
    if (index) cells.push([]);
    if (text) cells[cells.length - 1].push(piece.type.schema.text(text, piece.marks));
  }));
  // `| a | b |` has a bar on the outside too.
  if (cells.length > 2 && !cells[0].length) cells.shift();
  if (cells.length > 2 && !cells[cells.length - 1].length) cells.pop();
  return cells.map((cell) => Fragment.fromArray(cell));
}

export const CometNoteLines = Extension.create({
  name: "cometNoteLines",
  // Its commands stand in front of the blocks' own, and the last one listed is the one used.
  priority: 10,
  addCommands() {
    const onLines = (each: boolean, run: (props: CommandProps) => boolean) => (props: CommandProps) => {
      if (props.dispatch) {
        isolateSelection(props.tr, each);
        // A chained state looks at its transaction again only when that is asked for.
        void props.state.tr;
      }
      return run(props);
    };
    return {
      setHeading: (attributes) => onLines(true, ({ commands }) => commands.setNode("heading", attributes)),
      toggleHeading: (attributes) => onLines(true, ({ commands }) => commands.toggleNode("heading", "paragraph", attributes)),
      toggleBulletList: () => onLines(true, ({ commands }) => commands.toggleList("bulletList", "listItem")),
      toggleOrderedList: () => onLines(true, ({ commands }) => commands.toggleList("orderedList", "listItem")),
      toggleTaskList: () => onLines(true, ({ commands }) => commands.toggleList("taskList", "taskItem")),
      toggleBlockquote: () => onLines(false, ({ commands }) => commands.toggleWrap("blockquote")),
      turnIntoTable: () => (props) => {
        const { table, tableRow, tableHeader, tableCell, paragraph } = props.state.schema.nodes;
        if (!table || !tableRow || !tableHeader || !tableCell) return false;
        const at = replaceLines(props, (lines) => {
          const rows = lines.map((line) => cellsOf(line.content));
          if (rows.length < 2) rows.push([]);
          const width = Math.max(2, ...rows.map((row) => row.length));
          return table.create(null, rows.map((row, index) => tableRow.create(null, Array.from({ length: width }, (_, column) =>
            (index ? tableCell : tableHeader).create(null, paragraph.create(null, row[column] ?? null))))));
        });
        if (at === null) return false;
        if (props.dispatch) props.tr.setSelection(TextSelection.near(props.tr.doc.resolve(at + 3))).scrollIntoView();
        return true;
      },
      turnIntoMindMap: () => (props) => {
        const { mindMap } = props.state.schema.nodes;
        if (!mindMap) return false;
        const at = replaceLines(props, (lines) => {
          const words = lines.map((line) => "  ".repeat(line.depth) + wordsWithNumbers(line.content).trim());
          const outline = words.length > 1 ? formatOutline(parseOutline(words.join("\n"))) : MIND_MAP_START.replace(/^.*/, () => words[0].trim());
          return mindMap.create(null, props.state.schema.text(joinGraphFootnotes(outline, footnotesOf(props), true, false)));
        });
        if (at === null) return false;
        if (props.dispatch) props.tr.setSelection(NodeSelection.create(props.tr.doc, at)).scrollIntoView();
        return true;
      },
      turnIntoFlowchart: () => (props) => {
        const { flowchart } = props.state.schema.nodes;
        const at = flowchart ? replaceLines(props, (lines) =>
          flowchart.create(null, props.state.schema.text(joinGraphFootnotes(formatFlowchart(flowchartOfLines(lines.map((line) => wordsWithNumbers(line.content).trim()))), footnotesOf(props), true, true)))) : null;
        if (at === null) return false;
        if (props.dispatch) props.tr.setSelection(NodeSelection.create(props.tr.doc, at)).scrollIntoView();
        return true;
      },
    };
  },
  addInputRules() {
    const { blockquote, horizontalRule, paragraph } = this.editor.schema.nodes;
    const rules: InputRule[] = [];
    // The first line of a block has the blocks' own rules; these are for the lines under it.
    if (blockquote) rules.push(new InputRule({
      find: lineMarker(/^\s*>\s$/),
      handler: ({ state: { tr }, range }) => {
        if (!isBreak(tr.doc.resolve(range.from).nodeBefore) || isItem(tr.doc.resolve(range.from).node(-1))) return null;
        const { from } = isolateLines(tr.delete(range.from, range.to), range.from, range.from);
        const $at = tr.doc.resolve(from);
        const line = $at.blockRange();
        if (!line) return null;
        tr.wrap(line, [{ type: blockquote }]);
      },
    }));
    if (horizontalRule) rules.push(new InputRule({
      find: lineMarker(/^(?:---|—-|___\s|\*\*\*\s)$/),
      handler: ({ state: { tr }, range }) => {
        if (!isBreak(tr.doc.resolve(range.from).nodeBefore) || isItem(tr.doc.resolve(range.from).node(-1))) return null;
        const { from } = isolateLines(tr.delete(range.from, range.to), range.from, range.from);
        const $at = tr.doc.resolve(from);
        tr.replaceWith($at.before(), $at.after(), [horizontalRule.create(), paragraph.create(null, $at.parent.content)]);
        tr.setSelection(TextSelection.create(tr.doc, $at.before() + 2));
      },
    }));
    return rules;
  },
});

/** The line at `at` out of the list it is an item of, so that it can be something else. Says where the place is then. */
export function outOfList(tr: Transaction, at: number): number {
  for (;;) {
    const $at = tr.doc.resolve(at), item = $at.depth > 1 ? $at.node(-1) : null;
    if ((item?.type.name !== "listItem" && item?.type.name !== "taskItem") || $at.index(-1)) return at;
    // The command counts on a transaction with nothing in it yet, so it gets one of its own.
    let lifted: Transaction | null = null;
    liftListItem(item.type)(EditorState.create({ doc: tr.doc, selection: TextSelection.create(tr.doc, at) }), (made) => { lifted = made; });
    const { steps, mapping } = (lifted ?? { steps: [], mapping: null }) as Pick<Transaction, "steps"> & { mapping: Transaction["mapping"] | null };
    if (!steps.length || !mapping) return at;
    for (const step of steps) tr.step(step);
    at = mapping.map(at);
  }
}

/**
 * Put a block, or several, where the line at `at` is: in its place when the line is empty,
 * under it when it has words. Something to write in always stands below: the
 * text that is there already, or a new line. Says where the block starts.
 */
export function putBlock(tr: Transaction, at: number, ...blocks: ProseMirrorNode[]): number {
  if (!tr.doc.resolve(at).parent.content.size) at = outOfList(tr, at);
  const $at = tr.doc.resolve(at), around = $at.node(-1);
  const instead = !$at.parent.content.size && around.canReplaceWith($at.index(-1), $at.indexAfter(-1), blocks[0].type);
  const from = instead ? $at.before() : $at.after(), next = around.maybeChild($at.indexAfter(-1));
  const below = next?.isTextblock && !next.type.spec.code ? [] : [tr.doc.type.schema.nodes.paragraph.create()];
  tr.replaceWith(from, $at.after(), [...blocks, ...below]);
  return from;
}
