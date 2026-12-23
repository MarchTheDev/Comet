/**
 * Comet Mobile: the shell. It knows where the person is (nav.ts), keeps the
 * window's history in step with that, listens to the device (a sync changed
 * files, a sync is about to read them) and lays the pages out: one at a time
 * on a phone, lists beside the open note on a tablet.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SyncStatus } from "../../shared/ts/lanSync";
import { createData, type Data } from "./data";
import type { Device } from "./device";
import { FilePage } from "./FilePage";
import { CalendarPage } from "./CalendarPage";
import { ArticlePage, ArticlesPage, FeedsPage } from "./FeedsPages";
import { More as Art } from "./icons";
import { BrainPage, TreePage } from "./ExplorePages";
import { HomePage } from "./HomePage";
import { FolderPage, SearchPage, WorkspacesPage } from "./ListPages";
import { TAB_ROOTS, historySteps, afterRename, atTab, back, depth, goneWith, openDetail, pushList, tabOf, without, type DetailRoute, type ListRoute, type Nav, type Tab } from "./nav";
import { applySettings, readSettings, saveSettings, type Settings } from "./settings";
import { afterRemoval, afterRename as marksAfterRename, readOrganization, saveOrganization } from "./organization";
import { SettingsPage } from "./SettingsPage";
import { SwipeBack } from "./SwipeBack";
import { SyncPage } from "./SyncPage";
import { ToolPage, ToolsPage } from "./ToolsPages";
import { Empty, useWide } from "./ui";

export interface AppState {
  device: Device;
  data: Data;
  wide: boolean;
  nav: Nav;
  status: SyncStatus | null;
  /** Goes up whenever files may have changed, here or by a sync: lists read again. */
  filesVersion: number;
  /** Goes up whenever favorites, pins, tags, the calendar or the feeds may have changed. */
  marksVersion: number;
  /** The part of the app the person is in. */
  tab: Tab;
  /** Go to a part, as it was left; from the part itself, to its first page. */
  switchTab(tab: Tab): void;
  /** How the app looks and behaves, as chosen in the settings. */
  settings: Settings;
  changeSettings(change: Partial<Settings>): void;
  /** The workspace whose feeds, calendar and subscriptions are shown: the one last opened, or chosen on those pages. "" when there is none. */
  workspace: string;
  /** The names of the workspaces on this device; null until they are known. */
  workspaces: string[] | null;
  chooseWorkspace(name: string): void;
  /** The calendar or the feeds of a workspace were changed here. */
  dataChanged(workspace: string, kind: "calendar" | "feeds"): void;
  /** The files a sync last changed, so an open note can tell whether it is one of them. */
  lastSync: { workspace: string; paths: string[]; count: number };
  /** Goes up each time the app is looked at again after being put aside: what is open looks at its file once more. */
  woken: number;
  go(route: ListRoute): void;
  open(route: DetailRoute): void;
  goBack(): void;
  /** Close what is being looked at, whatever lists are open. */
  closeDetail(): void;
  /** Go to a list from the thing being looked at. On a phone that thing is closed, since it lies over the lists. */
  show(route: ListRoute): void;
  filesChanged(): void;
  marksChanged(workspace: string): void;
  renamed(workspace: string, from: string, to: string): void;
  removed(workspace: string, path: string): void;
  say(message: string): void;
  /** Something that must be saved before a sync reads the files; returns how to take it back. */
  beforeSync(save: () => Promise<void>): () => void;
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
const TABS: Array<{ id: Tab; label: string; icon: () => ReactNode }> = [
  { id: "home", label: "Home", icon: Art.home },
  { id: "notes", label: "Workspaces", icon: Art.workspaces },
  { id: "feeds", label: "Feeds", icon: Art.feeds },
  { id: "calendar", label: "Calendar", icon: Art.calendar },
  { id: "tools", label: "Tools", icon: Art.tools },
];

