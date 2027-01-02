/**
 * What the pads of the gamepad do to a note: move the caret or an end of the
 * selection, and move, indent or remove the block the caret is in. A block is
 * what one line of the file is: a paragraph, a heading, an item of a list.
 */
import type { Editor } from "@tiptap/core";
import { Fragment, type Node as DocNode, type ResolvedPos } from "@tiptap/pm/model";
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { crossWordEdge } from "../../shared/ts/calloutBlocks";
import { copiedWhole, forgetCopied, pasteWords } from "../../shared/ts/copyBlocks";
import { indentSelection } from "../../shared/ts/noteIndent";

export type Direction = "up" | "down" | "left" | "right";
const ITEMS = new Set(["listItem", "taskItem"]);

/** The way from the middle of a pad to a finger on it: the nearest of the four. */
export const directionOf = (x: number, y: number): Direction => (Math.abs(x) > Math.abs(y) ? (x < 0 ? "left" : "right") : y < 0 ? "up" : "down");

/**
 * Move the caret, or only one end of the selection, by a letter or a line.
 * The browser knows best where a line ends and what one letter is, so it is
 * asked; where it can't tell (past a picture, say), the next place to write is taken.
 */
export function step(view: EditorView, direction: Direction, end: "both" | "anchor" | "head" = "both"): void {
  if (!view.hasFocus()) view.focus();
  const across = end === "both" && (direction === "left" || direction === "right") ? crossWordEdge(view.state, direction) : null;
  if (across) { view.dispatch(across); return; }
  const { selection, doc } = view.state;
  const back = direction === "up" || direction === "left", line = direction === "up" || direction === "down";
  let anchor = selection.anchor, head = selection.head;
  const dom = view.dom.ownerDocument.getSelection();
  if (dom?.anchorNode && dom.focusNode && view.dom.contains(dom.anchorNode) && typeof dom.modify === "function") {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = dom;
    if (end === "anchor") dom.setBaseAndExtent(focusNode, focusOffset, anchorNode, anchorOffset);
    dom.modify(end === "both" ? "move" : "extend", line ? (back ? "backward" : "forward") : direction, line ? "line" : "character");
    const moved = dom.focusNode && view.dom.contains(dom.focusNode) ? view.posAtDOM(dom.focusNode, dom.focusOffset) : -1;
    if (moved >= 0) { if (end !== "head") anchor = moved; if (end !== "anchor") head = moved; }
  }
  if (anchor === selection.anchor && head === selection.head) {
    const from = doc.resolve(end === "anchor" ? anchor : head);
    const at = from.pos + (back ? -1 : 1);
    const near = !line && from.parent.isTextblock && at >= from.start() && at <= from.end() ? at
      : from.depth ? Selection.findFrom(doc.resolve(back ? from.before() : from.after()), back ? -1 : 1, true)?.head : undefined;
    if (near === undefined) return;
    if (end !== "head") anchor = near;
    if (end !== "anchor") head = near;
  }
  view.dispatch(view.state.tr.setSelection(TextSelection.between(doc.resolve(anchor), doc.resolve(head))).scrollIntoView());
}

/** How deep the block lies that the caret is in; 0 when there is none. */
function unitDepth($at: ResolvedPos): number {
  for (let depth = $at.depth; depth > 0; depth -= 1) if (ITEMS.has($at.node(depth).type.name) || (["doc", "blockquote", "callout"].includes($at.node(depth - 1).type.name) && $at.node(depth).type.name !== "calloutTitle")) return depth;
  return 0;
}
/** The caret's block selected, for the menu of the selection. */
export function selectUnit(state: EditorState): Transaction {
  const { $head } = state.selection, depth = unitDepth($head);
  return depth ? state.tr.setSelection(TextSelection.between(state.doc.resolve($head.start(depth)), state.doc.resolve($head.end(depth)))) : state.tr;
}
export function removeUnit(state: EditorState): Transaction {
  const { $head } = state.selection, depth = unitDepth($head);
  if (!depth) return state.tr;
  const from = $head.before(depth), tr = state.tr.deleteRange(from, $head.after(depth));
  return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size)))).scrollIntoView();
}

/**
 * Move the caret's block up (-1) or down (1) past its neighbour. At the edge
 * of its list or quote it leaves it on that side: a nested item goes beside
 * the item it was in, and the item of an outer list goes past what stands
 * next to the list. Null when there is nothing further that way.
 */
