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
import { APP_FOLDER, createNote, deleteEntry, isAppData, listVault, moveEntry, readNote, renameEntry, writeNote } from "./vaultBridge";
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
      // The note's own card says where the note is.
      const board = parseWhiteboard(await readNote(vault, target));
      const place = relativePath(note, vault);
      if (board) await writeNote(vault, target, serializeWhiteboard({ ...board, items: board.items.map((item) => (item.type === "file" && item.text === place ? { ...item, text: relativePath(moved, vault) } : item)) }));
    } catch {
      // A surface that cannot be moved is left where it is: losing a rename is
      // worse than a surface that has to be made again.
    }
  }
}

/** A deleted note takes its surface with it, so nothing is left behind. */
export async function removeNoteSurfaces(vault: string, removed: string): Promise<void> {
  if (isAppData(vault, removed)) return;
  for (const surface of await listNoteSurfaces(vault)) {
    const note = surfaceNotePath(vault, surface);
    if (!note || !isPathInside(note, removed)) continue;
    try {
      await deleteEntry(vault, surface);
    } catch {
      // Left behind if it cannot go; it is Comet's own file, never in the lists.
    }
  }
}

/** The three things that happen to a file of the workspace, with its surface taken along. */
export async function renameWithSurface(vault: string, path: string, destination: string): Promise<void> {
  await renameEntry(vault, path, destination);
  await moveNoteSurface(vault, path, destination);
}
export async function moveWithSurface(vault: string, path: string, folder: string): Promise<string> {
  const next = await moveEntry(vault, path, folder);
  await moveNoteSurface(vault, path, next);
  return next;
}
export async function deleteWithSurface(vault: string, path: string): Promise<void> {
  await deleteEntry(vault, path);
  await removeNoteSurfaces(vault, path);
}
