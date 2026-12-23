/** One file, opened: a note to read and write, a to-do board, a whiteboard, a picture to look at, or a word about a file the app can't open. */
import { useCallback, useEffect, useState } from "react";
import { countWords } from "../../shared/ts/markdown";
import { useApp } from "./App";
import { Icon } from "./icons";
import { DeleteSheet, RenameSheet, useMarks } from "./ListPages";
import { NoteEditor } from "./NoteEditor";
import { pictureInWorkspace } from "./NoteView";
import { marksOf } from "./organization";
import { fileKind, imageType, kindLabel, nameOf, noteRelativeHref, parentOf, shownTitle, sizeText, titleOf } from "./paths";
import { SpreadsheetPage } from "./SpreadsheetPage";
import type { MentionItem } from "../../shared/ts/triggerMenus";
import { TodoPage } from "./TodoPage";
import { ChoiceSheet, Empty, Header, IconButton, Sheet } from "./ui";
import { useFile } from "./useFile";
import { WhiteboardPage } from "./WhiteboardPage";

type Sheets = { kind: "more" | "rename" | "delete" } | { kind: "link"; address: string } | null;

/** Where a link in a file leads: to a file of the workspace, or to an address that can only be copied. */
export function linkTarget(notePath: string, address: string, known: ReadonlySet<string>): { file: string } | { address: string } {
  const place = pictureInWorkspace(notePath, address);
  if (place) { const found = [place, `${place}.md`].find((candidate) => known.has(candidate)); if (found) return { file: found }; }
  return { address };
}

