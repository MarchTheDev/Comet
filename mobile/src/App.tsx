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
import { FolderPage, SearchPage, WorkspacesPage } from "./ListPages";
import { START, afterRename, back, depth, goneWith, openDetail, pushList, type DetailRoute, type ListRoute, type Nav } from "./nav";
import { afterRemoval, afterRename as marksAfterRename, readOrganization, saveOrganization } from "./organization";
import { SettingsPage } from "./SettingsPage";
import { SyncPage } from "./SyncPage";
import { Empty, useWide } from "./ui";

export interface AppState {
  device: Device;
  data: Data;
  wide: boolean;
  nav: Nav;
  status: SyncStatus | null;
  /** Goes up whenever files may have changed, here or by a sync: lists read again. */
  filesVersion: number;
  /** Goes up whenever favorites, pins or tags may have changed. */
  marksVersion: number;
  /** The files a sync last changed, so an open note can tell whether it is one of them. */
  lastSync: { workspace: string; paths: string[]; count: number };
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

export function App({ device }: { device: Device }) {
  const wide = useWide();
  const [nav, setNav] = useState<Nav>(START);
  const navRef = useRef(nav); navRef.current = nav;
  const wideRef = useRef(wide); wideRef.current = wide;
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [filesVersion, setFilesVersion] = useState(0);
  const [marksVersion, setMarksVersion] = useState(0);
  const [lastSync, setLastSync] = useState({ workspace: "", paths: [] as string[], count: 0 });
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
    const first = current.lists.findIndex(gone);
    const next: Nav = { lists: first < 0 ? current.lists : current.lists.slice(0, first), detail: current.detail && gone(current.detail) ? null : current.detail };
    const steps = depth(current) - depth(next);
    if (!steps) return;
    // however many steps are taken at once, the window tells of them once
    expected.current += 1;
    setNav(next);
    window.history.go(-steps);
  }, []);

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
      else { device.wake(); setFilesVersion((version) => version + 1); }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [data, device]);

  // The marks of a workspace are read from its file when it is opened.
  const workspace = [...nav.lists].reverse().find((route): route is Extract<ListRoute, { workspace: string }> => "workspace" in route)?.workspace ?? "";
  useEffect(() => { if (workspace) void data.open(workspace).then(() => setMarksVersion((version) => version + 1), () => undefined); }, [workspace, data]);

  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(""), 3200); return () => clearTimeout(timer); }, [message]);

  const app = useMemo<AppState>(() => ({
    device, data, wide, nav, status, filesVersion, marksVersion, lastSync, go, open, goBack, refreshStatus,
    closeDetail: () => leave((route) => route === navRef.current.detail),
    // On a phone the closed page is one step back and the list one step forward: the window's history already has the right number of steps, and is left alone.
    show: (route) => {
      if (wideRef.current || !navRef.current.detail) { window.history.pushState(null, ""); setNav((current) => pushList(current, route)); }
      else setNav((current) => ({ lists: [...current.lists, route], detail: null }));
    },
    filesChanged: () => setFilesVersion((version) => version + 1),
    marksChanged: (name) => { data.touched(name); setMarksVersion((version) => version + 1); },
    renamed: (name, from, to) => {
      const records = readOrganization(name);
      if (records) { const next = marksAfterRename(records, from, to); if (JSON.stringify(next) !== JSON.stringify(records) && saveOrganization(name, next)) data.touched(name); }
      setNav((current) => afterRename(current, name, from, to));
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
  }), [device, data, wide, nav, status, filesVersion, marksVersion, lastSync, go, open, goBack, refreshStatus, leave]);

  const list = (route: ListRoute, index: number): ReactNode => {
    const shown = index === nav.lists.length - 1;
    const key = route.kind === "workspaces" ? "workspaces" : route.kind === "folder" ? `folder:${route.workspace}:${route.folder}` : `search:${route.workspace}`;
    return (
      <div key={`${index}:${key}`} className="page" hidden={!shown}>
        {route.kind === "workspaces" ? <WorkspacesPage /> : route.kind === "folder" ? <FolderPage workspace={route.workspace} folder={route.folder} /> : <SearchPage workspace={route.workspace} />}
      </div>
    );
  };
  const detail = nav.detail;
  return (
    <Context.Provider value={app}>
      <div className={`app${wide ? " is-wide" : ""}${detail ? " has-detail" : ""}`}>
        {/* A phone shows one of the two at a time; the other is not there for a screen reader either. */}
        <div className="pane pane-lists" hidden={!wide && !!detail}>{nav.lists.map(list)}</div>
        <div className="pane pane-detail" hidden={!wide && !detail}>
          {detail?.kind === "file" ? <FilePage key={`${detail.workspace}:${detail.path}`} workspace={detail.workspace} path={detail.path} />
            : detail?.kind === "sync" ? <SyncPage />
            : detail?.kind === "settings" ? <SettingsPage />
            : <Empty title="Nothing open" text="Choose a note on the left to read or write it here." />}
        </div>
        {message ? <div className="toast" role="status">{message}</div> : null}
      </div>
    </Context.Provider>
  );
}
