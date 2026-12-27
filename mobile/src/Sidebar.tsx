/** The drawer at the left: the workspace, its files as a tree, its favorites and tags, and the way to every other part of the app. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "./App";
import { readKept } from "./feedReader";
import { treeRows } from "./graph";
import { Icon, More as Art } from "./icons";
import { EntrySheet, useEntries, useMarks } from "./marks";
import type { Route } from "./nav";
import { markedIn, marksOf } from "./organization";
import { kindLabel, fileKind, nameOf, parentOf, shownTitle } from "./paths";
import { fileIcon } from "./Tabs";
import { ChoiceSheet, IconButton, NewSheet, Segments } from "./ui";

type View = "files" | "favorites" | "tags";
const SORT = "comet-mobile:latest-first";
/** How long a finger rests on something before what can be done with it is shown. */
const LONG = 450;

/** Handlers for something that is tapped, or held for more. */
function useHold(hold: () => void, tap: () => void) {
  const timer = useRef(0), held = useRef(false), from = useRef({ x: 0, y: 0 });
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  return {
    onPointerDown: (event: React.PointerEvent) => { held.current = false; from.current = { x: event.clientX, y: event.clientY }; stop(); if (event.button === 0) timer.current = window.setTimeout(() => { held.current = true; try { navigator.vibrate?.(8); } catch { /* a buzz is a nicety */ } hold(); }, LONG); },
    onPointerMove: (event: React.PointerEvent) => { if (Math.hypot(event.clientX - from.current.x, event.clientY - from.current.y) > 8) stop(); },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop,
    onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); stop(); if (!held.current) { held.current = true; hold(); } },
    onClick: () => { stop(); if (held.current) held.current = false; else tap(); },
  };
}

function Line({ icon, title, note, depth = 0, arrow, on, marks, onOpen, onMore }: { icon: ReactNode; title: string; note?: ReactNode; depth?: number; arrow?: boolean; on?: boolean; marks?: ReactNode; onOpen: () => void; onMore: () => void }) {
  const hold = useHold(onMore, onOpen);
  return (
    <div className={on ? "line is-on" : "line"} style={{ paddingLeft: 6 + depth * 18 }}>
      <button type="button" className="line-main" aria-expanded={arrow} aria-current={on ? "page" : undefined} {...hold}>
        <span className={arrow === undefined ? "line-arrow" : arrow ? "line-arrow is-open" : "line-arrow is-shut"}>{arrow === undefined ? null : Icon.chevron()}</span>
        <span className="line-icon">{icon}</span>
        <span className="line-name">{title}</span>
        {marks}{note ? <span className="line-note">{note}</span> : null}
      </button>
      <button type="button" className="line-more" aria-label={`More for ${title}`} onClick={onMore}>{Icon.more()}</button>
    </div>
  );
}