export function FilePage({ workspace, path }: { workspace: string; path: string }) {
  const app = useApp();
  const { device } = app;
  const kind = fileKind(path);
  const board = kind === "todo" || kind === "whiteboard";
  const writable = kind === "note" || kind === "text";
  const marks = useMarks(workspace);
  const mine = marksOf(marks.records, path);
  const [sheet, setSheet] = useState<Sheets>(null);
  const file = useFile(workspace, path, writable || board);
  const { text, problem: fileProblem } = file;
  // A note with nothing in it yet is there to be written; otherwise a note opens the way the settings say.
  const [writing, setWriting] = useState(app.settings.writeFirst);
  const [opened, setOpened] = useState(false);
  useEffect(() => { if (text !== null && !opened) { setOpened(true); if (!text.trim()) setWriting(true); } }, [text, opened]);

  // --- a picture, or a file that is only named ------------------------------------------------------------------------
  const [picture, setPicture] = useState("");
  const [workbook, setWorkbook] = useState<Uint8Array | null>(null);
  const [mentions, setMentions] = useState<MentionItem[]>([]);
  const [size, setSize] = useState<number | null>(null);
  const [otherProblem, setOtherProblem] = useState("");
  useEffect(() => {
    if (writable || board) return;
    let alive = true, made = "";
    if (kind === "image") device.bytes(workspace, path).then((bytes) => {
      if (!alive) return;
      made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: imageType(path) }));
      setPicture(made); setSize(bytes.length);
    }, (error: unknown) => { if (alive) setOtherProblem(error instanceof Error ? error.message : "This picture can't be shown."); });
    else if (kind === "spreadsheet") device.bytes(workspace, path).then((bytes) => {
      if (!alive) return;
      setWorkbook(bytes); setSize(bytes.length);
    }, (error: unknown) => { if (alive) setOtherProblem(error instanceof Error ? error.message : "This spreadsheet can't be shown."); });
    else device.list(workspace, parentOf(path)).then((found) => { if (!alive) return; const entry = found.find((item) => item.path === path); if (entry) setSize(entry.size); else setOtherProblem("missing"); }, () => { if (alive) setOtherProblem("missing"); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [device, workspace, path, kind, writable, board]);
  const problem = fileProblem || otherProblem;

  // The notes `@` may link to from this one. Loaded once per note; a note
  // made in the meantime joins the list next time this page is opened.
  useEffect(() => {
    if (kind !== "note") { setMentions([]); return; }
    let alive = true;
    device.all(workspace).then((entries) => {
      if (!alive) return;
      setMentions(entries
        .filter((entry) => !entry.dir && entry.path !== path && fileKind(entry.path) === "note")
        .slice(0, 500)
        .map((entry) => ({
          id: `doc:${entry.path}`,
          label: titleOf(entry.path),
          hint: parentOf(entry.path) || workspace,
          href: noteRelativeHref(path, entry.path),
        })));
    }, () => undefined);
    return () => { alive = false; };
  }, [device, workspace, path, kind]);

  const loadPicture = useCallback((place: string) => device.bytes(workspace, place), [device, workspace]);
  const copy = (address: string) => { void (navigator.clipboard?.writeText(address) ?? Promise.reject(new Error("no clipboard"))).then(() => app.say("Address copied."), () => app.say("Couldn't copy it. Press and hold the address to copy it yourself.")); };
  // A link to another file of the workspace opens that file; any other shows its address, to copy.
  const follow = useCallback((address: string) => {
    if (!address) return;
    void device.all(workspace).then((entries) => new Set(entries.filter((entry) => !entry.dir).map((entry) => entry.path)), () => new Set<string>()).then((known) => {
      const target = linkTarget(path, address, known);
      if ("file" in target) app.open({ kind: "file", workspace, path: target.file }); else setSheet({ kind: "link", address: target.address });
    });
  }, [app, device, workspace, path]);

  const title = shownTitle(path);
  const words = text === null ? 0 : countWords(text);
  const state = file.saving === "failed" ? "Couldn't save. Comet tries again at the next change." : file.saving === "waiting" ? "Saving…" : "Saved";
  return (
    <>
      <Header title={title} subtitle={[workspace, ...parentOf(path).split("/").filter(Boolean)].join(" › ")} onBack={app.closeDetail}>
        {problem ? null : <IconButton label={mine.favorite ? "Remove from favorites" : "Add to favorites"} active={mine.favorite} onClick={() => marks.change(path, { favorite: !mine.favorite })}>{Icon.star(mine.favorite)}</IconButton>}
        {writable && text !== null && !problem ? <IconButton label={writing ? "Done" : "Edit"} active={writing} onClick={() => { if (writing) void file.save(); setWriting(!writing); }}>{writing ? Icon.check() : Icon.edit()}</IconButton> : null}
        {problem ? null : <IconButton label="More" onClick={() => setSheet({ kind: "more" })}>{Icon.more()}</IconButton>}
      </Header>
      {problem === "missing" ? <div className="scroll"><Empty title="This file is no longer here" text="It was removed or renamed, here or on another device." /></div>
        : problem ? <div className="scroll"><Empty title="This file can't be opened" text={problem} /></div>
        : writable ? (
          text === null ? <div className="scroll" /> : (
            <>
              <div className="scroll note-scroll">
                {kind === "note"
                  ? <NoteEditor text={text} revision={file.revision} path={path} writing={writing} label={`Text of ${title}`} onChange={file.change} onLink={follow} loadPicture={loadPicture} mentions={mentions} />
                  : writing
                    // Nothing is written into an empty file for the person: no words stand where theirs will.
                    ? <textarea className="note-editor" value={text} onChange={(event) => file.change(event.target.value)} onBlur={() => void file.save()} autoCapitalize="sentences" spellCheck aria-label={`Text of ${title}`} />
                    : <pre className="note-plain">{text}</pre>}
              </div>
              <footer className="note-foot"><span>{words === 1 ? "1 word" : `${words} words`}</span><span className={file.saving === "failed" ? "is-failed" : undefined} role="status">{state}</span></footer>
            </>
          )
        ) : kind === "todo" ? (text === null ? <div className="scroll" /> : <TodoPage text={text} revision={file.revision} onChange={file.change} state={state} failed={file.saving === "failed"} />)
        : kind === "whiteboard" ? (text === null ? <div className="scroll" /> : <WhiteboardPage text={text} revision={file.revision} onChange={file.change} state={state} failed={file.saving === "failed"} workspace={workspace} path={path} onLink={(address) => setSheet({ kind: "link", address })} />)
        : kind === "image" ? (
          <div className="scroll picture-scroll">{picture ? <img className="picture" src={picture} alt={title} /> : null}</div>
        ) : kind === "spreadsheet" ? (
          workbook ? <SpreadsheetPage path={path} bytes={workbook} /> : <div className="scroll"><p className="notice">Opening spreadsheet…</p></div>
        ) : (
          <div className="scroll">
            <Empty title={nameOf(path)} text={`${kindLabel(path)}${size === null ? "" : `, ${sizeText(size)}`}`}>
              <p>Comet Mobile can't open this kind of file. It is kept here and synced like every other file.</p>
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
      {sheet?.kind === "rename" ? <RenameSheet workspace={workspace} entry={{ path, dir: false }} onClose={() => setSheet(null)} before={file.save} /> : null}
      {sheet?.kind === "delete" ? <DeleteSheet workspace={workspace} entry={{ path, dir: false }} onClose={() => setSheet(null)} before={file.discard} /> : null}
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
