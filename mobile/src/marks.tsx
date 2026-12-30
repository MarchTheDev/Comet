/** The files of a workspace as every page shows them: their icons and marks, and what can be done with one. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ItemMarks } from "../../shared/ts/organization";
import type { Records } from "../../shared/ts/portable";
import { useApp } from "./App";
import { moveInto } from "./create";
import type { Entry } from "./device";
import { Icon, More as Art } from "./icons";
import { treeRows } from "./graph";
import { markedIn, marksOf, ordersIn, readOrganization, saveOrganization, tagsIn, withMarks, type Tag } from "./organization";
import { isTemplate, isWithin, nameOf, nameProblem, parentOf, shownTitle } from "./paths";
import { sortedByChange } from "./Sidebar";
import { fileIcon } from "./Tabs";
import { ChoiceSheet, ConfirmSheet, Empty, NameSheet, Sheet, type Choice } from "./ui";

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

/** What a page that belongs to a workspace says when there is none yet. */
export function NoWorkspace({ what }: { what: string }) {
  const app = useApp();
  return <Empty title="No workspace yet" text={`${what} belong to a workspace. Make one first, or bring one over from Comet on your computer.`}><button type="button" className="button is-main" onClick={() => app.open({ kind: "workspaces" })}>Go to workspaces</button></Empty>;
}

/** Every file and folder of a workspace, the templates only `withTemplates`; null until they have been read. */
export function useEntries(workspace: string, withTemplates = false): Entry[] | null {
  const app = useApp();
  const [found, setFound] = useState<{ workspace: string; entries: Entry[] } | null>(null);
  useEffect(() => {
    if (!workspace) return;
    let alive = true;
    app.device.all(workspace).then((entries) => { if (alive) setFound({ workspace, entries: withTemplates ? entries : entries.filter((entry) => !isTemplate(entry.path)) }); }, () => { if (alive) setFound({ workspace, entries: [] }); });
    return () => { alive = false; };
  }, [app.device, workspace, withTemplates, app.filesVersion]);
  return found?.workspace === workspace ? found.entries : null;
}

/** How a file that is open here is moved: what is typed is written first, and nothing more goes to its old place. */
export type Through = (change: () => Promise<string>) => Promise<string>;

/** Everything that can be done with a file or folder, from the drawer or from its own page: `extra` first, then where it is found, then its name and place, and last what can't be undone. */
export function EntrySheet({ workspace, entry, onClose, extra = [], copy, through, discard }: { workspace: string; entry: { path: string; dir: boolean }; onClose: () => void; extra?: Choice[]; /** Its text can be copied whole. */ copy?: () => void; through?: Through; discard?: () => void }) {
  const app = useApp();
  const marks = useMarks(workspace);
  const mine = marksOf(marks.records, entry.path);
  const [step, setStep] = useState<"more" | "rename" | "move" | "delete">("more");
  if (step === "rename") return <RenameSheet workspace={workspace} entry={entry} onClose={onClose} through={through} />;
  if (step === "move") return <MoveSheet workspace={workspace} entry={entry} onClose={onClose} through={through} />;
  if (step === "delete") return <DeleteSheet workspace={workspace} entry={entry} onClose={onClose} before={discard} />;
  const leads = (label: string, icon: ReactNode, to: "rename" | "move" | "delete", apart = false): Choice => ({ label, icon, apart, danger: to === "delete", stay: true, run: () => setStep(to) });
  return (
    <ChoiceSheet title={nameOf(entry.path)} onClose={onClose} choices={[
      ...extra,
      ...(entry.dir ? [] : [{ label: "Open in a new tab", icon: Icon.plus(), run: () => app.open({ kind: "file", workspace, path: entry.path }, true) }]),
      { label: extra.some((choice) => choice.quick) ? "Favorite" : mine.favorite ? "Remove from favorites" : "Add to favorites", on: mine.favorite, icon: Icon.star(mine.favorite), quick: extra.some((choice) => choice.quick), run: () => marks.change(entry.path, { favorite: !mine.favorite }) },
      { label: mine.pinned ? "Unpin" : "Pin to the top", icon: Icon.pin(), run: () => marks.change(entry.path, { pinned: !mine.pinned }) },
      ...(copy ? [{ label: "Copy as Markdown", icon: Art.copy(), run: copy }] : []),
      leads("Rename", Art.text(), "rename", true),
      leads("Move to another folder", Art.folderMove(), "move"),
      leads("Delete", Art.trash(), "delete", true),
    ]} />
  );
}

export function RenameSheet({ workspace, entry, onClose, through = (change) => change() }: { workspace: string; entry: { path: string; dir: boolean }; onClose: () => void; through?: Through }) {
  const app = useApp();
  return (
    <NameSheet title="Rename" label="Name" action="Rename" initial={nameOf(entry.path)} check={nameProblem} onClose={onClose}
      hint={entry.dir ? undefined : "Keep the ending (.md for a note) so the file stays the kind it is."}
      submit={async (name) => {
        if (name === nameOf(entry.path)) return;
        app.renamed(workspace, entry.path, await through(() => app.device.rename(workspace, entry.path, name)));
      }} />
  );
}

