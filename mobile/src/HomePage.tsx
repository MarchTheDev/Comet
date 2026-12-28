/**
 * Home: a new note in one tap, the notes last worked on, what is coming up
 * and what is new in the feeds. Nothing is kept here that is not
 * kept somewhere else: it is a way in, not another place for things.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { dateKey, parseCalendarDate } from "../../shared/ts/calendar";
import { useApp } from "./App";
import { create, openToday } from "./create";
import type { Entry } from "./device";
import { readKept } from "./feedReader";
import { Icon, More as Art } from "./icons";
import { fileKind, isTemplate, kindLabel, parentOf, shownTitle, whenText } from "./paths";
import { readEvents } from "./stores";
import { Empty, Tile } from "./ui";

/** The files most lately changed, newest first: what was most likely being worked on. */
export function latest(found: ReadonlyArray<{ workspace: string; entry: Entry }>, most: number): Array<{ workspace: string; entry: Entry }> {
  return found.filter((item) => !item.entry.dir && !isTemplate(item.entry.path) && !["other", "image", "video", "audio"].includes(fileKind(item.entry.path))).sort((a, b) => b.entry.modified - a.entry.modified).slice(0, most);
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
  return kind === "todo" ? <Tile tone="amber">{Art.todo()}</Tile> : kind === "whiteboard" ? <Tile tone="violet">{Icon.board()}</Tile> : kind === "pdf" ? <Tile tone="rose">{Art.pdf()}</Tile> : <Tile tone="grey">{Icon.note()}</Tile>;
}

export function HomePage() {
  const app = useApp();
  const { device, workspace } = app;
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
  const unread = useMemo(() => { if (!workspace) return 0; const kept = readKept(workspace), read = new Set(kept.read); return kept.articles.filter((article) => !read.has(article.id)).length; }, [workspace, app.marksVersion]);
  const several = (names?.length ?? 0) > 1;
  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Still up" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="scroll home">
      {app.wide ? null : <button type="button" className="bar-button is-glass home-menu" onClick={() => app.toggleSide("left")} aria-label="Sidebar">{Art.sidebar()}</button>}
      <header className={app.settings.mountain ? "cover has-mountain" : "cover"}>
        <div className="cover-text">
          <p>{greeting} · {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1>Comet</h1>
        </div>
      </header>
      {device.sample ? <p className="notice">A preview with sample notes. On a phone or tablet your own workspaces are here.</p> : null}
      <button type="button" className="home-search" onClick={app.search}>{Icon.search()}<span>Find a note, or something to do</span></button>
      {names?.length === 0 ? (
        <Empty title="Start with a workspace" text="A workspace is a folder of notes. Make one here, or bring one over from Comet on your computer.">
          <button type="button" className="button is-main" onClick={() => app.open({ kind: "workspaces" })}>Make a workspace</button>
          <button type="button" className="button" onClick={() => app.open({ kind: "sync" })}>Bring one over</button>
        </Empty>
      ) : (
        <div className="hub">
          <button type="button" className="hub-card" onClick={() => void create(app, "note")}><Tile tone="accent">{Icon.edit()}</Tile>New note</button>
          <button type="button" className="hub-card" onClick={() => void openToday(app)}><Tile tone="green">{Art.today()}</Tile>Today's note</button>
          <button type="button" className="hub-card" onClick={() => void create(app, "whiteboard")}><Tile tone="violet">{Art.pen()}</Tile>Edgeless</button>
          <button type="button" className="hub-card" onClick={() => void create(app, "todo")}><Tile tone="amber">{Art.todo()}</Tile>To-do board</button>
        </div>
      )}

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
                    <span className="row-meta">{[several ? name : "", parentOf(entry.path), whenText(entry.modified, Date.now()), fileKind(entry.path) === "note" ? "" : kindLabel(entry.path)].filter(Boolean).join(" · ")}</span>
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
                <button type="button" className="row-main" onClick={() => app.open({ kind: "calendar" })}>
                  <span className="row-icon"><Tile tone="rose">{Art.calendar()}</Tile></span>
                  <span className="row-text"><span className="row-title">{event.title}</span><span className="row-meta">{[dayText(event.date, today), event.time].filter(Boolean).join(" · ")}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {unread ? (
        <>
          <h2 className="section">Feeds</h2>
          <ul className="rows">
            <li className="row">
              <button type="button" className="row-main" onClick={() => app.open({ kind: "feeds" })}>
                <span className="row-icon"><Tile tone="amber">{Art.feeds()}</Tile></span>
                <span className="row-text"><span className="row-title">{unread === 1 ? "One new article" : `${unread} new articles`}</span></span>
              </button>
            </li>
          </ul>
        </>
      ) : null}
    </div>
  );
}
