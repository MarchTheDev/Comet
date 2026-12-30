/**
 * Keeps the workspace data that lives in a device's own storage (tags, pins,
 * favorites and the order of files; calendar events; RSS feeds; the positions
 * in the brain view; keyboard shortcuts; kept currencies; callout types) in step with small files in the
 * workspace's `.comet` folder, so it is synced with the workspace.
 *
 * This file is shared: the desktop app and Comet Mobile both build from it,
 * so both write the files the same way and put two versions together the same
 * way. Each app says which kinds it keeps and how its own store is read and
 * written (a `DataKindSpec` each); everything else is here. A change here
 * changes both apps.
 *
 * The device's storage stays what the app reads and writes. After a change
 * there, the file is written; when a file arrives from another device, it is
 * put together with what is here (see `portable.ts`) and the result goes back
 * into the storage and, if it says more than the file did, into the file.
 */
import { fileRecords, mergeRemote, noteLocal, parseDoc, parseKnown, prune, sameFileRecords, serializeDoc, settle, type FileRecords, type KnownMap, type Records } from "./portable";

export type DataKind = "organization" | "calendar" | "feeds" | "layout" | "shortcuts" | "currencies" | "callouts";
/** The name of each kind's file in the workspace's `.comet` folder. The sync engine knows the same names (`MERGED_BY_APP` in shared/sync/src/tree.rs). */
export const DATA_FILE_NAMES: Record<DataKind, string> = {
  organization: "organization.json",
  calendar: "calendar.json",
  feeds: "feeds.json",
  layout: "layout.json",
  shortcuts: "shortcuts.json",
  currencies: "currencies.json",
  callouts: "callouts.json",
};

export interface DataKindSpec {
  id: DataKind;
  /** The name of its file in `.comet`. */
  file: string;
  /** Shortcuts, kept currencies and callout types belong to the person, not to one workspace: they are remembered once and written into every workspace opened. */
  shared?: boolean;
  /** What the store holds, as records. Null when the store can't be read just now: nothing is done then. */
  read(vault: string): Records | null;
  /** Make the store hold these records. False when it could not be written. */
  write(vault: string, records: Records): boolean;
}

// --- paths: a file is named by its place inside the workspace, the same on every device -----------------------------
export const normalizePath = (path: string): string => path.replace(/\\/g, "/").replace(/\/+$/, "");
/** A path inside the workspace as records name it: no backslash, no empty, "." or ".." part. */
export const safeRelative = (relative: string) => relative.length > 0 && relative.length < 1000 && !relative.includes("\\") && relative.split("/").every((part) => part !== "" && part !== "." && part !== "..");
/** The place of `path` inside the workspace ("" for the workspace itself), or null when it is not in it. */
export const inside = (vault: string, path: string): string | null => {
  const root = normalizePath(vault), full = normalizePath(path);
  if (full === root) return "";
  return full.startsWith(`${root}/`) && safeRelative(full.slice(root.length + 1)) ? full.slice(root.length + 1) : null;
};
/** The full path on this device of a place inside the workspace. */
export const outside = (vault: string, relative: string) => (relative === "" ? normalizePath(vault) : `${normalizePath(vault)}/${relative}`);

/** The kinds whose file is among these paths (as a sync reports them: full paths or paths inside the workspace). */
export function kindsOfPaths(paths: readonly string[], kinds: readonly Pick<DataKindSpec, "id" | "file">[]): DataKind[] {
  return kinds.filter((kind) => paths.some((path) => { const name = normalizePath(path); return name === `.comet/${kind.file}` || name.endsWith(`/.comet/${kind.file}`); })).map((kind) => kind.id);
}

export interface DataIo {
  /** The text of each of these files of `.comet`; null for one that is not there. */
  read(vault: string, names: string[]): Promise<Record<string, string | null>>;
  write(vault: string, name: string, text: string, exists: boolean): Promise<void>;
  now(): number;
  store(): Pick<Storage, "getItem" | "setItem"> | undefined;
}
export interface WorkspaceDataOptions {
  /** The kinds this app keeps, each tied to the app's own store. */
  kinds: DataKindSpec[];
  /** How long after a change here the file is written, so a burst of changes is one write. */
  delay?: number;
  /** A file of this workspace was written. */
  wrote?(vault: string): void;
  /** The store of this kind was rewritten with what another device sent. */
  arrived?(kind: DataKind, vault: string): void;
}

const MEMORY = "comet:workspace-data:v1:";

