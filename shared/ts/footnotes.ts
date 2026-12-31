/**
 * Footnotes as they are in a file: `word[^1]` where the number stands, and
 * `[^1]: the note` at the end, the way GitHub and Obsidian write them. A note
 * of more than one line goes on with four spaces in front of it.
 *
 * The number that is shown is not the one in the file: the first note in the
 * text is 1, the next is 2, whatever they are called.
 *
 * Only text goes in and out here. How a note shows them is in
 * `footnoteBlocks.ts`, the card a number opens in `footnoteCard.ts`.
 */
export interface Footnote { id: string; text: string }
export interface FootnoteText { body: string; notes: Footnote[]; folded: boolean }

/** A number in the text. */
export const FOOTNOTE_REF = /\[\^([^\]\s[\\^]+)\]/;
const DEFINITION = /^ {0,3}\[\^([^\]\s[\\^]+)\]:[ \t]*(.*)$/;
/** The list is minimized unless this stands before it. A comment, so that no reader of the file shows it. */
const OPEN = "<!-- footnotes: open -->";
/** Written by the first version with footnotes, which opened every other list. */
const CLOSED = "<!-- footnotes: closed -->";
/** A line that begins something of its own, so it doesn't carry on the note above it. */
const OWN_LINE = /^ {0,3}(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|`{3}|~{3}|\||<|-{3,}|\*{3,}|_{3,})/;

/** Take the notes out of a file's text. What is left reads as if they had never been in it. */
export function splitFootnotes(markdown: string): FootnoteText {
  if (!markdown.includes("[^")) return { body: markdown, notes: [], folded: true };
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n"), out: string[] = [], notes: Footnote[] = [], seen = new Set<string>();
  let fence = "", folded = true, justTook = false;
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at], mark = /^\s*(?:>\s?)*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length && /^[\s>]*[`~]+\s*$/.test(line)))) fence = fence ? "" : mark;
    const found = fence || mark ? null : DEFINITION.exec(line);
    if (!found || seen.has(found[1])) {
      if (!fence && (line.trim() === OPEN || line.trim() === CLOSED)) { folded = line.trim() === CLOSED; continue; }
      out.push(line);
      justTook = false;
      continue;
    }
    const text = [found[2]];
    let next = at + 1;
    for (let end = next; end < lines.length; end += 1) {
      if (!lines[end].trim()) continue;
      const inside = /^(?: {4}|\t)/.test(lines[end]), goesOn = end === next && lines[end - 1].trim() && !DEFINITION.test(lines[end]) && !OWN_LINE.test(lines[end]) && lines[end].trim() !== OPEN && lines[end].trim() !== CLOSED;
      if (!inside && !goesOn) break;
      for (; next <= end; next += 1) text.push(lines[next].replace(/^(?: {1,4}|\t)/, ""));
    }
    seen.add(found[1]);
    notes.push({ id: found[1], text: text.join("\n").trimEnd() });
    // The empty line in front of the notes goes with them.
    if (!justTook && !out[out.length - 1]?.trim()) out.pop();
    justTook = true;
    at = next - 1;
    if (!lines.slice(next).some((rest) => rest.trim())) break;
  }
  return { body: out.join("\n"), notes, folded };
}

/** The notes as they stand at the end of the file. */
export function writeFootnotes(notes: readonly Footnote[], folded = true): string {
  const written = notes.map(({ id, text }) => `[^${id}]: ${text.trim().split("\n").map((line, index) => (index && line.trim() ? `    ${line}` : line.trimEnd())).join("\n")}`.trimEnd());
  return [...(!folded && written.length ? [OPEN] : []), ...written].join("\n");
}

/** Every number in a text that has a note, in the order they are met. */
export function refsIn(text: string, has: (id: string) => boolean): string[] {
  return [...new Set([...text.matchAll(new RegExp(FOOTNOTE_REF, "g"))].map((hit) => hit[1]).filter(has))];
}

/** The notes in the order their numbers are met; one that is not pointed at comes last. */
export function inOrder<Note>(order: readonly string[], notes: readonly Note[], idOf: (note: Note) => string): Note[] {
  const place = (note: Note) => { const at = order.indexOf(idOf(note)); return at < 0 ? order.length : at; };
  return [...notes].sort((a, b) => place(a) - place(b));
}

/** A name no note has yet. */
export function freshFootnote(taken: Iterable<string>): string {
  return String(Math.max(0, ...[...taken].map((id) => (/^\d{1,9}$/.test(id) ? Number(id) : 0))) + 1);
}

// --- in a mind map or a flowchart ------------------------------------------------

/** Mermaid passes over what begins with this, so its notes stand behind it. */
const REMARK = "%% ";
const UNDER = /^(?:\[\^[^\]\s[\\^]+\]:|<!-- footnotes: (?:open|closed) -->)/;
const REMARKED = /^[ \t]*%%[ \t]+(?:\[\^[^\]\s[\\^]+\]:|<!-- footnotes: (?:open|closed) -->)/;

/** The notes at the end of a graph's text: as they are in a mind map's outline, as remarks in Mermaid. */
export function splitGraphFootnotes(source: string, mermaid: boolean): FootnoteText {
  // Branches stand further in than these, except the first, which is the centre.
  const lines = source.replace(/\r\n?/g, "\n").split("\n"), at = lines.findIndex((line, index) => (mermaid ? REMARKED : UNDER).test(line) && (mermaid || index > 0));
  if (at < 0) return { body: source, notes: [], folded: true };
  let end = mermaid ? at : lines.length;
  while (end < lines.length && /^[ \t]*%%(?![ \t]*comet[ \t])/.test(lines[end])) end += 1;
  const { notes, folded } = splitFootnotes(lines.slice(at, end).map((line) => (mermaid ? line.replace(/^[ \t]*%% ?/, "") : line)).join("\n"));
  return { body: [...lines.slice(0, at), ...lines.slice(end)].join("\n"), notes, folded };
}

/** A graph's text with its notes, in the order of their numbers. One that no number points at any more is left out. */
export function joinGraphFootnotes(body: string, notes: readonly Footnote[], folded: boolean, mermaid: boolean): string {
  const order = refsIn(body, (id) => notes.some((note) => note.id === id));
  const written = writeFootnotes(inOrder(order, notes.filter((note) => order.includes(note.id)), (note) => note.id), folded);
  return written ? `${body}\n${mermaid ? written.split("\n").map((line) => (REMARK + line).trimEnd()).join("\n") : written}` : body;
}

/** Words without their numbers, for a name or a title. */
export const withoutRefs = (text: string): string => text.replace(new RegExp(FOOTNOTE_REF, "g"), "").replace(/ {2,}/g, " ").trim();
