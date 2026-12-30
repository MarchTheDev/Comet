/**
 * The drawer at the left, laid out as the desktop app's sidebar: the workspace, search and New, the parts of the app,
 * then the favorites, the tags and all the files as a tree.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "./App";
import { moveInto } from "./create";
import { readKept } from "./feedReader";
import { treeRows } from "./graph";
import { Icon, More as Art } from "./icons";
import { EntrySheet, useEntries, useMarks } from "./marks";
import { feel, useGlide } from "./motion";
import { partOf, type Route } from "./nav";
import { WORKSPACE_ICONS } from "../../shared/ts/organization";
import { iconOf, markedIn, marksOf, ordersIn, readOrganization, saveOrganization, withIcon, withOrder } from "./organization";
import { isTemplate, nameOf, parentOf, shownTitle } from "./paths";
import { fileIcon } from "./Tabs";
import { ChoiceSheet, IconButton, NewSheet, useHold } from "./ui";

const SORT = "comet-mobile:latest-first";
/** Whether the files are listed by last change, as the person last had it. */
export const sortedByChange = () => { try { return localStorage.getItem(SORT) === "1"; } catch { return false; } };
export type Drop = "before" | "after" | "into";
/**
 * A line that is held comes loose: pulled, it goes where it is let go (before or after a line, into a folder, or to
 * the top by the heading of the list); let go where it was, it says what can be done with it, as holding any other
 * line does.
 */
function useLift(more: () => void, tap: () => void, drop?: (target: string, where: Drop) => void) {
  const held = useRef(false), stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  return {
    onPointerDown: (event: React.PointerEvent) => {
      stop.current(); held.current = false;
      if (!drop || event.button !== 0) return;
      const line = (event.currentTarget as HTMLElement).closest<HTMLElement>(".line")!;
      const list = line.closest<HTMLElement>(".side-list"), own = line.dataset.key!;
      const from = { x: event.clientX, y: event.clientY, scroll: list?.scrollTop ?? 0 };
      let y = from.y, lifted = false, pulled = false, target: HTMLElement | null = null, where: Drop = "before", rolling = 0;
      const timer = window.setTimeout(() => { lifted = held.current = true; feel("bump"); line.classList.add("is-lifted"); }, 450);
      const mark = (next: HTMLElement | null, how: Drop) => { target?.classList.remove("drop-before", "drop-after", "drop-into"); target = next; where = how; target?.classList.add(`drop-${how}`); };
      const follow = () => {
        // It rides above the finger, so the folder or the gap under the finger is seen.
        line.style.transform = `translateY(${y - from.y + (list?.scrollTop ?? 0) - from.scroll - 40}px)`;
        for (const other of line.closest(".tree")!.querySelectorAll<HTMLElement>(".line, h2")) {
          const path = other.dataset.key ?? "", box = other.getBoundingClientRect();
          // Not on itself, and a folder not into what is in it.
          if (other === line || path === own || path.startsWith(`${own}/`) || y < box.top || y >= box.bottom) continue;
          const part = (y - box.top) / box.height;
          mark(other, other.tagName === "H2" ? "into" : !other.dataset.folder ? (part < 0.5 ? "before" : "after") : part < 0.28 ? "before" : part > 0.72 && !other.dataset.open ? "after" : "into");
          return;
        }
        mark(null, where);
      };
      const move = (next: PointerEvent) => {
        const far = Math.hypot(next.clientX - from.x, next.clientY - from.y) > 8;
        if (!lifted) { if (far) done(); return; }
        if (!(pulled ||= far)) return;
        y = next.clientY;
        // Near an end of the list it rolls on, for as long as the finger stays there.
        rolling ||= window.setInterval(() => { const box = list?.getBoundingClientRect(); if (!box || !list) return; const by = y < box.top + 48 ? -8 : y > box.bottom - 48 ? 8 : 0; if (by) { list.scrollTop += by; follow(); } }, 16);
        follow();
      };
      // While it is in the hand the list doesn't scroll by itself, and the drawer doesn't go.
      const still = (next: TouchEvent) => { if (!lifted) return; next.preventDefault(); next.stopPropagation(); };
      const up = () => {
        const to = target ? target.dataset.key ?? "" : null, how = where, was = lifted, moved = pulled;
        done();
        if (!was) return;
        if (!moved) more(); else if (to !== null) { feel("tick"); drop(to, how); }
      };
      const done = () => {
        window.clearTimeout(timer); window.clearInterval(rolling); mark(null, where); line.classList.remove("is-lifted"); line.style.transform = "";
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", done);
        window.removeEventListener("touchmove", still, true);
      };
      stop.current = done;
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", done);
      window.addEventListener("touchmove", still, { capture: true, passive: false });
    },
    onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); if (!held.current) { stop.current(); held.current = true; more(); } },
    onClick: () => { if (held.current) held.current = false; else tap(); },
  };
}

