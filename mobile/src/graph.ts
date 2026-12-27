/**
 * A workspace as a map: its folders and files as points, joined to the folder
 * they are in, and notes joined to the notes they link to. Where the points
 * lie is worked out from the folders alone (the workspace in the middle, what
 * is in it around it, and so on outwards), so the same workspace always gives
 * the same map and nothing has to be kept.
 */
import type { Entry } from "./device";
import { pictureInWorkspace } from "./NoteView";
import { fileKind, nameOf, parentOf, shownTitle, type FileKind } from "./paths";

export interface MapNode { path: string; title: string; kind: "workspace" | "folder" | FileKind; x: number; y: number; depth: number }
export interface MapEdge { from: string; to: string; kind: "inside" | "link" }
export interface WorkspaceMap { nodes: MapNode[]; edges: MapEdge[]; left: number; top: number; right: number; bottom: number; /** Files left out because the workspace has more than a map can show. */ leftOut: number }

/** The most points a map shows. */
export const MAP_MOST = 400;
const RING = 150, ROOM = 104;

/** The notes a note links to: `[text](place)` to a file of the workspace, and `[[name]]` when one note alone has that name. */
export function linksOf(source: string, text: string, files: ReadonlySet<string>, byName: ReadonlyMap<string, string[]>): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?<!!)\[[^\]\n]*\]\(\s*<?([^\s)>]+)>?(?:\s+[^)]*)?\)/g)) {
    const place = pictureInWorkspace(source, match[1].split(/[?#]/)[0]);
    const target = place ? [place, `${place}.md`].find((candidate) => files.has(candidate)) : undefined;
    if (target && target !== source) found.add(target);
  }
  for (const match of text.matchAll(/\[\[([^\]\n|#]+)(?:[|#][^\]]*)?\]\]/g)) {
    const candidates = byName.get(match[1].trim().replace(/\.(?:md|markdown)$/i, "").toLowerCase()) ?? [];
    // A name two notes share must not quietly point at the wrong one.
    if (candidates.length === 1 && candidates[0] !== source) found.add(candidates[0]);
  }
  return [...found];
}

export function workspaceMap(workspace: string, entries: readonly Entry[], texts: Readonly<Record<string, string>>): WorkspaceMap {
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path));
  const kept = sorted.slice(0, MAP_MOST - 1);
  const known = new Set(kept.map((entry) => entry.path));
  // A file is shown only with the folders that lead to it.
  const shown = kept.filter((entry) => { for (let parent = parentOf(entry.path); parent; parent = parentOf(parent)) if (!known.has(parent)) return false; return true; });
  const children = new Map<string, Entry[]>();
  for (const entry of shown) { const parent = parentOf(entry.path); children.set(parent, [...(children.get(parent) ?? []), entry]); }
  for (const list of children.values()) list.sort((a, b) => Number(b.dir) - Number(a.dir) || nameOf(a.path).localeCompare(nameOf(b.path)));
  const weight = new Map<string, number>();
  const weigh = (path: string): number => { const total = (children.get(path) ?? []).reduce((sum, child) => sum + weigh(child.path), 0) || 1; weight.set(path, total); return total; };
  weigh("");

  // Each point gets a slice of the circle as wide as what hangs from it; each ring lies far enough out for its narrowest slice.
  const placed: Array<{ entry: Entry | null; path: string; depth: number; from: number; to: number }> = [];
  const narrowest: number[] = [];
  const lay = (path: string, entry: Entry | null, depth: number, from: number, to: number) => {
    placed.push({ entry, path, depth, from, to });
    narrowest[depth] = Math.min(narrowest[depth] ?? Infinity, to - from);
    let at = from;
    const total = weight.get(path) ?? 1;
    for (const child of children.get(path) ?? []) { const span = ((to - from) * (weight.get(child.path) ?? 1)) / total; lay(child.path, child, depth + 1, at, at + span); at += span; }
  };
  lay("", null, 0, 0, Math.PI * 2);
  const radius: number[] = [0];
  for (let depth = 1; depth < narrowest.length; depth++) radius[depth] = Math.max(radius[depth - 1] + RING, Math.min(radius[depth - 1] + RING * 6, ROOM / narrowest[depth]));

  const nodes: MapNode[] = placed.map(({ entry, path, depth, from, to }) => {
    const angle = (from + to) / 2 - Math.PI / 2;
    return { path, title: entry ? (entry.dir ? nameOf(path) : shownTitle(path)) : workspace, kind: entry ? (entry.dir ? "folder" : fileKind(path)) : "workspace", x: Math.round(Math.cos(angle) * radius[depth]), y: Math.round(Math.sin(angle) * radius[depth]), depth };
  });
  const edges: MapEdge[] = shown.map((entry) => ({ from: parentOf(entry.path), to: entry.path, kind: "inside" as const }));
  const files = new Set(shown.filter((entry) => !entry.dir).map((entry) => entry.path));
  const byName = new Map<string, string[]>();
  for (const path of files) if (fileKind(path) === "note") { const name = shownTitle(path).toLowerCase(); byName.set(name, [...(byName.get(name) ?? []), path]); }
  const seen = new Set<string>();
  for (const [source, text] of Object.entries(texts)) {
    if (!files.has(source)) continue;
    for (const target of linksOf(source, text, files, byName)) { const key = [source, target].sort().join("\n"); if (!seen.has(key)) { seen.add(key); edges.push({ from: source, to: target, kind: "link" }); } }
  }
  const xs = nodes.map((node) => node.x), ys = nodes.map((node) => node.y);
  return { nodes, edges, left: Math.min(...xs) - 70, top: Math.min(...ys) - 40, right: Math.max(...xs) + 70, bottom: Math.max(...ys) + 60, leftOut: sorted.length - shown.length };
}

export interface TreeRow { entry: Entry; depth: number; open: boolean; children: number }
/**
 * The rows of a tree, top to bottom, and what is in a folder only when it is open. What is pinned is first; then,
 * as on the desktop, what was put in an order by hand (`order`, by folder) in that order, and after it the folders
 * and then the files by name. With `latestFirst` it goes by the last change instead.
 */
export function treeRows(entries: readonly Entry[], open: ReadonlySet<string>, pinned: ReadonlySet<string> = new Set(), latestFirst = false, order: ReadonlyMap<string, readonly string[]> = new Map()): TreeRow[] {
  const children = new Map<string, Entry[]>();
  for (const entry of entries) { const parent = parentOf(entry.path); children.set(parent, [...(children.get(parent) ?? []), entry]); }
  for (const [parent, list] of children) {
    const own = latestFirst ? [] : order.get(parent) ?? [];
    const place = (entry: Entry) => { const at = own.indexOf(entry.path); return at < 0 ? own.length : at; };
    list.sort((a, b) => Number(pinned.has(b.path)) - Number(pinned.has(a.path)) || place(a) - place(b) || Number(b.dir) - Number(a.dir) || (latestFirst ? b.modified - a.modified : 0) || nameOf(a.path).localeCompare(nameOf(b.path), undefined, { numeric: true, sensitivity: "base" }));
  }
  const rows: TreeRow[] = [];
  const walk = (parent: string, depth: number) => { for (const entry of children.get(parent) ?? []) { const isOpen = entry.dir && open.has(entry.path); rows.push({ entry, depth, open: isOpen, children: children.get(entry.path)?.length ?? 0 }); if (isOpen) walk(entry.path, depth + 1); } };
  walk("", 0);
  return rows;
}
