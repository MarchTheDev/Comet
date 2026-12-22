/** The lists: the workspaces on this device, what is in a folder, and what a search found. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { shareLine } from "../../shared/ts/lanSync";
import type { ItemMarks } from "../../shared/ts/organization";
import type { Records } from "../../shared/ts/portable";
import { useApp } from "./App";
import { inDeviceWords, type Entry, type Hit } from "./device";
import { Icon, More as Art } from "./icons";
import { markedIn, marksOf, readOrganization, saveOrganization, tagsIn, withMarks, type Tag } from "./organization";
import { fileKind, freeName, joinPath, kindLabel, nameOf, nameProblem, parentOf, shownTitle, titleOf, whenText } from "./paths";
import { ChoiceSheet, ConfirmSheet, Empty, Fab, Header, IconButton, NameSheet, Tile, hueOf, type Choice } from "./ui";

/** The favorites, pins and tags of a workspace, and how to change the marks of one file or folder. */
export function useMarks(workspace: string): { records: Records; tags: Map<string, Tag>; change(path: string, change: Partial<ItemMarks>): void } {
  const app = useApp();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const records = useMemo(() => readOrganization(workspace) ?? {}, [workspace, app.marksVersion]);
  const tags = useMemo(() => tagsIn(records), [records]);
  return {
    records, tags,
    change(path, change) {
      const held = readOrganization(workspace);
      // A store that can't be read is never written over as if it were empty.
      if (!held) { app.say("Couldn't change that just now."); return; }
      if (saveOrganization(workspace, withMarks(held, path, { ...marksOf(held, path), ...change }))) app.marksChanged(workspace);
      else app.say("Couldn't change that just now.");
    },
  };
}

/** Each kind of thing has a drawing and a colour of its own, so a list can be read at a glance. */
function entryIcon(entry: { dir: boolean; path: string }): ReactNode {
  if (entry.dir) return <Tile tone="accent">{Icon.folder()}</Tile>;
  const kind = fileKind(entry.path);
  return kind === "note" || kind === "text" ? <Tile tone="grey">{Icon.note()}</Tile> : kind === "image" ? <Tile tone="green">{Icon.image()}</Tile> : kind === "todo" ? <Tile tone="amber">{Art.todo()}</Tile> : kind === "whiteboard" ? <Tile tone="violet">{Icon.board()}</Tile> : <Tile tone="grey">{Icon.file()}</Tile>;
}

/** Which workspace's feeds, calendar or subscriptions are shown, and a way to choose another. */
export function WorkspaceChoice() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const names = app.workspaces ?? [];
  if (!app.workspace) return null;
  if (names.length < 2) return <span className="where">{app.workspace}</span>;
  return (
    <>
      <button type="button" className="where is-button" onClick={() => setOpen(true)} aria-label={`Workspace: ${app.workspace}. Choose another`}>{app.workspace}{Icon.chevron()}</button>
      {open ? <ChoiceSheet title="Workspace" onClose={() => setOpen(false)} choices={names.map((name) => ({ label: name, icon: name === app.workspace ? Icon.check() : undefined, run: () => app.chooseWorkspace(name) }))} /> : null}
    </>
  );
}
/** What a page that belongs to a workspace says when there is none yet. */
export function NoWorkspace({ what }: { what: string }) {
  const app = useApp();
  return <Empty title="No workspace yet" text={`${what} belong to a workspace. Make one first, or bring one over from Comet on your computer.`}><button type="button" className="button is-main" onClick={() => app.switchTab("notes")}>Go to workspaces</button></Empty>;
}

