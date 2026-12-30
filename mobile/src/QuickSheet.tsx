/** The one field that finds everything: a file by its name, a note by its words, and what the app can do. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "./App";
import { create, openToday } from "./create";
import type { Hit } from "./device";
import { latest } from "./HomePage";
import { Icon, More as Art } from "./icons";
import { useEntries } from "./marks";
import { slide, useLeaving } from "./motion";
import { isTemplate, nameProblem, parentOf, shownTitle } from "./paths";
import { fileIcon } from "./Tabs";
import { isDark } from "./settings";
import { beside, useOver } from "./ui";

interface Found { id: string; icon: ReactNode; title: string; line?: string; run: () => void }

export function QuickSheet({ onClose, fresh = false }: { onClose: () => void; /** What is chosen gets a tab of its own. */ fresh?: boolean }) {
  const shell = useApp();
  const app = useMemo(() => (fresh ? { ...shell, open: (route: Parameters<typeof shell.open>[0]) => shell.open(route, true) } : shell), [shell, fresh]);
  const { workspace, device } = app;
  useOver(onClose);
  const back = useRef<HTMLDivElement>(null);
  useLeaving(back, (copy) => slide(copy.firstElementChild, { transform: "scale(.97) translateY(-8px)" }));
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ query: string; found: Hit[] }>({ query: "", found: [] });
  const field = useRef<HTMLInputElement>(null);
  const entries = useEntries(workspace);
  const words = query.trim();
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => {
    if (!words || !workspace) return;
    let alive = true;
    // What is being written is found too: it is saved before the files are looked through.
    const timer = setTimeout(() => { void app.saveAll().then(() => device.search(workspace, words)).then((found) => { if (alive) setHits({ query: words, found }); }, () => { if (alive) setHits({ query: words, found: [] }); }); }, 160);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, workspace, device]);

  const file = (path: string, line: string): Found => ({ id: `file:${path}`, icon: fileIcon(path), title: shownTitle(path), line, run: () => app.open({ kind: "file", workspace, path }) });
  const acts = useMemo((): Found[] => {
    const act = (title: string, icon: ReactNode, run: () => void): Found => ({ id: `act:${title}`, icon, title, run });
    const dark = isDark(app.settings.theme, matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
    return [
      act("New note", Icon.edit(), () => void create(app, "note")), act("Today's note", Art.today(), () => void openToday(app)),
      act("New edgeless", Icon.board(), () => void create(app, "whiteboard")), act("New to-do board", Art.todo(), () => void create(app, "todo")),
      act("Home", Art.home(), () => app.open({ kind: "home" })), act("Calendar", Art.calendar(), () => app.open({ kind: "calendar" })), act("Feeds", Art.feeds(), () => app.open({ kind: "feeds" })),
      act("Templates", Art.template(), () => app.open({ kind: "templates" })), act("Tools", Art.tools(), () => app.open({ kind: "tools" })), act("Calculator", Art.calculator(), () => app.open({ kind: "tool", tool: "calculator" })), act("Unit converter", Art.ruler(), () => app.open({ kind: "tool", tool: "units" })), act("Currency exchange", Art.coins(), () => app.open({ kind: "tool", tool: "currency" })),
      act("Subscriptions", Art.card(), () => app.open({ kind: "tool", tool: "subscriptions" })), ...(workspace ? [act("Brain: the workspace as a map", Art.brain(), () => app.open({ kind: "brain", workspace }))] : []),
      act("Workspaces", Icon.workspace(), () => app.open({ kind: "workspaces" })), act("Sync", Icon.sync(), () => app.open({ kind: "sync" })), act("Settings", Icon.settings(), () => app.open({ kind: "settings" })), act("Callouts", Art.callout(), () => app.open({ kind: "callouts" })),
      act(dark ? "Light theme" : "Dark theme", Art.eye(), () => app.changeSettings({ theme: dark ? "light" : "dark" })),
    ];
  }, [app, workspace]);

  const groups: Array<{ title: string; found: Found[] }> = [];
  if (!words) {
    const recent = latest((entries ?? []).map((entry) => ({ workspace, entry })), 6).map(({ entry }) => file(entry.path, parentOf(entry.path)));
    groups.push({ title: "Last worked on", found: recent }, { title: "Do", found: acts.slice(0, 4) });
  } else {
    const wanted = words.toLowerCase();
    const files = hits.found.filter((hit) => !isTemplate(hit.path)).map((hit) => file(hit.path, [parentOf(hit.path), hit.line].filter(Boolean).join(" · ")));
    // A file named like what was typed comes before one that only mentions it.
    files.sort((a, b) => Number(b.title.toLowerCase().includes(wanted)) - Number(a.title.toLowerCase().includes(wanted)));
    const doing = { title: "Do", found: acts.filter((act) => act.title.toLowerCase().includes(wanted)) }, named = { title: "Files", found: files };
    // What is called just that comes first, before notes that only mention it.
    groups.push(...(!files[0]?.title.toLowerCase().startsWith(wanted) && doing.found.some((act) => act.title.toLowerCase().startsWith(wanted)) ? [doing, named] : [named, doing]));
    if (workspace && hits.query === words && !nameProblem(`${words}.md`) && !files.some((found) => found.title.toLowerCase() === wanted)) groups.push({ title: "Make", found: [{ id: "make", icon: Icon.plus(), title: `New note "${words}"`, run: () => void create(app, "note", undefined, words) }] });
  }
  const all = groups.flatMap((group) => group.found);
  const go = (found: Found | undefined) => { if (!found) return; onClose(); found.run(); };
  return (
    <div ref={back} className="sheet-back is-quick" {...beside(onClose)}>
      <div className="quick" role="dialog" aria-modal="true" aria-label="Search">
        <form className="quick-field" onSubmit={(event) => { event.preventDefault(); go(all[0]); }}>
          {Icon.search()}
          <input ref={field} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a note, or something to do" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" aria-label="Search" />
          <button type="button" className="text-button" onClick={onClose}>Close</button>
        </form>
        <div className="quick-list">
          {groups.map((group) => (group.found.length ? (
            <section key={group.title}>
              <h2>{group.title}</h2>
              {group.found.map((found) => (
                <button key={found.id} type="button" className="quick-item" onClick={() => go(found)}>
                  <span className="quick-icon">{found.icon}</span>
                  <span className="quick-text"><strong>{found.title}</strong>{found.line ? <small>{found.line}</small> : null}</span>
                </button>
              ))}
            </section>
          ) : null))}
          {words && hits.query === words && !all.length ? <p className="quiet">Nothing found.</p> : null}
        </div>
      </div>
    </div>
  );
}
