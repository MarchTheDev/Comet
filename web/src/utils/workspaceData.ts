/**
 * Keeps the workspace data that lives in this device's own storage (tags,
 * pins, favorites and the order of files; calendar events; RSS feeds; the
 * positions in the brain view; keyboard shortcuts) in step with small files
 * in the workspace's `.comet` folder, so it is synced with the workspace.
 *
 * The device's storage stays what the app reads and writes. After a change
 * here, the file is written; when a file arrives from another device, it is
 * put together with what is here (see `portable.ts`) and the result goes back
 * into the storage and, if it says more than the file did, into the file.
 */
import { MAX_CALENDAR_EVENTS, readCalendar, saveCalendar, validCalendarEvent, type CalendarEvent } from "./calendar";
import type { DataKind } from "./dataBus";
import { MAX_GRAPH_POSITIONS, graphLayoutReadable, readGraphLayout, saveGraphLayout, validGraphPoint, type GraphPoint } from "./graphLayout";
import { fileRecords, mergeRemote, noteLocal, parseDoc, parseKnown, prune, sameFileRecords, serializeDoc, settle, type FileRecords, type Json, type KnownMap, type Records } from "./portable";
import { MAX_RSS_FEEDS, normalizeFeedUrl, readRssState, rssId, saveRssState, type RssFeed } from "./rss";
import { readSettings, saveSettings, settingsReadable } from "./settings";
import { DEFAULT_SHORTCUTS, readShortcuts, type ShortcutAction } from "./shortcuts";
import { normalizePath } from "./vault";
import { readWorkspaceMeta, saveWorkspaceMeta, workspaceMetaReadable, type ItemMeta, type WorkspaceMeta, type WorkspaceTag } from "./workspaceMeta";

export interface DataKindSpec {
  id: DataKind;
  /** The name of its file in `.comet`. */
  file: string;
  /** Shortcuts belong to the app, not to one workspace: they are remembered once and written into every workspace opened. */
  shared?: boolean;
  /** What the store holds, as records. Null when the store can't be read just now: nothing is done then. */
  read(vault: string): Records | null;
  /** Make the store hold these records. False when it could not be written. */
  write(vault: string, records: Records): boolean;
}

// --- paths: a file is named by its place inside the workspace, the same on every device -----------------------------
const inside = (vault: string, path: string): string | null => {
  const root = normalizePath(vault), full = normalizePath(path);
  if (full === root) return "";
  return full.startsWith(`${root}/`) && safeRelative(full.slice(root.length + 1)) ? full.slice(root.length + 1) : null;
};
const safeRelative = (relative: string) => relative.length > 0 && relative.length < 1000 && !relative.includes("\\") && relative.split("/").every((part) => part !== "" && part !== "." && part !== "..");
const outside = (vault: string, relative: string) => (relative === "" ? normalizePath(vault) : `${normalizePath(vault)}/${relative}`);
const object = (value: Json | undefined): Record<string, Json> | null => (value && typeof value === "object" && !Array.isArray(value) ? value : null);
const newId = (prefix: string) => globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const strings = (value: Json | undefined): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

// --- tags, pins, favorites and the order of files ------------------------------------------------------------------
// A tag is known by its name on every device (two tags can't share a name); the id Comet uses for it stays on the device.
const tagKey = (name: string) => name.trim().toLowerCase();
const validTag = (tag: Record<string, Json> | null): tag is { name: string; color: string } =>
  !!tag && typeof tag.name === "string" && !!tag.name.trim() && tag.name.length <= 200 && typeof tag.color === "string" && /^#[0-9a-f]{6}$/i.test(tag.color);