export function createWorkspaceData(io: DataIo, options: WorkspaceDataOptions) {
  const kinds = options.kinds, delay = options.delay ?? 700;
  let current = "", queue: Promise<void> = Promise.resolve(), timer: ReturnType<typeof setTimeout> | null = null;
  const waiting = new Map<string, Set<DataKind>>();
  const memoryKey = (kind: DataKindSpec, vault: string) => `${MEMORY}${kind.id}${kind.shared ? "" : `:${encodeURIComponent(normalizePath(vault))}`}`;
  const remembered = (kind: DataKindSpec, vault: string): KnownMap => { try { return parseKnown(io.store()?.getItem(memoryKey(kind, vault)) ?? null); } catch { return {}; } };
  const remember = (kind: DataKindSpec, vault: string, known: KnownMap) => { try { io.store()?.setItem(memoryKey(kind, vault), JSON.stringify(prune(known, io.now()))); } catch { /* the next look at the store finds the same changes again */ } };

  /** Bring one workspace's files and this device's stores in step, for these kinds. */
  async function reconcile(vault: string, ids: readonly DataKind[], fromHere: boolean): Promise<void> {
    let chosen = kinds.filter((kind) => ids.includes(kind.id));
    // After a change here, most kinds have nothing new: find that out before touching any file.
    if (fromHere) chosen = chosen.filter((kind) => { const held = kind.read(vault); return !!held && noteLocal(remembered(kind, vault), held, io.now()).changed; });
    if (!chosen.length) return;
    const texts = await io.read(vault, chosen.map((kind) => kind.file));
    let wrote = false;
    for (const kind of chosen) {
      const now = io.now(), text = texts[kind.file] ?? null;
      let held = kind.read(vault);
      if (!held) continue;
      let known = noteLocal(remembered(kind, vault), held, now).known, theirs: FileRecords | null = null;
      if (text !== null) {
        const doc = parseDoc(kind.id, text);
        // Written by a newer Comet, or damaged: it is left exactly as it is.
        if (doc.status !== "ready") { remember(kind, vault, known); continue; }
        theirs = doc.records;
        const merged = mergeRemote(known, held, theirs, now);
        if (merged.arrived) {
          // The store could not take it: nothing is remembered as merged, so it is tried again next time.
          if (!kind.write(vault, merged.records)) { remember(kind, vault, known); continue; }
          held = kind.read(vault) ?? merged.records;
          known = settle(merged.known, merged.records, held);
          options.arrived?.(kind.id, vault);
        } else known = merged.known;
      }
      remember(kind, vault, known);
      const mine = fileRecords(known, held, now);
      // An empty store makes no file; a file that already says the same is not written again.
      if (theirs ? sameFileRecords(mine, theirs, now) : !Object.keys(mine).length) continue;
      try { await io.write(vault, kind.file, serializeDoc(kind.id, mine), text !== null); wrote = true; } catch { /* written the next time something changes or the workspace is opened */ }
    }
    if (wrote) options.wrote?.(vault);
  }
  const enqueue = (work: () => Promise<void>) => { queue = queue.then(work, work).catch(() => undefined); return queue; };
  const run = () => {
    timer = null;
    const jobs = [...waiting.entries()]; waiting.clear();
    for (const [vault, ids] of jobs) void enqueue(() => reconcile(vault, [...ids], true));
  };

  return {
    /** A workspace was opened: read its files, and write what this device has that they do not. */
    open(vault: string): Promise<void> { current = vault; return vault ? enqueue(() => reconcile(vault, kinds.map((kind) => kind.id), false)) : Promise.resolve(); },
    /** A store changed here. What is shared by all workspaces is written into the workspace that is open. */
    touched(kind: DataKind, vault = ""): void {
      const target = kinds.find((item) => item.id === kind)?.shared ? current : vault;
      if (!target) return;
      if (!waiting.has(target)) waiting.set(target, new Set());
      waiting.get(target)!.add(kind);
      if (timer === null) timer = setTimeout(run, delay);
    },
    /** Files of a workspace were changed by a sync. */
    filesChanged(vault: string, ids: readonly DataKind[]): Promise<void> { return ids.length ? enqueue(() => reconcile(vault, ids, false)) : Promise.resolve(); },
    /** Do now what is waiting, and wait for all of it. */
    flush(): Promise<void> { if (timer !== null) { clearTimeout(timer); run(); } return queue; },
  };
}
export type WorkspaceData = ReturnType<typeof createWorkspaceData>;
