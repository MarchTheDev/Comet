/**
 * Moving what is written under what stands above it, and the borders between
 * writing and the blocks that hold something else.
 *
 * Tab puts the line one step further in, Shift+Tab one step back; Backspace at
 * the start of a line steps back too, before it joins the line to the one
 * above. After a list, one step in means into the list's last item, which is
 * how Markdown itself says "this belongs to that". Anywhere else the block
 * keeps the step as a number of its own (`indent`), written in the file with
 * nothing but spaces at its start (see `writeIndent`).
 *
 * Backspace and Delete never pull words into a code block, a mind map or a
 * table, nor what is in one of those out among the words: at such a border
 * they only take away an empty line, or move the caret across.
 */
import { Extension, type Editor, type JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model";
import { liftListItem, sinkListItem } from "@tiptap/pm/schema-list";
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { canJoin } from "@tiptap/pm/transform";
import { isolateLines } from "./noteLines";

const LISTS = ["bulletList", "orderedList", "taskList"];
const INDENTED = ["paragraph", "heading", "codeBlock", ...LISTS];
/** Markdown takes four spaces in front of a block for code, so a block that is not plain text stops at three. */
const DEEPEST = 3, DEEPEST_TEXT = 8;
/** One step in front of plain text: two wide spaces, which every reader of the file shows. */
const STEP = "\u2003\u2003";
const CODE_STEP = "  ";

const isList = (node?: ProseMirrorNode | null) => !!node && LISTS.includes(node.type.name);
const isItem = (node?: ProseMirrorNode | null) => node?.type.name === "listItem" || node?.type.name === "taskItem";
const indentOf = (node: ProseMirrorNode) => Number(node.attrs.indent) || 0;
const deepest = (type: string) => (type === "paragraph" ? DEEPEST_TEXT : DEEPEST);

// ---- in the file -------------------------------------------------------

/** What a block with an indent is in the file. Aligned text is a tag already, and carries the number in it. */
export function writeIndent(node: JSONContent, markdown: string): string {
  const indent = Math.min(Number(node.attrs?.indent) || 0, deepest(node.type ?? ""));
  if (!indent || !markdown || !INDENTED.includes(node.type ?? "")) return markdown;
  if (/^<(?:p|h[1-6]) /.test(markdown)) return markdown.replace(" ", ` data-indent="${indent}" `);
  return markdown.replace(/^(?=.)/gm, (node.type === "paragraph" ? STEP : " ").repeat(indent));
}

/** The block a piece of the file was read as, with the step it stood at. */
export function readIndent(node: JSONContent, raw: string): JSONContent {
  if (!INDENTED.includes(node.type ?? "") || node.attrs?.indent) return node;
  if (node.type !== "paragraph") {
    const spaces = /^\n*( {1,3})(?=\S)/.exec(raw)?.[1].length;
    return spaces ? { ...node, attrs: { ...node.attrs, indent: spaces } } : node;
  }
  const first = node.content?.[0];
  const steps = first?.type === "text" ? Math.min(Math.floor((/^\u2003*/.exec(first.text ?? "")![0].length) / STEP.length), DEEPEST_TEXT) : 0;
  if (!steps) return node;
  const lead = new RegExp(`(^|\\n)\u2003{1,${steps * STEP.length}}`, "g");
  let lineStart = true;
  const content = node.content!.flatMap((part) => {
    const text = part.type === "text" ? part.text!.replace(lead, (hit, before: string, at: number) => (before || (at === 0 && lineStart) ? before : hit)) : undefined;
    lineStart = part.type === "hardBreak";
    return text === undefined ? [part] : text ? [{ ...part, text }] : [];
  });
  return { ...node, attrs: { ...node.attrs, indent: steps }, content };
}

/**
 * Typed signs that would be read back as something else. Every line written
 * with Enter starts a line of the file, and there `- x`, `1998. x`, a lone `-`
 * under some words or four spaces are a list, a heading and code: the note
 * came back changed the next time it was opened.
 */
export function guardLines(markdown: string): string {
  return markdown
    // Only the first line: the ones under it can't start a code block.
    .replace(/^(?: {4}|\s*\t)[ \t]*(?=\S)/, (space) => "\u00a0".repeat(space.replace(/\t/g, "    ").length))
    .replace(/^([ \u00a0]*)(?=[-+](?:[ \t]|$)|-[-\s]*$|=+\s*$|#{1,6}(?:[ \t]|$)|:?-[-\s:|]*\|[-\s:|]*$)/gm, "$1\\")
    .replace(/^([ \u00a0]*\d{1,9})(?=[.)](?:[ \t]|$))/gm, "$1\\");
}

// ---- in the editor -----------------------------------------------------

/** The blocks the selection touches: children `start` to `end` of the node at `depth`. */
interface Blocks { depth: number; start: number; end: number }
function blocksOf(tr: Transaction): Blocks | null {
  const { $from, $to } = tr.selection;
  const range = $from.blockRange($to);
  return range && { depth: range.depth, start: range.startIndex, end: range.endIndex };
}

function select(tr: Transaction, anchor: number, head: number): Transaction {
  const { doc } = tr;
  return tr.setSelection(TextSelection.between(doc.resolve(Math.min(anchor, doc.content.size)), doc.resolve(Math.min(head, doc.content.size))));
}

/** Two lists of a kind left side by side by a move are one list again, and one count. */
export function joinLists(tr: Transaction, pos: number): void {
  if (pos <= 0 || pos >= tr.doc.content.size) return;
  const { nodeBefore, nodeAfter } = tr.doc.resolve(pos);
  if (isList(nodeBefore) && nodeBefore!.type === nodeAfter?.type && indentOf(nodeBefore!) === indentOf(nodeAfter) && canJoin(tr.doc, pos)) tr.join(pos);
}

/** Change the step of these blocks by one. False when none of them can go that way. */
function shift(tr: Transaction, { depth, start, end }: Blocks, way: 1 | -1): boolean {
  const $at = tr.doc.resolve(tr.selection.from), parent = $at.node(depth);
  let moved = false;
  for (let index = start; index < end; index += 1) {
    const node = parent.child(index), indent = indentOf(node) + way;
    if (!INDENTED.includes(node.type.name) || indent < 0 || indent > deepest(node.type.name)) continue;
    // Its own marks and words stay, so the selection does too.
    tr.setNodeAttribute($at.posAtIndex(index, depth), "indent", indent);
    moved = true;
  }
  return moved;
}

/** Put these blocks in the last item of the list above them. */
function intoList(tr: Transaction, { depth, start, end }: Blocks): boolean {
  const { $from, anchor, head } = tr.selection, parent = $from.node(depth);
  if (!start || !isList(parent.child(start - 1))) return false;
  const nodes: ProseMirrorNode[] = [];
  for (let index = start; index < end; index += 1) nodes.push(parent.child(index));
  if (nodes.some(indentOf)) return false;
  const from = $from.posAtIndex(start, depth), to = $from.posAtIndex(end, depth);
  tr.delete(from, to).insert(from - 2, nodes);
  joinLists(tr, to);
  select(tr, anchor - 2, head - 2);
  return true;
}

/** Take these blocks, and what follows them in the item, out to stand after it. */
function outOfItem(tr: Transaction, { depth, start }: Blocks): boolean {
  const { $from, anchor, head } = tr.selection, item = $from.node(depth);
  if (!isItem(item) || !start) return false;
  const list = $from.node(depth - 1), at = $from.index(depth - 1);
  const out: ProseMirrorNode[] = [], rest: ProseMirrorNode[] = [], kept: ProseMirrorNode[] = [];
  item.forEach((node, _offset, index) => { if (index >= start) out.push(node); });
  list.forEach((node, _offset, index) => { if (index > at) rest.push(node); else if (index < at) kept.push(node); });
  kept.push(item.copy(item.content.cut(0, $from.posAtIndex(start, depth) - $from.start(depth))));
  const attrs = list.type.name === "orderedList" ? { ...list.attrs, start: (Number(list.attrs.start) || 1) + at + 1 } : list.attrs;
  const after = rest.length ? [list.type.create(attrs, rest)] : [];
  const from = $from.before(depth - 1), above = list.copy(Fragment.fromArray(kept));
  const was = $from.posAtIndex(start, depth), now = from + above.nodeSize;
  tr.replaceWith(from, $from.after(depth - 1), [above, ...out, ...after]);
  select(tr, anchor + now - was, head + now - was);
  return true;
}

/** Tab in code moves the lines that are selected; without a selection it writes the spaces where the caret is. */
function codeLines(tr: Transaction, way: 1 | -1): boolean {
  const { $from, $to, empty } = tr.selection, start = $from.start(), text = $from.parent.textContent;
  if (empty && way > 0) { tr.insertText(CODE_STEP); return true; }
  const lines = [text.lastIndexOf("\n", $from.parentOffset - 1) + 1];
  if (!$from.parentOffset) lines[0] = 0;
  for (let at = text.indexOf("\n", $from.parentOffset); at >= 0 && at + 1 < $to.parentOffset; at = text.indexOf("\n", at + 1)) if (!lines.includes(at + 1)) lines.push(at + 1);
  const steps = tr.steps.length;
  for (const line of lines.reverse()) {
    if (way > 0) tr.insertText(CODE_STEP, start + line);
    else {
      const spaces = /^(?: {1,2}|\t)/.exec(text.slice(line))?.[0].length;
      if (spaces) tr.delete(start + line, start + line + spaces);
    }
  }
  return tr.steps.length > steps;
}

/**
 * One step in (1) or out (-1) for the lines the selection is in. The
 * transaction is null when there is no step to take that way.
 */
export function indentLines(state: EditorState, way: 1 | -1): Transaction | null {
  const tr = state.tr, { $from, $to } = state.selection;
  if ($from.parent.type.spec.code && $from.sameParent($to) && !(state.selection instanceof NodeSelection)) {
    // At its very start the caret stands before the whole block, and that is what moves.
    const whole = state.selection.empty && !$from.parentOffset;
    if (!whole && codeLines(tr, way)) return tr;
    if (!whole && way > 0) return null;
    if (whole && way < 0 && /^[ \t]/.test($from.parent.textContent) && codeLines(tr, way)) return tr;
  }

  const items = $from.blockRange($to, (node) => isItem(node.firstChild));
  if (items && (items.endIndex - items.startIndex > 1 || $from.index(items.depth + 1) === 0)) {
    const type = items.parent.child(items.startIndex).type;
    let made: Transaction | null = null;
    const command = way > 0 ? sinkListItem(type) : liftListItem(type);
    const nested = isItem($from.node(items.depth - 1)), indent = indentOf(items.parent);
    if (way < 0 && !nested && indent) return tr.setNodeAttribute($from.before(items.depth), "indent", indent - 1);
    if (command(state, (done) => { made = done; })) return made;
    // The first item has none above it to go under, so the list moves as one.
    if (way < 0 || nested) return null;
    const list: Blocks = { depth: items.depth - 1, start: $from.index(items.depth - 1), end: $from.index(items.depth - 1) + 1 };
    return intoList(tr, list) || shift(tr, list, way) ? tr : null;
  }

  // Lines written with Enter are one paragraph: only the ones meant are moved.
  if (!(state.selection instanceof NodeSelection)) {
    const lines = isolateLines(tr, state.selection.from, state.selection.to);
    const back = state.selection.anchor > state.selection.head;
    if (tr.docChanged) select(tr, back ? lines.to : lines.from, back ? lines.from : lines.to);
  }
  const blocks = blocksOf(tr);
  if (!blocks) return null;
  if (way > 0) return intoList(tr, blocks) || shift(tr, blocks, way) ? tr : null;
  return shift(tr, blocks, way) || outOfItem(tr, blocks) ? tr : null;
}

/** The same, for a button or a key. True when something moved. */
export function indentSelection(editor: Editor, way: 1 | -1): boolean {
  const tr = indentLines(editor.state, way);
  // A step of its own, so one undo takes back the move and not the words before it.
  if (tr) editor.view.dispatch(closeHistory(tr).scrollIntoView());
  return !!tr;
}

const inTable = ($at: ResolvedPos) => { for (let depth = $at.depth; depth > 0; depth -= 1) if ($at.node(depth).type.spec.tableRole) return true; return false; };

/** The first or the last block of text in a node, and where it starts. */
function edge(node: ProseMirrorNode, pos: number, last: boolean): { node: ProseMirrorNode; pos: number } {
  while (!node.isTextblock && node.childCount) {
    pos += 1 + (last ? node.content.size - node.lastChild!.nodeSize : 0);
    node = last ? node.lastChild! : node.firstChild!;
  }
  return { node, pos };
}
const isBreak = (node?: ProseMirrorNode | null) => node?.type.name === "hardBreak";
/** Text that is not to run together with the words beside it. */
const closed = (block: ProseMirrorNode, within: ProseMirrorNode) => !!block.type.spec.code || !!within.type.spec.tableRole;

/** Backspace at the start of a block. Null leaves it to the editor's own rules. */
export function backAtStart(state: EditorState): Transaction | null {
  const { selection, tr } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection, block = $from.parent;
  if ($from.parentOffset || !block.isTextblock || $from.depth < 1) return null;
  const at = $from.before(), index = $from.index(-1), around = $from.node(-1);
  if (indentOf(block)) return tr.setNodeAttribute(at, "indent", indentOf(block) - 1);
  if (block.type.name === "heading") return tr.setNodeMarkup(at, state.schema.nodes.paragraph, { textAlign: block.attrs.textAlign });
  // An empty code block is given up by its own rule.
  if (!index || (block.type.spec.code && !block.content.size)) return null;
  if (isItem(around)) return indentLines(state, -1);

  const above = around.child(index - 1), last = edge(above, at - above.nodeSize, true);
  if (!last.node.isTextblock) return null;
  const end = last.pos + 1 + last.node.content.size;
  const across = () => (last.node.type.spec.atom ? tr.setSelection(NodeSelection.create(tr.doc, last.pos)) : tr.setSelection(TextSelection.create(tr.doc, end)));
  if (closed(last.node, above) || block.type.spec.code) {
    if (!last.node.content.size && !closed(last.node, above) && last.pos === at - above.nodeSize) return tr.delete(last.pos, at);
    if (!block.content.size) tr.delete(at, $from.after());
    else if (isBreak(block.firstChild)) tr.delete($from.pos, $from.pos + 1);
    return across();
  }
  if (above.type.name === "blockquote" || above.type.name === "callout") return tr.delete(at, $from.after()).insert(end, block.content).setSelection(TextSelection.create(tr.doc, end));
  return null;
}

/** Delete at the end of a block, in front of one it is not to run together with. */
export function deleteAtEnd(state: EditorState): Transaction | null {
  const { selection, tr } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection, block = $from.parent;
  if (!block.isTextblock || $from.parentOffset !== block.content.size) return null;
  let depth = $from.depth - 1;
  while (depth > 0 && !$from.node(depth).type.spec.isolating && $from.indexAfter(depth) === $from.node(depth).childCount) depth -= 1;
  const next = $from.node(depth).maybeChild($from.indexAfter(depth));
  if (!next) return null;
  const pos = $from.after(depth + 1), first = edge(next, pos, false);
  if (!first.node.isTextblock || !(closed(first.node, next) || block.type.spec.code)) return null;
  if (!block.content.size && !block.type.spec.code && depth === $from.depth - 1) {
    tr.delete($from.before(), $from.after());
    return tr.setSelection(Selection.near(tr.doc.resolve($from.before())));
  }
  if (!next.content.size && next.isTextblock && !next.type.spec.code) return tr.delete(pos, pos + next.nodeSize);
  if (isBreak(first.node.firstChild)) return tr.delete(first.pos + 1, first.pos + 2);
  // Nothing is lost and nothing runs together: the key does nothing here.
  return tr;
}

export const CometIndent = Extension.create({
  name: "cometIndent",
  // After the `/` menu (950), whose Tab picks an item, and before the lists' and the code block's own keys.
  priority: 920,
  addGlobalAttributes() {
    return [{
      types: INDENTED,
      attributes: {
        indent: {
          default: 0,
          parseHTML: (element: HTMLElement) => Math.min(DEEPEST_TEXT, Math.max(0, Number.parseInt(element.getAttribute("data-indent") ?? "", 10) || 0)),
          renderHTML: ({ indent }: Record<string, unknown>) => (indent ? { "data-indent": indent, style: `margin-left: ${Number(indent) * 26}px` } : {}),
        },
      },
    }];
  },
  addKeyboardShortcuts() {
    const tab = (way: 1 | -1) => ({ editor }: { editor: Editor }) => {
      // In a table Tab goes from cell to cell; there is nothing before the first one.
      if (inTable(editor.state.selection.$from)) return (way < 0 ? editor.commands.goToPreviousCell() : editor.commands.goToNextCell() || editor.chain().addRowAfter().goToNextCell().run()) || true;
      indentSelection(editor, way);
      // Also when there is no further step: Tab in a note never leaves it for a button.
      return true;
    };
    const run = (make: (state: EditorState) => Transaction | null) => ({ editor }: { editor: Editor }) => {
      if (!make(editor.state)) return false;
      // What a typed sign was just turned into is given back first.
      if (editor.commands.undoInputRule()) return true;
      editor.view.dispatch(make(editor.state)!.scrollIntoView());
      return true;
    };
    const back = run(backAtStart), forward = run(deleteAtEnd);
    return {
      Tab: tab(1), "Shift-Tab": tab(-1),
      Backspace: back, "Mod-Backspace": back, "Shift-Backspace": back, "Alt-Backspace": back,
      Delete: forward, "Mod-Delete": forward, "Alt-Delete": forward,
    };
  },
});
