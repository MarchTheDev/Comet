/** One file, opened: a note to read and write, a to-do board, a whiteboard, a picture to look at, or a word about a file the app can't open. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "./App";
import { FindBar } from "./FindBar";
import { Icon, More as Art } from "./icons";
import { EntrySheet } from "./marks";
import { NoteEditor } from "./NoteEditor";
import { pictureInWorkspace } from "./NoteView";
import { fileKind, imageType, kindLabel, nameOf, nameProblem, noteRelativeHref, parentOf, shownTitle, sizeText, titleOf } from "./paths";
import { SpreadsheetPage } from "./SpreadsheetPage";
import type { MentionItem } from "../../shared/ts/triggerMenus";
import { TodoPage } from "./TodoPage";
import { Empty, Header, IconButton, Sheet } from "./ui";
import { useFile } from "./useFile";
import { WhiteboardPage } from "./WhiteboardPage";

type Sheets = { kind: "more" } | { kind: "link"; address: string } | null;

/** Where a link in a file leads: to a file of the workspace, or to an address that can only be copied. */
export function linkTarget(notePath: string, address: string, known: ReadonlySet<string>): { file: string } | { address: string } {
  const place = pictureInWorkspace(notePath, address);
  if (place) { const found = [place, `${place}.md`].find((candidate) => known.has(candidate)); if (found) return { file: found }; }
  return { address };
}

/** The name of a note, written above it as its title. Leaving it, or pressing Enter, gives the file that name. */
function Title({ workspace, path, rename, fresh, onEnter }: { workspace: string; path: string; rename: (name: string) => Promise<void>; fresh: boolean; onEnter: () => void }) {
  const app = useApp();
  const title = shownTitle(path), ending = nameOf(path).slice(title.length);
  const [name, setName] = useState(title);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setName(title), [title]);
  useLayoutEffect(() => { const box = field.current; if (box) { box.style.height = "auto"; box.style.height = `${box.scrollHeight}px`; } }, [name, app.settings.noteSize, app.wide]);
  // A note that was just made is named first.
  useEffect(() => { if (fresh) { field.current?.focus(); field.current?.select(); } }, [fresh]);
  const settle = async () => {
    const wanted = name.trim();
    if (!wanted || wanted === title) { setName(title); return; }
    const wrong = nameProblem(wanted + ending);
    try { if (wrong) throw new Error(wrong); await rename(wanted + ending); } catch (error) { setName(title); app.say(error instanceof Error ? error.message : "It couldn't be given that name."); }
  };
  return (
    <textarea ref={field} className="note-title" rows={1} value={name} aria-label={`Name of the note, in ${workspace}`} autoCapitalize="sentences" autoComplete="off" spellCheck={false} enterKeyHint="next"
      onChange={(event) => setName(event.target.value.replace(/\n/g, " "))} onBlur={() => void settle()}
      onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); onEnter(); } if (event.key === "Escape") { setName(title); event.currentTarget.blur(); } }} />
  );
}