function Row({ icon, title, meta, chips, marks, onOpen, onMore, selected, folder }: { icon: ReactNode; title: string; meta?: string; chips?: Tag[]; marks?: ItemMarks; onOpen: () => void; onMore?: () => void; selected?: boolean; folder?: boolean }) {
  return (
    <li className={selected ? "row is-selected" : "row"}>
      <button type="button" className="row-main" onClick={onOpen}>
        <span className={folder ? "row-icon is-folder" : "row-icon"}>{icon}</span>
        <span className="row-text">
          <span className="row-title">{title}{marks?.pinned ? <span className="row-mark" aria-label="Pinned">{Icon.pin()}</span> : null}{marks?.favorite ? <span className="row-mark is-star" aria-label="Favorite">{Icon.star(true)}</span> : null}</span>
          {meta || chips?.length ? <span className="row-meta">{meta}{chips?.map((tag) => <span key={tag.key} className="chip" style={{ borderColor: tag.color, color: tag.color }}>{tag.name}</span>)}</span> : null}
        </span>
        {folder ? <span className="row-chevron">{Icon.chevron()}</span> : null}
      </button>
      {onMore ? <button type="button" className="row-more" onClick={onMore} aria-label={`More for ${title}`}>{Icon.more()}</button> : null}
    </li>
  );
}

// --- the workspaces ---------------------------------------------------------------------------------------------------
export function WorkspacesPage() {
  const app = useApp();
  const { device, status } = app;
  const [workspaces, setWorkspaces] = useState<Entry[] | null>(null);
  const [sheet, setSheet] = useState<{ kind: "new" } | { kind: "more" | "delete"; name: string } | null>(null);
  useEffect(() => { let alive = true; device.workspaces().then((found) => { if (alive) setWorkspaces(found); }, () => { if (alive) setWorkspaces([]); }); return () => { alive = false; }; }, [device, app.filesVersion]);
  const shareOf = (name: string) => status?.shares.find((share) => share.path.replace(/\\/g, "/").replace(/\/+$/, "") === `${device.home}/${name}`);
  const line = (name: string) => { const share = shareOf(name); return share && status ? inDeviceWords(shareLine(share, status, Date.now())).replace("Pair another computer", "Pair a computer") : "Only on this device"; };
  const opened = app.nav.lists.find((route) => route.kind === "folder")?.workspace;
  return (
    <>
      <Header title="Comet" large>
        <IconButton label="Sync" onClick={() => app.open({ kind: "sync" })} active={app.nav.detail?.kind === "sync"}>{Icon.sync()}</IconButton>
        <IconButton label="Settings" onClick={() => app.open({ kind: "settings" })} active={app.nav.detail?.kind === "settings"}>{Icon.settings()}</IconButton>
      </Header>
      <div className="scroll">
        {device.sample ? <p className="notice">A preview with sample notes. On a phone or tablet your own workspaces are here.</p> : null}
        {workspaces === null ? null : workspaces.length === 0 ? (
          <Empty title="No workspaces yet" text="A workspace is a folder of notes and files. Make one here, or bring one over from Comet on your computer.">
            <button type="button" className="button is-main" onClick={() => setSheet({ kind: "new" })}>New workspace</button>
            <button type="button" className="button" onClick={() => app.open({ kind: "sync" })}>Get one from a computer</button>
          </Empty>
        ) : (
          <>
            <h2 className="section">Workspaces</h2>
            <ul className="rows">
              {workspaces.map((workspace) => (
                <Row key={workspace.name} icon={<Tile hue={hueOf(workspace.name)}>{Icon.workspace()}</Tile>} title={workspace.name} meta={line(workspace.name)} folder selected={app.wide && opened === workspace.name}
                  onOpen={() => app.go({ kind: "folder", workspace: workspace.name, folder: "" })} onMore={() => setSheet({ kind: "more", name: workspace.name })} />
              ))}
            </ul>
            <div className="below">
              <button type="button" className="button" onClick={() => setSheet({ kind: "new" })}>{Icon.plus()} New workspace</button>
              <button type="button" className="button" onClick={() => app.open({ kind: "sync" })}>{Icon.sync()} Get one from a computer</button>
            </div>
            <h2 className="section">Everything else</h2>
            <div className="shortcuts">
              <button type="button" className="shortcut" onClick={() => app.switchTab("feeds")}><Tile tone="amber">{Art.feeds()}</Tile><span>Feeds</span></button>
              <button type="button" className="shortcut" onClick={() => app.switchTab("calendar")}><Tile tone="rose">{Art.calendar()}</Tile><span>Calendar</span></button>
              <button type="button" className="shortcut" onClick={() => app.switchTab("tools")}><Tile tone="violet">{Art.tools()}</Tile><span>Tools</span></button>
            </div>
          </>
        )}
      </div>
      {sheet?.kind === "new" ? (
        <NameSheet title="New workspace" label="Name" action="Create" initial={freeName((workspaces ?? []).map((item) => item.name), "Notes")} check={nameProblem} onClose={() => setSheet(null)}
          submit={async (name) => { await device.createWorkspace(name); app.filesChanged(); app.go({ kind: "folder", workspace: name, folder: "" }); }} />
      ) : null}
      {sheet?.kind === "more" ? (
        <ChoiceSheet title={sheet.name} onClose={() => setSheet(null)} choices={[
          { label: "Sync settings", icon: Icon.sync(), run: () => app.open({ kind: "sync" }) },
          { label: "Remove from this device", icon: Icon.close(), danger: true, run: () => setSheet({ kind: "delete", name: sheet.name }) },
        ]} />
      ) : null}
      {sheet?.kind === "delete" ? (
        <ConfirmSheet title={`Remove "${sheet.name}"?`} action="Remove" danger onClose={() => setSheet(null)}
          text={shareOf(sheet.name) ? "It stops syncing and is removed from this device, with everything in it. Nothing is removed from your computers." : "It is only on this device. Everything in it is removed for good."}
          run={async () => { await device.removeWorkspace(sheet.name); app.removed(sheet.name, ""); app.refreshStatus(); }} />
      ) : null}
    </>
  );
}

