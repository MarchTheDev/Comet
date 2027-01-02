// Sync between a person's devices on the same network: what an app's window
// knows about it. The work itself is done by the engine in shared/sync, which
// the desktop app and Comet Mobile are both built from; this file is shared
// by both as well, so a change here changes both apps.

export interface SyncPeer { id: string; name: string; online: boolean; address: string; synced: number }
export interface SyncFound { id: string; name: string; address: string }
export interface SyncShare { id: string; name: string; path: string; state: "idle" | "syncing" | "error"; message: string; notes: string[]; synced: number }
export interface SyncStatus {
  enabled: boolean;
  running: boolean;
  discovery: boolean;
  id: string;
  name: string;
  address: string;
  port: number;
  peers: SyncPeer[];
  found: SyncFound[];
  shares: SyncShare[];
  pairing: { code: string; seconds: number } | null;
  replaced: string;
}
export interface RemoteWorkspace { id: string; name: string; here: string | null }

export const SYNC_PORT = 47820;
export const CODE_LENGTH = 12;
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const text = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => !!item && typeof item === "object") : []);

/** What the desktop app reports, read without trusting its shape. */
export function parseSyncStatus(value: unknown): SyncStatus | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const pairing = raw.pairing && typeof raw.pairing === "object" ? raw.pairing as Record<string, unknown> : null;
  return {
    enabled: raw.enabled === true,
    running: raw.running === true,
    discovery: raw.discovery === true,
    id: text(raw.id),
    name: text(raw.name),
    address: text(raw.address),
    port: count(raw.port) || SYNC_PORT,
    peers: list(raw.peers).filter((peer) => text(peer.id)).map((peer) => ({ id: text(peer.id), name: text(peer.name) || "Another computer", online: peer.online === true, address: text(peer.address), synced: count(peer.synced) })),
    found: list(raw.found).filter((item) => text(item.id) && text(item.address)).map((item) => ({ id: text(item.id), name: text(item.name) || "Another computer", address: text(item.address) })),
    shares: list(raw.shares).filter((share) => text(share.id)).map((share) => ({
      id: text(share.id), name: text(share.name) || "Workspace", path: text(share.path),
      state: share.state === "syncing" || share.state === "error" ? share.state : "idle",
      message: text(share.message),
      notes: Array.isArray(share.notes) ? share.notes.filter((note): note is string => typeof note === "string") : [],
      synced: count(share.synced),
    })),
    pairing: pairing && text(pairing.code) ? { code: text(pairing.code), seconds: count(pairing.seconds) } : null,
    replaced: text(raw.replaced),
  };
}

/** What a sync put aside instead of destroying it, and for how long and up to how much it is kept. */
export interface ReplacedFiles { bytes: number; files: number; days: number; megabytes: number; folder: string }

export const REPLACED_DAYS = [1, 7, 30, 90];
export const REPLACED_MEGABYTES = [50, 200, 500, 2000];

export function parseReplaced(value: unknown): ReplacedFiles | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const amount = (given: unknown) => (typeof given === "number" && Number.isFinite(given) && given >= 0 ? Math.floor(given) : 0);
  const days = amount(raw.days), megabytes = amount(raw.megabytes);
  if (!days || !megabytes) return null;
  return { bytes: amount(raw.bytes), files: amount(raw.files), days, megabytes, folder: typeof raw.folder === "string" ? raw.folder : "" };
}

/** "0 KB", "340 KB", "12.4 MB", "1.2 GB": how much room something takes. */
export function roomTaken(bytes: number): string {
  if (!(bytes > 0)) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const megabytes = bytes / (1024 * 1024);
  if (megabytes < 1000) return `${megabytes < 100 ? megabytes.toFixed(1).replace(/\.0$/, "") : Math.round(megabytes)} MB`;
  return `${(megabytes / 1024).toFixed(1).replace(/\.0$/, "")} GB`;
}

/** "2 GB" or "500 MB" for a limit given in megabytes. */
export const roomLimit = (megabytes: number) => (megabytes >= 1000 ? `${megabytes / 1000} GB` : `${megabytes} MB`);

export function parseRemoteWorkspaces(value: unknown): RemoteWorkspace[] {
  return list(value).filter((item) => text(item.id)).map((item) => ({ id: text(item.id), name: text(item.name) || "Workspace", here: text(item.here) || null }));
}

/** A code as it is being typed: capitals, in groups of four. Letters that never occur in a code are dropped. */
export function tidyCode(input: string): string {
  const kept = [...input.toUpperCase()].filter((letter) => CODE_LETTERS.includes(letter)).slice(0, CODE_LENGTH).join("");
  return kept.replace(/(.{4})(?=.)/g, "$1-");
}
export const codeComplete = (input: string) => tidyCode(input).replace(/-/g, "").length === CODE_LENGTH;

/** "9:05" for the time a code is still good. */
export function countdown(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The address to give the other person: the port is only named when it is not the usual one. */
export function shownAddress(status: Pick<SyncStatus, "address" | "port">): string {
  if (!status.address) return "";
  return status.port && status.port !== SYNC_PORT ? `${status.address}:${status.port}` : status.address;
}

/** When something last happened, in words. */
export function sinceText(then: number, now: number): string {
  if (!then) return "never";
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return days === 1 ? "yesterday" : `${days} days ago`;
  return new Date(then).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// "C:\\Notes\\a.md" and "C:/Notes/a.md" name one file
const plainPath = (path: string) => path.replace(/[\\/]+/g, "/").replace(/(.)\/$/, "$1");
export const sameSyncPath = (a: string, b: string) => plainPath(a) === plainPath(b);

/** The synced workspace kept in this folder, if it is one. */
export function shareAt(status: SyncStatus | null, folder: string): SyncShare | undefined {
  if (!status || !folder) return undefined;
  return status.shares.find((share) => sameSyncPath(share.path, folder));
}

/** One line that says how a synced workspace is doing. */
export function shareLine(share: SyncShare, status: Pick<SyncStatus, "enabled" | "peers">, now: number): string {
  if (!status.enabled) return "Sync is turned off.";
  if (share.state === "syncing") return "Syncing…";
  if (share.state === "error") return share.message || "The last sync didn't finish.";
  if (!status.peers.length) return "Pair another computer to start syncing.";
  if (share.message) return share.message;
  if (!share.synced) return status.peers.some((peer) => peer.online) ? "Waiting for its first sync." : "Waiting for another computer to come online.";
  return `Up to date. Synced ${sinceText(share.synced, now)}.`;
}

/** Minutes this computer's clock is ahead of UTC, for naming kept copies in local time. */
export const timeZoneMinutes = (date = new Date()) => -date.getTimezoneOffset();

/** Is this file one of the ones a sync just changed? */
export function touchedBy(paths: readonly string[], path: string): boolean {
  return !!path && paths.some((changed) => sameSyncPath(changed, path));
}

/** Where to keep the version that came from elsewhere while this one was being typed in. */
export function conflictCopyPath(path: string, when: Date, from = "from another computer"): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const folder = path.slice(0, cut + 1), name = path.slice(cut + 1);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name, ending = dot > 0 ? name.slice(dot) : "";
  const two = (value: number) => String(value).padStart(2, "0");
  const stamp = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())} ${two(when.getHours())}.${two(when.getMinutes())}.${two(when.getSeconds())}`;
  return `${folder}${stem} (conflict ${from}, ${stamp})${ending}`;
}
