/**
 * The workspace data the desktop app keeps in step with the files in the
 * workspace's `.comet` folder: one `DataKindSpec` for each kind, tying it to
 * the desktop's own store. The keeping itself, and the way two versions of a
 * file are put together, are shared with Comet Mobile and live in
 * `shared/ts/workspaceData.ts` and `shared/ts/portable.ts`.
 */
import { MAX_CALENDAR_EVENTS, readCalendar, saveCalendar, validCalendarEvent, type CalendarEvent } from "./calendar";
import { MAX_GRAPH_POSITIONS, graphLayoutReadable, readGraphLayout, saveGraphLayout, validGraphPoint, type GraphPoint } from "./graphLayout";
import { calloutsKind } from "../../../shared/ts/callouts";
import { currenciesKind } from "../../../shared/ts/currency";
import type { Json, Records } from "../../../shared/ts/portable";
import { IDENTITY_KEY, tagKey, validTag } from "../../../shared/ts/organization";
import { DATA_FILE_NAMES, createWorkspaceData as createSharedWorkspaceData, inside, kindsOfPaths as kindsAmong, outside, safeRelative, type DataIo, type DataKind, type DataKindSpec, type WorkspaceDataOptions } from "../../../shared/ts/workspaceData";
import { MAX_RSS_FEEDS, normalizeFeedUrl, readRssState, rssId, saveRssState, type RssFeed } from "./rss";
import { normalizePath } from "./vault";
import { readWorkspaceIdentities, saveWorkspaceIdentities } from "./workspaceIdentity";
import { readSettings, saveSettings, settingsReadable } from "./settings";
import { DEFAULT_SHORTCUTS, readShortcuts, type ShortcutAction } from "./shortcuts";
import { readWorkspaceMeta, saveWorkspaceMeta, workspaceMetaReadable, type ItemMeta, type WorkspaceMeta, type WorkspaceTag } from "./workspaceMeta";

const object = (value: Json | undefined): Record<string, Json> | null => (value && typeof value === "object" && !Array.isArray(value) ? value : null);
const newId = (prefix: string) => globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const strings = (value: Json | undefined): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

// --- tags, pins, favorites and the order of files ------------------------------------------------------------------
// A tag is known by its name on every device (two tags can't share a name); the id Comet uses for it stays on the device.
const organization: DataKindSpec = {
  id: "organization", file: DATA_FILE_NAMES.organization,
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
    // The workspace's icon travels with it, so the phone shows the same one. Its name stays this device's own.
    const icon = readWorkspaceIdentities()[normalizePath(vault)]?.icon;
    if (icon) records[IDENTITY_KEY] = { icon };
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
    const icon = object(records[IDENTITY_KEY])?.icon, identities = readWorkspaceIdentities(), place = normalizePath(vault);
    if (typeof icon === "string" && icon && [...icon].length <= 8 && identities[place]?.icon !== icon) saveWorkspaceIdentities({ ...identities, [place]: { name: identities[place]?.name ?? "", icon } });
    return saveWorkspaceMeta(vault, { tags, items, order } satisfies WorkspaceMeta);
  },
};

// --- calendar events ---------------------------------------------------------------------------------------------
const calendar: DataKindSpec = {
  id: "calendar", file: DATA_FILE_NAMES.calendar,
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
  id: "feeds", file: DATA_FILE_NAMES.feeds,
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
  id: "layout", file: DATA_FILE_NAMES.layout,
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
  id: "shortcuts", file: DATA_FILE_NAMES.shortcuts, shared: true,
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

export const DATA_KINDS: DataKindSpec[] = [organization, calendar, feeds, layout, shortcuts, currenciesKind(), calloutsKind()];
export const DATA_FILES = DATA_KINDS.map((kind) => kind.file);
/** The kinds whose file is among these paths (as a sync reports them: full paths or paths inside the workspace). */
export const kindsOfPaths = (paths: readonly string[]): DataKind[] => kindsAmong(paths, DATA_KINDS);

/** The keeper of this data, with the desktop's kinds unless others are given. */
export function createWorkspaceData(io: DataIo, options: Partial<WorkspaceDataOptions> = {}) {
  return createSharedWorkspaceData(io, { ...options, kinds: options.kinds ?? DATA_KINDS });
}
export type WorkspaceData = ReturnType<typeof createWorkspaceData>;
export type { DataIo, DataKind, DataKindSpec, WorkspaceDataOptions };
