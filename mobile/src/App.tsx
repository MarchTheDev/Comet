/**
 * Comet Mobile: the shell. One page is looked at, with the workspace in a
 * drawer at its left and what is known about the open note in one at its
 * right. On a phone the drawers are pulled in with a finger and a small bar
 * floats at the bottom; on a tablet they stand beside the page, under a row
 * of tabs. The shell also keeps the window's history in step with where the
 * person is (nav.ts) and listens to the device.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { onCalloutStudio } from "../../shared/ts/callouts";
import type { DuplicateAnswer } from "../../shared/ts/duplicates";
import { followFiles } from "../../shared/ts/followFiles";
import { movePlaces, remembersPlaces } from "../../shared/ts/lastPlace";
import type { SyncStatus } from "../../shared/ts/lanSync";
import { SAVE_MIND_MAP } from "../../shared/ts/mapBlock";
import { CalloutPage, CalloutsPage } from "./CalloutsPage";
import { CalendarPage } from "./CalendarPage";
import { create, saveDrawing } from "./create";
import { createData, type Data } from "./data";
import type { Device } from "./device";
import { DuplicateSheet, type DuplicateAsked } from "./DuplicateSheet";
import { useDrawers, type Side } from "./drawers";
import { BrainPage } from "./BrainPage";
import { ArticlePage, ArticlesPage, FeedsPage } from "./FeedsPages";
import { FilePage } from "./FilePage";
import { HomePage } from "./HomePage";
import { Icon, More as Art } from "./icons";
import { afterRename, backFrom, begin, closeTab, goneWith, here, partOf, open as opened, same, stepTo, without, type Nav, type Route } from "./nav";
import { leaveBehind, useLeaving } from "./motion";
import { NotePanel } from "./NotePanel";
import { afterRemoval, afterRename as marksAfterRename, readOrganization, saveOrganization } from "./organization";
import { fileKind } from "./paths";
import { QuickSheet } from "./QuickSheet";
import { applySettings, readSettings, saveSettings, type Settings } from "./settings";
import { SettingsPage } from "./SettingsPage";
import { Sidebar } from "./Sidebar";
import { SyncPage } from "./SyncPage";
import { Preview } from "./Preview";
import { routeIcon, routeTitle } from "./Tabs";
import { useTabSwipe } from "./tabSwipe";
import { TabsView } from "./TabsView";
import { TemplatesPage } from "./TemplatesPage";
import { ToolPage, ToolsPage } from "./ToolsPages";
import { ChoiceSheet, NewSheet, openSheets, useHold, usePressed, useWide } from "./ui";
import { WorkspacesPage } from "./WorkspacesPage";

export interface AppState {
  device: Device;
  data: Data;
  wide: boolean;
  nav: Nav;
  /** What is looked at. */
  route: Route;
  status: SyncStatus | null;
  /** Goes up whenever files may have changed, here or by a sync: lists read again. */
  filesVersion: number;
  /** Goes up whenever favorites, pins, tags, the calendar or the feeds may have changed. */
  marksVersion: number;
  /** How the app looks and behaves, as chosen in the settings. */
  settings: Settings;
  changeSettings(change: Partial<Settings>): void;
  /** The workspace that is worked in: its files, feeds, calendar and subscriptions are shown. "" when there is none. */
  workspace: string;
  /** The names of the workspaces on this device; null until they are known. */
  workspaces: string[] | null;
  chooseWorkspace(name: string): void;
  /** Work in that workspace: its files are shown. */
  visit(name: string): void;
  /** The calendar or the feeds of a workspace, or the kept currencies, were changed here. */
  dataChanged(workspace: string, kind: "calendar" | "feeds" | "currencies" | "callouts"): void;
  /** The files a sync last changed, so an open note can tell whether it is one of them. */
  lastSync: { workspace: string; paths: string[]; count: number };
  /** Goes up each time the app is looked at again after being put aside: what is open looks at its file once more. */
  woken: number;
  /** Look at something; with `fresh`, in a tab of its own. */
  open(route: Route, fresh?: boolean): void;
  /** Look at one of the open tabs, which is seen already: nothing moves for it. */
  goTab(index: number): void;
  /** Where going back leads from this page; null when nothing is above it. */
  back: Route | null;
  goUp(): void;
  /** Show the pages that were looked at before this one. */
  lookBack(): void;
  /** The drawers: on a phone one at most is in, on a tablet each stands beside the page or not. */
  shown: Record<Side, boolean>;
  toggleSide(side: Side): void;
  /** Look for something: a file, words in a note, or something to do. */
  search(): void;
  /** The text of the note that is open, as it is right now, for the drawer beside it. */
  live: { current: { path: string; text: string } | null };
  filesChanged(): void;
  marksChanged(workspace: string): void;
  renamed(workspace: string, from: string, to: string): void;
  removed(workspace: string, path: string): void;
  /** Another file is in this place now: a page that shows it reads it anew. */
  replaced(workspace: string, path: string): void;
  /** Ask what to do with a file whose name is taken where it goes. */
  askDuplicate(question: DuplicateAsked): Promise<DuplicateAnswer>;
  say(message: string): void;
  /** Something that must be saved before a sync reads the files; returns how to take it back. */
  beforeSync(save: () => Promise<void>): () => void;
  /** Write what is waiting to be written, now. */
  saveAll(): Promise<unknown>;
  refreshStatus(): void;
}
const Context = createContext<AppState | null>(null);
export function useApp(): AppState {
  const app = useContext(Context);
  if (!app) throw new Error("used outside the app");
  return app;
}