/** A file or a folder. Holding it says what can be done with it; the three dots that say the same are only seen on the one that is open, and there for a screen reader and a keyboard on all. */
function Line({ id, icon, title, note, depth = 0, arrow, on, marks, onOpen, onMore, onDrop }: { id: string; icon: ReactNode; title: string; note?: string; depth?: number; arrow?: boolean; on?: boolean; marks?: ReactNode; onOpen: () => void; onMore: () => void; /** Given: held and then pulled, it is put elsewhere in the tree. */ onDrop?: (target: string, where: Drop) => void }) {
  const hold = useHold(onMore, onOpen), lift = useLift(onMore, onOpen, onDrop);
  return (
    <div className={on ? "line is-on" : "line"} data-key={id} data-folder={arrow === undefined ? undefined : "1"} data-open={arrow ? "1" : undefined} style={{ paddingLeft: 8 + depth * 20 }}>
      {depth ? <i className="line-guides" style={{ width: depth * 20 }} /> : null}
      <button type="button" className="line-main" aria-expanded={arrow} aria-current={on ? "page" : undefined} {...(onDrop ? lift : hold)}>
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
  const [latestFirst, setLatestFirst] = useState(sortedByChange);
  const [sheet, setSheet] = useState<{ kind: "new"; folder: string } | { kind: "more"; path: string; dir: boolean } | { kind: "workspace" } | { kind: "icon" } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const here = route.kind === "file" && route.workspace === workspace ? route.path : "";
  // The folders that lead to the open file are open, so it can be seen where it is.
  useEffect(() => { if (here && !isTemplate(here)) setOpen((before) => { const next = new Set(before); for (let folder = parentOf(here); folder; folder = parentOf(folder)) next.add(folder); return next.size === before.size ? before : next; }); }, [here]);
  const pinned = useMemo(() => new Set(markedIn(marks.records).filter((item) => item.marks.pinned).map((item) => item.path)), [marks.records]);
  const order = useMemo(() => ordersIn(marks.records), [marks.records]);
  const rows = useMemo(() => treeRows(entries ?? [], open, pinned, latestFirst, order), [entries, open, pinned, latestFirst, order]);
  useGlide(list, rows);
  const known = useMemo(() => new Map((entries ?? []).map((entry) => [entry.path, entry])), [entries]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unread = useMemo(() => { if (!workspace) return 0; const kept = readKept(workspace), read = new Set(kept.read); return kept.articles.filter((article) => !read.has(article.id)).length; }, [workspace, app.marksVersion, route]);

  const toggle = (path: string) => setOpen((before) => { const next = new Set(before); if (!next.delete(path)) next.add(path); return next; });
  const flag = (path: string) => { const mine = marksOf(marks.records, path); return mine.pinned ? <span className="line-marks" aria-label="Pinned">{Icon.pin()}</span> : null; };
  /** A line of the tree that was pulled elsewhere: moved into the folder it was let go in, and given its place there. */
  const sorting = (path: string) => ({
    onDrop: (target: string, where: Drop) => void (async () => {
      const folder = where === "into" ? target : parentOf(target);
      let to = path;
      if (folder !== parentOf(path)) {
        // What is being typed is written first (moveInto sees to it), or it would go to the old place.
        try {
          const move = await moveInto(app, workspace, path, folder, !!known.get(path)?.dir);
          if (!move) return;
          to = await move();
        } catch (error) { app.say(error instanceof Error ? error.message : "That couldn't be moved just now."); return; }
        app.renamed(workspace, path, to);
        if (folder) setOpen((before) => new Set(before).add(folder));
      }
      const held = readOrganization(workspace);
      if (where === "into" || latestFirst || !held) return;
      const beside = treeRows(entries ?? [], new Set((entries ?? []).filter((entry) => entry.dir).map((entry) => entry.path)), pinned, false, order).map((row) => row.entry.path).filter((other) => parentOf(other) === folder && other !== path);
      const at = beside.indexOf(target);
      if (at < 0) return;
      beside.splice(at + (where === "after" ? 1 : 0), 0, to);
      // What the list doesn't show keeps its place in the order, at the end.
      if (saveOrganization(workspace, withOrder(held, folder, [...beside, ...(order.get(folder) ?? []).filter((other) => other !== path && !beside.includes(other))]))) app.marksChanged(workspace);
    })(),
  });
  /** `in` tells apart the lines that one file has: among the favorites, under a tag and in the tree. */
  const file = (path: string, depth = 0, where = false, within = "") => (
    <Line key={path} {...(within ? {} : sorting(path))} id={within + path} icon={fileIcon(path)} title={shownTitle(path)} depth={depth} on={here === path} marks={where ? null : flag(path)} note={where ? parentOf(path) : undefined}
      onOpen={() => app.open({ kind: "file", workspace, path })} onMore={() => setSheet({ kind: "more", path, dir: false })} />
  );
  const folder = (path: string, depth: number, isOpen: boolean, within = "") => (
    <Line key={path} {...(within ? {} : sorting(path))} id={within + path} icon={fileIcon(path, true)} title={nameOf(path)} depth={depth} arrow={isOpen} marks={flag(path)} onOpen={() => toggle(path)} onMore={() => setSheet({ kind: "more", path, dir: true })} />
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
        <button type="button" className="side-where" aria-label={workspace ? `Workspace: ${workspace}. Choose another` : "Workspaces"} onClick={() => (workspace ? setSheet({ kind: "workspace" }) : app.open({ kind: "workspaces" }))}><i aria-hidden="true" className={iconOf(marks.records) ? "has-icon" : undefined}>{iconOf(marks.records) || (workspace || "Comet").slice(0, 1).toUpperCase()}</i><strong>{workspace || "Workspaces"}</strong>{Icon.chevron()}</button>
        <IconButton label={synced} onClick={() => app.open({ kind: "sync" })}>{Icon.sync()}</IconButton>
        <IconButton label="Settings" onClick={() => app.open({ kind: "settings" })}>{Icon.settings()}</IconButton>
      </header>
      <div className="side-actions">
        <button type="button" className="side-search" aria-label="Search" onClick={app.search}>{Icon.search()}<span>Search</span></button>
        {workspace ? <button type="button" className="side-new" aria-label="New in this workspace" onClick={() => setSheet({ kind: "new", folder: "" })}>{Icon.plus()}</button> : null}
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
                <h2 data-key="">
                  All files
                  <IconButton label={latestFirst ? "Sort by name" : "Sort by last change"} onClick={sortBy}>{Art.sort()}</IconButton>
                  <IconButton label={open.size ? "Close all folders" : "Open all folders"} onClick={() => setOpen(open.size ? new Set() : new Set((entries ?? []).filter((entry) => entry.dir).map((entry) => entry.path)))}>{Art.collapse()}</IconButton>
                  <IconButton label="See it as a map" onClick={() => app.open({ kind: "brain", workspace })}>{Art.brain()}</IconButton>
                </h2>
                {rows.length ? rows.map(({ entry, depth, open: isOpen }) => (entry.dir ? folder(entry.path, depth, isOpen) : file(entry.path, depth)))
                  : <p className="quiet">Nothing here yet. Press + to write a first note.</p>}
              </section>
            </>
          )}
      </div>
      {sheet?.kind === "icon" ? (
        <ChoiceSheet title="Icon of this workspace" onClose={() => setSheet(null)} choices={WORKSPACE_ICONS.map((icon) => ({
          label: icon, on: iconOf(marks.records) === icon,
          run: () => { const held = readOrganization(workspace); if (held && saveOrganization(workspace, withIcon(held, icon))) app.marksChanged(workspace); else app.say("Couldn't change that just now."); },
        }))} />
      ) : null}
      {sheet?.kind === "new" ? <NewSheet folder={sheet.folder} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "more" ? <EntrySheet workspace={workspace} entry={sheet} onClose={() => setSheet(null)} extra={sheet.dir ? [{ label: "New in this folder", icon: Icon.plus(), stay: true, run: () => setSheet({ kind: "new", folder: sheet.path }) }] : []} /> : null}
      {sheet?.kind === "workspace" ? (
        <ChoiceSheet title="Workspace" onClose={() => setSheet(null)} choices={[
          ...(app.workspaces ?? []).map((name) => ({ label: name, icon: name === workspace ? Icon.check() : undefined, run: () => app.chooseWorkspace(name) })),
          { label: "Change icon", icon: Icon.edit(), apart: true, stay: true, run: () => setSheet({ kind: "icon" }) },
          { label: "Manage workspaces", icon: Icon.workspace(), run: () => app.open({ kind: "workspaces" }) },
        ]} />
      ) : null}
    </>
  );
}
