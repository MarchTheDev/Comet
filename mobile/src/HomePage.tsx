/**
 * Home: the page the app opens on. It says what there is (the workspaces,
 * what is new in the feeds, what is coming up), keeps the notes last worked on
 * one tap away, and leads to everything else. Nothing is kept here that is not
 * kept somewhere else: it is a way in, not another place for things.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { dateKey, parseCalendarDate } from "../../shared/ts/calendar";
import { useApp } from "./App";
import type { Entry } from "./device";
import { readKept } from "./feedReader";
import { Icon, More as Art } from "./icons";
import { fileKind, kindLabel, parentOf, shownTitle, whenText } from "./paths";
import { readEvents } from "./stores";
import { Tile } from "./ui";

/** The files most lately changed, newest first: what was most likely being worked on. */
export function latest(found: ReadonlyArray<{ workspace: string; entry: Entry }>, most: number): Array<{ workspace: string; entry: Entry }> {
  return found.filter((item) => !item.entry.dir && fileKind(item.entry.path) !== "other" && fileKind(item.entry.path) !== "image").sort((a, b) => b.entry.modified - a.entry.modified).slice(0, most);
}
/** A date as a person says it: "Today", "Tomorrow", "Friday 14 November". */
export function dayText(date: string, today: string): string {
  const day = parseCalendarDate(date), now = parseCalendarDate(today);
  if (!day || !now) return date;
  const days = Math.round((day.getTime() - now.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return day.toLocaleDateString(undefined, days < 7 ? { weekday: "long" } : { weekday: "short", day: "numeric", month: "short" });
}

function fileTile(path: string): ReactNode {
  const kind = fileKind(path);
  return kind === "todo" ? <Tile tone="amber">{Art.todo()}</Tile> : kind === "whiteboard" ? <Tile tone="violet">{Icon.board()}</Tile> : <Tile tone="grey">{Icon.note()}</Tile>;
}

export function HomePage() {
  const app = useApp();
  const { device, workspace, status } = app;
  const names = app.workspaces;
  const today = dateKey(new Date());
  const wanted = (names ?? []).slice(0, 8).join("\n");
  const [recent, setRecent] = useState<Array<{ workspace: string; entry: Entry }> | null>(null);
  useEffect(() => {
    let alive = true;
    const list = wanted ? wanted.split("\n") : [];
    Promise.all(list.map((name) => device.all(name).then((entries) => entries.map((entry) => ({ workspace: name, entry })), () => [])))
      .then((found) => { if (alive) setRecent(latest(found.flat(), 5)); });
    return () => { alive = false; };
  }, [device, wanted, app.filesVersion]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const coming = useMemo(() => (workspace ? (readEvents(workspace) ?? []).filter((event) => event.date >= today).slice(0, 3) : []), [workspace, today, app.marksVersion]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const unread = useMemo(() => { if (!workspace) return 0; const kept = readKept(workspace), read = new Set(kept.read); return kept.articles.filter((article) => !read.has(article.id)).length; }, [workspace, app.marksVersion, app.tab]);
  const syncLine = !status ? "" : !status.enabled ? "Off" : status.peers.length ? (status.peers.length === 1 ? `With ${status.peers[0].name}` : `With ${status.peers.length} computers`) : "No computer paired yet";
  const count = names?.length ?? 0;
  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Still up" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="scroll home">
      <header className={app.settings.mountain ? "cover has-mountain" : "cover"}>
        <div className="cover-text">
          <p>{greeting} · {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1>Comet</h1>
        </div>
      </header>
      {device.sample ? <p className="notice">A preview with sample notes. On a phone or tablet your own workspaces are here.</p> : null}
      {workspace ? (
        <button type="button" className="home-search" onClick={() => app.show({ kind: "search", workspace })}>
          {Icon.search()}<span>Search notes, files and tags</span>
        </button>
      ) : null}

      <div className="hub">
        <button type="button" className="hub-card" onClick={() => app.switchTab("notes")}>
          <Tile tone="accent">{Art.workspaces()}</Tile><strong>Workspaces</strong>
          <span>{names === null ? "" : count === 0 ? "Make your first one" : count === 1 ? names[0] : `${count} workspaces`}</span>
        </button>
        <button type="button" className="hub-card" onClick={() => app.switchTab("feeds")}>
          <Tile tone="amber">{Art.feeds()}</Tile><strong>Feeds</strong>
          <span>{unread ? `${unread} to read` : "Nothing new"}</span>
        </button>
        <button type="button" className="hub-card" onClick={() => app.switchTab("calendar")}>
          <Tile tone="rose">{Art.calendar()}</Tile><strong>Calendar</strong>
          <span>{coming.length ? `${dayText(coming[0].date, today)}: ${coming[0].title}` : "Nothing coming up"}</span>
        </button>
        <button type="button" className="hub-card" onClick={() => app.switchTab("tools")}>
          <Tile tone="violet">{Art.tools()}</Tile><strong>Tools</strong>
          <span>Calculator, dates, units, subscriptions</span>
        </button>
      </div>

      {recent?.length ? (
        <>
          <h2 className="section">Pick up where you left off</h2>
          <ul className="rows">
            {recent.map(({ workspace: name, entry }) => (
              <li key={`${name}:${entry.path}`} className="row">
                <button type="button" className="row-main" onClick={() => app.open({ kind: "file", workspace: name, path: entry.path })}>
                  <span className="row-icon">{fileTile(entry.path)}</span>
                  <span className="row-text">
                    <span className="row-title">{shownTitle(entry.path)}</span>
                    <span className="row-meta">{[count > 1 ? name : "", parentOf(entry.path), whenText(entry.modified, Date.now()), fileKind(entry.path) === "note" ? "" : kindLabel(entry.path)].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {coming.length ? (
        <>
          <h2 className="section">Coming up</h2>
          <ul className="rows">
            {coming.map((event) => (
              <li key={event.id} className="row">
                <button type="button" className="row-main" onClick={() => app.switchTab("calendar")}>
                  <span className="row-icon"><Tile tone="rose">{Art.calendar()}</Tile></span>
                  <span className="row-text"><span className="row-title">{event.title}</span><span className="row-meta">{[dayText(event.date, today), event.time].filter(Boolean).join(" · ")}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2 className="section">This device</h2>
      <ul className="rows">
        <li className={app.wide && app.nav.detail?.kind === "sync" ? "row is-selected" : "row"}>
          <button type="button" className="row-main" onClick={() => app.open({ kind: "sync" })}>
            <span className="row-icon"><Tile tone="green">{Icon.sync()}</Tile></span>
            <span className="row-text"><span className="row-title">Sync</span>{syncLine ? <span className="row-meta">{syncLine}</span> : null}</span>
            <span className="row-chevron">{Icon.chevron()}</span>
          </button>
        </li>
        <li className={app.wide && app.nav.detail?.kind === "settings" ? "row is-selected" : "row"}>
          <button type="button" className="row-main" onClick={() => app.open({ kind: "settings" })}>
            <span className="row-icon"><Tile tone="grey">{Icon.settings()}</Tile></span>
            <span className="row-text"><span className="row-title">Settings</span><span className="row-meta">Themes, notes, icons, where your files are</span></span>
            <span className="row-chevron">{Icon.chevron()}</span>
          </button>
        </li>
      </ul>
    </div>
  );
}