export function moveUnit(state: EditorState, way: -1 | 1): Transaction | null {
  const { $head } = state.selection, depth = unitDepth($head);
  if (!depth) return null;
  const unit = $head.node(depth), parent = $head.node(depth - 1), index = $head.index(depth - 1), within = $head.pos - $head.before(depth);
  /** In the order of the page, with `first` the one that comes before when going up. */
  const inOrder = (first: Array<DocNode | null>) => (way < 0 ? first : [...first].reverse()).filter((node): node is DocNode => node !== null);
  /** Put `nodes` where the children `from` up to and with `to` of the node at `at` are; the caret stays in `moved`. */
  const put = (at: number, from: number, to: number, nodes: DocNode[], moved = unit) => {
    const box = $head.node(at);
    let start = $head.start(at), end = start;
    for (let child = 0; child <= to; child += 1) { if (child < from) start += box.child(child).nodeSize; end += box.child(child).nodeSize; }
    const tr = state.tr.replaceWith(start, end, Fragment.fromArray(nodes));
    let place = -1;
    tr.doc.descendants((node, pos) => { if (node === moved) place = pos; return place < 0; });
    return place < 0 ? tr : tr.setSelection(Selection.near(tr.doc.resolve(place + within))).scrollIntoView();
  };
  const past = (at: number, child: number, nodes: Array<DocNode | null>, reach = 1, moved = unit) => put(at, way < 0 ? child - reach : child, way < 0 ? child : child + reach, inOrder(nodes), moved);

  // The title of a callout is no neighbour: its text stays under it.
  const near = (box: DocNode, at: number) => { const node = box.maybeChild(at); return node?.type.name === "calloutTitle" ? null : node; };
  const beside = near(parent, index + way);
  if (beside) return past(depth - 1, index, [unit, beside]);

  const left: DocNode[] = [];
  parent.forEach((node, _, at) => { if (at !== index) left.push(node); });
  const rest = left.length ? parent.copy(Fragment.fromArray(left)) : null;
  // What leaves, as it stands outside; and the node it leaves, with where that lies.
  let leaving = unit, box = depth - 1, remains = rest;
  if (ITEMS.has(unit.type.name)) {
    leaving = parent.copy(Fragment.from(unit));
    const outer = $head.node(depth - 2), at = $head.index(depth - 2);
    if (ITEMS.has(outer.type.name)) {
      const moved = outer.type.create(outer.type === unit.type ? unit.attrs : null, unit.content);
      return past(depth - 3, $head.index(depth - 3), [moved, outer.copy(rest ? outer.content.replaceChild(at, rest) : outer.content.cut(0, outer.content.size - parent.nodeSize))], 0, moved);
    }
    const next = near(outer, at + way);
    if (next?.type === parent.type) {
      const items: DocNode[] = [];
      next.forEach((node) => items.push(node));
      items.splice(way < 0 ? items.length - 1 : 1, 0, unit);
      return past(depth - 2, at, [next.copy(Fragment.fromArray(way < 0 ? [...items, ...left] : [...left, ...items]))]);
    }
    if (next) {
      const beyond = near(outer, at + 2 * way);
      return beyond?.type === parent.type
        ? past(depth - 2, at, [beyond.copy(way < 0 ? beyond.content.addToEnd(unit) : beyond.content.addToStart(unit)), next, rest], 2)
        : past(depth - 2, at, [leaving, next, rest]);
    }
    if (outer.type.name !== "blockquote") return null;
    box = depth - 2;
    remains = rest ? outer.copy(outer.content.replaceChild(at, rest)) : outer.childCount > 1 ? outer.copy(way < 0 ? outer.content.cut(parent.nodeSize) : outer.content.cut(0, outer.content.size - parent.nodeSize)) : null;
  }
  return $head.node(box).type.name === "blockquote" ? past(box - 1, $head.index(box - 1), [leaving, remains], 0) : null;
}

/** One step in or out, the way Tab does it. */
export function indent(editor: Editor, way: -1 | 1): void {
  editor.commands.focus();
  indentSelection(editor, way);
}

/** Copied here last, for when the clipboard may not be read, and so that a block is pasted as the block it was. */
let held: { text: string; slice: ReturnType<Selection["content"]> } | null = null;
export function copy(view: EditorView, cut = false): void {
  const { selection } = view.state;
  if (selection.empty) return;
  forgetCopied();
  held = { text: view.serializeForClipboard(selection.content()).text, slice: selection.content() };
  view.focus();
  view.dom.ownerDocument.execCommand(cut ? "cut" : "copy");
}
/** What is on the clipboard. Where that may not be read, the mind map, flowchart or table copied last. */
export const clipboardWords = async (): Promise<string | undefined> => await (navigator.clipboard?.readText?.() ?? Promise.resolve(undefined)).catch(() => undefined) ?? (copiedWhole() || undefined);
export async function paste(view: EditorView): Promise<void> {
  const text = await clipboardWords();
  if (view.isDestroyed) return;
  if (held && (text === undefined || text === held.text)) view.dispatch(view.state.tr.replaceSelection(held.slice).scrollIntoView());
  else if (text) pasteWords(view, text);
  view.focus();
}
