/**
 * A note's own edgeless surface.
 *
 * AFFiNE gives a document two views of one thing — the page and the surface —
 * so a document never grows a second document beside it. Comet keeps the
 * surface in the workspace's own folder (`.comet`, which never appears in the
 * workspace's lists) and finds it again from the note's place in the
 * workspace: the name of the file is that place, encoded so that it can be a
 * single file name. Nothing is written beside the note, so a workspace never
 * shows a note twice.
 */
import { followFiles } from "../../../shared/ts/followFiles";
import { APP_FOLDER, createNote, isAppData, listVault, moveEntry, readNote, renameEntry, writeNote } from "./vaultBridge";
import { isPathInside, relativePath, remapPath } from "./vault";
import { FILE_PREVIEW_SIZE, newWhiteboardItem, parseWhiteboard, serializeWhiteboard, type WhiteboardDocument } from "./whiteboard";

/** Comet's folder for the surfaces of notes, inside the workspace's own. */
export const SURFACE_FOLDER = "edgeless";

const SEPARATORS = /[/\\]/;

/** The folder every surface of a workspace lives in. */
export function surfaceFolder(vault: string): string {
  const root = vault.replace(/[/\\]+$/, "");
  const separator = root.includes("\\") ? "\\" : "/";
  return [root, APP_FOLDER, SURFACE_FOLDER].join(separator);
}

/** Where a note's surface lives: `.comet/edgeless/<the note's place>.edgeless`. */
export function noteSurfacePath(vault: string, notePath: string): string {
  const folder = surfaceFolder(vault);
  const separator = folder.includes("\\") ? "\\" : "/";
  const place = relativePath(notePath, vault) || notePath;
  return `${folder}${separator}${encodeURIComponent(place)}.edgeless`;
}

/** Whether a path is one of those surfaces rather than a file of the workspace. */
export function isNoteSurfacePath(vault: string, path: string): boolean {
  if (!isAppData(vault, path)) return false;
  const root = vault.replace(/[/\\]+$/, "");
  const rest = path.slice(root.length).split(SEPARATORS).filter(Boolean);
  return rest.length === 3 && rest[0] === APP_FOLDER && rest[1] === SURFACE_FOLDER && rest[2].endsWith(".edgeless");
}

/** The note a surface belongs to, or null when the path is not a surface. */
export function surfaceNotePath(vault: string, path: string): string | null {
  if (!isNoteSurfacePath(vault, path)) return null;
  const root = vault.replace(/[/\\]+$/, "");
  const separator = root.includes("\\") ? "\\" : "/";
  const name = path.split(SEPARATORS).pop() ?? "";
  try {
    const place = decodeURIComponent(name.slice(0, -".edgeless".length));
    return [root, ...place.split(SEPARATORS)].join(separator);
  } catch {
    return null;
  }
}

/** Whether a note already has a surface, without calling a missing one an error. */
export async function surfaceExists(vault: string, surface: string): Promise<boolean> {
  try {
    await readNote(vault, surface);
    return true;
  } catch {
    return false;
  }
}

/** Make the surface, and the folders on the way to it, the first time a note is turned over. */
export async function writeNoteSurface(vault: string, surface: string, content: string): Promise<void> {
  await createNote(vault, surface, content);
}

/** Every surface a workspace keeps, so they can follow their notes. */
export async function listNoteSurfaces(vault: string): Promise<string[]> {
  try {
    const entries = await listVault(surfaceFolder(vault));
    return entries.filter((entry) => entry.kind === "file" && entry.path.endsWith(".edgeless")).map((entry) => entry.path);
  } catch {
    return [];
  }
}

/** The width the note has on its own surface: that of a page that reads well. */
const NOTE_WIDTH = 760;

/** A surface with its note on it: every surface of a note has the note in the middle. */
export function withNoteCard(board: WhiteboardDocument, place: string): WhiteboardDocument {
  if (board.items.some((item) => item.type === "file" && item.text === place)) return board;
  const card = { ...newWhiteboardItem("file", 420, 260), text: place, view: "preview" as const, width: NOTE_WIDTH, height: FILE_PREVIEW_SIZE.height };
  return { ...board, items: [card, ...board.items] };
}

/** Where an open path is after `from` became `to`; a note's surface goes where its note goes. */
export function remapWithSurface(vault: string, path: string, from: string, to: string): string {
  const note = surfaceNotePath(vault, path);
  return note ? noteSurfacePath(vault, remapPath(note, from, to)) : remapPath(path, from, to);
}

/** The text of a surface whose note went from one place to another: the note's own card says where the note is. */
export function surfaceAt(text: string, from: string, to: string): string {
  const board = from === to ? null : parseWhiteboard(text);
  return board ? serializeWhiteboard({ ...board, items: board.items.map((item) => (item.type === "file" && item.text === from ? { ...item, text: to } : item)) }) : text;
}

/** A renamed or moved note, or folder of notes, keeps its surfaces. */
export async function moveNoteSurface(vault: string, from: string, to: string): Promise<void> {
  if (isAppData(vault, from) || isAppData(vault, to) || from === to) return;
  for (const surface of await listNoteSurfaces(vault)) {
    const note = surfaceNotePath(vault, surface);
    if (!note || !isPathInside(note, from)) continue;
    const moved = remapPath(note, from, to);
    const target = noteSurfacePath(vault, moved);
    try {
      await renameEntry(vault, surface, target);
      const text = await readNote(vault, target);
      const next = surfaceAt(text, relativePath(note, vault), relativePath(moved, vault));
      if (next !== text) await writeNote(vault, target, next);
    } catch {
      // A surface that cannot be moved is left where it is: losing a rename is
      // worse than a surface that has to be made again.
    }
  }
}

/** Told which files were written because what they show or link to moved. */
const followedListeners = new Set<(vault: string, paths: string[]) => void | Promise<void>>();
export function onFollowed(listener: (vault: string, paths: string[]) => void | Promise<void>): () => void {
  followedListeners.add(listener);
  return () => { followedListeners.delete(listener); };
}

/** Every note and edgeless that shows or links to what moved goes along with it. */
export async function followMoved(vault: string, from: string, to: string): Promise<void> {
  if (isAppData(vault, from) || isAppData(vault, to) || from === to) return;
  try {
    const paths = new Map<string, string>();
    for (const entry of await listVault(vault)) paths.set(relativePath(entry.path, vault), entry.path);
    for (const surface of await listNoteSurfaces(vault)) paths.set(relativePath(surface, vault), surface);
    const written = await followFiles({ read: (place) => readNote(vault, paths.get(place)!), write: (place, text) => writeNote(vault, paths.get(place)!, text) }, [...paths.keys()], relativePath(from, vault), relativePath(to, vault));
    if (written.length) await Promise.all([...followedListeners].map((listener) => listener(vault, written.map((place) => paths.get(place)!))));
  } catch {
    // The file has its new name either way.
  }
}

/** What happens to a file of the workspace, with its surface taken along, and what shows it. */
export async function renameWithSurface(vault: string, path: string, destination: string, follow = true): Promise<void> {
  await renameEntry(vault, path, destination);
  await moveNoteSurface(vault, path, destination);
  if (follow) await followMoved(vault, path, destination);
}
export async function moveWithSurface(vault: string, path: string, folder: string): Promise<string> {
  const next = await moveEntry(vault, path, folder);
  await moveNoteSurface(vault, path, next);
  await followMoved(vault, path, next);
  return next;
}