// --- a folder ---------------------------------------------------------------------------------------------------------
type FolderSheet = { kind: "add" } | { kind: "note" | "folder" } | { kind: "more" | "rename" | "delete"; entry: Entry };

export function FolderPage({ workspace, folder }: { workspace: string; folder: string }) {
  const app = useApp();
  const { device } = app;
  const marks = useMarks(workspace);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [everything, setEverything] = useState<Entry[]>([]);
  const [gone, setGone] = useState(false);
  const [sheet, setSheet] = useState<FolderSheet | null>(null);
  useEffect(() => {
    let alive = true;
    device.list(workspace, folder).then((found) => { if (alive) { setEntries(found); setGone(false); } }, () => { if (alive) { setEntries([]); setGone(true); } });
    return () => { alive = false; };
  }, [device, workspace, folder, app.filesVersion]);

  // Favorites are shown at the top of the workspace, wherever they are in it.
  const starred = useMemo(() => (folder === "" ? markedIn(marks.records).filter((item) => item.marks.favorite).map((item) => item.path) : []), [folder, marks.records]);
  const wanted = starred.join("\n");
  useEffect(() => {
    if (!wanted) { setEverything([]); return; }
    let alive = true;
    device.all(workspace).then((found) => { if (alive) setEverything(found); }, () => undefined);
    return () => { alive = false; };
  }, [device, workspace, wanted, app.filesVersion]);
  const favorites = starred.map((path) => everything.find((entry) => entry.path === path)).filter((entry): entry is Entry => !!entry);

  const shown = useMemo(() => [...(entries ?? [])].sort((a, b) => Number(marksOf(marks.records, b.path).pinned) - Number(marksOf(marks.records, a.path).pinned)), [entries, marks.records]);
  const openEntry = (entry: Entry) => (entry.dir ? app.go({ kind: "folder", workspace, folder: entry.path }) : app.open({ kind: "file", workspace, path: entry.path }));
  const selected = (entry: Entry) => app.wide && app.nav.detail?.kind === "file" && app.nav.detail.workspace === workspace && app.nav.detail.path === entry.path;
  const row = (entry: Entry, where?: string) => {
    const mine = marksOf(marks.records, entry.path);
    const chips = mine.tags.map((key) => marks.tags.get(key)).filter((tag): tag is Tag => !!tag);
    const meta = entry.dir ? where : [where, whenText(entry.modified, Date.now()), fileKind(entry.path) === "note" ? "" : kindLabel(entry.path)].filter(Boolean).join(" · ");
    return <Row key={`${where ?? ""}:${entry.path}`} icon={entryIcon(entry)} title={entry.dir ? entry.name : shownTitle(entry.path)} meta={meta} chips={chips} marks={mine} folder={entry.dir} selected={selected(entry)} onOpen={() => openEntry(entry)} onMore={() => setSheet({ kind: "more", entry })} />;
  };
  const names = (entries ?? []).map((entry) => entry.name);
  const more = (entry: Entry): Choice[] => {
    const mine = marksOf(marks.records, entry.path);
    return [
      { label: mine.favorite ? "Remove from favorites" : "Add to favorites", icon: Icon.star(mine.favorite), run: () => marks.change(entry.path, { favorite: !mine.favorite }) },
      { label: mine.pinned ? "Unpin" : "Pin to the top", icon: Icon.pin(), run: () => marks.change(entry.path, { pinned: !mine.pinned }) },
      { label: "Rename", icon: Icon.edit(), run: () => setSheet({ kind: "rename", entry }) },
      { label: "Delete", icon: Icon.close(), danger: true, run: () => setSheet({ kind: "delete", entry }) },
    ];
  };
  const title = folder ? nameOf(folder) : workspace;
  return (
    <>
      <Header title={title} subtitle={folder ? [workspace, ...parentOf(folder).split("/").filter(Boolean)].join(" › ") : undefined} onBack={app.goBack}>
        <IconButton label="Search" onClick={() => app.go({ kind: "search", workspace })}>{Icon.search()}</IconButton>
      </Header>
      <div className="scroll has-fab">
        {gone ? <Empty title="This folder is no longer here" text="It was removed or renamed, here or on another device." />
          : entries === null ? null
          : entries.length === 0 && !favorites.length ? (
            <Empty title={folder ? "Nothing in this folder" : "Nothing here yet"} text="Write a first note, or sync this workspace with Comet on your computer.">
              <button type="button" className="button is-main" onClick={() => setSheet({ kind: "note" })}>New note</button>
            </Empty>
          ) : (
            <>
              {favorites.length ? <><h2 className="section">Favorites</h2><ul className="rows">{favorites.map((entry) => row(entry, parentOf(entry.path) || undefined))}</ul><h2 className="section">Everything</h2></> : null}
              <ul className="rows">{shown.map((entry) => row(entry))}</ul>
            </>
          )}
      </div>
      {gone ? null : <Fab label="New" onClick={() => setSheet({ kind: "add" })}>{Icon.plus()}</Fab>}
      {sheet?.kind === "add" ? <ChoiceSheet title="New" onClose={() => setSheet(null)} choices={[{ label: "Note", icon: Icon.note(), run: () => setSheet({ kind: "note" }) }, { label: "Folder", icon: Icon.folder(), run: () => setSheet({ kind: "folder" }) }]} /> : null}
      {sheet?.kind === "note" ? (
        <NameSheet title="New note" label="Title" action="Create" initial={titleOf(freeName(names, "Untitled", ".md"))} onClose={() => setSheet(null)}
          check={(name) => nameProblem(`${name}.md`) || (names.some((taken) => taken.toLowerCase() === `${name}.md`.toLowerCase()) ? "There is already a note with that title here." : "")}
          submit={async (name) => { const path = joinPath(folder, `${name}.md`); await device.createNote(workspace, path, ""); device.poke(workspace); app.filesChanged(); app.open({ kind: "file", workspace, path }); }} />
      ) : null}
      {sheet?.kind === "folder" ? (
        <NameSheet title="New folder" label="Name" action="Create" initial={freeName(names, "New folder")} onClose={() => setSheet(null)}
          check={(name) => nameProblem(name) || (names.some((taken) => taken.toLowerCase() === name.toLowerCase()) ? "There is already something with that name here." : "")}
          submit={async (name) => { await device.createFolder(workspace, joinPath(folder, name)); device.poke(workspace); app.filesChanged(); }} />
      ) : null}
      {sheet?.kind === "more" ? <ChoiceSheet title={sheet.entry.name} onClose={() => setSheet(null)} choices={more(sheet.entry)} /> : null}
      {sheet?.kind === "rename" ? <RenameSheet workspace={workspace} entry={sheet.entry} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "delete" ? <DeleteSheet workspace={workspace} entry={sheet.entry} onClose={() => setSheet(null)} /> : null}
    </>
  );
}

