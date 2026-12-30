/**
 * The door between Comet Mobile's window and the device it runs on.
 *
 * The window names a workspace by its folder's name and a file by its place
 * inside the workspace; the device is asked with full paths (`mobile_*` and
 * `lan_sync_*` in src-tauri). Opened in an ordinary browser, where there is
 * no device behind the window, a stand-in with a few sample notes takes its
 * place (standIn.ts), so the app can be looked at and tested without a phone.
 */
import { parseRemoteWorkspaces, parseReplaced, parseSyncStatus, timeZoneMinutes, type RemoteWorkspace, type ReplacedFiles, type SyncStatus } from "../../shared/ts/lanSync";

export interface Entry {
  name: string;
  /** Its place inside the workspace. */
  path: string;
  dir: boolean;
  size: number;
  modified: number;
}
export interface Hit { path: string; line: string }

export type DeviceEvent =
  | { kind: "status"; status: SyncStatus }
  /** A sync is about to read the files: save what is being typed, then answer `flushed(id)`. */
  | { kind: "flush"; id: number }
  /** A sync changed these files of a workspace. */
  | { kind: "changed"; workspace: string; paths: string[] };

export interface Device {
  /** True for the stand-in a browser gets. */
  readonly sample: boolean;
  /** The folder on the device that holds the workspaces, for telling the person where their files are. */
  readonly home: string;
  workspaces(): Promise<Entry[]>;
  createWorkspace(name: string): Promise<void>;
  removeWorkspace(name: string): Promise<void>;
  list(workspace: string, folder: string): Promise<Entry[]>;
  all(workspace: string): Promise<Entry[]>;
  /** The text of a file; null when it is not there. */
  read(workspace: string, path: string): Promise<string | null>;
  /** Replace a file's text, or make the file. Says when it was changed. */
  write(workspace: string, path: string, text: string): Promise<number>;
  bytes(workspace: string, path: string): Promise<Uint8Array>;
  createNote(workspace: string, path: string, text: string): Promise<void>;
  createFolder(workspace: string, path: string): Promise<void>;
  /** Bring in a file of any kind, under a name nothing there has yet. */
  addFile(workspace: string, path: string, file: Blob): Promise<void>;
  /** Where the window can play a film or music from, without having all of it at once. */
  address(workspace: string, path: string): Promise<string>;
  /** Says the new place inside the workspace. */
  rename(workspace: string, path: string, name: string): Promise<string>;
  /** Put a file or folder into another folder of its workspace ("" for the top). Says the new place. */
  move(workspace: string, path: string, folder: string): Promise<string>;
  remove(workspace: string, path: string): Promise<void>;
  search(workspace: string, query: string): Promise<Hit[]>;

  /** A feed, or the page that names one, from the web. Only public addresses are asked. */
  fetchText(url: string): Promise<{ finalUrl: string; contentType: string; body: string }>;
  /** A picture from the web as a `data:` address. `referer`: the article it is in. */
  fetchImage(url: string, referer?: string): Promise<string>;
  /** Where YouTube's player is asked from, or null when the window may ask it itself. */
  player(): Promise<string | null>;
  /** Hands a web or mail address to the phone, which opens it in its own browser or mail. */
  openUrl(url: string): Promise<void>;

  syncStatus(): Promise<SyncStatus | null>;
  syncEnable(on: boolean): Promise<void>;
  syncName(name: string): Promise<void>;
  pairStart(): Promise<string>;
  pairStop(): Promise<void>;
  pair(address: string, code: string): Promise<string>;
  forget(peer: string): Promise<void>;
  share(workspace: string, on: boolean): Promise<void>;
  remote(peer: string): Promise<RemoteWorkspace[]>;
  /**
   * Bring a workspace of another device here, under this name. With `into`, it is joined with that workspace of this
   * device instead: the files of both are kept, and where the same file differs both versions are.
   * Says the name it has on this device.
   */
  join(share: string, name: string, into?: string): Promise<string>;
  syncNow(): Promise<number>;
  /** The files a sync replaced or removed here and put aside: how many, how much room, and how long they are kept. Null when it can't be told. */
  replaced(): Promise<ReplacedFiles | null>;
  keepReplaced(days: number, megabytes: number): Promise<ReplacedFiles | null>;
  clearReplaced(): Promise<ReplacedFiles | null>;
  /** Something in this workspace was saved: sync it soon. */
  poke(workspace: string): void;
  flushed(id: number): void;
  /** The app is in front again: the sync opens its connections anew and syncs now. */
  wake(): void;
  listen(listener: (event: DeviceEvent) => void): () => void;
}