const organization: DataKindSpec = {
  id: "organization", file: "organization.json",
  read(vault) {
    if (!workspaceMetaReadable(vault)) return null;
    const meta = readWorkspaceMeta(vault), records: Records = {}, names = new Map<string, string>();
    for (const tag of meta.tags) {
      const key = tagKey(tag.name);
      names.set(tag.id, key);
      if (!(`tag:${key}` in records)) records[`tag:${key}`] = { name: tag.name, color: tag.color };
    }
    for (const [path, item] of Object.entries(meta.items)) {
      const relative = inside(vault, path);
      const tags = [...new Set(item.tags.map((id) => names.get(id)).filter((name): name is string => name !== undefined))].sort();
      if (relative && (item.pinned || item.favorite || tags.length)) records[`item:${relative}`] = { tags, pinned: item.pinned, favorite: item.favorite };
    }
    for (const [parent, children] of Object.entries(meta.order)) {
      const relative = inside(vault, parent);
      if (relative === null) continue;
      const list = children.map((child) => inside(vault, child)).filter((child): child is string => !!child);
      if (list.length) records[`order:${relative}`] = list;
    }
    return records;
  },
  write(vault, records) {
    if (!workspaceMetaReadable(vault)) return false;
    const before = readWorkspaceMeta(vault), here = new Map<string, WorkspaceTag>();
    for (const tag of before.tags) if (!here.has(tagKey(tag.name))) here.set(tagKey(tag.name), tag);
    const arrived = new Map<string, WorkspaceTag>(), used = new Set<string>();
    for (const key of Object.keys(records).filter((name) => name.startsWith("tag:")).sort()) {
      const tag = object(records[key]);
      if (!validTag(tag) || tagKey(tag.name) !== key.slice(4)) continue;
      let id = here.get(key.slice(4))?.id ?? newId("tag");
      while (used.has(id)) id = newId("tag");
      used.add(id);
      arrived.set(key.slice(4), { id, name: tag.name, color: tag.color });
    }
    // Tags keep the order they have here; ones that are new come after them, by name.
    const tags = [...[...here.keys()].filter((key) => arrived.has(key)), ...[...arrived.keys()].filter((key) => !here.has(key))].map((key) => arrived.get(key)!);
    const items: Record<string, ItemMeta> = {}, order: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(records)) {
      if (key.startsWith("item:") && safeRelative(key.slice(5))) {
        const item = object(value);
        if (!item) continue;
        const next: ItemMeta = { tags: [...new Set(strings(item.tags).map((name) => arrived.get(name)?.id).filter((id): id is string => !!id))], pinned: item.pinned === true, favorite: item.favorite === true };
        if (next.pinned || next.favorite || next.tags.length) items[outside(vault, key.slice(5))] = next;
      } else if (key.startsWith("order:") && (key === "order:" || safeRelative(key.slice(6)))) {
        const parent = outside(vault, key.slice(6));
        const list = strings(value).filter(safeRelative).map((child) => outside(vault, child)).filter((child) => child.startsWith(`${parent}/`));
        if (list.length) order[parent] = list;
      }
    }
    return saveWorkspaceMeta(vault, { tags, items, order } satisfies WorkspaceMeta);
  },
};

// --- calendar events ---------------------------------------------------------------------------------------------
const calendar: DataKindSpec = {
  id: "calendar", file: "calendar.json",
  read(vault) {
    const stored = readCalendar(vault);
    if (stored.status !== "ready") return null;
    return Object.fromEntries(stored.events.map((event) => [`event:${event.id}`, { title: event.title, date: event.date, time: event.time, notes: event.notes }]));
  },
  write(vault, records) {
    const stored = readCalendar(vault);
    if (stored.status !== "ready") return false;
    const arrived = new Map<string, CalendarEvent>();
    for (const [key, value] of Object.entries(records)) {
      const fields = key.startsWith("event:") ? object(value) : null;
      const event = fields && { id: key.slice(6), title: fields.title, date: fields.date, time: fields.time, notes: fields.notes };
      if (validCalendarEvent(event)) arrived.set(event.id, event);
    }
    // Events keep the order they have here; new ones follow, in a fixed order.
    const events = [...stored.events.filter((event) => arrived.has(event.id)).map((event) => arrived.get(event.id)!), ...[...arrived.keys()].filter((id) => !stored.events.some((event) => event.id === id)).sort().map((id) => arrived.get(id)!)];
    return saveCalendar(vault, events.slice(0, MAX_CALENDAR_EVENTS));
  },
};

// --- RSS feeds: which feeds, their names, icons, colours and order. Articles are fetched again on each device. --------
// A feed is known by its address on every device; the id Comet uses for it, and for what it read from it, stays on the device.
const FEED_ORDER = "feed-order";
const feeds: DataKindSpec = {
  id: "feeds", file: "feeds.json",
  read(vault) {
    const stored = readRssState(vault);
    if (stored.status !== "ready") return null;
    const records: Records = {}, order: string[] = [];
    for (const feed of stored.state.feeds) {
      if (feed.url.length > 1000 || `feed:${feed.url}` in records) continue;
      records[`feed:${feed.url}`] = { name: feed.name, siteUrl: feed.siteUrl, feedIconUrl: feed.feedIconUrl, icon: feed.icon as unknown as Json, color: feed.color };
      order.push(feed.url);
    }
    if (order.length) records[FEED_ORDER] = order;
    return records;
  },
  write(vault, records) {
    const stored = readRssState(vault);
    if (stored.status !== "ready") return false;
    const here = new Map<string, RssFeed>();
    for (const feed of stored.state.feeds) if (!here.has(feed.url)) here.set(feed.url, feed);
    const arrived = new Map<string, RssFeed>();
    for (const key of Object.keys(records).filter((name) => name.startsWith("feed:")).sort()) {
      const fields = object(records[key]), url = key.slice(5);
      if (!fields || typeof fields.name !== "string" || normalizeFeedUrl(url) !== url) continue;
      const was = here.get(url);
      arrived.set(url, { id: was?.id ?? rssId("feed"), name: fields.name, url, siteUrl: typeof fields.siteUrl === "string" ? fields.siteUrl : "", feedIconUrl: typeof fields.feedIconUrl === "string" ? fields.feedIconUrl : "", icon: (fields.icon ?? { kind: "auto" }) as unknown as RssFeed["icon"], color: typeof fields.color === "string" ? fields.color : "", lastFetchedAt: was?.lastFetchedAt ?? "", lastError: was?.lastError ?? "" });
    }
    const urls = [...new Set([...strings(records[FEED_ORDER]), ...here.keys(), ...[...arrived.keys()].sort()])].filter((url) => arrived.has(url)).slice(0, MAX_RSS_FEEDS);
    const list = urls.map((url) => arrived.get(url)!), kept = new Set(list.map((feed) => feed.id));
    // What was read from a feed that is gone goes with it; the rest of what this device fetched stays.
    return saveRssState(vault, { ...stored.state, feeds: list, articles: stored.state.articles.filter((article) => kept.has(article.feedId)) });
  },
};