export function RenameSheet({ workspace, entry, onClose, before }: { workspace: string; entry: { path: string; dir: boolean }; onClose: () => void; before?: () => Promise<void> }) {
  const app = useApp();
  return (
    <NameSheet title="Rename" label="Name" action="Rename" initial={nameOf(entry.path)} check={nameProblem} onClose={onClose}
      hint={entry.dir ? undefined : "Keep the ending (.md for a note) so the file stays the kind it is."}
      submit={async (name) => {
        if (name === nameOf(entry.path)) return;
        await before?.();
        const to = await app.device.rename(workspace, entry.path, name);
        app.renamed(workspace, entry.path, to);
      }} />
  );
}

export function DeleteSheet({ workspace, entry, onClose, before }: { workspace: string; entry: { path: string; dir: boolean }; onClose: () => void; before?: () => void }) {
  const app = useApp();
  const synced = !!app.status?.shares.some((share) => share.path.replace(/\\/g, "/").replace(/\/+$/, "") === `${app.device.home}/${workspace}`);
  return (
    <ConfirmSheet title={`Delete "${nameOf(entry.path)}"?`} action="Delete" danger onClose={onClose}
      text={`${entry.dir ? "The folder and everything in it are" : "It is"} removed from this device for good.${synced ? " At the next sync it is removed from your computers too, where Comet keeps removed files for 30 days." : ""}`}
      run={async () => { before?.(); await app.device.remove(workspace, entry.path); app.removed(workspace, entry.path); }} />
  );
}

