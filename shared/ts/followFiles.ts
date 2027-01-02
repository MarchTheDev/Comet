/**
 * A file got another name or place: what shows it or leads to it goes along.
 * A note holds the way to a file from itself (`![Plan](../Work/Plan.flowchart)`),
 * a file card of an edgeless holds the file's place in the workspace. Both apps.
 * Every path here is a place inside the workspace, with forward slashes.
 */
import { documentKind, noteFilePlace } from "./noteMedia";
import { noteNamed, notesByName, renameInText } from "./noteNames";
import { isWorkspaceFilePath, parseWhiteboard, serializeWhiteboard } from "./whiteboard";

/** Where something is after `from` became `to`; `from` may be the folder it is in. */
export const placeAfter = (path: string, from: string, to: string) => (path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path);

const folderOf = (path: string) => path.split("/").slice(0, -1);
const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const stemOf = (path: string) => baseOf(path).replace(/(.)\.[^.]*$/, "$1");

function placeOf(note: string, address: string): string | null {
  if (!address || /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(address)) return null;
  let wanted: string;
  try { wanted = decodeURIComponent(address).replace(/\\/g, "/"); } catch { return null; }
  // The files Comet keeps for its notes are found from everywhere.
  if (noteFilePlace(wanted)) return null;
  const parts = folderOf(note);
  for (const part of wanted.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (!parts.length) return null;
    else parts.pop();
  }
  return parts.join("/") || null;
}

function addressFrom(note: string, place: string): string {
  const here = folderOf(note), there = place.split("/");
  let same = 0;
  while (same < here.length && same < there.length - 1 && here[same] === there[same]) same++;
  return [...here.slice(same).map(() => ".."), ...there.slice(same)].map((part) => encodeURIComponent(part).replace(/[()]/g, (sign) => (sign === "(" ? "%28" : "%29"))).join("/");
}

/** Code is left as it is written. The fences Comet draws are not code: words in their boxes may be links. */
const CODE = /^([ \t]*)(`{3,}|~{3,})(?![ \t]*(?:mindmap|mermaid)\b)[^\n]*\n[\s\S]*?(?:^[ \t]*\2[`~]*[ \t]*$|(?![\s\S]))|(?<!`)(`+)(?!`)[^\n]*?[^`\n]\3(?!`)/gm;
const LINK = /(?:\[((?:\\.|[^[\]\\\n])*))?\]\(([ \t]*)(<[^<>\n]*>|(?:[^\s()<>]|\([^\s()<>]*\))+)/g;

/** The text of a note that was at `before` and is at `after`, with every way to a file that moved made right. `known` says whether a place is one of the workspace, as it is now. */
export function followInText(text: string, before: string, after: string, from: string, to: string, known: (place: string) => boolean): string {
  const links = (part: string) => part.replace(LINK, (whole, label: string | undefined, space: string, written: string) => {
    const [, address, rest] = /^([^?#]*)([\s\S]*)$/.exec(written.startsWith("<") ? written.slice(1, -1) : written)!;
    const old = placeOf(before, address);
    if (!old) return whole;
    // A note may be named without its ending.
    const short = !known(placeAfter(old, from, to)), full = short ? `${old}.md` : old, now = placeAfter(full, from, to);
    if (!known(now) || (now === full && before === after)) return whole;
    const next = addressFrom(after, short ? now.replace(/\.md$/i, "") : now);
    let words = label;
    if (label !== undefined && now !== full) {
      // Words that are only the file's name are its new name.
      const [, said, wide] = /^([\s\S]*?)(\|\d+)?$/.exec(label)!, plain = said.replace(/\\(.)/g, "$1");
      const named = plain === baseOf(full) ? baseOf(now) : plain === stemOf(full) ? stemOf(now) : null;
      if (named) words = named.replace(/[\\[\]*_`~]/g, "\\$&") + (wide ?? "");
    }
    // Written another way, but leading there already: nothing to change.
    if (words === label && placeOf(after, address) === (short ? now.replace(/\.md$/i, "") : now)) return whole;
    return `${words === undefined ? "" : `[${words}`}](${space}${next}${rest}`;
  });
  return besidesCode(text, links);
}

function besidesCode(text: string, change: (part: string) => string): string {
  let done = 0, made = "";
  for (const code of text.matchAll(CODE)) { made += change(text.slice(done, code.index)) + code[0]; done = code.index + code[0].length; }
  return made + change(text.slice(done));
}

/** The same for an edgeless: its file cards, and the links in its words. */
export function followInBoard(text: string, before: string, after: string, from: string, to: string, known: (place: string) => boolean): string {
  const board = parseWhiteboard(text);
  if (!board) return text;
  let changed = false;
  const items = board.items.map((item) => {
    const words = item.type === "file" ? placeAfter(item.text, from, to) : item.type === "text" ? followInText(item.text, before, after, from, to, known) : item.text;
    // What a board can't hold would make it unreadable.
    if (words === item.text || words.length > 10_000 || (item.type === "file" && !isWorkspaceFilePath(words))) return item;
    changed = true;
    return { ...item, text: words };
  });
  return changed ? serializeWhiteboard({ ...board, items }) : text;
}

export interface FollowHost {
  read: (place: string) => Promise<string | null>;
  write: (place: string, text: string) => Promise<unknown>;
}

/** Let every file of the workspace that shows or names what moved follow it. `places`: all there is, folders too, as it is after the move. Says which files were written. */
export async function followFiles(host: FollowHost, places: readonly string[], from: string, to: string): Promise<string[]> {
  if (from === to) return [];
  const all = new Set(places), known = (place: string) => all.has(place), written: string[] = [];
  const waiting = places.filter((place) => ["note", "board", "mindmap", "flowchart"].includes(documentKind(place) ?? ""));
  // `[[Name]]` follows a note with another name, when it was the only one of that name.
  const renamed = stemOf(from) !== stemOf(to) && documentKind(to) === "note" && noteNamed(stemOf(from), notesByName(places.map((place) => placeAfter(place, to, from)))) === from;
  // ponytail: reads every note at each rename; keep an index of links if that is ever slow.
  const work = async () => {
    for (let place = waiting.pop(); place !== undefined; place = waiting.pop()) {
      try {
        const text = await host.read(place);
        if (text === null) continue;
        let next = (documentKind(place) === "board" ? followInBoard : followInText)(text, placeAfter(place, to, from), place, from, to, known);
        if (renamed && documentKind(place) === "note") next = besidesCode(next, (part) => renameInText(part, stemOf(from), stemOf(to)));
        if (next !== text) { await host.write(place, next); written.push(place); }
      } catch { /* it can't be read or written: it stays as it is */ }
    }
  };
  await Promise.all(Array.from({ length: 16 }, work));
  return written;
}
