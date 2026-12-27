/** The drawer at the left: the workspace, its files as a tree, its favorites and tags, and the way to every other part of the app. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "./App";
import { readKept } from "./feedReader";
import { treeRows } from "./graph";
import { Icon, More as Art } from "./icons";
import { EntrySheet, useEntries, useMarks } from "./marks";
import { useGlide } from "./motion";
import { partOf, type Route } from "./nav";
import { markedIn, marksOf } from "./organization";
import { isTemplate, nameOf, parentOf, shownTitle } from "./paths";
import { fileIcon } from "./Tabs";
import { ChoiceSheet, IconButton, NewSheet, useHold } from "./ui";

type View = "files" | "favorites" | "tags";
const VIEWS: Record<View, string> = { files: "Files", favorites: "Favorites", tags: "Tags" };
const SORT = "comet-mobile:latest-first";
/** A file or a folder. Holding it says what can be done with it; the three dots that say the same are only seen on the one that is open, and there for a screen reader and a keyboard on all. */
function Line({ id, icon, title, note, depth = 0, arrow, on, marks, onOpen, onMore }: { id: string; icon: ReactNode; title: string; note?: string; depth?: number; arrow?: boolean; on?: boolean; marks?: ReactNode; onOpen: () => void; onMore: () => void }) {
  const hold = useHold(onMore, onOpen);
  return (
    <div className={on ? "line is-on" : "line"} data-key={id} style={{ paddingLeft: 8 + depth * 20 }}>
      {depth ? <i className="line-guides" style={{ width: depth * 20 }} /> : null}
      <button type="button" className="line-main" aria-expanded={arrow} aria-current={on ? "page" : undefined} {...hold}>
        <span className={arrow === undefined ? "line-icon" : arrow ? "line-icon is-arrow is-open" : "line-icon is-arrow"}>{arrow === undefined ? icon : Icon.chevron()}</span>
        <span className="line-text"><span className="line-name">{title}</span>{note ? <small>{note}</small> : null}</span>
        {marks}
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
  const [sheet, setSheet] = useState<{ kind: "new"; folder: string } | { kind: "more"; path: string; dir: boolean } | { kind: "workspace" } | { kind: "view" } | { kind: "list" } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const here = route.kind === "file" && route.workspace === workspace ? route.path : "";
  // The folders that lead to the open file are open, so it can be seen where it is.
  useEffect(() => { if (here && !isTemplate(here)) setOpen((before) => { const next = new Set(before); for (let folder = parentOf(here); folder; folder = parentOf(folder)) next.add(folder); return next.size === before.size ? before : next; }); }, [here]);
  const pinned = useMemo(() => new Set(markedIn(marks.records).filter((item) => item.marks.pinned).map((item) => item.path)), [marks.records]);
  const rows = useMemo(() => treeRows(entries ?? [], open, pinned, latestFirst), [entries, open, pinned, latestFirst]);
  useGlide(list, view === "files" ? rows : view);
  const known = useMemo(() => new Map((entries ?? []).map((entry) => [entry.path, entry])), [entries]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unread = useMemo(() => { if (!workspace) return 0; const kept = readKept(workspace), read = new Set(kept.read); return kept.articles.filter((article) => !read.has(article.id)).length; }, [workspace, app.marksVersion, route]);

  const toggle = (path: string) => setOpen((before) => { const next = new Set(before); if (!next.delete(path)) next.add(path); return next; });
  const flag = (path: string) => { const mine = marksOf(marks.records, path); return mine.pinned ? <span className="line-marks" aria-label="Pinned">{Icon.pin()}</span> : null; };
  const file = (path: string, depth = 0, where = false) => (
    <Line key={path} id={path} icon={fileIcon(path)} title={shownTitle(path)} depth={depth} on={here === path} marks={where ? null : flag(path)} note={where ? parentOf(path) : undefined}
      onOpen={() => app.open({ kind: "file", workspace, path })} onMore={() => setSheet({ kind: "more", path, dir: false })} />
  );
  const folder = (path: string, depth: number, isOpen: boolean) => (
    <Line key={path} id={path} icon={Icon.folder()} title={nameOf(path)} depth={depth} arrow={isOpen} marks={flag(path)} onOpen={() => toggle(path)} onMore={() => setSheet({ kind: "more", path, dir: true })} />
  );
  const marked = markedIn(marks.records).filter((item) => known.has(item.path));
  const favorites = marked.filter((item) => item.marks.favorite);
  const tags = [...marks.tags.values()].map((tag) => ({ tag, items: marked.filter((item) => item.marks.tags.includes(tag.key)) })).filter((item) => item.items.length);
  const any = (path: string) => (known.get(path)?.dir ? folder(path, 0, open.has(path)) : file(path, 0, true));

  /** A page below a part belongs to it: an article to the feeds. */
  const on = (to: Route) => route.kind === to.kind || partOf(route) === to.kind;
  const part = (to: Route, label: string, icon: ReactNode, badge?: number) => (
    <button type="button" className={on(to) ? "part is-on" : "part"} aria-current={on(to) ? "page" : undefined} onClick={() => app.open(to)}><span className="line-icon">{icon}</span><span>{label}</span>{badge ? <em>{badge > 99 ? "99+" : badge}</em> : null}</button>
  );
  const synced = !status?.enabled ? "Sync is off" : status.peers.length ? `Syncs with ${status.peers.length === 1 ? status.peers[0].name : `${status.peers.length} computers`}` : "No computer paired";
  return (
    <>
      <header className="side-head">
        <button type="button" className="side-where" aria-label={workspace ? `Workspace: ${workspace}. Choose another` : "Workspaces"} onClick={() => (workspace ? setSheet({ kind: "workspace" }) : app.open({ kind: "workspaces" }))}><strong>{workspace || "Workspaces"}</strong>{Icon.chevron()}</button>
        <IconButton label="Search" onClick={app.search}>{Icon.search()}</IconButton>
      </header>
      <div ref={list} className="side-list">
        <nav className="parts" aria-label="Parts of Comet">
          {part({ kind: "home" }, "Home", Art.home())}{part({ kind: "calendar" }, "Calendar", Art.calendar())}{part({ kind: "feeds" }, "Feeds", Art.feeds(), unread)}{part({ kind: "templates" }, "Templates", Art.template())}{part({ kind: "tools" }, "Tools", Art.tools())}
        </nav>
        {!workspace ? <p className="quiet">A workspace is a folder of notes. Make one, or bring one over from your computer.</p>
          : entries === null ? null
          : view === "favorites" ? (favorites.length ? favorites.map((item) => any(item.path)) : <p className="quiet">Hold a note to add it to your favorites.</p>)
          : view === "tags" ? (tags.length ? tags.map(({ tag, items }) => <section key={tag.key} className="tag-group"><h2><i style={{ background: tag.color }} />{tag.name}<small>{items.length}</small></h2>{items.map((item) => any(item.path))}</section>) : <p className="quiet">Nothing here has a tag yet. Tags are made in Comet on your computer.</p>)
          : rows.length ? rows.map(({ entry, depth, open: isOpen }) => (entry.dir ? folder(entry.path, depth, isOpen) : file(entry.path, depth)))
          : <p className="quiet">Nothing here yet. Press + to write a first note.</p>}
      </div>
      <footer className="side-foot">
        {workspace ? (
          <>
            <button type="button" className="side-view" aria-label={`What to list: ${VIEWS[view]}`} onClick={() => setSheet({ kind: "view" })}>{VIEWS[view]}{Art.updown()}</button>
            <IconButton label="More for the files" onClick={() => setSheet({ kind: "list" })}>{Icon.more()}</IconButton>
          </>
        ) : null}
        <span className="side-gap" />
        <IconButton label={synced} onClick={() => app.open({ kind: "sync" })}>{Icon.sync()}</IconButton>
        <IconButton label="Settings" onClick={() => app.open({ kind: "settings" })}>{Icon.settings()}</IconButton>
      </footer>
      {sheet?.kind === "view" ? (
        <ChoiceSheet title="What to list" onClose={() => setSheet(null)} choices={(Object.keys(VIEWS) as View[]).map((id) => ({ label: VIEWS[id], icon: id === view ? Icon.check() : undefined, run: () => setView(id) }))} />
      ) : null}
      {sheet?.kind === "list" ? (
        <ChoiceSheet title={workspace} onClose={() => setSheet(null)} choices={[
          { label: "New", icon: Icon.plus(), stay: true, run: () => setSheet({ kind: "new", folder: "" }) },
          { label: latestFirst ? "Sort by name" : "Sort by last change", icon: Art.sort(), apart: true, run: () => { setLatestFirst(!latestFirst); try { localStorage.setItem(SORT, latestFirst ? "0" : "1"); } catch { /* until the app closes */ } } },
          { label: open.size ? "Close all folders" : "Open all folders", icon: Art.collapse(), run: () => setOpen(open.size ? new Set() : new Set((entries ?? []).filter((entry) => entry.dir).map((entry) => entry.path))) },
          { label: "See it as a map", icon: Art.brain(), apart: true, run: () => app.open({ kind: "brain", workspace }) },
        ]} />
      ) : null}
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