// --- a search ---------------------------------------------------------------------------------------------------------
export function SearchPage({ workspace }: { workspace: string }) {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  useEffect(() => {
    const words = query.trim();
    if (!words) { setHits(null); return; }
    let alive = true;
    const timer = setTimeout(() => { app.device.search(workspace, words).then((found) => { if (alive) setHits(found); }, () => { if (alive) setHits([]); }); }, 220);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, workspace, app.device, app.filesVersion]);
  return (
    <>
      <Header title="Search" subtitle={workspace} onBack={app.goBack} />
      <div className="search-field">
        {Icon.search()}
        <input ref={field} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Names and text of notes" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" aria-label="Search this workspace" />
      </div>
      <div className="scroll">
        {hits === null ? <Empty title="Search this workspace" text="Type a few words. Comet looks in the names of files and in the text of notes." />
          : hits.length === 0 ? <Empty title="Nothing found" text="No file's name and no note's text has all of those words." />
          : <ul className="rows">{hits.map((hit) => (
            <Row key={hit.path} icon={entryIcon({ dir: false, path: hit.path })} title={shownTitle(hit.path)} meta={[parentOf(hit.path), hit.line].filter(Boolean).join(" · ")}
              selected={app.wide && app.nav.detail?.kind === "file" && app.nav.detail.path === hit.path} onOpen={() => app.open({ kind: "file", workspace, path: hit.path })} />
          ))}</ul>}
      </div>
    </>
  );
}

// --- the rest: sync and settings ----------------------------------------------------------------------------------------
export function MorePage() {
  const app = useApp();
  const { status } = app;
  const syncLine = !status ? "" : !status.enabled ? "Off" : status.peers.length ? `On · ${status.peers.length === 1 ? status.peers[0].name : `${status.peers.length} computers`}` : "On · no computer paired yet";
  return (
    <>
      <Header title="More" large />
      <div className="scroll">
        <ul className="rows">
          <Row icon={<Tile tone="accent">{Icon.sync()}</Tile>} title="Sync" meta={syncLine} folder selected={app.wide && app.nav.detail?.kind === "sync"} onOpen={() => app.open({ kind: "sync" })} />
          <Row icon={<Tile tone="grey">{Icon.settings()}</Tile>} title="Settings" meta="Appearance, where your files are, the version" folder selected={app.wide && app.nav.detail?.kind === "settings"} onOpen={() => app.open({ kind: "settings" })} />
        </ul>
      </div>
    </>
  );
}
