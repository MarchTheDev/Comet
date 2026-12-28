/**
 * The trash of a workspace: `.comet/.Trash/<id>/`, one folder for each thing
 * deleted, holding the thing itself, a note of where it was, and the edgeless
 * surfaces of the notes in it.
 *
 * The folder is called `.Trash` because the sync leaves that name alone: what
 * is deleted here is deleted on the other computers too, which put their own
 * copy aside, and nothing has to be sent again only to sit in a trash.
 */
import { listNoteSurfaces, noteSurfacePath, surfaceAt, surfaceNotePath } from "./noteSurface";
import { APP_FOLDER, createFolder, createNote, deleteEntry, listVault, moveEntry, readNote, renameEntry } from "./vaultBridge";
import { fileName, isPathInside, joinPath, normalizePath, parentPath, relativePath, remapPath, type Entry } from "./vault";
import type { ItemMeta, WorkspaceMeta } from "./workspaceMeta";

export const TRASH_DAYS = 30;
const ORIGIN = ".comet-origin.json";
const SURFACES = ".comet-surfaces";

export interface TrashedItem {
  id: string;
  name: string;
  kind: Entry["kind"];
  /** Where it was, from the top of the workspace. */
  place: string;
  deletedAt: number;
  /** Tags, pins and favorites of what is in it, by place in the workspace. */
  marks: Record<string, ItemMeta>;
}

const trashFolder = (vault: string) => joinPath(joinPath(vault, APP_FOLDER), ".Trash");
const slashes = (path: string) => path.replace(/\\/g, "/");
const at = (vault: string, place: string) => slashes(place).split("/").filter(Boolean).reduce(joinPath, vault);

export async function moveToTrash(vault: string, path: string, meta: WorkspaceMeta): Promise<string> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const home = joinPath(trashFolder(vault), id);
  const root = normalizePath(vault);
  const marks = Object.fromEntries(Object.entries(meta.items).filter(([item]) => isPathInside(item, normalizePath(path))).map(([item, mark]) => [item.slice(root.length + 1), mark]));
  // Written first: a thing in the trash always has the note saying where it goes back to.
  await createNote(vault, joinPath(home, ORIGIN), JSON.stringify({ place: slashes(relativePath(path, vault)), deletedAt: Date.now(), marks }));
  try {
    await moveEntry(vault, path, home);
  } catch (error) {
    await deleteEntry(vault, home).catch(() => undefined);
    throw error;
  }
  const surfaces = (await listNoteSurfaces(vault)).filter((surface) => { const note = surfaceNotePath(vault, surface); return note && isPathInside(note, path); });
  if (surfaces.length) {
    try {
      const folder = joinPath(home, SURFACES);
      await createFolder(vault, folder);
      for (const surface of surfaces) await moveEntry(vault, surface, folder);
    } catch { /* It stays where it is, and is found there again if the note comes back. */ }
  }
  return id;
}

export async function listTrash(vault: string): Promise<TrashedItem[]> {
  const root = trashFolder(vault);
  const entries = (await listVault(root)).filter((entry) => isPathInside(entry.path, root));
  const items: TrashedItem[] = [];
  for (const entry of entries) {
    const home = parentPath(entry.path);
    if (normalizePath(parentPath(home)) !== normalizePath(root) || entry.name === ORIGIN || entry.name === SURFACES) continue;
    try {
      const origin = JSON.parse(await readNote(vault, joinPath(home, ORIGIN))) as Partial<TrashedItem>;
      if (typeof origin.place !== "string" || typeof origin.deletedAt !== "number") throw new Error();
      items.push({ id: fileName(home), name: entry.name, kind: entry.kind, place: origin.place, deletedAt: origin.deletedAt, marks: origin.marks && typeof origin.marks === "object" ? origin.marks : {} });
    } catch {
      // Without its note it is still the person's file: shown, and put back at the top. Never thrown away by age.
      items.push({ id: fileName(home), name: entry.name, kind: entry.kind, place: entry.name, deletedAt: Date.now(), marks: {} });
    }
  }
  return items.sort((a, b) => b.deletedAt - a.deletedAt);
}

/** "Plan.md" is "Plan 2.md" when there already is one. */
export function freeName(name: string, kind: Entry["kind"], taken: (name: string) => boolean): string {
  const dot = kind === "file" ? name.lastIndexOf(".") : -1;
  const [stem, ending] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let next = name;
  for (let count = 2; taken(next); count++) next = `${stem} ${count}${ending}`;
  return next;
}

/** Put it back where it was, making its folder again if that is gone. Returns the place it has now. */
export async function restoreFromTrash(vault: string, item: TrashedItem): Promise<string> {
  const home = joinPath(trashFolder(vault), item.id);
  const original = at(vault, item.place);
  const entries = await listVault(vault);
  const folder = parentPath(original) || vault;
  const missing: string[] = [];
  for (let up = folder; isPathInside(up, vault) && normalizePath(up) !== normalizePath(vault) && !entries.some((entry) => entry.kind === "folder" && normalizePath(entry.path) === normalizePath(up)); up = parentPath(up)) missing.unshift(up);
  for (const path of missing) await createFolder(vault, path);
  // Names that differ only in capitals are one name on Windows.
  const taken = new Set(entries.filter((entry) => normalizePath(parentPath(entry.path)) === normalizePath(folder)).map((entry) => entry.name.toLowerCase()));
  const name = freeName(item.name, item.kind, (value) => taken.has(value.toLowerCase()));
  if (name !== item.name) await renameEntry(vault, joinPath(home, item.name), joinPath(home, name));
  const restored = await moveEntry(vault, joinPath(home, name), folder);
  const surfaces = (await listVault(joinPath(home, SURFACES))).filter((entry) => isPathInside(entry.path, joinPath(home, SURFACES)) && entry.name.endsWith(".edgeless"));
  let whole = true;
  for (const surface of surfaces) {
    try {
      const note = at(vault, decodeURIComponent(surface.name.slice(0, -".edgeless".length)));
      const moved = remapPath(note, original, restored);
      await createNote(vault, noteSurfacePath(vault, moved), surfaceAt(await readNote(vault, surface.path), relativePath(note, vault), relativePath(moved, vault)));
    } catch { whole = false; }
  }
  // A surface that couldn't be put back is not thrown away with the empty folder.
  if (whole) await deleteEntry(vault, home).catch(() => undefined);
  return restored;
}

/** The tags, pins and favorites that come back with it. */
export function restoredMarks(vault: string, item: TrashedItem, restored: string, meta: WorkspaceMeta): WorkspaceMeta {
  const known = new Set(meta.tags.map((tag) => tag.id));
  const original = normalizePath(at(vault, item.place));
  const items = Object.fromEntries(Object.entries(item.marks).map(([place, mark]) => [
    remapPath(normalizePath(at(vault, place)), original, normalizePath(restored)),
    { tags: (mark.tags ?? []).filter((tag) => known.has(tag)), pinned: mark.pinned === true, favorite: mark.favorite === true },
  ]));
  return { ...meta, items: { ...meta.items, ...items } };
}

export async function deleteFromTrash(vault: string, id: string): Promise<void> {
  await deleteEntry(vault, joinPath(trashFolder(vault), id));
}

/** What has been in the trash for longer than TRASH_DAYS goes for good. */
export async function clearOldTrash(vault: string, now = Date.now()): Promise<void> {
  for (const item of await listTrash(vault)) if (now - item.deletedAt > TRASH_DAYS * 86_400_000) await deleteFromTrash(vault, item.id).catch(() => undefined);
}
