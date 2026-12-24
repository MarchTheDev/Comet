import { safeWebUrl } from "./links";
import { fileUrlToPath, findSystemPaths, pathToFileUrl, systemPath, systemPathHref } from "./systemPaths";

/** Where a link may lead: an ordinary web address, or a folder or file of this computer (as a `file:` address). */
export function safeLinkTarget(value: string): string | null {
  const text = value.trim();
  if (/^file:/i.test(text)) return systemPathHref(text);
  // A place on this computer written as it is (`C:/Users/me`, `~/Notes`,
  // `/home/me`): the same address a typed path gets, so both spellings of a
  // link behave the same when it is pressed.
  if (/^(?:[A-Za-z]:[\\/]|%[^%\s]+%[\\/]|~\/|\/)/.test(text)) {
    const place = systemPathHref(text);
    if (place) return place;
  }
  return safeWebUrl(text);
}

/**
 * Links inside a plain line of text, such as a whiteboard to-do.
 *
 * The text stays an ordinary string on disk, so the board format does not
 * change. Two spellings are recognised: a bare address (`https://…`, `www.…`)
 * and the Markdown form `[label](https://…)`, which is what the whiteboard's
 * text boxes already save. A path to a folder or file of this computer
 * (`C:\Users\…`, `~/Documents`) is a link too: it is shown in the file manager.
 */
export interface InlineTextSegment {
  kind: "text";
  text: string;
  start: number;
  end: number;
}

export interface InlineLinkSegment {
  kind: "link";
  /** What is shown: the label, or the address as it was typed. */
  text: string;
  /** A checked http(s) address, or the `file:` address of a path on this computer; never anything else. */
  href: string;
  start: number;
  end: number;
  /** Where `text` begins in the raw string. */
  labelStart: number;
  markdown: boolean;
}

export type InlineSegment = InlineTextSegment | InlineLinkSegment;

// Where an address inside `[words](here)` may begin: the web, a `file:`
// address, or a place on this computer written as it is typed (`C:/Users/me`,
// `~/Notes`, `/home/me`) — a canvas holds links to files just as a note does.
const ADDRESS_START = String.raw`(?:https?:\/\/|file:\/\/\/|[A-Za-z]:[\\/]|%[\w()]+%[\\/]|~\/|\/(?:Users|home|Volumes|mnt|media|tmp|var|etc|opt|usr|srv|root)(?:\/|$))`;

// A Markdown link whose address may hold one level of balanced brackets, or a
// bare address. `\b` keeps "awww.example" and "xhttps://" from matching.
const TOKEN = new RegExp(
  String.raw`\[([^[\]\n]+)\]\((${ADDRESS_START}(?:[^\s()]|\([^\s()]*\))+)\)` + "|" +
    String.raw`\b(?:https?:\/\/|www\.)[^\s<>"]+`,
  "gi",
);

const CLOSERS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
const count = (value: string, char: string) => value.split(char).length - 1;

/** Drop the sentence punctuation that follows an address rather than belonging to it. */
function trimBareUrl(raw: string): string {
  let url = raw;
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (/[.,;:!?'*_~]/.test(last)) {
      url = url.slice(0, -1);
      continue;
    }
    const opener = CLOSERS[last];
    if (opener && count(url, last) > count(url, opener)) {
      url = url.slice(0, -1);
      continue;
    }
    break;
  }
  return url;
}

