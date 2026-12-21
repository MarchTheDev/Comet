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

/** In a few words, the look that was copied: "bold, italic", or "plain text". */
export function describeFormat(format: CopiedFormat): string {
  const names: string[] = [];
  for (const mark of format) {
    const name = mark.type.name;
    if (name === "bold" || name === "italic" || name === "highlight") names.push(name);
    else if (name === "underline") names.push("underlined");
    else if (name === "strike") names.push("struck through");
    else if (name === "textStyle") {
      if (mark.attrs.color) names.push("coloured");
      if (mark.attrs.fontSize) names.push("sized");
    }
  }
  return names.length ? [...new Set(names)].join(", ") : "plain text";
}

/** The word at a place in the text, for putting a look on a word with one click. */
export function wordRangeAt(editor: Editor, pos: number): { from: number; to: number } | null {
  const { doc } = editor.state;
  if (pos < 0 || pos > doc.content.size) return null;
  const $pos = doc.resolve(pos);
  const block = $pos.parent;
  if (!block.isTextblock || block.type.spec.code) return null;
  const text = block.textBetween(0, block.content.size, undefined, "\ufffc");
  const inWord = (index: number) => index >= 0 && index < text.length && /[\p{L}\p{N}_'’-]/u.test(text[index]);
  let start = $pos.parentOffset;
  let end = $pos.parentOffset;
  while (inWord(start - 1)) start -= 1;
  while (inWord(end)) end += 1;
  if (end <= start) return null;
  return { from: $pos.start() + start, to: $pos.start() + end };
}

/**
 * What kind of line the text is, in Markdown terms: a heading (`#`), a dot,
 * number or check box of a list (`-`, `1.`, `- [ ]`), a quote (`>`).
 * Plain text has none of these.
 */
export interface CopiedBlock {
  heading: number;
  list: "bullet" | "ordered" | "task" | null;
  quote: boolean;
}

const LISTS: Record<string, CopiedBlock["list"]> = { bulletList: "bullet", orderedList: "ordered", taskList: "task" };

function blockAt(editor: Editor, pos: number): CopiedBlock | null {
  const { doc } = editor.state;
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  if ($pos.parent.type.spec.code) return null;
  const block: CopiedBlock = { heading: 0, list: null, quote: false };
  if ($pos.parent.type.name === "heading") block.heading = Number($pos.parent.attrs.level) || 1;
  for (let depth = $pos.depth; depth > 0; depth--) {
    const name = $pos.node(depth).type.name;
    // The list the line itself is in; a list around that one does not change what the line is.
    if (!block.list && LISTS[name]) block.list = LISTS[name];
    if (name === "blockquote") block.quote = true;
  }
  return block;
}

/** The kind of line at the start of the selection, or at the cursor. */
export function copyBlockFormat(editor: Editor): CopiedBlock {
  return blockAt(editor, editor.state.selection.from) ?? { heading: 0, list: null, quote: false };
}

const isPlain = (block: CopiedBlock) => !block.heading && !block.list && !block.quote;
const sameBlock = (a: CopiedBlock, b: CopiedBlock) => a.heading === b.heading && a.list === b.list && a.quote === b.quote;

/** "heading 2, bold": the copied look and kind of line in a few words. */
export function describeCopied(format: CopiedFormat, block?: CopiedBlock | null): string {
  const kinds: string[] = [];
  if (block?.heading) kinds.push(`heading ${block.heading}`);
  if (block?.list) kinds.push(block.list === "bullet" ? "dotted list" : block.list === "ordered" ? "numbered list" : "check list");
  if (block?.quote) kinds.push("quote");
  const look = describeFormat(format);
  return kinds.length ? (look === "plain text" ? kinds.join(", ") : `${kinds.join(", ")}, ${look}`) : look;
}

/**
 * Give the selected text the copied look, replacing whatever look it had.
 * Links and code in it stay as they are. Returns whether anything was selected.
 * With `range`, that stretch of text gets the look instead of the selection.
 *
 * With `block`, the lines the text is on also become the copied kind of line:
 * a heading, a list, a quote. Copying from plain text leaves the kind of line
 * alone, so colouring a word in a heading does not undo the heading.
 */
export function applyFormat(editor: Editor, format: CopiedFormat, range?: { from: number; to: number }, block?: CopiedBlock | null): boolean {
  const { state } = editor;
  const { from, to } = range ?? state.selection;
  if (from >= to) return false;
  const setLook = ({ tr }: { tr: typeof state.tr }) => {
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
    return true;
  };
  const now = blockAt(editor, from);
  if (!block || isPlain(block) || !now || sameBlock(now, block)) {
    const tr = state.tr;
    setLook({ tr });
    editor.view.dispatch(tr.scrollIntoView());
    return true;
  }
  // One step, so one undo takes back both the look and the kind of line.
  let chain = editor.chain().command(setLook).setTextSelection({ from, to }).clearNodes();
  if (block.heading) chain = chain.setHeading({ level: Math.min(6, Math.max(1, block.heading)) as 1 | 2 | 3 | 4 | 5 | 6 });
  if (block.list === "bullet") chain = chain.toggleBulletList();
  else if (block.list === "ordered") chain = chain.toggleOrderedList();
  else if (block.list === "task") chain = chain.toggleTaskList();
  if (block.quote) chain = chain.setBlockquote();
  if (!chain.scrollIntoView().run()) {
    const tr = editor.state.tr;
    setLook({ tr });
    editor.view.dispatch(tr.scrollIntoView());
  }
  return true;
}
