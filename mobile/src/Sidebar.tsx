/**
 * The drawer at the left, laid out as the desktop app's sidebar: the workspace, search and New, the parts of the app,
 * then the favorites, the tags and all the files as a tree.
 */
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
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [openTags, setOpenTags] = useState<ReadonlySet<string>>(new Set());
  const [latestFirst, setLatestFirst] = useState(() => { try { return localStorage.getItem(SORT) === "1"; } catch { return false; } });
  const [sheet, setSheet] = useState<{ kind: "new"; folder: string } | { kind: "more"; path: string; dir: boolean } | { kind: "workspace" } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const here = route.kind === "file" && route.workspace === workspace ? route.path : "";
  // The folders that lead to the open file are open, so it can be seen where it is.
  useEffect(() => { if (here && !isTemplate(here)) setOpen((before) => { const next = new Set(before); for (let folder = parentOf(here); folder; folder = parentOf(folder)) next.add(folder); return next.size === before.size ? before : next; }); }, [here]);
  const pinned = useMemo(() => new Set(markedIn(marks.records).filter((item) => item.marks.pinned).map((item) => item.path)), [marks.records]);
  const rows = useMemo(() => treeRows(entries ?? [], open, pinned, latestFirst), [entries, open, pinned, latestFirst]);
  useGlide(list, rows);
  const known = useMemo(() => new Map((entries ?? []).map((entry) => [entry.path, entry])), [entries]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unread = useMemo(() => { if (!workspace) return 0; const kept = readKept(workspace), read = new Set(kept.read); return kept.articles.filter((article) => !read.has(article.id)).length; }, [workspace, app.marksVersion, route]);

  const toggle = (path: string) => setOpen((before) => { const next = new Set(before); if (!next.delete(path)) next.add(path); return next; });
  const flag = (path: string) => { const mine = marksOf(marks.records, path); return mine.pinned ? <span className="line-marks" aria-label="Pinned">{Icon.pin()}</span> : null; };
  /** `in` tells apart the lines that one file has: among the favorites, under a tag and in the tree. */
  const file = (path: string, depth = 0, where = false, within = "") => (
    <Line key={path} id={within + path} icon={fileIcon(path)} title={shownTitle(path)} depth={depth} on={here === path} marks={where ? null : flag(path)} note={where ? parentOf(path) : undefined}
      onOpen={() => app.open({ kind: "file", workspace, path })} onMore={() => setSheet({ kind: "more", path, dir: false })} />
  );
  const folder = (path: string, depth: number, isOpen: boolean, within = "") => (
    <Line key={path} id={within + path} icon={fileIcon(path, true)} title={nameOf(path)} depth={depth} arrow={isOpen} marks={flag(path)} onOpen={() => toggle(path)} onMore={() => setSheet({ kind: "more", path, dir: true })} />
  );
  const marked = markedIn(marks.records).filter((item) => known.has(item.path));
  const favorites = marked.filter((item) => item.marks.favorite);
  const tags = [...marks.tags.values()].map((tag) => ({ tag, items: marked.filter((item) => item.marks.tags.includes(tag.key)) })).filter((item) => item.items.length);
  const any = (path: string, within: string, depth = 0) => (known.get(path)?.dir ? folder(path, depth, open.has(path), within) : file(path, depth, true, within));
  const sortBy = () => { setLatestFirst(!latestFirst); try { localStorage.setItem(SORT, latestFirst ? "0" : "1"); } catch { /* until the app closes */ } };

  /** A page below a part belongs to it: an article to the feeds. */
  const on = (to: Route) => (to.kind === "tool" ? route.kind === "tool" && route.tool === to.tool : (route.kind === to.kind || partOf(route) === to.kind));
  const part = (to: Route, label: string, icon: ReactNode, colour: string, badge?: number) => (
    <button type="button" className={on(to) ? "part is-on" : "part"} aria-current={on(to) ? "page" : undefined} onClick={() => app.open(to)}><span className={`line-icon part-${colour}`}>{icon}</span><span>{label}</span>{badge ? <em>{badge > 99 ? "99+" : badge}</em> : null}</button>
  );
  const synced = !status?.enabled ? "Sync is off" : status.peers.length ? `Syncs with ${status.peers.length === 1 ? status.peers[0].name : `${status.peers.length} computers`}` : "No computer paired";
  return (
    <>
      <header className="side-head">
        <button type="button" className="side-where" aria-label={workspace ? `Workspace: ${workspace}. Choose another` : "Workspaces"} onClick={() => (workspace ? setSheet({ kind: "workspace" }) : app.open({ kind: "workspaces" }))}><i aria-hidden="true">{(workspace || "Comet").slice(0, 1).toUpperCase()}</i><strong>{workspace || "Workspaces"}</strong>{Icon.chevron()}</button>
        <IconButton label={synced} onClick={() => app.open({ kind: "sync" })}>{Icon.sync()}</IconButton>
        <IconButton label="Settings" onClick={() => app.open({ kind: "settings" })}>{Icon.settings()}</IconButton>
      </header>
      <div className="side-actions">
        <button type="button" className="side-search" aria-label="Search" onClick={app.search}>{Icon.search()}<span>Search</span></button>
        {workspace ? <button type="button" className="side-new" aria-label="New in this workspace" onClick={() => setSheet({ kind: "new", folder: "" })}>{Icon.plus()}<span>New</span></button> : null}
      </div>
      <div ref={list} className="side-list">
        <nav className="parts" aria-label="Parts of Comet">
          {part({ kind: "home" }, "Home", Art.home(), "home")}{part({ kind: "calendar" }, "Calendar", Art.calendar(), "calendar")}{part({ kind: "feeds" }, "Feeds", Art.feeds(), "feeds", unread)}{part({ kind: "tool", tool: "subscriptions" }, "Subscriptions", Art.card(), "subscriptions")}{part({ kind: "templates" }, "Templates", Art.template(), "templates")}{part({ kind: "tools" }, "Tools", Art.tools(), "tools")}
        </nav>
        {!workspace ? <p className="quiet">A workspace is a folder of notes. Make one, or bring one over from your computer.</p>
          : entries === null ? null
          : (
            <>
              {favorites.length ? <section className="side-group"><h2>Favorites</h2>{favorites.map((item) => any(item.path, "favorite:"))}</section> : null}
              {tags.length ? (
                <section className="side-group">
                  <h2>Tags</h2>
                  {tags.map(({ tag, items }) => (
                    <div key={tag.key} className="tag-group">
                      <button type="button" className="part" data-key={`tag:${tag.key}`} aria-expanded={openTags.has(tag.key)} onClick={() => setOpenTags((before) => { const next = new Set(before); if (!next.delete(tag.key)) next.add(tag.key); return next; })}>
                        <span className="line-icon"><i style={{ background: tag.color }} /></span><span>{tag.name}</span><em>{items.length}</em>
                      </button>
                      {openTags.has(tag.key) ? items.map((item) => any(item.path, `tag:${tag.key}:`, 1)) : null}
                    </div>
                  ))}
                </section>
              ) : null}
              <section className="side-group tree">
                <h2>
                  All files
                  <IconButton label={latestFirst ? "Sort by name" : "Sort by last change"} onClick={sortBy}>{Art.sort()}</IconButton>
                  <IconButton label={open.size ? "Close all folders" : "Open all folders"} onClick={() => setOpen(open.size ? new Set() : new Set((entries ?? []).filter((entry) => entry.dir).map((entry) => entry.path)))}>{Art.collapse()}</IconButton>
                  <IconButton label="See it as a map" onClick={() => app.open({ kind: "brain", workspace })}>{Art.brain()}</IconButton>
                </h2>
                {rows.length ? rows.map(({ entry, depth, open: isOpen }) => (entry.dir ? folder(entry.path, depth, isOpen) : file(entry.path, depth)))
                  : <p className="quiet">Nothing here yet. Press New to write a first note.</p>}
              </section>
            </>
          )}
      </div>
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