/**
 * A window to choose a folder of the workspace in, as the desktop app has: the folders as a tree, the top first.
 * `taken` are folders that can't be chosen (with all that is in them).
 */
export function FolderPicker({ workspace, title, action, initial, taken, onPick, onClose }: { workspace: string; title: string; action: string; initial: string; taken?: (folder: string) => boolean; onPick: (folder: string) => void; onClose: () => void }) {
  const app = useApp();
  const entries = useEntries(workspace) ?? [];
  const { records } = useMarks(workspace);
  const [chosen, setChosen] = useState(initial);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => { const set = new Set<string>(); for (let folder = initial; folder; folder = parentOf(folder)) set.add(folder); return set; });
  const [naming, setNaming] = useState(false);
  // The same order as the sidebar's list: pins, then by hand or by last change.
  const rows = treeRows(entries, open, new Set(markedIn(records).filter((item) => item.marks.pinned).map((item) => item.path)), sortedByChange(), ordersIn(records));
  /** A tap on a folder chooses it (where that can be) and opens it, or shuts it when it was chosen already. */
  const pick = (folder: string) => {
    const can = !taken?.(folder);
    if (can) setChosen(folder);
    if (folder) setOpen((before) => { const next = new Set(before); if (!next.delete(folder)) next.add(folder); else if (can && folder !== chosen) next.add(folder); return next; });
  };
  const folderRow = (folder: string, depth: number, isOpen: boolean) => (
    <button key={folder} type="button" role="treeitem" aria-selected={folder === chosen} aria-expanded={folder ? isOpen : undefined} aria-disabled={taken?.(folder) || undefined}
      className={folder === chosen ? "folder-row folder-name is-on" : "folder-row folder-name"} style={{ paddingLeft: depth * 18 }} onClick={() => pick(folder)}>
      <span className={isOpen && folder ? "folder-fold is-open" : "folder-fold"}>{folder ? Icon.chevron() : null}</span>
      <span className="kind kind-folder">{folder ? Icon.folder() : Icon.workspace()}</span><span>{folder ? nameOf(folder) : workspace}</span>
    </button>
  );
  if (naming) {
    return (
      <NameSheet title="New folder" label={`In ${chosen ? nameOf(chosen) : workspace}`} action="Create" initial="New folder" check={nameProblem} onClose={() => setNaming(false)}
        submit={async (name) => {
          const there = (await app.device.list(workspace, chosen)).map((entry) => entry.name);
          if (there.some((other) => other.toLowerCase() === name.toLowerCase())) throw new Error("There is already something with that name here.");
          const made = chosen ? `${chosen}/${name}` : name;
          await app.device.createFolder(workspace, made); app.device.poke(workspace); app.filesChanged();
          setOpen((before) => { const next = new Set(before); for (let folder = chosen; folder; folder = parentOf(folder)) next.add(folder); return next; }); setChosen(made);
        }} />
    );
  }
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="folder-window">
        <div className="folder-tree" role="tree" aria-label="Folders">
          {folderRow("", 0, true)}
          {rows.map(({ entry, depth, open: isOpen }) => entry.dir ? folderRow(entry.path, depth + 1, isOpen) : (
            // What is in there already, to know the folder by. Not a thing to choose.
            <div key={entry.path} className="folder-row folder-file" style={{ paddingLeft: (depth + 1) * 18 }}><span className="folder-fold" />{fileIcon(entry.path)}<span>{shownTitle(entry.path)}</span></div>
          ))}
        </div>
        <p className="hint">{chosen ? chosen.split("/").join(" › ") : `${workspace}, at the top`}</p>
        <div className="form-actions">
          <button type="button" className="button" onClick={() => setNaming(true)}>New folder</button>
          <button type="button" className="button is-main" disabled={taken?.(chosen)} onClick={() => onPick(chosen)}>{action}</button>
        </div>
      </div>
    </Sheet>
  );
}

export function MoveSheet({ workspace, entry, onClose, through = (change) => change() }: { workspace: string; entry: { path: string; dir: boolean }; onClose: () => void; through?: Through }) {
  const app = useApp();
  const to = async (folder: string) => {
    onClose();
    try {
      const move = await moveInto(app, workspace, entry.path, folder, entry.dir);
      if (move) app.renamed(workspace, entry.path, await through(move));
    } catch (error) { app.say(error instanceof Error ? error.message : "That couldn't be moved just now."); }
  };
  // A folder can't go into itself, and where it is already is no place to move it to.
  return <FolderPicker workspace={workspace} title={`Move "${nameOf(entry.path)}"`} action="Move here" initial={parentOf(entry.path)}
    taken={(folder) => folder === parentOf(entry.path) || (entry.dir && isWithin(folder, entry.path))} onPick={(folder) => void to(folder)} onClose={onClose} />;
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