/** The workspace a full path on the device is in, and the place inside it; null when it is in none. */
export function placeOf(home: string, full: string): { workspace: string; path: string } | null {
  const plain = full.replace(/\\/g, "/").replace(/\/+$/, ""), root = home.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!plain.startsWith(`${root}/`)) return null;
  const rest = plain.slice(root.length + 1), cut = rest.indexOf("/");
  return cut < 0 ? { workspace: rest, path: "" } : { workspace: rest.slice(0, cut), path: rest.slice(cut + 1) };
}

/** What the sync says in a computer's words, said for a phone or tablet. */
export const inDeviceWords = (message: string) => message
  .replace(/\bon this computer\b/g, "on this device")
  .replace(/\bthis computer\b/g, "this device")
  .replace(/\bThis computer\b/g, "This device");

const failure = (error: unknown) => new Error(inDeviceWords(typeof error === "string" ? error : error instanceof Error ? error.message : "That didn't work."));

interface RawEntry { name: string; path: string; dir: boolean; size: number; modified: number }

/** A file is brought in this much at a time. */
const PIECE = 1024 * 1024;

async function tauriDevice(): Promise<Device> {
  const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const ask = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => { try { return await invoke<T>(command, args); } catch (error) { throw failure(error); } };
  const home = (await ask<string>("mobile_home")).replace(/\/+$/, "");
  const full = (workspace: string, path = "") => `${home}/${workspace}${path ? `/${path}` : ""}`;
  const entries = (raw: RawEntry[]): Entry[] => raw.map((item) => ({ name: item.name, path: placeOf(home, item.path)?.path ?? item.name, dir: item.dir, size: item.size, modified: item.modified })).filter((item) => item.path !== "");
  const listeners = new Set<(event: DeviceEvent) => void>();
  const tell = (event: DeviceEvent) => { for (const listener of [...listeners]) { try { listener(event); } catch { /* one listener failing must not stop the others */ } } };
  void listen<unknown>("lan-sync", (event) => { const status = parseSyncStatus(event.payload); if (status) tell({ kind: "status", status }); });
  void listen<{ id?: number }>("lan-sync-flush", (event) => tell({ kind: "flush", id: event.payload?.id ?? 0 }));
  void listen<{ vault?: string; paths?: string[] }>("lan-sync-changed", (event) => {
    const place = typeof event.payload?.vault === "string" ? placeOf(home, event.payload.vault) : null;
    if (!place || place.path) return;
    const paths = (Array.isArray(event.payload?.paths) ? event.payload.paths : []).map((path) => (typeof path === "string" ? placeOf(home, path) : null)).filter((item): item is { workspace: string; path: string } => !!item && item.workspace === place.workspace).map((item) => item.path);
    tell({ kind: "changed", workspace: place.workspace, paths });
  });
  return {
    sample: false,
    home,
    workspaces: async () => (await ask<RawEntry[]>("mobile_list", { folder: home })).filter((item) => item.dir).map((item) => ({ name: item.name, path: item.name, dir: true, size: 0, modified: item.modified })),
    createWorkspace: (name) => ask("mobile_create_folder", { path: full(name) }),
    // It stops being synced first, and only then is it removed here: a workspace must never be seen by a sync while it is being emptied.
    removeWorkspace: async (name) => { await ask("lan_sync_share", { path: full(name), on: false }); await ask("mobile_delete", { path: full(name) }); },
    list: async (workspace, folder) => entries(await ask<RawEntry[]>("mobile_list", { folder: full(workspace, folder) })),
    all: async (workspace) => entries(await ask<RawEntry[]>("mobile_all", { folder: full(workspace) })),
    read: (workspace, path) => ask<string | null>("mobile_read", { path: full(workspace, path) }),
    write: (workspace, path, text) => ask<number>("mobile_write", { path: full(workspace, path), text }),
    bytes: async (workspace, path) => new Uint8Array(await ask<ArrayBuffer>("mobile_bytes", { path: full(workspace, path) })),
    createNote: (workspace, path, text) => ask("mobile_create_note", { path: full(workspace, path), text }),
    createFolder: (workspace, path) => ask("mobile_create_folder", { path: full(workspace, path) }),
    addFile: async (workspace, path, file) => {
      const part = Math.floor(Math.random() * 2 ** 32);
      let at = 0;
      do {
        const piece = new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer()), last = at + piece.length >= file.size;
        await ask("mobile_add_file", { path: full(workspace, path), bytes: Array.from(piece), part, at, last });
        at += PIECE;
      } while (at < file.size);
    },
    address: async (workspace, path) => convertFileSrc(full(workspace, path)),
    rename: async (workspace, path, name) => placeOf(home, await ask<string>("mobile_rename", { path: full(workspace, path), name }))?.path ?? path,
    move: async (workspace, path, folder) => placeOf(home, await ask<string>("mobile_move", { path: full(workspace, path), folder: full(workspace, folder) }))?.path ?? path,
    remove: (workspace, path) => ask("mobile_delete", { path: full(workspace, path) }),
    search: async (workspace, query) => (await ask<Hit[]>("mobile_search", { folder: full(workspace), query })).map((hit) => ({ path: placeOf(home, hit.path)?.path ?? "", line: hit.line })).filter((hit) => hit.path),
    syncStatus: async () => parseSyncStatus(await ask<unknown>("lan_sync_status", { zone: timeZoneMinutes() })),
    syncEnable: (on) => ask("lan_sync_set_enabled", { on }),
    syncName: (name) => ask("lan_sync_set_name", { name }),
    pairStart: () => ask<string>("lan_sync_pair_start"),
    pairStop: () => ask("lan_sync_pair_stop"),
    pair: (address, code) => ask<string>("lan_sync_pair", { address, code }),
    forget: (peer) => ask("lan_sync_forget", { peer }),
    share: (workspace, on) => ask("lan_sync_share", { path: full(workspace), on }),
    remote: async (peer) => parseRemoteWorkspaces(await ask<unknown>("lan_sync_remote", { peer })),
    join: async (share, name, into) => placeOf(home, await ask<string>("lan_sync_join", { share, name, folder: into ? full(into) : home, merge: !!into }))?.workspace ?? into ?? name,
    syncNow: () => ask<number>("lan_sync_now"),
    replaced: async () => parseReplaced(await ask<unknown>("lan_sync_replaced")),
    keepReplaced: async (days, megabytes) => parseReplaced(await ask<unknown>("lan_sync_set_replaced", { days, megabytes })),
    clearReplaced: async () => parseReplaced(await ask<unknown>("lan_sync_clear_replaced")),
    fetchText: (url) => ask("mobile_fetch_text", { url }),
    fetchImage: (url, referer) => ask("mobile_fetch_image", { url, referer: referer ?? null }),
    player: () => ask("mobile_player"),
    openUrl: (url) => ask("plugin:opener|open_url", { url }),
    poke: (workspace) => { void invoke("lan_sync_poke", { path: full(workspace) }).catch(() => undefined); },
    flushed: (id) => { void invoke("lan_sync_flushed", { id }).catch(() => undefined); },
    wake: () => { void invoke("lan_sync_wake").catch(() => undefined); },
    listen: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

/** The device this window runs on, or the stand-in when there is none. */
export async function loadDevice(): Promise<Device> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) return tauriDevice();
  return (await import("./standIn")).standInDevice();
}
