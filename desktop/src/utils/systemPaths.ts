/**
 * Paths to folders and files of this computer, as someone types them into a note:
 * `C:\Users\marco\AppData\Roaming\com.comet`, `%APPDATA%\com.comet`, `/home/marco/Notes`, `~/Documents`.
 *
 * Comet only ever shows such a place in the file manager; it never runs what is there. As the
 * address of a link a path is written as a `file:` address, which is how Markdown and browsers
 * write it and which survives spaces: `[the folder](file:///C:/Program%20Files/Comet)`.
 */

/** Places a Windows path may start from by name. Only these are filled in, on the computer itself. */
export const PATH_VARIABLES = ["APPDATA", "LOCALAPPDATA", "USERPROFILE", "TEMP", "TMP", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PUBLIC", "ONEDRIVE", "WINDIR", "SYSTEMROOT", "HOMEPATH"];
const VARIABLE = `%(?:${PATH_VARIABLES.map((name) => name.replace(/[()]/g, "\\$&")).join("|")})%`;
/** Where a path of a Mac or of Linux begins. A lone "/word" in a sentence is not taken for a path. */
const ROOTS = "Users|home|Volumes|Applications|Library|System|private|mnt|media|tmp|var|etc|opt|usr|srv|root";
const BODY = `[^\\s<>"|?*]*`;
const START = `(?:[A-Za-z]:[\\\\/]|${VARIABLE}(?=[\\\\/]|$|[^\\w%])|~/|/(?:${ROOTS})(?=/|$|[^\\w.-]))`;
const WHOLE = new RegExp(`^${START}[^<>"|?*\\n]*$`, "i");
// In running text a path ends at the first space, unless it stands in quotes.
const IN_TEXT = new RegExp(`"(${START}[^<>"|?*\\n]*)"|(^|[^\\w\\\\/:.~%-])(${START}${BODY})`, "gi");

const CLOSERS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
const count = (value: string, char: string) => value.split(char).length - 1;

function trimEnd(raw: string): string {
  let path = raw;
  while (path.length > 0) {
    const last = path[path.length - 1];
    if (/[.,;:!?'`]/.test(last) && !/^[A-Za-z]:$/.test(path)) { path = path.slice(0, -1); continue; }
    const opener = CLOSERS[last];
    if (opener && count(path, last) > count(path, opener)) { path = path.slice(0, -1); continue; }
    break;
  }
  return path;
}

/**
 * What was typed, if it is a full path of this kind: quotes around it are dropped, a `file:` address is
 * turned back into the path. A place on another computer (`\\server\share`) is not accepted: opening one
 * makes this computer sign in there, which a note from someone else must not be able to cause.
 */
export function systemPath(value: string): string | null {
  let text = value.trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) text = text.slice(1, -1).trim();
  if (/^file:/i.test(text)) return fileUrlToPath(text);
  if (!text || text.length > 2048 || /[\u0000-\u001f]/.test(text)) return null;
  if (/^[\\/]{2}/.test(text) || !WHOLE.test(text)) return null;
  // ".." would lead somewhere other than the path says
  if (text.split(/[\\/]/).includes("..")) return null;
  return text;
}

/** The `file:` address of a path, for the address of a link. */
export function pathToFileUrl(path: string): string {
  const windows = /^[A-Za-z]:[\\/]|^%/.test(path);
  const parts = (windows ? path.replace(/\\/g, "/") : path).split("/");
  const encoded = parts.map((part, index) => index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)).join("/");
  return `file:///${encoded.replace(/^\/+/, "")}`;
}

/** The path a `file:` address stands for, if it is one on this computer. */
export function fileUrlToPath(url: string): string | null {
  const match = /^file:\/\/(localhost)?\/(.*)$/i.exec(url.trim());
  if (!match) return null;
  let rest: string;
  try { rest = decodeURIComponent(match[2].replace(/[?#].*$/, "")); } catch { return null; }
  const windows = /^[A-Za-z]:(?:\/|$)|^%/.test(rest);
  const path = windows ? rest.replace(/\//g, "\\").replace(/^([A-Za-z]:)$/, "$1\\") : rest.startsWith("~/") ? rest : `/${rest}`;
  return systemPath(path);
}

/** A checked `file:` address for a path or a `file:` address someone typed; null for anything else. */
export function systemPathHref(value: string): string | null {
  const path = systemPath(value);
  return path ? pathToFileUrl(path) : null;
}

export interface FoundPath { start: number; end: number; path: string }

export interface WorkspacePathCandidate { start: number; end: number; place: string }

/**
 * Path-shaped words inside a workspace: `folder/note.md`, `../trips/rome.md`,
 * `folder\sub\file.txt`. A candidate is only a candidate — the host decides
 * whether it names a real file or folder of the workspace (relative to the
 * workspace root, or to the note it stands in), so ordinary prose with a
 * slash in it (`and/or`, `yes/no`) never becomes a link unless the workspace
 * truly holds such a place. At least one separator is required: a lone
 * `note.md` is a word in a sentence, not yet a place.
 */
const WORKSPACE_PATH = /(^|[^\p{L}\p{N}._~%/:\\-])((?:\.\.\/|\.\.\\)*(?:[\p{L}\p{N}._-]+(?:[/\\][\p{L}\p{N}._-]+)+))(?=$|[^\p{L}\p{N}%/\\-])/gu;

export function findWorkspacePathCandidates(text: string): WorkspacePathCandidate[] {
  const found: WorkspacePathCandidate[] = [];
  WORKSPACE_PATH.lastIndex = 0;
  for (let match = WORKSPACE_PATH.exec(text); match; match = WORKSPACE_PATH.exec(text)) {
    const start = match.index + match[1].length;
    const shown = trimEnd(match[2]);
    if (shown.length < 3 || !shown.includes("/") && !shown.includes("\\")) continue;
    found.push({ start, end: start + shown.length, place: shown.replace(/\\/g, "/") });
    WORKSPACE_PATH.lastIndex = Math.max(start + Math.max(shown.length, 1), match.index + 1);
  }
  return found;
}

const NEXT_PATH = new RegExp(`\\s"?${START}`, "i");
/** A path that is all there is on its line and ends in a file ending keeps the spaces in it: `C:\My notes\Rome trip.pdf`. */
function aloneOnLine(text: string, start: number): string | null {
  const from = text.lastIndexOf("\n", start - 1) + 1, to = text.indexOf("\n", start);
  if (text.slice(from, start).trim()) return null;
  const line = text.slice(start, to < 0 ? undefined : to).trimEnd();
  if (!/\s/.test(line) || !/\.\w{1,8}$/.test(line) || NEXT_PATH.test(line)) return null;
  // "C:/a.txt and b.txt" is a sentence: its first word is a file already.
  return /\.\w{1,8}$/.test(trimEnd(line.split(/\s/)[0])) ? null : line;
}

/** The first folders of a list of known paths, worked out once per list. */
const firstFolders = new WeakMap<Map<string, string>, Set<string>>();
/**
 * Files and folders of the workspace written with spaces in their names, by
 * their full path or from the top of the workspace. Where such a path ends can
 * only be told by looking at what is there: the longest one that exists is it.
 * `known` leads from a place in the workspace (`Trips/Rome trip.md`) to its path.
 */
export function findKnownPaths(text: string, vault: string, known: Map<string, string>): FoundPath[] {
  const found: FoundPath[] = [];
  if (!/[\\/]/.test(text) || !/\s/.test(text)) return found;
  let folders = firstFolders.get(known);
  if (!folders) { folders = new Set([...known.keys()].filter((key) => key.includes("/")).map((key) => key.slice(0, key.indexOf("/")))); firstFolders.set(known, folders); }
  const plain = text.replace(/\\/g, "/"), root = `${vault.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
  const starts = /(?:^|[\s("'[{])(?=[^\s("'[{])/g;
  for (let match = starts.exec(plain); match; match = starts.exec(plain)) {
    const start = match.index + match[0].length;
    const full = plain.slice(start, start + root.length).toLowerCase() === root.toLowerCase();
    const inside = start + (full ? root.length : 0), slash = plain.indexOf("/", inside);
    if (!full && (slash < 0 || !folders.has(plain.slice(inside, slash)))) { starts.lastIndex = Math.max(start, match.index + 1); continue; }
    const line = plain.slice(inside).split("\n")[0].slice(0, 1024);
    let end = line.length;
    while (end > 0 && !((end === line.length || !/[\p{L}\p{N}_/-]/u.test(line[end])) && known.has(line.slice(0, end)))) end--;
    if (end > 0) found.push({ start, end: inside + end, path: known.get(line.slice(0, end))! });
    starts.lastIndex = Math.max(end > 0 ? inside + end : start, match.index + 1);
  }
  return found;
}

/** Every path in a piece of text, in order. */
export function findSystemPaths(text: string): FoundPath[] {
  const found: FoundPath[] = [];
  if (!/[\\/]/.test(text)) return found;
  IN_TEXT.lastIndex = 0;
  for (let match = IN_TEXT.exec(text); match; match = IN_TEXT.exec(text)) {
    if (match[1] !== undefined) {
      const path = systemPath(match[1]);
      if (path) found.push({ start: match.index + 1, end: match.index + 1 + match[1].length, path });
      continue;
    }
    const start = match.index + match[2].length;
    const shown = aloneOnLine(text, start) ?? trimEnd(match[3]);
    const path = systemPath(shown);
    if (path && path.length > 2) found.push({ start, end: start + shown.length, path });
    IN_TEXT.lastIndex = Math.max(start + Math.max(shown.length, 1), match.index + 1);
  }
  return found;
}