export function parseInlineLinks(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let plainFrom = 0;
  const pushText = (to: number) => {
    if (to <= plainFrom) return;
    // what is not a web address may still hold a path to a folder or a file
    let from = plainFrom;
    for (const found of findSystemPaths(text.slice(plainFrom, to))) {
      const start = plainFrom + found.start, end = plainFrom + found.end;
      if (start > from) segments.push({ kind: "text", text: text.slice(from, start), start: from, end: start });
      segments.push({ kind: "link", text: text.slice(start, end), href: pathToFileUrl(found.path), start, end, labelStart: start, markdown: false });
      from = end;
    }
    if (to > from) segments.push({ kind: "text", text: text.slice(from, to), start: from, end: to });
  };

  TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN.exec(text)) !== null) {
    const start = match.index;
    if (match[1] !== undefined) {
      const href = safeLinkTarget(match[2]);
      if (!href) continue;
      pushText(start);
      const end = start + match[0].length;
      segments.push({
        kind: "link",
        text: match[1],
        href,
        start,
        end,
        labelStart: start + 1,
        markdown: true,
      });
      plainFrom = end;
      continue;
    }
    const shown = trimBareUrl(match[0]);
    const href = shown ? safeWebUrl(/^www\./i.test(shown) ? `https://${shown}` : shown) : null;
    if (!href) continue;
    pushText(start);
    const end = start + shown.length;
    segments.push({ kind: "link", text: shown, href, start, end, labelStart: start, markdown: false });
    plainFrom = end;
    // Anything trimmed off the end is ordinary text again.
    TOKEN.lastIndex = end;
  }
  pushText(text.length);
  return segments;
}

/** The link that the caret or selection sits in, if it is inside exactly one. */
export function inlineLinkAt(text: string, start: number, end = start): InlineLinkSegment | null {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  for (const segment of parseInlineLinks(text)) {
    if (segment.kind === "link" && from >= segment.start && to <= segment.end) return segment;
  }
  return null;
}

/**
 * Turn what someone typed into a dialog into a checked address.
 * `example.com` becomes `https://example.com/`; a path to a folder or a file of
 * this computer becomes its `file:` address; anything else is refused.
 */
export function normalizeLinkInput(raw: string): string | null {
  const value = raw.trim();
  const path = systemPathHref(value);
  if (path) return path;
  if (!value || /\s/.test(value)) return null;
  if (/^https?:\/\//i.test(value)) return safeWebUrl(value);
  // "mailto:…" or "javascript:…", but not "localhost:3000".
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value)) return null;
  const safe = safeWebUrl(`https://${value}`);
  if (!safe) return null;
  const host = new URL(safe).hostname;
  return host.includes(".") || host === "localhost" ? safe : null;
}

