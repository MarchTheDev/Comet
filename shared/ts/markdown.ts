/**
 * Comet note parsing: a small, safe Markdown subset rendered as plain data
 * structures rather than into HTML, so the editor and the preview can never
 * disagree about what a note says.
 *
 * This file is shared. The desktop app tidies a note's text, counts its words
 * and ticks its tasks with it; Comet Mobile also draws a note from what
 * `parseBlocks` makes of it. A change here changes both apps.
 */

import { splitFootnotes } from "./footnotes";

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "br" }
  | { kind: "strong"; text: string }
  | { kind: "strongEm"; text: string }
  | { kind: "em"; text: string }
  | { kind: "underline"; text: string }
  | { kind: "strike"; text: string }
  | { kind: "spoiler"; text: string }
  | { kind: "code"; text: string }
  | { kind: "link"; text: string; href: string }
  /** The number of a footnote. It is no word of the text, so it has none. */
  | { kind: "footnote"; text: ""; id: string };

export interface ListItem {
  inlines: Inline[];
  /** A `- [ ]` line, which is drawn as a checkbox rather than a dot. */
  box?: boolean;
  done?: boolean;
  /** The number a `3.` line was written with, kept so it stays that number. */
  number?: number;
}

export type Block =
  | { kind: "blank" }
  | { kind: "p"; inlines: Inline[]; align?: "left" | "center" | "right" | "justify" }
  | { kind: "h"; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: Inline[]; align?: "left" | "center" | "right" | "justify" }
  | { kind: "ul"; items: ListItem[] }
  | { kind: "ol"; items: ListItem[] }
  | { kind: "quote"; inlines: Inline[] }
  /** `options` is what stands after the language in the first line of the fence. */
  | { kind: "code"; text: string; language: string; options?: string }
  | { kind: "rule" }
  | { kind: "table"; header: Inline[][]; rows: Inline[][][]; align: Array<"left" | "center" | "right" | null> };

const HEADING = /^(#{1,4})\s+(.*)$/;
const BULLET = /^[-*+]\s+(.*)$/;
const NUMBERED = /^(\d+)[.)]\s+(.*)$/;
const CHECK = /^\[([ xX])\]\s+(.*)$/;
const RULE = /^(---+|\*\*\*+|___+)$/;
const QUOTE = /^(>{1,3})\s?(.*)$/;
const TABLE_SEPARATOR_CELL = /^:?-{1,}:?$/;

/** The cells of one table line: outer pipes dropped, `\|` kept as a literal pipe inside its cell. */
function splitTableCells(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\\" && text[i + 1] === "|") { current += "|"; i += 1; continue; }
    if (text[i] === "|") { cells.push(current.trim()); current = ""; continue; }
    current += text[i];
  }
  cells.push(current.trim());
  return cells;
}

function tableAlign(cell: string): "left" | "center" | "right" | null {
  if (!TABLE_SEPARATOR_CELL.test(cell)) return null;
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  return left && right ? "center" : right ? "right" : left ? "left" : null;
}

/** Is the second line the `| --- | --- |` divider that makes the first a table header? Returns its alignments when it is. */
function tableDivider(line: string | undefined, width: number): Array<"left" | "center" | "right" | null> | null {
  if (line === undefined || !line.includes("-")) return null;
  const cells = splitTableCells(line);
  if (cells.length !== width || cells.some((cell) => !TABLE_SEPARATOR_CELL.test(cell))) return null;
  return cells.map(tableAlign);
}