export function Sidebar() {
  const app = useApp();
  const { workspace, route, status } = app;
  const entries = useEntries(workspace);
  const marks = useMarks(workspace);
  const [view, setView] = useState<View>("files");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [latestFirst, setLatestFirst] = useState(() => { try { return localStorage.getItem(SORT) === "1"; } catch { return false; } });
  const [sheet, setSheet] = useState<{ kind: "new"; folder: string } | { kind: "more"; path: string; dir: boolean } | { kind: "workspace" } | null>(null);
  const here = route.kind === "file" && route.workspace === workspace ? route.path : "";
  // The folders that lead to the open file are open, so it can be seen where it is.
  useEffect(() => { if (here) setOpen((before) => { const next = new Set(before); for (let folder = parentOf(here); folder; folder = parentOf(folder)) next.add(folder); return next.size === before.size ? before : next; }); }, [here]);
  const pinned = useMemo(() => new Set(markedIn(marks.records).filter((item) => item.marks.pinned).map((item) => item.path)), [marks.records]);
  const rows = useMemo(() => treeRows(entries ?? [], open, pinned, latestFirst), [entries, open, pinned, latestFirst]);
  const known = useMemo(() => new Map((entries ?? []).map((entry) => [entry.path, entry])), [entries]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unread = useMemo(() => { if (!workspace) return 0; const kept = readKept(workspace), read = new Set(kept.read); return kept.articles.filter((article) => !read.has(article.id)).length; }, [workspace, app.marksVersion, route]);

  const toggle = (path: string) => setOpen((before) => { const next = new Set(before); if (!next.delete(path)) next.add(path); return next; });
  const flag = (path: string) => { const mine = marksOf(marks.records, path); return mine.pinned || mine.favorite ? <span className="line-marks">{mine.pinned ? <span aria-label="Pinned">{Icon.pin()}</span> : null}{mine.favorite ? <span className="is-star" aria-label="Favorite">{Icon.star(true)}</span> : null}</span> : null; };
  const file = (path: string, depth = 0, where = false) => (
    <Line key={path} icon={fileIcon(path)} title={shownTitle(path)} depth={depth} on={here === path} marks={where ? null : flag(path)} note={where ? parentOf(path) : ["note", "text"].includes(fileKind(path)) ? null : kindLabel(path)}
      onOpen={() => app.open({ kind: "file", workspace, path })} onMore={() => setSheet({ kind: "more", path, dir: false })} />
  );
  const folder = (path: string, depth: number, isOpen: boolean, count: number) => (
    <Line key={path} icon={Icon.folder()} title={nameOf(path)} depth={depth} arrow={isOpen} marks={flag(path)} note={count || null} onOpen={() => toggle(path)} onMore={() => setSheet({ kind: "more", path, dir: true })} />
  );
  const marked = markedIn(marks.records).filter((item) => known.has(item.path));
  const favorites = marked.filter((item) => item.marks.favorite);
  const tags = [...marks.tags.values()].map((tag) => ({ tag, items: marked.filter((item) => item.marks.tags.includes(tag.key)) })).filter((item) => item.items.length);
  const any = (path: string) => (known.get(path)?.dir ? folder(path, 0, open.has(path), 0) : file(path, 0, true));

  const part = (to: Route, label: string, icon: ReactNode, badge?: number) => (
    <button type="button" className={route.kind === to.kind ? "part is-on" : "part"} aria-current={route.kind === to.kind ? "page" : undefined} onClick={() => app.open(to)}>{icon}<span>{label}</span>{badge ? <em>{badge > 99 ? "99+" : badge}</em> : null}</button>
  );
  const synced = !status?.enabled ? "Sync is off" : status.peers.length ? `Syncs with ${status.peers.length === 1 ? status.peers[0].name : `${status.peers.length} computers`}` : "No computer paired";
  return (
    <>
      <header className="side-head">
        <button type="button" className="side-where" aria-label={workspace ? `Workspace: ${workspace}. Choose another` : "Workspaces"} onClick={() => (workspace ? setSheet({ kind: "workspace" }) : app.open({ kind: "workspaces" }))}><strong>{workspace || "Workspaces"}</strong>{Icon.chevron()}</button>
        <IconButton label="Search" onClick={app.search}>{Icon.search()}</IconButton>
      </header>
      <nav className="parts" aria-label="Parts of Comet">
        {part({ kind: "home" }, "Home", Art.home())}{part({ kind: "calendar" }, "Calendar", Art.calendar())}{part({ kind: "feeds" }, "Feeds", Art.feeds(), unread)}{part({ kind: "tools" }, "Tools", Art.tools())}
      </nav>
      {workspace ? (
        <>
          <Segments label="What to list" value={view} onChange={setView} options={[{ id: "files", label: "Files" }, { id: "favorites", label: "Favorites" }, { id: "tags", label: "Tags" }]} />
          {view === "files" ? (
            <div className="side-tools">
              <IconButton label="New here" onClick={() => setSheet({ kind: "new", folder: "" })}>{Icon.plus()}</IconButton>
              <IconButton label={latestFirst ? "Sort by name" : "Sort by last change"} active={latestFirst} onClick={() => { setLatestFirst(!latestFirst); try { localStorage.setItem(SORT, latestFirst ? "0" : "1"); } catch { /* until the app closes */ } }}>{Art.sort()}</IconButton>
              <IconButton label={open.size ? "Close all folders" : "Open all folders"} onClick={() => setOpen(open.size ? new Set() : new Set((entries ?? []).filter((entry) => entry.dir).map((entry) => entry.path)))}>{Art.collapse()}</IconButton>
              <IconButton label="Brain: the workspace as a map" onClick={() => app.open({ kind: "brain", workspace })}>{Art.brain()}</IconButton>
            </div>
          ) : null}
        </>
      ) : null}
      <div className="side-list">
        {!workspace ? <p className="quiet">A workspace is a folder of notes. Make one, or bring one over from your computer.</p>
          : entries === null ? null
          : view === "favorites" ? (favorites.length ? favorites.map((item) => any(item.path)) : <p className="quiet">Hold a note, or press its three dots, to add it to your favorites.</p>)
          : view === "tags" ? (tags.length ? tags.map(({ tag, items }) => <section key={tag.key} className="tag-group"><h2><i style={{ background: tag.color }} />{tag.name}<small>{items.length}</small></h2>{items.map((item) => any(item.path))}</section>) : <p className="quiet">Nothing here has a tag yet. Tags are made in Comet on your computer.</p>)
          : rows.length ? rows.map(({ entry, depth, open: isOpen, children }) => (entry.dir ? folder(entry.path, depth, isOpen, children) : file(entry.path, depth)))
          : <p className="quiet">Nothing here yet. Press + to write a first note.</p>}
      </div>
      <footer className="side-foot">
        <button type="button" className="side-sync" onClick={() => app.open({ kind: "sync" })}>{Icon.sync()}<span>{synced}</span></button>
        <IconButton label="Settings" onClick={() => app.open({ kind: "settings" })}>{Icon.settings()}</IconButton>
      </footer>
      {sheet?.kind === "new" ? <NewSheet folder={sheet.folder} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "more" ? <EntrySheet workspace={workspace} entry={sheet} onClose={() => setSheet(null)} extra={sheet.dir ? [{ label: "New in this folder", icon: Icon.plus(), stay: true, run: () => setSheet({ kind: "new", folder: sheet.path }) }] : []} /> : null}
      {sheet?.kind === "workspace" ? (
        <ChoiceSheet title="Workspace" onClose={() => setSheet(null)} choices={[
          ...(app.workspaces ?? []).map((name) => ({ label: name, icon: name === workspace ? Icon.check() : undefined, run: () => app.chooseWorkspace(name) })),
          { label: "Manage workspaces", icon: Icon.workspace(), run: () => app.open({ kind: "workspaces" }) },
        ]} />
      ) : null}
    </>
  );
}