/** How a link is written into the text: the bare address when that is enough. */
export function formatInlineLink(label: string, href: string): string {
  const clean = label.replace(/\s+/g, " ").trim().replace(/\[/g, "(").replace(/\]/g, ")");
  const path = fileUrlToPath(href);
  if (path) {
    // a path is written as it is typed when that is enough: no words of its own, and no space in it
    const typed = parseInlineLinks(path);
    const survives = typed.length === 1 && typed[0].kind === "link" && typed[0].href === href;
    if ((!clean || systemPath(clean) === path) && survives) return path;
    return `[${clean || path.replace(/\[/g, "(").replace(/\]/g, ")")}](${href.replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
  }
  const parsedBare = parseInlineLinks(href);
  const bareSurvives =
    parsedBare.length === 1 && parsedBare[0].kind === "link" && parsedBare[0].href === href;
  if ((!clean || clean === href || normalizeLinkInput(clean) === href) && bareSurvives) return href;
  // Brackets in the address would end the Markdown link early.
  const address = href.replace(/\(/g, "%28").replace(/\)/g, "%29");
  return `[${clean || address}](${address})`;
}

/** Replace `start…end` with a link, and say where the caret belongs afterwards. */
export function insertInlineLink(
  text: string,
  start: number,
  end: number,
  label: string,
  href: string,
): { text: string; caret: number } {
  const from = Math.max(0, Math.min(start, end, text.length));
  const to = Math.max(from, Math.min(Math.max(start, end), text.length));
  const before = text.slice(0, from);
  const after = text.slice(to);
  const token = formatInlineLink(label, href);
  // A bare address runs until the next space, so it needs one on each side.
  const bare = !token.startsWith("[");
  const lead = bare && before && !/\s$/.test(before) ? " " : "";
  const trail = bare && after && !/^\s/.test(after) ? " " : "";
  const head = `${before}${lead}${token}`;
  return { text: `${head}${trail}${after}`, caret: head.length };
}

/** Take the link away but keep its words. */
export function removeInlineLink(text: string, link: InlineLinkSegment): { text: string; caret: number } {
  const head = `${text.slice(0, link.start)}${link.text}`;
  return { text: `${head}${text.slice(link.end)}`, caret: head.length };
}

export interface StruckPiece {
  text: string;
  /** Where the shown text starts in what is saved, past any "~~". */
  start: number;
  struck: boolean;
}

/**
 * Splits plain text at "~~struck~~" runs, as Markdown writes them. The marks
 * are dropped from what is shown; `start` still points into the saved text.
 */
export function splitStruckText(text: string, offset = 0): StruckPiece[] {
  const pieces: StruckPiece[] = [];
  const pattern = /~~(?=\S)([^~\n]*?\S)~~/g;
  let from = 0;
  for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
    if (hit.index > from) pieces.push({ text: text.slice(from, hit.index), start: offset + from, struck: false });
    pieces.push({ text: hit[1], start: offset + hit.index + 2, struck: true });
    from = hit.index + hit[0].length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), start: offset + from, struck: false });
  return pieces;
}

export interface LiveStruckPiece {
  text: string;
  kind: "text" | "mark" | "struck";
}

/**
 * The same split as `splitStruckText`, but nothing is left out: the "~~" marks
 * come back as pieces of their own. Joined together the pieces are exactly the
 * saved text, so they can be drawn under a field that is being typed in.
 */
export function splitStruckLive(text: string): LiveStruckPiece[] {
  const pieces: LiveStruckPiece[] = [];
  const pattern = /~~(?=\S)([^~\n]*?\S)~~/g;
  let from = 0;
  for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
    if (hit.index > from) pieces.push({ text: text.slice(from, hit.index), kind: "text" });
    pieces.push({ text: "~~", kind: "mark" }, { text: hit[1], kind: "struck" }, { text: "~~", kind: "mark" });
    from = hit.index + hit[0].length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), kind: "text" });
  return pieces;
}

/** Whether the text has at least one finished "~~struck~~" run. */
export function hasStruckText(text: string): boolean {
  return /~~(?=\S)[^~\n]*?\S~~/.test(text);
}

/**
 * Strike the selected words through, or take the strike off again.
 *
 * With nothing selected the whole text is used. The selection that comes back
 * covers the same words, so pressing the shortcut twice undoes itself.
 */
export function toggleStruck(text: string, from: number, to: number): { text: string; from: number; to: number } {
  let start = Math.max(0, Math.min(from, to));
  let end = Math.min(text.length, Math.max(from, to));
  if (start === end) {
    start = 0;
    end = text.length;
  }
  while (start < end && /\s/.test(text[start])) start += 1;
  while (end > start && /\s/.test(text[end - 1])) end -= 1;
  if (start === end) return { text, from, to };
  // Already struck, with the marks just outside the selection or just inside it.
  if (text.slice(start - 2, start) === "~~" && text.slice(end, end + 2) === "~~") {
    return { text: `${text.slice(0, start - 2)}${text.slice(start, end)}${text.slice(end + 2)}`, from: start - 2, to: end - 2 };
  }
  const chosen = text.slice(start, end);
  if (chosen.length >= 5 && chosen.startsWith("~~") && chosen.endsWith("~~")) {
    return { text: `${text.slice(0, start)}${chosen.slice(2, -2)}${text.slice(end)}`, from: start, to: end - 4 };
  }
  // Marks inside the selection would end the strike early; one clean run instead.
  const plain = chosen.replace(/~~/g, "");
  if (!plain.trim()) return { text, from, to };
  return { text: `${text.slice(0, start)}~~${plain}~~${text.slice(end)}`, from: start + 2, to: start + 2 + plain.length };
}

/** Ctrl / Cmd + Shift + S or X: the strikethrough shortcut of the text editor. */
export function isStrikeShortcut(event: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && /^[sx]$/i.test(event.key);
}