export function App({ device }: { device: Device }) {
  const wide = useWide();
  const [settings, setSettings] = useState<Settings>(readSettings);
  const changeSettings = useCallback((change: Partial<Settings>) => setSettings((current) => { const next = { ...current, ...change }; saveSettings(next); applySettings(next); return next; }), []);
  // The app opens in the part chosen in the settings; from there, back leads home.
  const [nav, setNav] = useState<Nav>(() => atTab(settings.start));
  useEffect(() => { if (historySteps(navRef.current) > 0 && !window.history.state) window.history.pushState({ comet: "start" }, ""); }, []);
  const navRef = useRef(nav); navRef.current = nav;
  // Which way the last move went, so a page can arrive from the side it was
  // opened from and leave the way it came: forward, back, or a change of part.
  const [navDir, setNavDir] = useState<"forward" | "back" | "tab" | "none">("none");
  const navForDir = useRef(nav);
  useEffect(() => {
    const previous = navForDir.current;
    navForDir.current = nav;
    if (previous === nav) return;
    const before = depth(previous), after = depth(nav);
    setNavDir(after > before ? "forward" : after < before ? "back" : tabOf(previous) !== tabOf(nav) ? "tab" : "forward");
  }, [nav]);
  /** Each part as it was left, to be found again. */
  const left = useRef<Partial<Record<Tab, Nav>>>({});
  const wideRef = useRef(wide); wideRef.current = wide;
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [filesVersion, setFilesVersion] = useState(0);
  const [marksVersion, setMarksVersion] = useState(0);
  const [lastSync, setLastSync] = useState({ workspace: "", paths: [] as string[], count: 0 });
  const [woken, setWoken] = useState(0);
  const [message, setMessage] = useState("");
  const savers = useRef(new Set<() => Promise<void>>());
  /** Moves back in the window's history that the app itself asked for and has already acted on. */
  const expected = useRef(0);

  const data = useMemo(() => createData(device, () => setMarksVersion((version) => version + 1)), [device]);

  // --- where the person is, and the window's history ---------------------------------------------------------------
  const go = useCallback((route: ListRoute) => { window.history.pushState(null, ""); setNav((current) => pushList(current, route)); }, []);
  const open = useCallback((route: DetailRoute) => {
    const result = openDetail(navRef.current, route);
    if (result.step) window.history.pushState(null, "");
    setNav(result.nav);
  }, []);
  const goBack = useCallback(() => { if (depth(navRef.current) > 0) window.history.back(); }, []);
  useEffect(() => {
    const onPop = () => {
      if (expected.current > 0) { expected.current -= 1; return; }
      setNav((current) => back(current, wideRef.current));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  /** Leave every place that no longer exists, and take as many steps back in the history as places were left. */
  const leave = useCallback((gone: (route: ListRoute | DetailRoute) => boolean) => {
    const current = navRef.current;
    const next = without(current, gone);
    for (const [tab, kept] of Object.entries(left.current)) left.current[tab as Tab] = without(kept, gone);
    const steps = depth(current) - depth(next);
    if (!steps) return;
    // however many steps are taken at once, the window tells of them once
    expected.current += 1;
    setNav(next);
    window.history.go(-steps);
  }, []);

  /**
   * Go to a part of the app, as it was left. Tapping the part one is in leads to its first page.
   * The window's history is given as many steps as lead to the place shown.
   */
  /** Be at a place, wherever one was: the window's history is given as many steps as lead there. */
  const jump = useCallback((next: Nav) => {
    const current = navRef.current, from = tabOf(current);
    const have = historySteps(current), want = historySteps(next);
    // A part that is left is remembered as it was.
    if (from !== tabOf(next)) left.current[from] = current;
    navRef.current = next;
    setNav(next);
    if (have > want) { expected.current += 1; window.history.go(want - have); }
    else for (let step = have; step < want; step += 1) window.history.pushState(null, "");
  }, []);
  const switchTab = useCallback((tab: Tab) => {
    const from = tabOf(navRef.current);
    jump(from === tab ? atTab(tab) : left.current[tab] ?? atTab(tab));
  }, [jump]);

  // --- the device ----------------------------------------------------------------------------------------------------
  const refreshStatus = useCallback(() => { void device.syncStatus().then((next) => { if (next) setStatus(next); }, () => undefined); }, [device]);
  useEffect(() => {
    refreshStatus();
    return device.listen((event) => {
      if (event.kind === "status") setStatus(event.status);
      if (event.kind === "flush") {
        // What is being typed is saved first, then what is waiting to be written about favorites and pins; only then may the sync read the folder.
        void Promise.allSettled([...savers.current].map((save) => save())).then(() => data.flush()).catch(() => undefined).then(() => device.flushed(event.id));
      }
      if (event.kind === "changed") {
        void data.filesChanged(event.workspace, event.paths);
        setFilesVersion((version) => version + 1);
        setLastSync((last) => ({ workspace: event.workspace, paths: event.paths, count: last.count + 1 }));
      }
    });
  }, [device, data, refreshStatus]);

  // The first time, the device gets a name a person would recognise on their computer.
  useEffect(() => {
    if (!status || device.sample) return;
    try {
      if (localStorage.getItem(NAMED)) return;
      localStorage.setItem(NAMED, "1");
    } catch { return; }
    if (/^(my computer|localhost|)$/i.test(status.name.trim())) void device.syncName(firstDeviceName(navigator.userAgent, navigator.maxTouchPoints, Math.min(screen.width, screen.height))).catch(() => undefined);
  }, [status, device]);

  // Leaving the app is the last moment to write what is waiting.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void Promise.allSettled([...savers.current].map((save) => save())).then(() => data.flush()).catch(() => undefined);
      // Back in front: a phone may have closed the sync's connections meanwhile, and files may have changed.
      else { device.wake(); setFilesVersion((version) => version + 1); setWoken((count) => count + 1); }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [data, device]);

  // The marks of a workspace are read from its file when it is opened.
  const workspace = [...nav.lists].reverse().find((route): route is Extract<ListRoute, { workspace: string }> => "workspace" in route)?.workspace ?? "";
  useEffect(() => { if (workspace) void data.open(workspace).then(() => setMarksVersion((version) => version + 1), () => undefined); }, [workspace, data]);

  // The workspace whose feeds, calendar and subscriptions are shown: the one last opened, as long as it is still here.
  const [names, setNames] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState(() => { try { return localStorage.getItem(CHOSEN) ?? ""; } catch { return ""; } });
  useEffect(() => { let alive = true; device.workspaces().then((found) => { if (alive) setNames(found.map((item) => item.name)); }, () => { if (alive) setNames([]); }); return () => { alive = false; }; }, [device, filesVersion]);
  const chooseWorkspace = useCallback((name: string) => { setChosen(name); try { localStorage.setItem(CHOSEN, name); } catch { /* it is remembered until the app closes */ } }, []);
  useEffect(() => { if (workspace) chooseWorkspace(workspace); }, [workspace, chooseWorkspace]);
  const current = names === null ? chosen : names.includes(chosen) ? chosen : names[0] ?? "";
  useEffect(() => { if (current && current !== workspace) void data.open(current).then(() => setMarksVersion((version) => version + 1), () => undefined); }, [current, workspace, data]);
  const tab = tabOf(nav);

  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(""), 3200); return () => clearTimeout(timer); }, [message]);

  const app = useMemo<AppState>(() => ({
    device, data, wide, nav, status, filesVersion, marksVersion, lastSync, woken, go, open, goBack, refreshStatus,
    tab, switchTab, settings, changeSettings, workspace: current, workspaces: names, chooseWorkspace,
    dataChanged: (name, kind) => { data.touched(name, kind); setMarksVersion((version) => version + 1); },
    closeDetail: () => leave((route) => route === navRef.current.detail),
    // A list is shown in the part it belongs to, on top of that part's first page. On a phone what was open is closed, since it lies over the lists.
    show: (route) => {
      const first = TAB_ROOTS[tabOf({ lists: [route], detail: null })];
      jump({ lists: first.kind === route.kind ? [first] : [first, route], detail: wideRef.current ? navRef.current.detail : null });
    },
    filesChanged: () => setFilesVersion((version) => version + 1),
    marksChanged: (name) => { data.touched(name); setMarksVersion((version) => version + 1); },
    renamed: (name, from, to) => {
      const records = readOrganization(name);
      if (records) { const next = marksAfterRename(records, from, to); if (JSON.stringify(next) !== JSON.stringify(records) && saveOrganization(name, next)) data.touched(name); }
      setNav((current) => afterRename(current, name, from, to));
      for (const [tab, kept] of Object.entries(left.current)) left.current[tab as Tab] = afterRename(kept, name, from, to);
      setFilesVersion((version) => version + 1); setMarksVersion((version) => version + 1);
      device.poke(name);
    },
    removed: (name, path) => {
      if (path) {
        const records = readOrganization(name);
        if (records) { const next = afterRemoval(records, path); if (JSON.stringify(next) !== JSON.stringify(records) && saveOrganization(name, next)) data.touched(name); }
        device.poke(name);
      }
      leave((route) => goneWith(route, name, path));
      setFilesVersion((version) => version + 1); setMarksVersion((version) => version + 1);
    },
    say: setMessage,
    beforeSync: (save) => { savers.current.add(save); return () => { savers.current.delete(save); }; },
  }), [device, data, wide, nav, status, filesVersion, marksVersion, lastSync, woken, go, open, goBack, refreshStatus, leave, tab, switchTab, settings, changeSettings, current, names, chooseWorkspace]);

  const list = (route: ListRoute, index: number): ReactNode => {
    const shown = index === nav.lists.length - 1;
    const key = route.kind === "folder" ? `folder:${route.workspace}:${route.folder}` : route.kind === "search" || route.kind === "tree" || route.kind === "brain" ? `${route.kind}:${route.workspace}` : route.kind === "articles" ? `articles:${current}:${route.feed}` : route.kind === "workspaces" || route.kind === "home" ? route.kind : `${route.kind}:${current}`;
    return (
      <div key={`${index}:${key}`} className="page" hidden={!shown}>
        {route.kind === "home" ? <HomePage /> : route.kind === "workspaces" ? <WorkspacesPage /> : route.kind === "folder" ? <FolderPage workspace={route.workspace} folder={route.folder} /> : route.kind === "search" ? <SearchPage workspace={route.workspace} />
          : route.kind === "tree" ? <TreePage workspace={route.workspace} /> : route.kind === "brain" ? <BrainPage workspace={route.workspace} shown={shown} />
          : route.kind === "feeds" ? <FeedsPage /> : route.kind === "articles" ? <ArticlesPage feed={route.feed} /> : route.kind === "calendar" ? <CalendarPage /> : <ToolsPage />}
      </div>
    );
  };
  const detail = nav.detail;
  // The calendar is one page with nothing to open beside it, and so is Home until something is opened from it: on a tablet they take the whole width.
  const solo = wide && (tab === "calendar" || (tab === "home" && !detail));
  // A map of a workspace wants room: on a tablet the lists' side is made wider for it.
  const roomy = wide && nav.lists[nav.lists.length - 1]?.kind === "brain";
  return (
    <Context.Provider value={app}>
      <div className={`app${wide ? " is-wide" : ""}${detail ? " has-detail" : ""}${solo ? " is-solo" : ""}${roomy ? " is-roomy" : ""}`} data-navdir={navDir}>
        {/* The parts of the app: along the bottom of a phone, down the side of a tablet. A phone hides them while something is open, so a note has the whole window. */}
        <nav className="tabs" aria-label="Parts of Comet" hidden={!wide && !!detail}>
          {TABS.map((item) => (
            <button key={item.id} type="button" className={item.id === tab ? "tab is-on" : "tab"} aria-current={item.id === tab ? "page" : undefined} onClick={() => switchTab(item.id)}>
              <span className="tab-icon">{item.icon()}</span><span className="tab-label">{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="panes">
          {/* A phone shows one of the two at a time; the other is not there for a screen reader either. */}
          <div className="pane pane-lists" hidden={!wide && !!detail}>{nav.lists.map(list)}</div>
          <div className="pane pane-detail" hidden={(solo && !detail) || (!wide && !detail)}>
            {detail?.kind === "file" ? <FilePage key={`${detail.workspace}:${detail.path}`} workspace={detail.workspace} path={detail.path} />
              : detail?.kind === "sync" ? <SyncPage />
              : detail?.kind === "settings" ? <SettingsPage />
              : detail?.kind === "article" ? <ArticlePage key={`${current}:${detail.id}`} id={detail.id} />
              : detail?.kind === "tool" ? <ToolPage key={`${current}:${detail.tool}`} tool={detail.tool} />
              : <Empty title="Nothing open" text={tab === "feeds" ? "Choose an article on the left to read it here." : tab === "tools" ? "Choose a tool on the left." : tab === "home" ? "Choose something on the left." : "Choose a note on the left to read or write it here."} />}
          </div>
        </div>
        {settings.swipeBack && depth(nav) > 0 ? <SwipeBack onBack={goBack} /> : null}
        {message ? <div className="toast" role="status">{message}</div> : null}
      </div>
    </Context.Provider>
  );
}
