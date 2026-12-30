import { fileKind, type FileKind } from "./fileTypes";
import type { Entry } from "./vault";
import { itemMeta, type WorkspaceMeta } from "./workspaceMeta";

/** "manual" is the order the person dragged things into. */
export type ListSort = "manual" | "name" | "newest" | "oldest";
export const LIST_SORTS: [ListSort, string][] = [["manual", "My order"], ["name", "Name"], ["newest", "Newest first"], ["oldest", "Oldest first"]];

export type EntryType = FileKind | "folder";
/** In the order they are offered. */
export const ENTRY_TYPES: [EntryType, string][] = [
  ["folder", "Folders"], ["markdown", "Notes"], ["whiteboard", "Edgeless"], ["mindmap", "Mind maps"], ["flowchart", "Flowcharts"], ["todo", "To-do boards"], ["image", "Images"], ["audio", "Audio"], ["video", "Videos"],
  ["pdf", "PDFs"], ["ebook", "Books"], ["spreadsheet", "Spreadsheets"], ["text", "Text files"], ["link", "Web links"], ["archive", "Compressed folders"], ["other", "Other files"],
];
export const entryType = (entry: Entry): EntryType => (entry.kind === "folder" ? "folder" : fileKind(entry.path));

export function filterEntries(entries: Entry[], meta: WorkspaceMeta, type: string, tag: string): Entry[] {
  return entries.filter((entry) => (!type || entryType(entry) === type) && (!tag || itemMeta(meta, entry.path).tags.includes(tag)));
}

/** Entries arrive in the person's own order. By name, folders come first; by date everything is mixed, and what has no known date comes last. */
export function sortEntries(entries: Entry[], sort: ListSort, time: (entry: Entry) => number): Entry[] {
  if (sort === "manual") return entries;
  const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  if (sort === "name") return [...entries].sort((a, b) => (a.kind === b.kind ? byName(a, b) : a.kind === "folder" ? -1 : 1));
  return [...entries].sort((a, b) => {
    const at = time(a), bt = time(b);
    if (!at || !bt) return at === bt ? byName(a, b) : at ? -1 : 1;
    return (sort === "newest" ? bt - at : at - bt) || byName(a, b);
  });
}

/** Every typed word starts a word of the command: "cal" and "date calc" find "Date calculator". */
export function matchesCommand(query: string, command: { label: string; keywords?: string }): boolean {
  const words = `${command.label} ${command.keywords ?? ""}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((typed) => words.some((word) => word.startsWith(typed)));
}
