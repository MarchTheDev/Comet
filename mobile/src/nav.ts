/**
 * Where the person is in the app.
 *
 * One thing is looked at a time: a note, a board, the calendar, the settings.
 * What is open at once is kept as tabs, and the way that led here as a trail
 * that can be walked back and forward, as in a browser. The place on the trail
 * is also written in the window's own history (App.tsx), so the system's way
 * of going back takes the same step.
 */
import { isTemplate, isWithin } from "./paths";

export type ToolId = "calculator" | "dates" | "percent" | "units" | "currency" | "subscriptions";
export type Route =
  | { kind: "home" } | { kind: "workspaces" } | { kind: "calendar" } | { kind: "tools" } | { kind: "sync" } | { kind: "settings" }
  | { kind: "file"; workspace: string; path: string }
  /** A workspace as a map of its notes and the links between them. */
  | { kind: "brain"; workspace: string }
  /** The feeds of the chosen workspace, and the articles of one of them ("" for all of them, "saved" for the saved ones). */
  | { kind: "feeds" } | { kind: "articles"; feed: string } | { kind: "article"; id: string }
  | { kind: "tool"; tool: ToolId }
  | { kind: "templates" }
  /** The callout types, and one of them by a word of it ("" for a new one). */
  | { kind: "callouts" } | { kind: "callout"; word: string };
/** A page, with a number that stays the same when its file gets another name. */
export interface Place { id: number; route: Route }
export interface Nav {
  tabs: Place[];
  /** The tab that is seen. */
  tab: number;
  trail: Place[];
  /** Where on the trail the person is. */
  at: number;
}

let count = 0;
const placed = (route: Route): Place => ({ id: ++count, route });
export const same = (a: Route, b: Route) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Route>;
  return [...keys].every((key) => a[key] === b[key]);
};
/** The app as it opens: with these tabs, the one at `tab` seen. */
export function begin(routes: readonly Route[] = [], tab = 0): Nav {
  const tabs = (routes.length ? routes : [{ kind: "home" } as Route]).map(placed);
  const seen = tabs[tab] ? tab : 0;
  return { tabs, tab: seen, trail: [tabs[seen]], at: 0 };
}
export const here = (nav: Nav): Route => nav.tabs[nav.tab].route;

/** The part of the app a page belongs under; null when it is one, or belongs to none. */
export const partOf = (route: Route): "feeds" | "tools" | "templates" | null =>
  route.kind === "articles" || route.kind === "article" ? "feeds" : route.kind === "tool" && route.tool !== "subscriptions" ? "tools" : route.kind === "file" && isTemplate(route.path) ? "templates" : null;
/**
 * Where a swipe from the edge and the button at the top left lead back to. From a page below another that is the page
 * above it, also when the person came from somewhere else; from a part of the app nowhere, as nothing is above it;
 * and from any other page the step before.
 */
export function backFrom(nav: Nav): Route | null {
  const route = here(nav), part = partOf(route);
  if (route.kind === "article") return nav.trail.slice(0, nav.at).reverse().find((step) => step.route.kind === "articles")?.route ?? { kind: "articles", feed: "" };
  if (part) return { kind: part };
  // A file is put away, not traded for the one before it: it leads home, where the drawer has the others.
  if (route.kind === "file") return { kind: "home" };
  if (["home", "calendar", "feeds", "tools", "templates"].includes(route.kind) || (route.kind === "tool" && route.tool === "subscriptions")) return null;
  return nav.trail[nav.at - 1]?.route ?? null;
}

/** Show a place: in the tab that has it, else in the place of what is seen, or in a tab of its own. */
function seen(nav: Nav, place: Place, fresh: boolean): Pick<Nav, "tabs" | "tab"> {
  const found = nav.tabs.findIndex((tab) => tab.id === place.id);
  if (found >= 0) return { tabs: nav.tabs, tab: found };
  return fresh ? { tabs: [...nav.tabs, place], tab: nav.tabs.length } : { tabs: nav.tabs.map((tab, index) => (index === nav.tab ? place : tab)), tab: nav.tab };
}
/** Open something: a step forward, unless it is what is seen already (then the same `nav` is given back). */
export function open(nav: Nav, route: Route, fresh = false): Nav {
  if (same(here(nav), route)) return nav;
  const place = [...nav.tabs, ...nav.trail].find((known) => same(known.route, route)) ?? placed(route);
  return { ...seen(nav, place, fresh), trail: [...nav.trail.slice(0, nav.at + 1), place], at: nav.at + 1 };
}
/** Go to a step of the trail. */
export function stepTo(nav: Nav, at: number): Nav {
  const to = Math.max(0, Math.min(nav.trail.length - 1, at));
  return to === nav.at ? nav : { ...nav, ...seen(nav, nav.trail[to], false), at: to };
}
/** Close a tab. When it is the one seen, its neighbour is; when it was the last, home is. The trail stays. */
export function closeTab(nav: Nav, index: number): Nav {
  const tabs = nav.tabs.filter((_, at) => at !== index);
  if (index !== nav.tab) return { ...nav, tabs, tab: nav.tab - (index < nav.tab ? 1 : 0) };
  if (!tabs.length) tabs.push(placed({ kind: "home" }));
  const tab = Math.min(index, tabs.length - 1);
  return { tabs, tab, trail: [...nav.trail.slice(0, nav.at + 1), tabs[tab]], at: nav.at + 1 };
}

const moved = (path: string, from: string, to: string) => (path === from ? to : `${to}${path.slice(from.length)}`);
/** The same places after a file or folder of a workspace got another name or another folder. */
export function afterRename(nav: Nav, workspace: string, from: string, to: string): Nav {
  const over = (place: Place): Place => (place.route.kind === "file" && place.route.workspace === workspace && isWithin(place.route.path, from) ? { ...place, route: { ...place.route, path: moved(place.route.path, from, to) } } : place);
  return { ...nav, tabs: nav.tabs.map(over), trail: nav.trail.map(over) };
}
/** Is this place gone once that file or folder (or, with no path, the whole workspace) is removed? */
export function goneWith(route: Route, workspace: string, path: string): boolean {
  if (!("workspace" in route) || route.workspace !== workspace) return false;
  return path === "" || (route.kind === "file" && isWithin(route.path, path));
}
/** The same without what is gone. Two steps of the trail that now lead to the same place are one. */
export function without(nav: Nav, gone: (route: Route) => boolean): Nav {
  if (![...nav.tabs, ...nav.trail].some((place) => gone(place.route))) return nav;
  const trail: Place[] = [];
  let at = 0;
  nav.trail.forEach((place, index) => {
    if (!gone(place.route) && trail[trail.length - 1]?.id !== place.id) trail.push(place);
    if (index === nav.at) at = Math.max(0, trail.length - 1);
  });
  if (!trail.length) trail.push(placed({ kind: "home" }));
  const left = nav.tabs.filter((tab) => !gone(tab.route));
  const kept = left.findIndex((tab) => tab.id === nav.tabs[nav.tab].id);
  if (kept >= 0) return { tabs: left, tab: kept, trail, at };
  // What was seen is gone: the step before it is seen, in its tab or in the one that was closed.
  const place = trail[at], known = left.findIndex((tab) => tab.id === place.id);
  return known >= 0 ? { tabs: left, tab: known, trail, at } : { tabs: [...left, place], tab: left.length, trail, at };
}