// --- where the nodes of the brain view were put ------------------------------------------------------------------
const layout: DataKindSpec = {
  id: "layout", file: "layout.json",
  read(vault) {
    if (!graphLayoutReadable(vault)) return null;
    const records: Records = {};
    for (const [path, point] of Object.entries(readGraphLayout(vault))) {
      const relative = inside(vault, path);
      if (relative) records[`node:${relative}`] = { x: point.x, y: point.y };
    }
    return records;
  },
  write(vault, records) {
    if (!graphLayoutReadable(vault)) return false;
    const positions: Record<string, GraphPoint> = {};
    for (const key of Object.keys(records).sort()) {
      const point = key.startsWith("node:") && safeRelative(key.slice(5)) ? object(records[key]) : null;
      if (point && validGraphPoint(point) && Object.keys(positions).length < MAX_GRAPH_POSITIONS) positions[outside(vault, key.slice(5))] = { x: point.x, y: point.y };
    }
    try { saveGraphLayout(vault, positions, true); return true; } catch { return false; }
  },
};

// --- keyboard shortcuts: only the ones changed from what Comet starts with ---------------------------------------------
const shortcuts: DataKindSpec = {
  id: "shortcuts", file: "shortcuts.json", shared: true,
  read() {
    if (!settingsReadable()) return null;
    const current = readSettings().shortcuts, records: Records = {};
    for (const action of Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]) if (current[action] !== DEFAULT_SHORTCUTS[action]) records[`shortcut:${action}`] = current[action];
    return records;
  },
  write(_vault, records) {
    if (!settingsReadable()) return false;
    const changed: Record<string, Json> = {};
    for (const [key, value] of Object.entries(records)) if (key.startsWith("shortcut:")) changed[key.slice(9)] = value;
    return saveSettings({ ...readSettings(), shortcuts: readShortcuts(changed) });
  },
};

export const DATA_KINDS: DataKindSpec[] = [organization, calendar, feeds, layout, shortcuts];
export const DATA_FILES = DATA_KINDS.map((kind) => kind.file);
/** The kinds whose file is among these paths (as a sync reports them: full paths or paths inside the workspace). */
export function kindsOfPaths(paths: readonly string[]): DataKind[] {
  return DATA_KINDS.filter((kind) => paths.some((path) => { const name = normalizePath(path); return name === `.comet/${kind.file}` || name.endsWith(`/.comet/${kind.file}`); })).map((kind) => kind.id);
}

export interface DataIo {
  /** The text of each of these files of `.comet`; null for one that is not there. */
  read(vault: string, names: string[]): Promise<Record<string, string | null>>;
  write(vault: string, name: string, text: string, exists: boolean): Promise<void>;
  now(): number;
  store(): Pick<Storage, "getItem" | "setItem"> | undefined;
}
export interface WorkspaceDataOptions {
  kinds?: DataKindSpec[];
  /** How long after a change here the file is written, so a burst of changes is one write. */
  delay?: number;
  /** A file of this workspace was written. */
  wrote?(vault: string): void;
  /** The store of this kind was rewritten with what another device sent. */
  arrived?(kind: DataKind, vault: string): void;
}

const MEMORY = "comet:workspace-data:v1:";

export function createWorkspaceData(io: DataIo, options: WorkspaceDataOptions = {}) {
  const kinds = options.kinds ?? DATA_KINDS, delay = options.delay ?? 700;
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
    /** A store changed here. Shortcuts are written into the workspace that is open. */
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
export type { DataKind };
