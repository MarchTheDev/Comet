import type { Editor } from "@tiptap/core";
import type { Mark } from "@tiptap/pm/model";

/** The look of some text: bold, italic, underline, strike, highlight, colour, size. */
export type CopiedFormat = readonly Mark[];

/** Marks that are a look. A link or inline code says what the text is, so it is not copied. */
const LOOK_MARKS = new Set(["bold", "italic", "underline", "strike", "highlight", "textStyle"]);

/** The look of the text at the start of the selection, or at the cursor. */
export function copyFormat(editor: Editor): CopiedFormat {
  const { state } = editor;
  const { from, empty, $from } = state.selection;
  let marks: readonly Mark[];
  if (empty) marks = state.storedMarks ?? $from.marks();
  else {
    // The first letter chosen, not the one before it.
    const node = state.doc.nodeAt(from);
    marks = node?.isText ? node.marks : state.doc.resolve(Math.min(from + 1, state.doc.content.size)).marks();
  }
  return marks.filter((mark) => LOOK_MARKS.has(mark.type.name));
}

/**
 * Give the selected text the copied look, replacing whatever look it had.
 * Links and code in it stay as they are. Returns whether anything was selected.
 */
export function applyFormat(editor: Editor, format: CopiedFormat): boolean {
  const { state } = editor;
  const { from, to, empty } = state.selection;
  if (empty) return false;
  const tr = state.tr;
  for (const name of LOOK_MARKS) {
    const type = state.schema.marks[name];
    if (type) tr.removeMark(from, to, type);
  }
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || node.marks.some((mark) => mark.type.spec.code)) return;
    const start = Math.max(from, pos);
    const end = Math.min(to, pos + node.nodeSize);
    for (const mark of format) if (state.schema.marks[mark.type.name]) tr.addMark(start, end, mark);
  });
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}
