/**
 * Favorites, pins and tags on this device.
 *
 * They are kept exactly as they are written in the workspace's
 * `.comet/organization.json` (see shared/ts/organization.ts): one record for
 * each tag and for each file or folder that has a mark. Comet Mobile changes
 * the marks of a file; what it does not understand or does not show (the order
 * of files on the desktop, say) it keeps as it found it, so nothing a
 * computer wrote is lost by passing through a phone.
 */
import { IDENTITY_KEY, ITEM_PREFIX, ORDER_PREFIX, itemMarks, itemRecord, tagOfRecord, type ItemMarks } from "../../shared/ts/organization";
import type { Json, Records } from "../../shared/ts/portable";
import { DATA_FILE_NAMES, type DataKindSpec } from "../../shared/ts/workspaceData";
import { isWithin } from "./paths";

const KEY = "comet-mobile:organization:v1:";
type Store = Pick<Storage, "getItem" | "setItem">;
const browserStore = (): Store | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };

/** What is remembered for a workspace; null when it can't be read just now, which is never taken for "nothing". */
export function readOrganization(workspace: string, store: Store | undefined = browserStore()): Records | null {
  if (!store) return null;
  try {
    const raw = store.getItem(KEY + workspace);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Records : null;
  } catch { return null; }
}
export function saveOrganization(workspace: string, records: Records, store: Store | undefined = browserStore()): boolean {
  if (!store) return false;
  try { store.setItem(KEY + workspace, JSON.stringify(records)); return true; } catch { return false; }
}

/** How the keeper of the `.comet` files reads and writes this store. A workspace is named by its folder's name. */
export const organizationKind = (store?: Store): DataKindSpec => ({
  id: "organization",
  file: DATA_FILE_NAMES.organization,
  read: (workspace) => readOrganization(workspace, store ?? browserStore()),
  write: (workspace, records) => saveOrganization(workspace, records, store ?? browserStore()),
});

export interface Tag { key: string; name: string; color: string }
export const marksOf = (records: Records, path: string): ItemMarks => itemMarks(records[ITEM_PREFIX + path]);
export function tagsIn(records: Records): Map<string, Tag> {
  const tags = new Map<string, Tag>();
  for (const [key, value] of Object.entries(records)) { const tag = tagOfRecord(key, value); if (tag) tags.set(tag.key, tag); }
  return tags;
}
/** Every file or folder with a mark, by its place in the workspace. */
export function markedIn(records: Records): Array<{ path: string; marks: ItemMarks }> {
  return Object.keys(records).filter((key) => key.startsWith(ITEM_PREFIX)).map((key) => ({ path: key.slice(ITEM_PREFIX.length), marks: itemMarks(records[key]) })).sort((a, b) => a.path.localeCompare(b.path));
}

/** The records with these marks for one file or folder. */
export function withMarks(records: Records, path: string, marks: ItemMarks): Records {
  const next = { ...records }, record = itemRecord(marks);
  if (record === null) delete next[ITEM_PREFIX + path]; else next[ITEM_PREFIX + path] = record;
  return next;
}

/** The order things were dragged into, by folder ("" is the top), as the desktop app keeps it. */
export const ordersIn = (records: Records): Map<string, string[]> => new Map(Object.keys(records).filter((key) => key.startsWith(ORDER_PREFIX)).map((key) => [key.slice(ORDER_PREFIX.length), strings(records[key])]));
export const withOrder = (records: Records, folder: string, paths: string[]): Records => ({ ...records, [ORDER_PREFIX + folder]: paths });
/** The icon chosen for the workspace, on a computer or here; "" when there is none. */
export function iconOf(records: Records): string {
  const value = records[IDENTITY_KEY];
  return value && typeof value === "object" && !Array.isArray(value) && typeof value.icon === "string" && [...value.icon].length <= 8 ? value.icon : "";
}
export const withIcon = (records: Records, icon: string): Records => ({ ...records, [IDENTITY_KEY]: { icon } });

const strings = (value: Json | undefined): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const movedPath = (path: string, from: string, to: string) => (path === from ? to : `${to}${path.slice(from.length)}`);

/** The records after a file or folder was renamed: its marks, and those of everything in it, go with it. */
export function afterRename(records: Records, from: string, to: string): Records {
  const next: Records = {};
  for (const [key, value] of Object.entries(records)) {
    if (key.startsWith(ITEM_PREFIX) && isWithin(key.slice(ITEM_PREFIX.length), from)) next[ITEM_PREFIX + movedPath(key.slice(ITEM_PREFIX.length), from, to)] = value;
    else if (key.startsWith(ORDER_PREFIX)) {
      const folder = key.slice(ORDER_PREFIX.length);
      const touched = strings(value).some((child) => isWithin(child, from));
      next[ORDER_PREFIX + (folder !== "" && isWithin(folder, from) ? movedPath(folder, from, to) : folder)] = touched ? strings(value).map((child) => (isWithin(child, from) ? movedPath(child, from, to) : child)) : value;
    } else next[key] = value;
  }
  return next;
}

/** The records after a file or folder was removed: nothing is remembered about it or about what was in it. */
export function afterRemoval(records: Records, path: string): Records {
  const next: Records = {};
  for (const [key, value] of Object.entries(records)) {
    if (key.startsWith(ITEM_PREFIX) && isWithin(key.slice(ITEM_PREFIX.length), path)) continue;
    if (key.startsWith(ORDER_PREFIX)) {
      const folder = key.slice(ORDER_PREFIX.length);
      if (folder !== "" && isWithin(folder, path)) continue;
      const kept = strings(value).filter((child) => !isWithin(child, path));
      if (kept.length) next[key] = kept;
      continue;
    }
    next[key] = value;
  }
  return next;
}