/** Markdown markers that are common in Discord messages, ordered longest first. */
const TOKEN =
  /(\[\^[^\]\s[\\^]+\](?!\()|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\|\|[^|]+\|\||\*[^*\n]+\*|_[^_\n]+_|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|<https?:\/\/[^>\s]+>|https?:\/\/[^\s<>]+)/gi;

/** The lines of a note, grouped into the blocks they make. Its footnotes are not among them (`splitFootnotes`). */
export function parseBlocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = splitFootnotes(text).body.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  let fenced: { language: string; options?: string; lines: string[] } | null = null;
  let quoteAll = false;

  const flush = () => {
    if (paragraph.length === 0) return;
    out.push({ kind: "p", inlines: parseLines(paragraph) });
    paragraph = [];
  };

  const appendQuoteLine = (line: string) => {
    const last = out[out.length - 1];
    if (last?.kind === "quote") last.inlines.push({ kind: "br" }, ...parseInline(line));
    else out.push({ kind: "quote", inlines: parseInline(line) });
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const raw = lines[lineIndex];
    const trimmed = raw.trim();

    if (fenced) {
      if (/^```\s*$/.test(trimmed)) {
        out.push({ kind: "code", text: fenced.lines.join("\n"), language: fenced.language, ...(fenced.options ? { options: fenced.options } : {}) });
        fenced = null;
      } else {
        fenced.lines.push(raw);
      }
      continue;
    }

    if (/^```/.test(trimmed)) {
      flush();
      const [language = "", ...options] = trimmed.slice(3).trim().split(/\s+/);
      fenced = { language, options: options.join(" "), lines: [] };
      quoteAll = false;
      continue;
    }

    if (trimmed === "") {
      flush();
      quoteAll = false;
      out.push({ kind: "blank" });
      continue;
    }

    // `>>>` quotes every following line up to the next blank.
    if (quoteAll && !QUOTE.test(trimmed)) {
      flush();
      appendQuoteLine(raw.trimEnd());
      continue;
    }

    // An aligned paragraph or heading, written as `<p style="text-align:…">`
    // (the editor's one piece of block HTML). It may run over several lines
    // up to its closing tag.
    const rawBlock = /^<(p|h[1-6])(\s[^>]*)?>(.*)$/i.exec(trimmed);
    if (rawBlock) {
      const tag = rawBlock[1].toLowerCase();
      const alignMatch = /text-align\s*:\s*(left|center|right|justify)/i.exec(rawBlock[2] ?? "");
      const align = alignMatch ? (alignMatch[1].toLowerCase() as "left" | "center" | "right" | "justify") : undefined;
      let body = rawBlock[3];
      let consumed = lineIndex;
      let close = new RegExp(`</${tag}>\\s*$`, "i").exec(body);
      while (!close && consumed + 1 < lines.length) {
        consumed += 1;
        body = `${body}\n${lines[consumed]}`;
        close = new RegExp(`</${tag}>\\s*$`, "i").exec(body);
      }
      if (close) {
        flush();
        quoteAll = false;
        const inner = body.slice(0, close.index);
        const inlines = parseLines(inner.split("\n"));
        if (tag === "p") out.push({ kind: "p", inlines, ...(align ? { align } : {}) });
        else out.push({ kind: "h", level: Number(tag.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6, inlines, ...(align ? { align } : {}) });
        lineIndex = consumed;
        continue;
      }
    }

    const heading = HEADING.exec(trimmed);
    if (heading) {
      flush();
      quoteAll = false;
      out.push({ kind: "h", level: heading[1].length as 1 | 2 | 3 | 4, inlines: parseInline(heading[2].replace(/^\[![^\][]+\]\s+(?=\S)/, "")) });
      continue;
    }

    if (RULE.test(trimmed)) {
      flush();
      quoteAll = false;
      out.push({ kind: "rule" });
      continue;
    }

    // A table: a line carrying pipes, then a divider row of dashes. The
    // first line is the header, the divider gives each column its alignment,
    // and every following pipe line is a row (padded or trimmed to width).
    if (trimmed.includes("|")) {
      const headerCells = splitTableCells(trimmed);
      const align = tableDivider(lines[lineIndex + 1], headerCells.length);
      if (align) {
        flush();
        quoteAll = false;
        const width = headerCells.length;
        const rows: Inline[][][] = [];
        let next = lineIndex + 2;
        while (next < lines.length && lines[next].trim().includes("|") && lines[next].trim() !== "") {
          const cells = splitTableCells(lines[next].trim());
          while (cells.length < width) cells.push("");
          rows.push(cells.slice(0, width).map((cell) => parseInline(cell)));
          next += 1;
        }
        out.push({ kind: "table", header: headerCells.map((cell) => parseInline(cell)), rows, align });
        lineIndex = next - 1;
        continue;
      }
    }

    const quote = QUOTE.exec(trimmed);
    if (quote) {
      flush();
      appendQuoteLine(quote[2]);
      quoteAll = quoteAll || quote[1].length === 3;
      continue;
    }

    const bullet = BULLET.exec(trimmed);
    if (bullet) {
      flush();
      quoteAll = false;
      const box = CHECK.exec(bullet[1]);
      const item: ListItem = box
        ? { box: true, done: box[1].toLowerCase() === "x", inlines: parseInline(box[2]) }
        : { inlines: parseInline(bullet[1]) };
      const last = out[out.length - 1];
      if (last?.kind === "ul") last.items.push(item);
      else out.push({ kind: "ul", items: [item] });
      continue;
    }

    const numbered = NUMBERED.exec(trimmed);
    if (numbered) {
      flush();
      quoteAll = false;
      const item: ListItem = { inlines: parseInline(numbered[2]), number: Number.parseInt(numbered[1], 10) };
      const last = out[out.length - 1];
      if (last?.kind === "ol") last.items.push(item);
      else out.push({ kind: "ol", items: [item] });
      continue;
    }

    quoteAll = false;
    paragraph.push(raw.trimEnd());
  }

  flush();
  if (fenced) out.push({ kind: "code", text: fenced.lines.join("\n"), language: fenced.language, ...(fenced.options ? { options: fenced.options } : {}) });
  return out;
}

/** Toggle the Nth `- [ ]` / `- [x]` task item outside fenced code blocks. */
export function toggleMarkdownTask(markdown: string, taskIndex: number): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let inFence = false;
  let seen = 0;
  return lines.map((line) => {
    const trimmed = line.trim();
    if (inFence) {
      if (/^```\s*$/.test(trimmed)) inFence = false;
      return line;
    }
    if (/^```/.test(trimmed)) {
      inFence = true;
      return line;
    }
    const match = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/.exec(line);
    if (!match) return line;
    if (seen++ !== taskIndex) return line;
    return `${match[1]}${match[2].toLowerCase() === "x" ? " " : "x"}${match[3]}`;
  }).join("\n");
}

/** One line's worth of Discord-style inline formatting. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  for (const piece of text.split(TOKEN).filter((part) => part !== "")) {
    const footnote = /^\[\^([^\]]+)\]$/.exec(piece);
    if (footnote) {
      out.push({ kind: "footnote", text: "", id: footnote[1] });
      continue;
    }
    const both = /^\*\*\*(.+)\*\*\*$/.exec(piece);
    if (both) {
      out.push({ kind: "strongEm", text: both[1] });
      continue;
    }
    const bold = /^\*\*(.+)\*\*$/.exec(piece);
    if (bold) {
      out.push({ kind: "strong", text: bold[1] });
      continue;
    }
    const underline = /^__([\s\S]+?)__$/.exec(piece);
    if (underline) {
      out.push({ kind: "underline", text: underline[1] });
      continue;
    }
    const strike = /^~~(.+)~~$/.exec(piece);
    if (strike) {
      out.push({ kind: "strike", text: strike[1] });
      continue;
    }
    const spoiler = /^\|\|(.+)\|\|$/.exec(piece);
    if (spoiler) {
      out.push({ kind: "spoiler", text: spoiler[1] });
      continue;
    }
    const italic = /^(\*|_)(.+)\1$/.exec(piece);
    if (italic) {
      out.push({ kind: "em", text: italic[2] });
      continue;
    }
    const code = /^`(.+)`$/.exec(piece);
    if (code) {
      out.push({ kind: "code", text: code[1] });
      continue;
    }
    const link = /^\[([^\]]+)\]\(((?:https?:\/\/|steam:\/\/|file:\/\/)[^)\s]+|%[^)\s%]+%[^)\s]*|[A-Za-z]:[\\/][^)\s]*|~\/[^)\s]*|\/(?:Users|home|Volumes|Applications|Library|System|private|mnt|media|tmp|var|etc|opt|usr|srv|root)(?:\/[^)\s]*)?)\)$/i.exec(piece);
    if (link) {
      out.push({ kind: "link", text: link[1], href: link[2] });
      continue;
    }
    const autolink = /^<(https?:\/\/[^>\s]+)>$/i.exec(piece);
    if (autolink) {
      out.push({ kind: "link", text: autolink[1], href: autolink[1] });
      continue;
    }
    const url = /^(https?:\/\/[^\s<>]+)$/i.exec(piece);
    if (url) {
      const href = url[1].replace(/[.,!?;:]+$/, "");
      const trailing = url[1].slice(href.length);
      if (href) out.push({ kind: "link", text: href, href });
      if (trailing) out.push({ kind: "text", text: trailing });
      continue;
    }
    out.push({ kind: "text", text: piece });
  }
  return out;
}

const NBSP_BLANK_LINE = /^[ \t]*(?:&(?:amp;)*nbsp;|&#160;|&#xa0;|\u00a0)[ \t]*$/i;

/**
 * Tidy what the editor writes, outside fenced code blocks:
 *
 * - blank-line `&nbsp;` / `&amp;nbsp;` artifacts go, so the source never
 *   gathers entity noise;
 * - a space left at the end of a line goes. Typing "word " and then Enter left
 *   that space in the file, where only the Markdown view showed it. Exactly two
 *   spaces are kept where they mean something: a line break (Shift+Enter) in
 *   front of more text of the same paragraph.
 */
export function cleanNoteMarkdown(markdown: string): string {
  if (!markdown || !/(?:nbsp|&#160;|&#xa0;|\u00a0|[ \t]$)/im.test(markdown)) return markdown;
  const lines = markdown.split("\n");
  let fence: "`" | "~" | null = null;
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceHit = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceHit) {
      const ch = fenceHit[1][0] as "`" | "~";
      const len = fenceHit[1].length;
      if (!fence) {
        fence = ch;
        fenceLen = len;
      } else if (ch === fence && len >= fenceLen && /^\s*(?:`{3,}|~{3,})\s*$/.test(line)) {
        fence = null;
        fenceLen = 0;
      }
      continue;
    }
    if (fence) continue;
    if (NBSP_BLANK_LINE.test(line)) {
      lines[i] = "";
      continue;
    }
    const trailing = /[ \t]+$/.exec(line);
    if (!trailing) continue;
    const body = line.slice(0, trailing.index);
    // Four spaces of indent make a code block; its lines are left as written.
    if (/^(?: {4}|\t)/.test(line) && body.trim()) continue;
    const next = lines[i + 1];
    const breaksLine =
      trailing[0].length >= 2 && !trailing[0].includes("\t") && body.trim() !== "" && next !== undefined && next.trim() !== "" &&
      !/^\s*(?:`{3,}|~{3,})/.test(next);
    lines[i] = breaksLine ? `${body}  ` : body;
  }
  return lines.join("\n");
}

/** Count note words without counting Markdown syntax, HTML entities, or link destinations. */
export function countWords(markdown: string): number {
  const text = cleanNoteMarkdown(markdown)
    .replace(/&(?:amp;)*(?:nbsp|#160|#xa0);/gi, " ")
    .replace(/\u00a0/g, " ")
    .replace(/<\/?(?:span|mark|u|br)\b[^>]*>/gi, " ")
    .replace(/\[\^[^\]\s[\\^]+\]:?/g, " ")
    .replace(/\[![^\][]+\](?:[+-](?=\s|$))?(?!\()/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/^\s*[-*+]\s+\[[ xX]\](?=\s|$)/gm, " ")
    .replace(/^\s*\d+[.)]\s+/gm, " ")
    .replace(/^\s*(?:`{3,}|~{3,})[^\n]*/gm, " ");
  return (text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

/** The plain text of a run of inlines, used for headings and list labels. */
export function inlineText(inlines: Inline[]): string {
  return inlines
    .map((x) => (x.kind === "br" ? "" : x.text))
    .join("");
}

/** Lines of one paragraph, with the line breaks the player typed kept. */
function parseLines(lines: string[]): Inline[] {
  const out: Inline[] = [];
  lines.forEach((line, i) => {
    if (i > 0) out.push({ kind: "br" });
    out.push(...parseInline(line));
  });
  return out;
}
