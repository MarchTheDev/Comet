/**
 * Where the person is in the app.
 *
 * There are two kinds of place: lists (the workspaces, a folder, a search),
 * which stack up as one goes deeper, and one thing looked at (a file, the
 * sync page, the settings). A phone shows one of them at a time, the thing
 * looked at lying over the lists; a tablet shows the lists on the left and
 * the thing on the right, so going into another folder leaves the open note
 * where it is.
 *
 * Every step forward is also a step in the window's history, so the system's
 * own way of going back (the back button or gesture on Android) takes one
 * step back here, and leaves the app when there is nothing left to go back to.
 */
import { isWithin } from "./paths";

export type ListRoute = { kind: "workspaces" } | { kind: "folder"; workspace: string; folder: string } | { kind: "search"; workspace: string };
export type DetailRoute = { kind: "file"; workspace: string; path: string } | { kind: "sync" } | { kind: "settings" };
export interface Nav { lists: ListRoute[]; detail: DetailRoute | null }

export const START: Nav = { lists: [{ kind: "workspaces" }], detail: null };
/** How many steps back there are. */
export const depth = (nav: Nav) => nav.lists.length - 1 + (nav.detail ? 1 : 0);
export const topList = (nav: Nav) => nav.lists[nav.lists.length - 1];

export const pushList = (nav: Nav, route: ListRoute): Nav => ({ lists: [...nav.lists, route], detail: nav.detail });
/** Open something to look at. Says whether that was a step forward (nothing was open) or took the place of what was open. */
export const openDetail = (nav: Nav, route: DetailRoute): { nav: Nav; step: boolean } => ({ nav: { lists: nav.lists, detail: route }, step: nav.detail === null });

/** One step back. On a phone the thing looked at is closed first, because it is what is seen; on a tablet the lists go back first and the open thing stays until last. */
export function back(nav: Nav, wide: boolean): Nav {
  if (nav.detail && (!wide || nav.lists.length === 1)) return { lists: nav.lists, detail: null };
  if (nav.lists.length > 1) return { lists: nav.lists.slice(0, -1), detail: nav.detail };
  return nav;
}

const moved = (path: string, from: string, to: string) => (path === from ? to : `${to}${path.slice(from.length)}`);
/** The same places after a file or folder of a workspace got another name. */
export function afterRename(nav: Nav, workspace: string, from: string, to: string): Nav {
  return {
    lists: nav.lists.map((route) => (route.kind === "folder" && route.workspace === workspace && route.folder !== "" && isWithin(route.folder, from) ? { ...route, folder: moved(route.folder, from, to) } : route)),
    detail: nav.detail?.kind === "file" && nav.detail.workspace === workspace && isWithin(nav.detail.path, from) ? { ...nav.detail, path: moved(nav.detail.path, from, to) } : nav.detail,
  };
}
/** Is this place gone once that file or folder (or, with no path, the whole workspace) is removed? */
export function goneWith(route: ListRoute | DetailRoute, workspace: string, path: string): boolean {
  if (!("workspace" in route) || route.workspace !== workspace) return false;
  if (path === "") return true;
  if (route.kind === "folder") return route.folder !== "" && isWithin(route.folder, path);
  if (route.kind === "file") return isWithin(route.path, path);
  return false;
}
