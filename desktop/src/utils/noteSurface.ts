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
import { APP_FOLDER, createNote, deleteEntry, isAppData, listVault, readNote, renameEntry } from "./vaultBridge";
import { relativePath } from "./vault";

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

/** A renamed note keeps its surface: the surface follows the note's new place. */
export async function moveNoteSurface(vault: string, from: string, to: string): Promise<void> {
  const old = noteSurfacePath(vault, from);
  if (!(await surfaceExists(vault, old))) return;
  try {
    await renameEntry(vault, old, noteSurfacePath(vault, to));
  } catch {
    // A surface that cannot be moved is left where it is: losing a rename is
    // worse than a surface that has to be made again.
  }
}

/** A deleted note takes its surface with it, so nothing is left behind. */
export async function removeNoteSurfaces(vault: string, removed: string): Promise<void> {
  const surfaces = await listNoteSurfaces(vault);
  for (const surface of surfaces) {
    const note = surfaceNotePath(vault, surface);
    if (!note) continue;
    if (note === removed || note.startsWith(`${removed}/`) || note.startsWith(`${removed}\\`)) {
      try {
        await deleteEntry(vault, surface);
      } catch {
        // Left behind if it cannot go; it is Comet's own file, never in the lists.
      }
    }
  }
}
