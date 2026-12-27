/** The files of a workspace as every page shows them: their icons and marks, and what can be done with one. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ItemMarks } from "../../shared/ts/organization";
import type { Records } from "../../shared/ts/portable";
import { useApp } from "./App";
import type { Entry } from "./device";
import { Icon, More as Art } from "./icons";
import { marksOf, readOrganization, saveOrganization, tagsIn, withMarks, type Tag } from "./organization";
import { fileKind, isWithin, nameOf, nameProblem, parentOf } from "./paths";
import { ChoiceSheet, ConfirmSheet, Empty, NameSheet, Tile, type Choice } from "./ui";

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
export function entryIcon(entry: { dir: boolean; path: string }): ReactNode {
  if (entry.dir) return <Tile tone="accent">{Icon.folder()}</Tile>;
  const kind = fileKind(entry.path);
  return kind === "note" || kind === "text" ? <Tile tone="grey">{Icon.note()}</Tile> : kind === "image" ? <Tile tone="green">{Icon.image()}</Tile> : kind === "todo" ? <Tile tone="amber">{Art.todo()}</Tile> : kind === "whiteboard" ? <Tile tone="violet">{Icon.board()}</Tile> : <Tile tone="grey">{Icon.file()}</Tile>;
}

/** What a page that belongs to a workspace says when there is none yet. */
export function NoWorkspace({ what }: { what: string }) {
  const app = useApp();
  return <Empty title="No workspace yet" text={`${what} belong to a workspace. Make one first, or bring one over from Comet on your computer.`}><button type="button" className="button is-main" onClick={() => app.open({ kind: "workspaces" })}>Go to workspaces</button></Empty>;
}

/** Every file and folder of a workspace; null until they have been read. */
export function useEntries(workspace: string): Entry[] | null {
  const app = useApp();
  const [found, setFound] = useState<{ workspace: string; entries: Entry[] } | null>(null);
  useEffect(() => {
    if (!workspace) return;
    let alive = true;
    app.device.all(workspace).then((entries) => { if (alive) setFound({ workspace, entries }); }, () => { if (alive) setFound({ workspace, entries: [] }); });
    return () => { alive = false; };
  }, [app.device, workspace, app.filesVersion]);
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

export function MoveSheet({ workspace, entry, onClose, through = (change) => change() }: { workspace: string; entry: { path: string; dir: boolean }; onClose: () => void; through?: Through }) {
  const app = useApp();
  // A folder can't go into itself, and where something already is is no place to move it to.
  const folders = (useEntries(workspace) ?? []).filter((item) => item.dir && !(entry.dir && isWithin(item.path, entry.path))).map((item) => item.path);
  const to = async (folder: string) => {
    try { app.renamed(workspace, entry.path, await through(() => app.device.move(workspace, entry.path, folder))); } catch (error) { app.say(error instanceof Error ? error.message : "That couldn't be moved just now."); }
  };
  return (
    <ChoiceSheet title={`Move "${nameOf(entry.path)}"`} onClose={onClose} choices={["", ...folders].filter((folder) => folder !== parentOf(entry.path)).map((folder) => ({ label: folder ? folder.split("/").join(" › ") : `${workspace} (top)`, icon: folder ? Icon.folder() : Icon.workspace(), run: () => void to(folder) }))}
      none="There is no other folder in this workspace yet." />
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
