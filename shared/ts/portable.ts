/**
 * Workspace data that travels: tags, pins, calendar events and the like are
 * written to small files in the workspace's `.comet` folder, so the sync that
 * carries the notes carries them too.
 *
 * Two devices may change the same file between two syncs, and the sync keeps
 * only one of the two files. So a file is not a plain list: it is a set of
 * records, each with the time it was last changed, and a record that was
 * removed stays behind as a mark with the time of its removal. Two versions
 * of a file are then put together record by record, the later change winning,
 * and the result is the same whichever device does it and in whichever order.
 *
 * Nothing here touches storage, files or the clock; see `workspaceData.ts`.
 */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Records = Record<string, Json>;

/** One record as a file carries it. */
export interface FileRecord { at: number; value?: Json; gone?: true }
export type FileRecords = Record<string, FileRecord>;
export interface PortableDoc { format: "comet-workspace-data"; kind: string; version: 1; records: FileRecords }

/**
 * What this device remembers about a record: when it last changed, and a
 * fingerprint of what its own store held for it (empty when the store does
 * not hold it). `value` is kept only when the file has to say something the
 * store does not hold as given: a record the store refused or reshaped, which
 * must still travel on untouched to the devices that understand it.
 */
export interface Known { at: number; sum: string; gone?: true; value?: Json }
export type KnownMap = Record<string, Known>;

export const PORTABLE_FORMAT = "comet-workspace-data";
export const MAX_RECORDS = 20_000;
export const MAX_KEY_LENGTH = 1200;
/** A removal is remembered this long, so a device that was away can still learn of it. */
export const REMOVAL_MEMORY_MS = 400 * 24 * 60 * 60 * 1000;

