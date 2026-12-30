/**
 * Keeps this device's favorites, pins and tags in step with the workspace's
 * `.comet/organization.json`, which the sync carries. The keeping itself is
 * the code the desktop app uses (shared/ts/workspaceData.ts); here it is given
 * this app's own store and this device's files.
 *
 * Comet Mobile keeps five kinds: the marks, the calendar's events, the feeds
 * followed, the kept currencies and the callout types. The other files in `.comet` (the brain view, shortcuts) are
 * synced like any file and left exactly as a computer wrote them.
 */
import { calloutsKind } from "../../shared/ts/callouts";
import { currenciesKind } from "../../shared/ts/currency";
import { createWorkspaceData, kindsOfPaths, type DataKind } from "../../shared/ts/workspaceData";
import type { Device } from "./device";
import { organizationKind } from "./organization";
import { calendarKind, feedsKind } from "./stores";

export function createData(device: Device, arrived: (workspace: string) => void, options: { delay?: number; store?: Pick<Storage, "getItem" | "setItem"> } = {}) {
  const kinds = [organizationKind(options.store), calendarKind(options.store), feedsKind(options.store), currenciesKind(options.store), calloutsKind(options.store)];
  const store = () => { try { return options.store ?? (typeof localStorage === "undefined" ? undefined : localStorage); } catch { return undefined; } };
  const keeper = createWorkspaceData({
    // A file that is not there reads as null; one that can't be read fails, so it is never taken for missing and written over.
    read: async (workspace, names) => Object.fromEntries(await Promise.all(names.map(async (name) => [name, await device.read(workspace, `.comet/${name}`)] as const))),
    write: async (workspace, name, text) => { await device.write(workspace, `.comet/${name}`, text); },
    now: () => Date.now(),
    store,
  }, {
    kinds,
    delay: options.delay,
    wrote: (workspace) => device.poke(workspace),
    arrived: (_kind: DataKind, workspace) => arrived(workspace),
  });
  return {
    open: (workspace: string) => keeper.open(workspace),
    /** Something of this workspace was changed here: its marks, unless another kind is named. */
    touched: (workspace: string, kind: "organization" | "calendar" | "feeds" | "currencies" | "callouts" = "organization") => keeper.touched(kind, workspace),
    /** A sync changed these files of a workspace (places inside it). */
    filesChanged: (workspace: string, paths: readonly string[]) => keeper.filesChanged(workspace, kindsOfPaths(paths, kinds)),
    flush: () => keeper.flush(),
  };
}
export type Data = ReturnType<typeof createData>;
