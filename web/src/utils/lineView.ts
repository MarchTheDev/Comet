/**
 * The Markdown view, line for line.
 *
 * Markdown asks for an empty line between two paragraphs, so a note typed in
 * Write as two lines, with one press of Enter between them, is stored as
 *
 *     first
 *     (empty)
 *     second
 *
 * Shown as it is stored, the Markdown view had an empty line nobody typed, and
 * one press of Enter looked like two. The view now leaves that one empty line
 * out and puts it back when the text is saved, so both views show the same
 * lines and the file stays ordinary Markdown that other apps read correctly.
 *
 * Only the gaps between blocks are changed. Lines that belong together are
 * left exactly as they are: the items of a list, the lines of a quote, a
 * table, a code block, a line break made with two spaces, HTML, and a line of
 * dashes under text (which would turn that text into a heading).
 *
 * `toLineView(fromLineView(text))` is always `text`, so the view never changes
 * under the cursor while someone types in it.
 */

type Kind = "blank" | "code" | "fence" | "list" | "quote" | "table" | "html" | "rule" | "text";

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const LIST = /^\s*(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;
const INDENTED = /^(?: {2,}|\t)\s*\S/;
const QUOTE = /^\s{0,3}>/;
const TABLE = /^\s{0,3}\|/;
/** Dashes, equals signs, bars and colons only: a rule, the underline of a heading, or the second row of a table. */
const RULE = /^\s{0,3}(?:[-=_*|:][-=_*|: \t]*)$/;
/** Tags that start a block of HTML; `<span>`, `<mark>` and the like are part of a line of text. */
const HTML = /^\s{0,3}<(?:!--|\/?(?:address|article|aside|blockquote|body|center|details|dialog|div|dl|dd|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|li|main|nav|ol|p|pre|script|section|style|summary|table|tbody|td|tfoot|th|thead|tr|ul|video|audio)(?:[\s/>]|$))/i;
const BREAK = /(?: {2,}|\\)$/;

function kinds(lines: readonly string[]): Kind[] {
  let fence: { mark: string; size: number } | null = null;
  return lines.map((line) => {
    const hit = FENCE.exec(line);
    if (fence) {
      if (hit && hit[1][0] === fence.mark && hit[1].length >= fence.size && /^\s*(?:`{3,}|~{3,})\s*$/.test(line)) {
        fence = null;
        return "fence";
      }
      return "code";
    }
    if (hit) {
      fence = { mark: hit[1][0], size: hit[1].length };
      return "fence";
    }
    if (!line.trim()) return "blank";
    if (RULE.test(line) && /^\s{0,3}(?:[-=_*|:]\s*){2,}$/.test(line)) return "rule";
    if (LIST.test(line) || INDENTED.test(line)) return "list";
    if (QUOTE.test(line)) return "quote";
    if (TABLE.test(line)) return "table";
    if (HTML.test(line)) return "html";
    return "text";
  });
}

/** Whether the lines on both sides of a gap belong to one block, so the gap is left as it is. */
function together(before: Kind, after: Kind, lineBefore: string): boolean {
  if (before === "code" || after === "code") return true;
  if (before === "fence" && after === "fence") return false;
  if (before === "html" || after === "html") return true;
  if (after === "rule" && (before === "text" || before === "table")) return true;
  if (before === after && (before === "list" || before === "quote" || before === "table")) return true;
  if (before === "table" && after === "rule") return true;
  if (before === "rule" && after === "table") return true;
  if (before === "text" && after === "text" && BREAK.test(lineBefore)) return true;
  return false;
}

function shift(text: string, change: (empty: number) => number): string {
  if (!text.includes("\n")) return text;
  const lines = text.split("\n");
  const kind = kinds(lines);
  const out: string[] = [];
  let last = -1;
  for (let index = 0; index < lines.length; index++) {
    if (kind[index] === "blank") continue;
    if (last === -1) {
      for (let empty = 0; empty < index; empty++) out.push(lines[empty]);
    } else {
      const empty = index - last - 1;
      // An opening fence followed by code, or code followed by the closing one, is inside the block.
      const keep = together(kind[last], kind[index], lines[last]) || (kind[last] === "fence" && kind[index] === "fence" && insideFence(kind, last));
      const wanted = keep ? empty : change(empty);
      // The empty lines already there are kept as typed, spaces and all; one is added or taken at the end.
      for (let at = last + 1; at < index && at - last <= wanted; at++) out.push(lines[at]);
      for (let count = empty; count < wanted; count++) out.push("");
    }
    out.push(lines[index]);
    last = index;
  }
  for (let at = last + 1; at < lines.length; at++) out.push(lines[at]);
  return out.join("\n");
}

/** Whether the fence line at `index` opens a block (an odd one out of the fences so far). */
function insideFence(kind: readonly Kind[], index: number): boolean {
  let fences = 0;
  for (let at = 0; at <= index; at++) if (kind[at] === "fence") fences++;
  return fences % 2 === 1;
}

/** The text of a note as the Markdown view shows it: without the empty line Markdown needs between two blocks. */
export function toLineView(markdown: string): string {
  return shift(markdown, (empty) => Math.max(0, empty - 1));
}

/** The Markdown to store for what was typed in the Markdown view. */
export function fromLineView(text: string): string {
  return shift(text, (empty) => empty + 1);
}