/** JSON with the keys of every object in order, so equal values give equal text. */
export function canon(value: Json): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  return `{${Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canon(value[key])}`).join(",")}}`;
}

/** A short fingerprint of a value. Never empty, so "" can mean "not held". */
export function sum(value: Json): string {
  const text = canon(value);
  let a = 0xdeadbeef ^ text.length, b = 0x41c6ce57 ^ text.length;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, "0") + (a >>> 0).toString(16).padStart(8, "0");
}

const isJson = (value: unknown, depth = 0): value is Json => {
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || depth > 12) return false;
  return Array.isArray(value) ? value.every((item) => isJson(item, depth + 1)) : Object.values(value as object).every((item) => isJson(item, depth + 1));
};
const validTime = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** A removal old enough to be forgotten. */
export const expired = (record: { at: number; gone?: true }, now: number) => record.gone === true && now - record.at > REMOVAL_MEMORY_MS;

/**
 * Bring what this device remembers in line with what its store holds now:
 * a record that is new or different was changed here, one that is no longer
 * there was removed here. Records the store never held are left alone.
 */
export function noteLocal(known: KnownMap, current: Records, now: number): { known: KnownMap; changed: boolean } {
  const next: KnownMap = { ...known };
  let changed = false;
  for (const key of Object.keys(current)) {
    const was = known[key], held = sum(current[key]);
    if (was && !was.gone && was.sum === held) continue;
    next[key] = { at: Math.max(now, (was?.at ?? 0) + 1), sum: held };
    changed = true;
  }
  for (const key of Object.keys(known)) {
    const was = known[key];
    if (key in current || was.gone || was.sum === "") continue;
    next[key] = { at: Math.max(now, was.at + 1), sum: "", gone: true };
    changed = true;
  }
  return { known: next, changed };
}

/** What the file should say, from what is remembered and what the store holds. */
export function fileRecords(known: KnownMap, current: Records, now: number): FileRecords {
  const records: FileRecords = {};
  for (const key of Object.keys(known).sort()) {
    const item = known[key];
    if (item.gone) { if (!expired(item, now)) records[key] = { at: item.at, gone: true }; }
    else if (item.value !== undefined) records[key] = { at: item.at, value: item.value };
    else if (key in current) records[key] = { at: item.at, value: current[key] };
  }
  return records;
}

/** Which of two versions of one record stands: the later one; at the same moment a removal, then the larger text. */
function later(mine: FileRecord | undefined, theirs: FileRecord | undefined): "mine" | "theirs" {
  if (!theirs) return "mine";
  if (!mine) return "theirs";
  if (mine.at !== theirs.at) return mine.at > theirs.at ? "mine" : "theirs";
  if (!!mine.gone !== !!theirs.gone) return mine.gone ? "mine" : "theirs";
  if (mine.gone) return "mine";
  return canon(theirs.value ?? null) > canon(mine.value ?? null) ? "theirs" : "mine";
}

export interface Merged {
  /** What to remember from now on. */
  known: KnownMap;
  /** What the store should hold from now on. */
  records: Records;
  /** The store has to be written: something arrived that it did not have. */
  arrived: boolean;
}

/**
 * Put a file that arrived together with what this device has. `known` must
 * already be in line with `current` (see `noteLocal`).
 */
export function mergeRemote(known: KnownMap, current: Records, remote: FileRecords, now: number): Merged {
  const mine = fileRecords(known, current, now), next: KnownMap = { ...known }, records: Records = { ...current };
  let arrived = false;
  for (const key of Object.keys(remote)) {
    const theirs = remote[key];
    if (expired(theirs, now) || later(mine[key], theirs) === "mine") continue;
    if (theirs.gone) {
      if (key in records) { delete records[key]; arrived = true; }
      next[key] = { at: theirs.at, sum: "", gone: true };
    } else {
      const value = theirs.value ?? null;
      if (!(key in records) || sum(records[key]) !== sum(value)) arrived = true;
      records[key] = value;
      next[key] = { at: theirs.at, sum: sum(value) };
    }
  }
  return { known: next, records, arrived };
}

/**
 * After the store was written, look at what it really holds. A record it
 * refused or reshaped keeps travelling as it arrived, and is not taken for a
 * change made here.
 */
export function settle(known: KnownMap, wanted: Records, held: Records): KnownMap {
  const next: KnownMap = { ...known };
  for (const key of Object.keys(wanted)) {
    const item = next[key];
    if (!item || item.gone) continue;
    if (!(key in held)) next[key] = { at: item.at, sum: "", value: item.value ?? wanted[key] };
    else if (sum(held[key]) !== sum(wanted[key])) next[key] = { at: item.at, sum: sum(held[key]), value: item.value ?? wanted[key] };
  }
  return next;
}

/** Forget removals that are old enough, and never remember more than the limit. */
export function prune(known: KnownMap, now: number): KnownMap {
  const entries = Object.entries(known).filter(([, item]) => !expired(item, now));
  if (entries.length <= MAX_RECORDS) return Object.fromEntries(entries);
  // Too many: the oldest removals are the first to go.
  const kept = entries.filter(([, item]) => !item.gone), marks = entries.filter(([, item]) => item.gone).sort((a, b) => b[1].at - a[1].at);
  return Object.fromEntries([...kept, ...marks.slice(0, Math.max(0, MAX_RECORDS - kept.length))]);
}

export function serializeDoc(kind: string, records: FileRecords): string {
  const sorted: FileRecords = {};
  for (const key of Object.keys(records).sort()) {
    const record = records[key];
    sorted[key] = record.gone ? { at: record.at, gone: true } : { at: record.at, value: JSON.parse(canon(record.value ?? null)) as Json };
  }
  return `${JSON.stringify({ format: PORTABLE_FORMAT, kind, version: 1, records: sorted } satisfies PortableDoc, null, 1)}\n`;
}

export type DocRead = { status: "ready"; records: FileRecords } | { status: "invalid" };
/**
 * Read a file. A file of another kind, of a newer version, or one that is
 * damaged is "invalid": it is left exactly as it is, never taken for empty.
 * Single records that make no sense are skipped; the rest is still used.
 */
export function parseDoc(kind: string, raw: string): DocRead {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { status: "invalid" }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { status: "invalid" };
  const doc = parsed as Partial<PortableDoc>;
  if (doc.format !== PORTABLE_FORMAT || doc.kind !== kind || doc.version !== 1 || !doc.records || typeof doc.records !== "object" || Array.isArray(doc.records)) return { status: "invalid" };
  const entries = Object.entries(doc.records as Record<string, unknown>);
  if (entries.length > MAX_RECORDS * 2) return { status: "invalid" };
  const records: FileRecords = {};
  for (const [key, item] of entries) {
    if (!key || key.length > MAX_KEY_LENGTH || !item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (!validTime(record.at)) continue;
    if (record.gone === true) records[key] = { at: record.at, gone: true };
    else if (record.value !== undefined && isJson(record.value)) records[key] = { at: record.at, value: record.value };
  }
  return { status: "ready", records };
}

export function parseKnown(raw: string | null): KnownMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const known: KnownMap = {};
    for (const [key, item] of Object.entries(parsed as Record<string, unknown>)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const entry = item as Record<string, unknown>;
      if (!validTime(entry.at) || typeof entry.sum !== "string") continue;
      known[key] = { at: entry.at, sum: entry.sum, ...(entry.gone === true ? { gone: true as const } : {}), ...(entry.value !== undefined && isJson(entry.value) ? { value: entry.value } : {}) };
    }
    return known;
  } catch { return {}; }
}

/** The two say the same, removals that are old enough to be forgotten aside. */
export function sameFileRecords(a: FileRecords, b: FileRecords, now: number): boolean {
  const live = (records: FileRecords) => Object.fromEntries(Object.entries(records).filter(([, record]) => !expired(record, now)));
  return canon(live(a) as unknown as Json) === canon(live(b) as unknown as Json);
}

/** A value kept in this device's storage is there and can be read: false means "do not touch", never "empty". */
export function storedObjectReadable(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined || raw === "") return true;
  try { const value: unknown = JSON.parse(raw); return !!value && typeof value === "object" && !Array.isArray(value); } catch { return false; }
}
