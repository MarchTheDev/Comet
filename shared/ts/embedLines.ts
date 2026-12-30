/**
 * Where the box of a link stands among the lines of a paragraph.
 *
 * Enter writes the next line of the same paragraph, so a link and the words
 * about it are often one paragraph. The box comes under the link's line and
 * the lines written directly below it. An empty line, or a line with a box of
 * its own, ends them: what follows is under the box. That is also what the
 * Markdown says: a line right below the link is part of its paragraph, and one
 * after an empty line is not.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";

export interface EmbedGroup {
  /** The link's line. */
  line: ProseMirrorNode;
  /** Where the lines above the box end, inside the block. */
  end: number;
}

/** A break is a node when it was typed, and a newline in the text when it was read from a file. */
function linesOf(block: ProseMirrorNode): { from: number; to: number }[] {
  const lines = [{ from: 0, to: block.content.size }];
  const cut = (at: number) => { lines[lines.length - 1].to = at; lines.push({ from: at + 1, to: block.content.size }); };
  block.forEach((child, offset) => {
    if (child.type.name === "hardBreak") cut(offset);
    for (const hit of (child.text ?? "").matchAll(/\n/g)) cut(offset + hit.index);
  });
  return lines;
}

/** The lines of a block that have a box, each with the end of what stands above that box. */
export function embedGroups(block: ProseMirrorNode, hasBox: (line: ProseMirrorNode) => boolean): EmbedGroup[] {
  const lines = linesOf(block), boxed = lines.map(({ from, to }) => to > from && hasBox(block.cut(from, to)));
  return lines.flatMap(({ from, to }, index) => {
    if (!boxed[index]) return [];
    let last = index;
    for (let next = index + 1; next < lines.length && !boxed[next]; next++) {
      // The empty line at the very end is the one being written.
      if (lines[next].to === lines[next].from && next < lines.length - 1) break;
      last = next;
    }
    return [{ line: block.cut(from, to), end: lines[last].to }];
  });
}

/** The place of the box in the document. Between two lines it stands after the break, so the break does not become a line of its own. */
export const boxPlace = (block: ProseMirrorNode, pos: number, end: number): { at: number; side: 1 | -1 } =>
  end === block.content.size ? { at: pos + block.nodeSize, side: 1 } : { at: pos + 2 + end, side: -1 };

const isBreak = (node?: ProseMirrorNode | null) => node?.type.name === "hardBreak";

/** Put the caret on a new line right above or right under the box that stands at `at`. */
export function writeByBox({ schema }: EditorState, tr: Transaction, at: number, where: "above" | "below"): Transaction | null {
  const $at = tr.doc.resolve(at);
  // Between two lines: what is under the box gets a paragraph of its own, so nothing written here moves it.
  if ($at.parent.isTextblock) tr.delete(at - 1, isBreak($at.nodeAfter) ? at + 1 : at).split(at - 1);
  const block = tr.doc.resolve(at).nodeBefore, next = tr.doc.resolve(at).nodeAfter;
  if (!block?.isTextblock) return null;
  if (where === "above") {
    if (block.lastChild && !isBreak(block.lastChild)) tr.insert(at - 1, schema.nodes.hardBreak.create());
    return tr.setSelection(TextSelection.create(tr.doc, tr.doc.resolve(at - 1).end())).scrollIntoView();
  }
  if (next?.type.name !== "paragraph" || next.content.size) tr.insert(at, schema.nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView();
}

/**
 * Enter at the end of a link goes on under its box; Shift+Enter writes the line
 * between the two. Enter on an empty line there leaves for the line under the box.
 */
export const EmbedLines = Extension.create<{ hasBox: (line: ProseMirrorNode) => boolean }>({
  name: "cometEmbedLines",
  // Before the paragraph's own Enter (900), after the menus' (950).
  priority: 920,
  addOptions: () => ({ hasBox: () => false }),
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { empty, $from } = editor.state.selection, block = $from.parent, { hasBox } = this.options;
        if (!empty || block.type.name !== "paragraph") return false;
        // In a list Enter makes the next item, which is under the box as well.
        for (let depth = $from.depth - 1; depth > 0; depth--) if (/^(?:list|task)Item$/.test($from.node(depth).type.name)) return false;
        const line = linesOf(block).find(({ to }) => to === $from.parentOffset);
        if (!line) return false;
        const last = line.to === block.content.size, blank = line.to === line.from;
        if (blank ? !last || !embedGroups(block, hasBox).some(({ end }) => end === line.to) : !hasBox(block.cut(line.from, line.to))) return false;
        return editor.commands.command(({ state, tr }) => {
          if (blank) tr.delete($from.pos - 1, $from.pos);
          return Boolean(writeByBox(state, tr, last ? tr.mapping.map($from.after()) : $from.pos + 1, "below"));
        });
      },
    };
  },
});
