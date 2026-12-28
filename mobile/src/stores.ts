/**
 * What a workspace remembers besides its files, on this device: the events of
 * its calendar and the feeds it follows. Both are kept as records, exactly as
 * they travel in the workspace's `.comet/calendar.json` and `.comet/feeds.json`
 * (the desktop app writes the same records), so what is added on a phone shows
 * on a computer and the other way round. A record this app does not know is
 * kept as it came.
 */
import { validCalendarEvent, type CalendarEvent } from "../../shared/ts/calendar";
import { normalizeFeedUrl } from "../../shared/ts/feedAddress";
import type { Json, Records } from "../../shared/ts/portable";
import { DATA_FILE_NAMES, type DataKindSpec } from "../../shared/ts/workspaceData";

type Store = Pick<Storage, "getItem" | "setItem">;
const browserStore = (): Store | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };
const object = (value: unknown): value is Record<string, Json> => !!value && typeof value === "object" && !Array.isArray(value);

function recordStore(kind: "calendar" | "feeds") {
  const key = `comet-mobile:${kind}:v1:`;
  /** Null when it can't be read just now, which is never taken for "nothing". */
  const read = (workspace: string, store: Store | undefined = browserStore()): Records | null => {
    if (!store) return null;
    try {
      const raw = store.getItem(key + workspace);
      if (raw === null) return {};
      const parsed: unknown = JSON.parse(raw);
      return object(parsed) ? parsed as Records : null;
    } catch { return null; }
  };
  const save = (workspace: string, records: Records, store: Store | undefined = browserStore()): boolean => {
    if (!store) return false;
    try { store.setItem(key + workspace, JSON.stringify(records)); return true; } catch { return false; }
  };
  const spec = (store?: Store): DataKindSpec => ({ id: kind, file: DATA_FILE_NAMES[kind], read: (workspace) => read(workspace, store ?? browserStore()), write: (workspace, records) => save(workspace, records, store ?? browserStore()) });
  return { read, save, spec };
}

// --- the calendar -----------------------------------------------------------------------------------------------------
const calendar = recordStore("calendar");
export const calendarKind = calendar.spec;
const EVENT = "event:";

/** The events of a workspace, earliest first. Null when they can't be read just now. */
export function readEvents(workspace: string, store?: Store): CalendarEvent[] | null {
  const records = calendar.read(workspace, store ?? browserStore());
  if (!records) return null;
  const events: CalendarEvent[] = [];
  for (const [name, value] of Object.entries(records)) {
    if (!name.startsWith(EVENT) || !object(value)) continue;
    const event = { id: name.slice(EVENT.length), title: value.title, date: value.date, time: value.time, notes: value.notes };
    if (validCalendarEvent(event)) events.push(event);
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || (a.time || "99").localeCompare(b.time || "99") || a.title.localeCompare(b.title));
}
/** Add an event, or change the one with its id. False when it is not an event or could not be kept. */
export function saveEvent(workspace: string, event: CalendarEvent, store?: Store): boolean {
  const records = calendar.read(workspace, store ?? browserStore());
  if (!records || !validCalendarEvent(event)) return false;
  return calendar.save(workspace, { ...records, [EVENT + event.id]: { title: event.title, date: event.date, time: event.time, notes: event.notes } }, store ?? browserStore());
}
export function removeEvent(workspace: string, id: string, store?: Store): boolean {
  const records = calendar.read(workspace, store ?? browserStore());
  if (!records) return false;
  const next = { ...records };
  delete next[EVENT + id];
  return calendar.save(workspace, next, store ?? browserStore());
}

// --- the feeds a workspace follows --------------------------------------------------------------------------------------
const feeds = recordStore("feeds");
export const feedsKind = feeds.spec;
const FEED = "feed:", ORDER = "feed-order";
export const MAX_FEEDS = 200;

export interface Feed { url: string; name: string; siteUrl: string; color: string }

/** The feeds of a workspace, in the order the person gave them. Null when they can't be read just now. */
export function readFeeds(workspace: string, store?: Store): Feed[] | null {
  const records = feeds.read(workspace, store ?? browserStore());
  if (!records) return null;
  const found = new Map<string, Feed>();
  for (const name of Object.keys(records).filter((item) => item.startsWith(FEED)).sort()) {
    const value = records[name], url = name.slice(FEED.length);
    if (!object(value) || typeof value.name !== "string" || normalizeFeedUrl(url) !== url) continue;
    found.set(url, { url, name: value.name, siteUrl: typeof value.siteUrl === "string" ? value.siteUrl : "", color: typeof value.color === "string" ? value.color : "" });
  }
  const order = Array.isArray(records[ORDER]) ? (records[ORDER] as Json[]).filter((item): item is string => typeof item === "string") : [];
  return [...new Set([...order, ...found.keys()])].filter((url) => found.has(url)).map((url) => found.get(url)!);
}
/** Follow a feed, or change what is kept about one. What the desktop keeps about it besides (its icon) stays. */
export function saveFeed(workspace: string, feed: Feed, store?: Store): boolean {
  const records = feeds.read(workspace, store ?? browserStore());
  if (!records || normalizeFeedUrl(feed.url) !== feed.url) return false;
  const was = object(records[FEED + feed.url]) ? records[FEED + feed.url] as Record<string, Json> : { feedIconUrl: "", icon: { kind: "auto" } };
  const order = Array.isArray(records[ORDER]) ? (records[ORDER] as Json[]).filter((item): item is string => typeof item === "string") : (readFeeds(workspace, store) ?? []).map((item) => item.url);
  if (!order.includes(feed.url) && order.length >= MAX_FEEDS) return false;
  return feeds.save(workspace, { ...records, [FEED + feed.url]: { ...was, name: feed.name, siteUrl: feed.siteUrl, color: feed.color }, [ORDER]: order.includes(feed.url) ? order : [...order, feed.url] }, store ?? browserStore());
}
export function removeFeed(workspace: string, url: string, store?: Store): boolean {
  const records = feeds.read(workspace, store ?? browserStore());
  if (!records) return false;
  const next = { ...records };
  delete next[FEED + url];
  if (Array.isArray(next[ORDER])) next[ORDER] = (next[ORDER] as Json[]).filter((item) => item !== url);
  return feeds.save(workspace, next, store ?? browserStore());
}