export function FilePage({ workspace, path }: { workspace: string; path: string }) {
  const app = useApp();
  const { device } = app;
  const kind = fileKind(path);
  const board = kind === "todo" || kind === "whiteboard";
  const writable = kind === "note" || kind === "text";
  const [sheet, setSheet] = useState<Sheets>(null);
  const [finding, setFinding] = useState(false);
  const file = useFile(workspace, path, writable || board);
  const { text, problem: fileProblem, save } = file;
  // A note with nothing in it yet is there to be written; any other opens to be read, and a tap on its text begins writing.
  const [first, setFirst] = useState<string | null>(null);
  if (text !== null && first === null) setFirst(text);
  const [chosen, setWriting] = useState<boolean | null>(null);
  const writing = chosen ?? (first !== null && !first.trim());
  const fresh = first === "" && /^Untitled( \d+)?$/.test(titleOf(path));
  const write = useCallback((next: boolean) => { if (!next) void save(); setWriting(next); }, [save]);
  // The bar at the bottom of a phone makes room for the one a note is written with.
  useEffect(() => { document.documentElement.classList.toggle("is-writing", writing && writable); return () => document.documentElement.classList.remove("is-writing"); }, [writing, writable]);
  // Pulling the text down while writing means looking around: the keyboard goes, and the bar at the bottom is back.
  useEffect(() => {
    if (!writable) return;
    let from: { y: number; top: number } | null = null;
    const scroller = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>(".stage .note-scroll") : null);
    const start = (event: TouchEvent) => { const at = scroller(event); from = at && event.touches.length === 1 && at.contains(document.activeElement) ? { y: event.touches[0].clientY, top: at.scrollTop } : null; };
    const look = (event: Event) => {
      const at = from && scroller(event);
      if (!from || !at || !(window.getSelection()?.isCollapsed ?? true)) return;
      const pulled = "touches" in event && at.scrollTop <= 0 ? (event as TouchEvent).touches[0].clientY - from.y - from.top : 0;
      if (from.top - at.scrollTop < 48 && pulled < 70) return;
      from = null;
      (document.activeElement as HTMLElement | null)?.blur();
      setWriting(false); void save();
    };
    const end = () => { from = null; };
    document.addEventListener("touchstart", start, { passive: true }); document.addEventListener("touchmove", look, { passive: true });
    document.addEventListener("scroll", look, true); document.addEventListener("touchend", end); document.addEventListener("touchcancel", end);
    return () => { document.removeEventListener("touchstart", start); document.removeEventListener("touchmove", look); document.removeEventListener("scroll", look, true); document.removeEventListener("touchend", end); document.removeEventListener("touchcancel", end); };
  }, [writable, save]);
  useEffect(() => { if (writable && text !== null) app.live.current = { path, text }; }, [app.live, writable, path, text]);
  useEffect(() => { const { live } = app; return () => { live.current = null; }; }, [app.live]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const copy = (what: string, done = "Address copied.", failed = "Couldn't copy it. Press and hold the address to copy it yourself.") => { void (navigator.clipboard?.writeText(what) ?? Promise.reject(new Error("no clipboard"))).then(() => app.say(done), () => app.say(failed)); };
  const copyNote = () => copy(text ?? "", "The note is copied.", "Couldn't copy the note.");
  // Putting the share sheet away is not a failure; where there is none, the note is copied instead.
  const share = () => { navigator.share({ title: shownTitle(path), text: text ?? "" }).catch((error: unknown) => { if ((error as Error)?.name !== "AbortError") copyNote(); }); };
  // A link to another file of the workspace opens that file; any other shows its address, to copy.
  const follow = useCallback((address: string) => {
    if (!address) return;
    void device.all(workspace).then((entries) => new Set(entries.filter((entry) => !entry.dir).map((entry) => entry.path)), () => new Set<string>()).then((known) => {
      const target = linkTarget(path, address, known);
      if ("file" in target) app.open({ kind: "file", workspace, path: target.file }); else setSheet({ kind: "link", address: target.address });
    });
  }, [app, device, workspace, path]);

  const title = shownTitle(path);
  const state = file.saving === "failed" ? "Couldn't save. Comet tries again at the next change." : file.saving === "waiting" ? "Saving…" : "Saved";
  const named = writable && !problem;
  const where = [workspace, ...parentOf(path).split("/").filter(Boolean)].join(" › ");
  const head = named && text !== null ? <>{app.wide ? null : <p className="note-where">{where}</p>}<Title workspace={workspace} path={path} fresh={fresh} onEnter={() => { setWriting(true); (document.activeElement as HTMLElement | null)?.blur(); if (writing) document.querySelector<HTMLElement>(".stage .note-rich, .stage .note-editor")?.focus(); }}
    rename={async (name) => app.renamed(workspace, path, await file.move(() => device.rename(workspace, path, name)))} /></> : null;
  return (
    <>
      <Header title={title} subtitle={(named || kind === "whiteboard") && !app.wide ? undefined : where} quiet={named} floats={named || (kind === "whiteboard" && !problem)}>
        {named && writing ? <IconButton label="Done" active onClick={() => write(false)}>{Icon.check()}</IconButton> : null}
        {kind === "note" && named && !app.wide ? <span className="flip"><IconButton label="Outline and links" onClick={() => app.toggleSide("right")}>{Art.sidebar()}</IconButton></span> : null}
        {problem ? null : <IconButton label="More" onClick={() => setSheet({ kind: "more" })}>{Icon.more()}</IconButton>}
      </Header>
      {finding && named ? <FindBar onClose={() => setFinding(false)} /> : null}
      {problem === "missing" ? <div className="scroll"><Empty title="This file is no longer here" text="It was removed or renamed, here or on another device." /></div>
        : problem ? <div className="scroll"><Empty title="This file can't be opened" text={problem} /></div>
        : writable ? (
          text === null ? <div className="scroll note-scroll" /> : (
            <>
              {kind === "note"
                ? <NoteEditor text={text} revision={file.revision} path={path} writing={writing} onWriting={write} head={head} label={`Text of ${title}`} onChange={file.change} onLink={follow} loadPicture={loadPicture} mentions={mentions} />
                : (
                  <div className="scroll note-scroll">
                    {head}
                    {writing
                      // Nothing is written into an empty file for the person: no words stand where theirs will.
                      ? <textarea className="note-editor" value={text} onChange={(event) => file.change(event.target.value)} onBlur={() => void file.save()} autoCapitalize="sentences" spellCheck aria-label={`Text of ${title}`} />
                      : <pre className="note-plain">{text}</pre>}
                  </div>
                )}
              <p className={file.saving === "failed" ? "save-state is-failed" : "save-state"} role="status">{state}</p>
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
      {sheet?.kind === "more" ? <EntrySheet workspace={workspace} entry={{ path, dir: false }} onClose={() => setSheet(null)} through={file.move} discard={file.discard} copy={named ? copyNote : undefined}
        extra={named ? [
          { label: writing ? "Read" : "Edit", icon: writing ? Art.eye() : Icon.edit(), quick: true, run: () => write(!writing) },
          { label: "Find", icon: Icon.search(), quick: true, run: () => { write(false); setFinding(true); } },
          ...(typeof navigator.share === "function" ? [{ label: "Share", icon: Art.share(), quick: true, run: share }] : []),
        ] : []} /> : null}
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