/** A name for this device the first time, so a computer does not list it as "My computer". */
export function firstDeviceName(agent: string, touchPoints: number, shortSide: number): string {
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return "iPad";
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  if (/Android/.test(agent)) return /Mobile/.test(agent) && shortSide < 600 ? "Android phone" : "Android tablet";
  return shortSide >= 600 ? "Tablet" : "Phone";
}
const NAMED = "comet-mobile:device-named";
const CHOSEN = "comet-mobile:workspace";
const OPEN = "comet-mobile:open";
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* it is remembered until the app closes */ } };
const kept = (key: string) => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };
/** The app as it was left, or the page the settings name. */
function starting(settings: Settings): Nav {
  if (settings.start !== "last") return begin([{ kind: settings.start }]);
  try {
    const { tabs, tab } = JSON.parse(kept(OPEN)) as { tabs: Route[]; tab: number };
    return begin(tabs.filter((route) => typeof route?.kind === "string"), tab);
  } catch { return begin(); }
}

/** A file that is open by itself, not a page of a part of the app. */
const isPlainFile = (route: Route) => route.kind === "file" && !partOf(route);

/** What is seen at a place. */
export function pageOf(route: Route): ReactNode {
  return route.kind === "home" ? <HomePage /> : route.kind === "workspaces" ? <WorkspacesPage /> : route.kind === "calendar" ? <CalendarPage /> : route.kind === "tools" ? <ToolsPage />
    : route.kind === "sync" ? <SyncPage /> : route.kind === "settings" ? <SettingsPage /> : route.kind === "callouts" ? <CalloutsPage /> : route.kind === "callout" ? <CalloutPage word={route.word} /> : route.kind === "file" ? <FilePage workspace={route.workspace} path={route.path} /> : route.kind === "brain" ? <BrainPage workspace={route.workspace} />
    : route.kind === "templates" ? <TemplatesPage /> : route.kind === "feeds" ? <FeedsPage /> : route.kind === "articles" ? <ArticlesPage feed={route.feed} /> : route.kind === "article" ? <ArticlePage id={route.id} /> : <ToolPage tool={route.tool} />;
}

