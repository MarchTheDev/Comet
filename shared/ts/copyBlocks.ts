/**
 * Mind maps, flowcharts and tables that are copied whole. They are copied as
 * the Markdown a file holds, so they can be put into any other document, and
 * where such a text is pasted into a note it is the block again.
 */
import { Extension, type Editor, type JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import { Slice } from "@tiptap/pm/model";
import { NodeSelection, Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { isolateLines, putBlock } from "./noteLines";
import { parseWhiteboard } from "./whiteboard";

const WHOLE = new Set(["mindMap", "flowchart", "table"]);
export const isWhole = (name: string): boolean => WHOLE.has(name);

/** A Markdown table, from its first line on: its columns, or 0 when the text does not begin with one. */
export function tableColumns(text: string): number {
  const rule = /^\s*\|[^\n]*\n[ \t]*(\|(?:[ \t]*:?-+:?[ \t]*\|)+)[ \t]*(?:\r?\n|$)/.exec(text)?.[1];
  return rule ? rule.split("|").length - 2 : 0;
}

/** What was copied last, for an app that may not read the clipboard. */
let last = "";
export const copiedWhole = (): string => last;
export const forgetCopied = (): void => { last = ""; };

export async function copyWhole(text: string): Promise<boolean> {
  last = text;
  try { await navigator.clipboard.writeText(text); return true; } catch {
    globalThis.dispatchEvent?.(new CustomEvent("comet:notice", { detail: "Couldn't copy it." }));
    return false;
  }
}

/** A block of a note as its file holds it, with the footnotes it points at. */
export function blockMarkdown(editor: Editor, node: ProseMirrorNode): string {
  const json = node.toJSON() as JSONContent, { lastChild } = editor.state.doc, ids = new Set<string>();
  node.descendants((inside) => { if (inside.type.name === "footnoteRef") ids.add(String(inside.attrs.id)); });
  const list = lastChild?.type.name === "footnotes" ? (lastChild.toJSON() as JSONContent) : null;
  const notes = list?.content?.filter((note) => ids.has(String(note.attrs?.id))) ?? [];
  return editor.markdown!.serialize({ type: "doc", content: [json, ...(notes.length ? [{ type: "footnotes", attrs: { folded: true }, content: notes }] : [])] }).trim();
}

function readWhole(editor: Editor, text: string, inTable: boolean): Slice | null {
  const board = text.trimStart().startsWith("{") ? parseWhiteboard(text) : null;
  // ponytail: cards of an edgeless are read as one text, so footnotes of two cards under the same number become one.
  const markdown = board ? board.items.filter((item) => item.type === "text" && item.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x).map((item) => item.text.trim()).join("\n\n") : text.trim();
  if (!markdown || !(board || /^```(?:mindmap|mermaid)\b/.test(markdown) || tableColumns(markdown))) return null;
  const { content = [] } = editor.markdown!.parse(markdown), blocks = content.filter((node) => node.type !== "footnotes");
  if (!board && (blocks.length !== 1 || !isWhole(blocks[0].type ?? ""))) return null;
  // The cells of a table go into the cells of another one; anything else a file can't hold in a cell.
  if (inTable && !blocks.every((node) => node.type === "table")) return null;
  return Slice.fromJSON(editor.schema, { content });
}

function tableAround($at: ResolvedPos): boolean {
  for (let depth = $at.depth; depth > 0; depth -= 1) if ($at.node(depth).type.name === "table") return true;
  return false;
}

/** On a line with words such a block goes under it, as one from the / menu does: the editor itself would put its text into the line. */
function putWhole(view: EditorView, { content }: Slice): boolean {
  const blocks: ProseMirrorNode[] = [], tr = view.state.tr;
  content.forEach((node) => blocks.push(node));
  // One between other blocks keeps itself; at an end the editor takes it for a piece of text.
  if (![content.firstChild, content.lastChild].some((node) => node && isWhole(node.type.name)) || tableAround(tr.selection.$from)) return false;
  let placed: number;
  if (tr.selection instanceof NodeSelection && isWhole(tr.selection.node.type.name)) {
    // A graph that is chosen stays: what is pasted goes under it.
    placed = tr.selection.to;
    tr.insert(placed, blocks);
  } else {
    if (!(tr.selection instanceof TextSelection)) return false;
    if (!tr.selection.empty) tr.deleteSelection();
    const { from } = tr.selection, { parent } = tr.doc.resolve(from);
    if (!parent.isTextblock || parent.type.spec.code) return false;
    placed = putBlock(tr, isolateLines(tr, from, from).from, ...blocks);
  }
  const end = placed + content.size;
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(end, tr.doc.content.size)))).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
  return true;
}

let asBlocks = false;
/** Paste words the app read from the clipboard itself, the way the keyboard does it. */
export function pasteWords(view: EditorView, text: string): void {
  asBlocks = true;
  try { view.pasteText(text); } finally { asBlocks = false; }
}

export const CometPasteWhole = Extension.create({
  name: "cometPasteWhole",
  addProseMirrorPlugins() {
    const { editor } = this;
    return [new Plugin({
      props: {
        clipboardTextParser: (text, $at, plain) => {
          if ((plain && !asBlocks) || !editor.markdown) return null as unknown as Slice;
          return readWhole(editor, text, tableAround($at)) as Slice;
        },
        handlePaste: (view, _event, slice) => putWhole(view, slice),
      },
    })];
  },
});
