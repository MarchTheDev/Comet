/** One file, opened: a note to read and write, a picture to look at, or a word about a file the app can't open yet. */
import { useCallback, useEffect, useRef, useState } from "react";
import { conflictCopyPath, touchedBy } from "../../shared/ts/lanSync";
import { countWords, toggleMarkdownTask } from "../../shared/ts/markdown";
import { useApp } from "./App";
import { Icon } from "./icons";
import { DeleteSheet, RenameSheet, useMarks } from "./ListPages";
import { NoteView } from "./NoteView";
import { marksOf } from "./organization";
import { fileKind, imageType, kindLabel, nameOf, parentOf, shownTitle, sizeText } from "./paths";
import { ChoiceSheet, Empty, Header, IconButton, Sheet } from "./ui";

type Sheets = { kind: "more" | "rename" | "delete" } | { kind: "link"; address: string } | null;
/** How long after the last key a note is saved. */
const SAVE_AFTER = 800;

export function FilePage({ workspace, path }: { workspace: string; path: string }) {
  const app = useApp();
  const { device } = app;
  const kind = fileKind(path);
  const writable = kind === "note" || kind === "text";
  const marks = useMarks(workspace);
  const mine = marksOf(marks.records, path);
  const [sheet, setSheet] = useState<Sheets>(null);

  // --- a note's text, and saving it -------------------------------------------------------------------------------
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState<"" | "missing" | string>("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState<"saved" | "waiting" | "failed">("saved");
  /** What the file holds as far as this page knows, and what is in the editor. */
  const held = useRef(""), typed = useRef("");
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closed = useRef(false);

  const save = useCallback((): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    queue.current = queue.current.then(async () => {
      const now = typed.current;
      if (now === held.current) return;
      try {
        await device.write(workspace, path, now);
        held.current = now;
        device.poke(workspace);
        if (!closed.current) setSaving(typed.current === now ? "saved" : "waiting");
      } catch { if (!closed.current) setSaving("failed"); }
    });
    return queue.current;
  }, [device, workspace, path]);

  const change = useCallback((next: string, soon = false) => {
    typed.current = next;
    setText(next);
    setSaving("waiting");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save(); }, soon ? 0 : SAVE_AFTER);
  }, [save]);

  useEffect(() => {
    if (!writable) return;
    let alive = true;
    closed.current = false;
    device.read(workspace, path).then((found) => {
      if (!alive) return;
      if (found === null) { setProblem("missing"); return; }
      held.current = found; typed.current = found;
      setText(found);
      // A note with nothing in it yet is there to be written.
      if (!found.trim()) setEditing(true);
    }, (error: unknown) => { if (alive) setProblem(error instanceof Error ? error.message : "This file can't be opened."); });
    // Before a sync reads the folder, and when the page is left, what was typed is written.
    const forget = app.beforeSync(save);
    return () => { alive = false; closed.current = true; forget(); void save().then(() => app.filesChanged()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, workspace, path, writable]);

  // A sync changed this very file. Or the app was put aside and is looked at again: a sync may have run meanwhile
  // without this page hearing of it, and typing on would then write the old text over what arrived.
  const syncCount = app.lastSync.count, woken = app.woken;
  const seen = useRef({ syncCount, woken });
  useEffect(() => {
    const before = seen.current;
    seen.current = { syncCount, woken };
    const bySync = syncCount !== before.syncCount && app.lastSync.workspace === workspace && touchedBy(app.lastSync.paths, path);
    if (!writable || (!bySync && woken === before.woken)) return;
    let alive = true;
    // It waits its turn behind a save that is under way: a file half way to being written here is not a change from elsewhere.
    queue.current = queue.current.then(async () => {
      if (!alive || closed.current) return;
      const onDisk = await device.read(workspace, path);
      if (!alive || closed.current) return;
      if (onDisk === null) { setProblem("missing"); return; }
      if (onDisk === held.current) return;
      if (typed.current === held.current || typed.current === onDisk) { held.current = onDisk; typed.current = onDisk; setText(onDisk); setSaving("saved"); return; }
      // Something was typed here since the last save: the version that arrived is kept beside the note, as the desktop does, and this one stays.
      await device.createNote(workspace, conflictCopyPath(path, new Date()), onDisk).catch(() => undefined);
      held.current = onDisk;
      app.say("This note changed on another device while you were typing. That version was kept as a copy beside it.");
      app.filesChanged();
      void save();
    }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncCount, woken]);

  // --- a picture ----------------------------------------------------------------------------------------------------
  const [picture, setPicture] = useState("");
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    if (writable) return;
    let alive = true, made = "";
    if (kind === "image") device.bytes(workspace, path).then((bytes) => {
      if (!alive) return;
      made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageType(path) }));
      setPicture(made); setSize(bytes.length);
    }, (error: unknown) => { if (alive) setProblem(error instanceof Error ? error.message : "This picture can't be shown."); });
    else device.list(workspace, parentOf(path)).then((found) => { if (!alive) return; const entry = found.find((item) => item.path === path); if (entry) setSize(entry.size); else setProblem("missing"); }, () => { if (alive) setProblem("missing"); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [device, workspace, path, kind, writable]);

  const loadPicture = useCallback((place: string) => device.bytes(workspace, place), [device, workspace]);
  const copy = (address: string) => { void (navigator.clipboard?.writeText(address) ?? Promise.reject(new Error("no clipboard"))).then(() => app.say("Address copied."), () => app.say("Couldn't copy it. Press and hold the address to copy it yourself.")); };

  const title = shownTitle(path);
  const words = text === null ? 0 : countWords(text);
  const state = saving === "failed" ? "Couldn't save. Comet tries again when you type." : saving === "waiting" ? "Saving…" : "Saved";
  return (
    <>
      <Header title={title} subtitle={[workspace, ...parentOf(path).split("/").filter(Boolean)].join(" › ")} onBack={app.closeDetail}>
        {problem ? null : <IconButton label={mine.favorite ? "Remove from favorites" : "Add to favorites"} active={mine.favorite} onClick={() => marks.change(path, { favorite: !mine.favorite })}>{Icon.star(mine.favorite)}</IconButton>}
        {writable && text !== null && !problem ? <IconButton label={editing ? "Done" : "Edit"} active={editing} onClick={() => { if (editing) void save(); setEditing(!editing); }}>{editing ? Icon.check() : Icon.edit()}</IconButton> : null}
        {problem ? null : <IconButton label="More" onClick={() => setSheet({ kind: "more" })}>{Icon.more()}</IconButton>}
      </Header>
      {problem === "missing" ? <div className="scroll"><Empty title="This file is no longer here" text="It was removed or renamed, here or on another device." /></div>
        : problem ? <div className="scroll"><Empty title="This file can't be opened" text={problem} /></div>
        : writable ? (
          text === null ? <div className="scroll" /> : (
            <>
              <div className="scroll note-scroll">
                {editing
                  ? <textarea className="note-editor" value={text} onChange={(event) => change(event.target.value)} onBlur={() => void save()} placeholder="Write here. Markdown works: # heading, - list, - [ ] task, **bold**." autoCapitalize="sentences" spellCheck aria-label={`Text of ${title}`} />
                  : kind === "note"
                    ? (text.trim() ? <NoteView text={text} path={path} onToggleTask={(index) => change(toggleMarkdownTask(text, index), true)} onLink={(address) => setSheet({ kind: "link", address })} loadPicture={loadPicture} /> : <Empty title="An empty note" text="Tap the pencil to write." />)
                    : <pre className="note-plain">{text}</pre>}
              </div>
              <footer className="note-foot"><span>{words === 1 ? "1 word" : `${words} words`}</span><span className={saving === "failed" ? "is-failed" : undefined} role="status">{state}</span></footer>
            </>
          )
        ) : kind === "image" ? (
          <div className="scroll picture-scroll">{picture ? <img className="picture" src={picture} alt={title} /> : null}</div>
        ) : (
          <div className="scroll">
            <Empty title={nameOf(path)} text={`${kindLabel(path)}${size === null ? "" : `, ${sizeText(size)}`}`}>
              <p>{kind === "todo" || kind === "whiteboard" ? `Comet Mobile can't open a ${kindLabel(path).toLowerCase()} yet. Open it in Comet on a computer.` : "Comet Mobile can't open this kind of file yet."} It is kept here and synced like every other file.</p>
            </Empty>
          </div>
        )}
      {sheet?.kind === "more" ? (
        <ChoiceSheet title={nameOf(path)} onClose={() => setSheet(null)} choices={[
          { label: mine.pinned ? "Unpin" : "Pin to the top", icon: Icon.pin(), run: () => marks.change(path, { pinned: !mine.pinned }) },
          { label: "Rename", icon: Icon.edit(), run: () => setSheet({ kind: "rename" }) },
          { label: "Delete", icon: Icon.close(), danger: true, run: () => setSheet({ kind: "delete" }) },
        ]} />
      ) : null}
      {sheet?.kind === "rename" ? <RenameSheet workspace={workspace} entry={{ path, dir: false }} onClose={() => setSheet(null)} before={save} /> : null}
      {sheet?.kind === "delete" ? <DeleteSheet workspace={workspace} entry={{ path, dir: false }} onClose={() => setSheet(null)} before={() => { typed.current = held.current; if (timer.current) clearTimeout(timer.current); }} /> : null}
      {sheet?.kind === "link" ? (
        <Sheet title="Link" onClose={() => setSheet(null)}>
          <div className="form">
            <p className="sheet-text link-address">{sheet.address}</p>
            <p className="hint">Comet doesn't open web pages itself. Copy the address and paste it in your browser.</p>
            <div className="form-actions"><button type="button" className="button is-main" onClick={() => { copy(sheet.address); setSheet(null); }}>Copy the address</button></div>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