/** A word at the bottom of the page, for a moment. */
function Toast({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLeaving(box);
  return <div ref={box} className="toast" role="status">{text}</div>;
}

export function App({ device }: { device: Device }) {
  const wide = useWide();
  const [settings, setSettings] = useState<Settings>(readSettings);
  const changeSettings = useCallback((change: Partial<Settings>) => setSettings((current) => { const next = { ...current, ...change }; saveSettings(next); applySettings(next); return next; }), []);
  const [nav, setNav] = useState<Nav>(() => starting(settings));
  const navRef = useRef(nav);
  const wideRef = useRef(wide); wideRef.current = wide;
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [filesVersion, setFilesVersion] = useState(0);
  const [marksVersion, setMarksVersion] = useState(0);
  /** The questions about names that are taken, asked one after the other. */
  const [duplicates, setDuplicates] = useState<Array<{ id: number; question: DuplicateAsked; answer: (answer: DuplicateAnswer) => void }>>([]);
  /** Goes up when the file that is looked at was replaced by another: its page starts anew. */
  const [anew, setAnew] = useState(0);
  const [lastSync, setLastSync] = useState({ workspace: "", paths: [] as string[], count: 0 });
  const [woken, setWoken] = useState(0);
  const [message, setMessage] = useState("");
  const [sheet, setSheet] = useState<"quick" | "another" | "tabs" | "tab" | "new" | "before" | "after" | null>(null);
  const savers = useRef(new Set<() => Promise<void>>());
  const live = useRef<{ path: string; text: string } | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  const data = useMemo(() => createData(device, () => setMarksVersion((version) => version + 1)), [device]);
  const saveAll = useCallback(() => Promise.allSettled([...savers.current].map((save) => save())).then(() => data.flush()).catch(() => undefined), [data]);

  /** The next page is seen already, so it is put there without moving. */
  const still = useRef(false), backwards = useRef(false), entering = useRef(0);
  // --- where the person is, the drawers, and the window's history -----------------------------------------------------
  const goTo = useCallback((next: Nav) => {
    if (next === navRef.current) return;
    const before = navRef.current, app = frame.current;
    navRef.current = next; setNav(next);
    app?.removeAttribute("data-quiet");
    if (app && next.tabs[next.tab].id !== before.tabs[before.tab].id) {
      // On a phone the next page comes in from the right over this one, and going back takes it away again. Under a
      // drawer, or something else that lies over the page, the page is simply another one.
      const covered = still.current || wideRef.current || panelRef.current !== null || openSheets.length > 0;
      const how = still.current ? "still" : covered ? "fade" : next.at < before.at || backwards.current ? "back" : "on", page = app.querySelector<HTMLElement>(".stage > .page");
      window.clearTimeout(entering.current);
      app.querySelectorAll(".page.is-leaving").forEach((old) => old.remove());
      if (page && !covered) {
        // Caught half way, it goes on from where it is.
        const at = getComputedStyle(page).transform;
        leaveBehind(page, page.parentElement!, { transform: [at === "none" ? "translateX(0)" : at, how === "on" ? "translateX(-28%)" : "translateX(100%)"], filter: how === "on" ? ["brightness(1)", "brightness(.86)"] : ["none", "none"] }, 380)?.classList.add(`goes-${how}`);
      }
      app.dataset.enter = how;
      entering.current = window.setTimeout(() => { delete app.dataset.enter; }, 420);
    }
    still.current = backwards.current = false;
    keep(OPEN, JSON.stringify({ tabs: next.tabs.map((place) => place.route), tab: next.tab }));
  }, []);
  /** The drawer that is in, on a phone. It has a step of its own in the window's history, so going back puts it away. */
  const [panel, setPanelState] = useState<Side | null>(null);
  const panelRef = useRef(panel);
  const putPanel = useCallback((side: Side | null) => { panelRef.current = side; setPanelState(side); }, []);
  const setPanel = useCallback((side: Side | null) => {
    const before = panelRef.current;
    if (side === before) return;
    if (side && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    putPanel(side);
    const at = navRef.current.at;
    if (!side) window.history.back();
    else window.history[before ? "replaceState" : "pushState"]({ at, panel: side }, "");
  }, [putPanel]);
  const [beside, setBeside] = useState<Record<Side, boolean>>({ left: true, right: false });
  const besideRef = useRef(beside); besideRef.current = beside;
  // A tablet held upright has room for one of them beside the page, not for both.
  const stand = useCallback((side: Side, on: boolean) => setBeside((now) => (on && window.innerWidth < 1000 ? { left: side === "left", right: side === "right" } : { ...now, [side]: on })), []);
  const toggleSide = useCallback((side: Side) => {
    if (wideRef.current) stand(side, !besideRef.current[side]);
    else setPanel(panelRef.current === side ? null : side);
  }, [setPanel, stand]);

  const stepForward = useCallback((next: Nav) => {
    const before = navRef.current;
    goTo(next);
    if (next.at === before.at) { if (panelRef.current) setPanel(null); return; }
    window.history[panelRef.current ? "replaceState" : "pushState"]({ at: next.at }, "");
    putPanel(null);
  }, [goTo, putPanel, setPanel]);
  const open = useCallback((route: Route, fresh = false) => stepForward(opened(navRef.current, route, fresh)), [stepForward]);
  const goTab = useCallback((index: number) => { const tab = navRef.current.tabs[index]; if (!tab || index === navRef.current.tab) return; still.current = true; stepForward(opened(navRef.current, tab.route)); }, [stepForward]);
  /** What was closed, the last one last: it can be opened again. */
  const closed = useRef<Route[]>([]);
  const shut = useCallback((index: number) => { const gone = navRef.current.tabs[index]; if (gone) closed.current = [...closed.current.slice(-19), gone.route]; stepForward(closeTab(navRef.current, index)); }, [stepForward]);
  const showDrawer = useCallback(() => { if (wideRef.current) stand("left", true); else setPanel("left"); }, [stand, setPanel]);
  const chosenRef = useRef("");
  // The menu of a callout in a note leads to the page of its type.
  useEffect(() => { onCalloutStudio((word) => open({ kind: "callout", word }), () => data.touched(chosenRef.current, "callouts")); return () => onCalloutStudio(null); }, [open, data]);
  const goUp = useCallback(() => {
    const { trail, at } = navRef.current, to = backFrom(navRef.current);
    if (!to) return;
    // Back from a file brings the drawer over it: the file stays open.
    if (isPlainFile(here(navRef.current))) { showDrawer(); return; }
    if (at > 0 && same(trail[at - 1].route, to)) { window.history.back(); return; }
    backwards.current = true;
    open(to);
  }, [open, showDrawer]);
  useEffect(() => {
    window.history.replaceState({ at: 0 }, "");
    const onPop = (event: PopStateEvent) => {
      const state = event.state as { at?: number; panel?: Side } | null, at = state?.at ?? 0;
      // With something lying over the page, going back puts that away and the page stays.
      const over = openSheets[openSheets.length - 1];
      if (over && (at < navRef.current.at || (panelRef.current && !state?.panel))) { over(); window.history.forward(); return; }
      // The system's way back off a file does the same as the app's own.
      if (at < navRef.current.at && !panelRef.current && !state?.panel && isPlainFile(here(navRef.current))) {
        window.history.pushState({ at: navRef.current.at }, "");
        showDrawer();
        return;
      }
      putPanel(wideRef.current ? null : state?.panel ?? null);
      goTo(stepTo(navRef.current, at));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [goTo, putPanel, showDrawer]);
  /** Leave every place that no longer exists, and take as many steps back in the history as places were left. */
  const leave = useCallback((gone: (route: Route) => boolean) => {
    const before = navRef.current, next = without(before, gone);
    if (next === before) return;
    goTo(next);
    if (before.at > next.at) window.history.go(next.at - before.at);
  }, [goTo]);

  // --- the device ----------------------------------------------------------------------------------------------------
  const refreshStatus = useCallback(() => { void device.syncStatus().then((next) => { if (next) setStatus(next); }, () => undefined); }, [device]);
  useEffect(() => {
    refreshStatus();
    return device.listen((event) => {
      if (event.kind === "status") setStatus(event.status);
      // What is being typed is saved first, then what is waiting to be written about favorites and pins; only then may the sync read the folder.
      if (event.kind === "flush") void saveAll().then(() => device.flushed(event.id));
      if (event.kind === "changed") {
        void data.filesChanged(event.workspace, event.paths);
        setFilesVersion((version) => version + 1);
        setLastSync((last) => ({ workspace: event.workspace, paths: event.paths, count: last.count + 1 }));
      }
    });
  }, [device, data, refreshStatus, saveAll]);

  // The first time, the device gets a name a person would recognise on their computer.
  useEffect(() => {
    if (!status || device.sample || kept(NAMED)) return;
    keep(NAMED, "1");
    if (/^(my computer|localhost|)$/i.test(status.name.trim())) void device.syncName(firstDeviceName(navigator.userAgent, navigator.maxTouchPoints, Math.min(screen.width, screen.height))).catch(() => undefined);
  }, [status, device]);

  // Leaving the app is the last moment to write what is waiting.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void saveAll();
      // Back in front: a phone may have closed the sync's connections meanwhile, and files may have changed.
      else { device.wake(); setFilesVersion((version) => version + 1); setWoken((count) => count + 1); }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [saveAll, device]);

  // The workspace worked in: the one last chosen or last opened a file of, as long as it is still here.
  const route = here(nav);
  const [names, setNames] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState(() => kept(CHOSEN));
  useEffect(() => { let alive = true; device.workspaces().then((found) => { if (alive) setNames(found.map((item) => item.name)); }, () => { if (alive) setNames([]); }); return () => { alive = false; }; }, [device, filesVersion]);
  const chooseWorkspace = useCallback((name: string) => { setChosen(name); keep(CHOSEN, name); }, []);
  const seen = "workspace" in route ? route.workspace : "";
  useEffect(() => { if (seen) chooseWorkspace(seen); }, [seen, chooseWorkspace]);
  const current = names === null || names.includes(chosen) ? chosen : names[0] ?? "";
  chosenRef.current = current;
  // Its marks, feeds and calendar are read from its files when it is chosen.
  useEffect(() => { if (current) void data.open(current).then(() => setMarksVersion((version) => version + 1), () => undefined); }, [current, data]);

  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(""), 3200); return () => clearTimeout(timer); }, [message]);

  /** Something known about a workspace's files is changed along with them. */
  const changeMarks = useCallback((name: string, how: (records: NonNullable<ReturnType<typeof readOrganization>>) => NonNullable<ReturnType<typeof readOrganization>>) => {
    const records = readOrganization(name);
    if (!records) return;
    const next = how(records);
    if (JSON.stringify(next) !== JSON.stringify(records) && saveOrganization(name, next)) data.touched(name);
  }, [data]);

  const noted = route.kind === "file" && fileKind(route.path) === "note";
  const shown = useMemo(() => (wide ? { left: beside.left, right: beside.right && noted } : { left: panel === "left", right: panel === "right" }), [wide, beside, noted, panel]);
  const back = useMemo(() => backFrom(nav), [nav]);
  const app = useMemo<AppState>(() => ({
    device, data, wide, nav, route, status, filesVersion, marksVersion, lastSync, woken, open, goTab, back, goUp, lookBack: () => setSheet("before"), refreshStatus, shown, toggleSide, live, saveAll,
    settings, changeSettings, workspace: current, workspaces: names, chooseWorkspace,
    visit: (name) => { chooseWorkspace(name); open({ kind: "home" }); if (wide) setBeside((now) => ({ ...now, left: true })); else setPanel("left"); },
    search: () => setSheet("quick"),
    dataChanged: (name, kind) => { data.touched(name, kind); setMarksVersion((version) => version + 1); },
    filesChanged: () => setFilesVersion((version) => version + 1),
    marksChanged: (name) => { data.touched(name); setMarksVersion((version) => version + 1); },
    renamed: (name, from, to) => {
      const old = `${name}/${from}`;
      movePlaces((path) => (path === old || path.startsWith(`${old}/`) ? `${name}/${to}${path.slice(old.length)}` : path));
      changeMarks(name, (records) => marksAfterRename(records, from, to));
      goTo(afterRename(navRef.current, name, from, to));
      setFilesVersion((version) => version + 1); setMarksVersion((version) => version + 1);
      device.poke(name);
      // What shows the file or links to it goes along, and what is open is read again.
      void saveAll().then(() => device.all(name)).then((entries) => {
        // A note's own edgeless is kept by the desktop app under the note's place, out of the lists.
        const places = entries.map((entry) => entry.path), own = places.filter((path) => fileKind(path) === "note").map((path) => `.comet/edgeless/${encodeURIComponent(path)}.edgeless`);
        return followFiles({ read: (path) => device.read(name, path), write: (path, text) => device.write(name, path, text) }, [...places, ...own], from, to);
      }).then((paths) => {
        if (!paths.length) return;
        setFilesVersion((version) => version + 1);
        setLastSync((last) => ({ workspace: name, paths, count: last.count + 1 }));
        device.poke(name);
      }).catch(() => undefined);
    },
    removed: (name, path) => {
      if (path) { changeMarks(name, (records) => afterRemoval(records, path)); device.poke(name); }
      leave((place) => goneWith(place, name, path));
      setFilesVersion((version) => version + 1); setMarksVersion((version) => version + 1);
    },
    replaced: (name, path) => { const at = here(navRef.current); if (at.kind === "file" && at.workspace === name && at.path === path) setAnew((count) => count + 1); },
    askDuplicate: (question) => new Promise((answer) => setDuplicates((waiting) => [...waiting, { id: (waiting[waiting.length - 1]?.id ?? 0) + 1, question, answer }])),
    say: setMessage,
    beforeSync: (save) => { savers.current.add(save); return () => { savers.current.delete(save); }; },
  }), [device, data, wide, nav, route, status, filesVersion, marksVersion, lastSync, woken, open, goTab, back, goUp, refreshStatus, shown, toggleSide, setPanel, saveAll, leave, goTo, changeMarks, settings, changeSettings, current, names, chooseWorkspace]);

  usePressed();
  /** The page beside this one, while swiping to it. */
  const [peek, setPeek] = useState(0);
  useTabSwipe(frame, { count: nav.tabs.length, tab: nav.tab, peek: setPeek, go: goTab });
  const goBefore = useHold(() => setSheet("before"), () => window.history.back()), goAfter = useHold(() => setSheet("after"), () => window.history.forward());
  const count = useHold(() => setSheet("tab"), () => setSheet("tabs"));
  /** The page before this one is seen under it while it is pulled away. */
  const [under, setUnder] = useState(false);
  useDrawers(frame, { wide, shown, right: noted, put: setPanel, stand, back: back !== null && !isPlainFile(route), file: isPlainFile(route), peek: setUnder, goBack: () => { still.current = true; goUp(); } });

  // A tablet with a keyboard is worked like a computer.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const act = { k: () => setSheet("quick"), o: () => setSheet("quick"), n: () => void create(appRef.current, "note"), "\\": () => toggleSide("left") }[event.key.toLowerCase()];
      if (act) { event.preventDefault(); act(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSide]);
  const appRef = useRef(app); appRef.current = app;
  useEffect(() => {
    const save = (event: Event) => void saveDrawing(appRef.current, (event as CustomEvent<{ text: string; name: string; ending: string }>).detail);
    window.addEventListener(SAVE_MIND_MAP, save);
    return () => window.removeEventListener(SAVE_MIND_MAP, save);
  }, []);

  /** How far down each page was, for when it is looked at again. */
  const depths = useRef(new Map<number, number>());
  const place = nav.tabs[nav.tab];
  const last = useRef(0);
  const onScroll = (event: React.UIEvent<HTMLElement>) => {
    const element = event.target;
    // The pages of a PDF inside a note scroll by themselves: the page around them has not moved. Nor is it the copy of a page that goes off.
    if (!(element instanceof HTMLElement) || !element.classList.contains("scroll") || element.closest(".note-pdf, .is-leaving")) return;
    // Past its end a page springs back by itself: that is not a move up.
    const top = Math.max(0, Math.min(element.scrollTop, element.scrollHeight - element.clientHeight)), by = top - last.current;
    if (Math.abs(by) < 6) return;
    last.current = top;
    // It is only being brought to where it was left.
    if (element.dataset.held !== undefined) return;
    depths.current.set(place.id, top);
    // Once the name of a note is out of sight, the top of the page says it.
    // The bar at the bottom steps aside while reading on, and is back at the first move up.
    if (by > 0 && top > 60) frame.current?.setAttribute("data-quiet", ""); else frame.current?.removeAttribute("data-quiet");
  };
  useEffect(() => {
    last.current = 0;
    const wanted = depths.current.get(place.id);
    // A file finds its last place itself.
    if (!wanted || (place.route.kind === "file" && remembersPlaces())) return;
    // The page is as long as it was only once its file has been read.
    let tries = 40, timer = 0;
    const back = () => {
      const element = frame.current?.querySelector<HTMLElement>(".stage .scroll");
      if (element && element.scrollHeight - element.clientHeight >= wanted) { last.current = wanted; element.scrollTop = wanted; }
      else if (--tries) timer = window.setTimeout(back, 16);
    };
    back();
    return () => window.clearTimeout(timer);
  }, [place.id]);

  const page = pageOf(route);
  // A page that shows a workspace's own things starts anew for another workspace.
  const key = `${place.id}:${anew}:${"workspace" in route ? "" : current}`;
  const before = nav.at > 0, forward = nav.at < nav.trail.length - 1;
  const steps = (
    <>
      <button type="button" className="bar-button" aria-label="Back" disabled={!before} {...goBefore}>{Icon.back()}</button>
      <button type="button" className="bar-button flip" aria-label="Forward" disabled={!forward} {...goAfter}>{Icon.back()}</button>
    </>
  );
  return (
    <Context.Provider value={app}>
      <div ref={frame} className={`app${wide ? " is-wide" : ""}${shown.left ? " has-left" : ""}${shown.right ? " has-right" : ""}`}>
        {/* A drawer that is put away is not there for a screen reader or a keyboard either. */}
        <aside className="side is-left" aria-label="Workspace" inert={!shown.left}><Sidebar /></aside>
        <main className="stage" inert={!wide && panel !== null} onScrollCapture={onScroll}>
          {wide ? (
            <div className="strip">
              <button type="button" className={shown.left ? "bar-button is-active" : "bar-button"} aria-label="Sidebar" aria-pressed={shown.left} onClick={() => toggleSide("left")}>{Art.sidebar()}</button>
              {steps}
              <div className="strip-tabs" role="tablist" aria-label="Open pages">
                {nav.tabs.map((tab, index) => (
                  <div key={tab.id} className={index === nav.tab ? "strip-tab is-on" : "strip-tab"}>
                    <button type="button" role="tab" aria-selected={index === nav.tab} onClick={() => open(tab.route)}>{routeIcon(tab.route)}<span>{routeTitle(tab.route)}</span></button>
                    {nav.tabs.length > 1 || tab.route.kind !== "home" ? <button type="button" className="strip-close" aria-label={`Close ${routeTitle(tab.route)}`} onClick={() => shut(index)}>{Icon.close()}</button> : null}
                  </div>
                ))}
              </div>
              <button type="button" className="bar-button" aria-label="New" onClick={() => setSheet("new")}>{Icon.plus()}</button>
              <button type="button" className="bar-button" aria-label="Search" onClick={() => setSheet("quick")}>{Icon.search()}</button>
              {noted ? <button type="button" className={shown.right ? "bar-button is-active flip" : "bar-button flip"} aria-label="Outline and links" aria-pressed={shown.right} onClick={() => toggleSide("right")}>{Art.sidebar()}</button> : null}
            </div>
          ) : null}
          <div key={key} className={`page is-${route.kind}`}>{page}</div>
          {peek && nav.tabs[nav.tab + peek] ? <div className={peek > 0 ? "beside is-next" : "beside is-before"}><Preview key={nav.tabs[nav.tab + peek].id} route={nav.tabs[nav.tab + peek].route} /></div> : null}
          {under && back ? <div className="beside is-under"><Preview route={back} whole depth={depths.current.get([...nav.tabs, ...nav.trail].find((step) => same(step.route, back))?.id ?? -1)} /></div> : null}
          {wide ? null : (
            <nav className="dock" aria-label="Comet">
              <button type="button" className="bar-button" aria-label="Search" onClick={() => setSheet("quick")}>{Icon.search()}</button>
              <button type="button" className="bar-button" aria-label="New" onClick={() => setSheet("new")}>{Icon.plus()}</button>
              <button type="button" className="bar-button" aria-label={`Open pages: ${nav.tabs.length}`} {...count}><span className="dock-count">{nav.tabs.length}</span></button>
            </nav>
          )}
        </main>
        {wide ? null : <div className="veil" onClick={() => setPanel(null)} />}
        <aside className="side is-right" aria-label="About this note" inert={!shown.right}>{noted ? <NotePanel key={place.id} workspace={route.workspace} path={route.path} shown={shown.right} /> : null}</aside>
        {sheet === "tabs" || sheet === "another" ? <TabsView close={shut} onClose={() => setSheet(null)} onNew={() => setSheet("another")} /> : null}
        {sheet === "quick" || sheet === "another" ? <QuickSheet fresh={sheet === "another"} onClose={() => setSheet(null)} /> : null}
        {sheet === "tab" ? <ChoiceSheet title={routeTitle(route)} onClose={() => setSheet(null)} choices={[
          { label: "New note in a new tab", icon: Icon.edit(), run: () => void create({ ...app, open: (made) => open(made, true) }, "note") },
          { label: "Open another page", icon: Icon.plus(), run: () => setSheet("another") },
          ...(closed.current.length ? [{ label: "Reopen the last closed page", icon: Art.undo(), run: () => { const again = closed.current.pop(); if (again) open(again, true); } }] : []),
          ...(before ? [{ label: "Pages before this one", icon: Icon.back(), stay: true, run: () => setSheet("before") }] : []),
          ...(forward ? [{ label: `Forward to ${routeTitle(nav.trail[nav.at + 1].route)}`, icon: Art.redo(), run: () => window.history.forward() }] : []),
          { label: "Close this page", icon: Icon.close(), apart: true, run: () => shut(nav.tab) },
          ...(nav.tabs.length > 1 ? [{ label: "Close the others", icon: Art.trash(), run: () => stepForward({ ...navRef.current, tabs: [navRef.current.tabs[navRef.current.tab]], tab: 0 }) }] : []),
        ]} /> : null}
        {sheet === "new" ? <NewSheet onClose={() => setSheet(null)} /> : null}
        {sheet === "before" || sheet === "after" ? <ChoiceSheet title={sheet === "before" ? "Back to" : "Forward to"} onClose={() => setSheet(null)} choices={(sheet === "before" ? nav.trail.slice(0, nav.at).reverse() : nav.trail.slice(nav.at + 1)).slice(0, 12).map((step, index) => ({ label: routeTitle(step.route), icon: routeIcon(step.route), run: () => window.history.go(sheet === "before" ? -index - 1 : index + 1) }))} /> : null}
        {duplicates[0] ? <DuplicateSheet key={duplicates[0].id} question={duplicates[0].question} answer={(answer) => { duplicates[0].answer(answer); setDuplicates((waiting) => waiting.slice(1)); }} /> : null}
        {message ? <Toast key={message} text={message} /> : null}
      </div>
    </Context.Provider>
  );
}
