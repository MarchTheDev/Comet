/** One file, opened: a note to read and write, a to-do board, a whiteboard, a picture to look at, or a word about a file the app can't open. */
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { useApp } from "./App";
import { FindBar } from "./FindBar";
import { Icon, More as Art } from "./icons";
import { MediaPage } from "./MediaPage";
import { readFlowchartFile } from "../../shared/ts/flowchart";
import { MindMapPage } from "./MindMapPage";
import { fromTemplate } from "./create";
import { EntrySheet } from "./marks";
import { NoteEditor } from "./NoteEditor";
import { noteFilePlace } from "../../shared/ts/noteMedia";
import { pictureInWorkspace } from "./NoteView";
import { fileKind, isTemplate, mediaType, kindLabel, nameOf, nameProblem, noteRelativeHref, parentOf, shownTitle, sizeText, titleOf } from "./paths";
import { LinkSheet } from "./LinkSheet";
import { SpreadsheetPage } from "./SpreadsheetPage";
import type { MentionItem } from "../../shared/ts/triggerMenus";
import { TodoPage } from "./TodoPage";
import { Empty, Header, Held, IconButton, NameSheet } from "./ui";
import { useFile } from "./useFile";
import { WhiteboardPage } from "./WhiteboardPage";

/** What draws a PDF is large: it is read when the first one is opened. */
const PdfPage = lazy(() => import("./PdfPage").then((module) => ({ default: module.PdfPage })));

type Sheets = { kind: "more" } | { kind: "page" } | { kind: "link"; address: string } | null;

/** Where a link in a file leads: to a file of the workspace, or to an address that can only be copied. */
export function linkTarget(notePath: string, address: string, known: ReadonlySet<string>): { file: string } | { address: string } {
  const place = pictureInWorkspace(notePath, address);
  if (place && noteFilePlace(place)) return { file: place };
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
  /** Under what its last place is remembered. */
  const seat = `${workspace}/${path}`;
  const board = kind === "todo" || kind === "whiteboard" || kind === "mindmap" || kind === "flowchart";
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
  /** All of a spreadsheet or a PDF. */
  const [whole, setWhole] = useState<Uint8Array | null>(null);
  const [leaf, setLeaf] = useState({ page: 1, of: 0 }), [wanted, setWanted] = useState<{ page: number } | null>(null);
  const [mentions, setMentions] = useState<MentionItem[]>([]);
  const [templates, setTemplates] = useState<Array<{ label: string; load: () => Promise<string> }>>([]);
  const [size, setSize] = useState<number | null>(null);
  const [otherProblem, setOtherProblem] = useState("");
  useEffect(() => {
    if (writable || board) return;
    let alive = true, made = "";
    if (kind === "image") device.bytes(workspace, path).then((bytes) => {
      if (!alive) return;
      made = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mediaType(path) }));
      setPicture(made); setSize(bytes.length);
    }, (error: unknown) => { if (alive) setOtherProblem(error instanceof Error ? error.message : "This picture can't be shown."); });
    else if (kind === "spreadsheet" || kind === "pdf") device.bytes(workspace, path).then((bytes) => {
      if (!alive) return;
      setWhole(bytes); setSize(bytes.length);
    }, (error: unknown) => { if (alive) setOtherProblem(error instanceof Error ? error.message : "It can't be shown."); });
    else device.list(workspace, parentOf(path)).then((found) => { if (!alive) return; const entry = found.find((item) => item.path === path); if (entry) setSize(entry.size); else setOtherProblem("missing"); }, () => { if (alive) setOtherProblem("missing"); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [device, workspace, path, kind, writable, board]);
  const problem = fileProblem || otherProblem;

  // The files `@` may link to from this one. Loaded once per note; a note
  // made in the meantime joins the list next time this page is opened.
  useEffect(() => {
    if (kind !== "note") { setMentions([]); return; }
    let alive = true;
    device.all(workspace).then((entries) => {
      if (!alive) return;
      setTemplates(entries.filter((entry) => !entry.dir && entry.path !== path && isTemplate(entry.path) && fileKind(entry.path) === "note").map((entry) => ({ label: titleOf(entry.path), load: () => device.read(workspace, entry.path).then((words) => words ?? "") })));
      setMentions(entries
        .filter((entry) => !entry.dir && entry.path !== path && !isTemplate(entry.path))
        // Notes first: they are what is linked most.
        .sort((a, b) => Number(fileKind(b.path) === "note") - Number(fileKind(a.path) === "note"))
        .slice(0, 5000)
        .map((entry) => ({
          id: `doc:${entry.path}`,
          label: shownTitle(entry.path),
          hint: parentOf(entry.path) || workspace,
          href: noteRelativeHref(path, entry.path),
        })));
    }, () => undefined);
    return () => { alive = false; };
  }, [device, workspace, path, kind]);

  const icons = useRef(false); icons.current = app.settings.iconsOnline;
  const embeds = useMemo(() => ({ page: (url: string) => device.fetchText(url), player: () => device.player(), icons: () => icons.current }), [device]);
  const loadPicture = useCallback((place: string) => device.bytes(workspace, place), [device, workspace]);
  const loadAddress = useCallback((place: string) => device.address(workspace, place), [device, workspace]);
  const copy = (what: string, done = "Address copied.", failed = "Couldn't copy it. Press and hold the address to copy it yourself.") => { void (navigator.clipboard?.writeText(what) ?? Promise.reject(new Error("no clipboard"))).then(() => app.say(done), () => app.say(failed)); };
  const copyNote = () => copy(text ?? "", "The note is copied.", "Couldn't copy the note.");
  // Putting the share sheet away is not a failure; where there is none, the note is copied instead.
  const share = () => { navigator.share({ title: shownTitle(path), text: text ?? "" }).catch((error: unknown) => { if ((error as Error)?.name !== "AbortError") copyNote(); }); };
  /** Any other file is handed over as it is: that is how another app opens it. */
  const sharing = typeof navigator.share === "function" && typeof navigator.canShare === "function";
  const shareFile = async () => {
    try {
      const files = [new File([await device.bytes(workspace, path) as BlobPart], nameOf(path), { type: mediaType(path) })];
      if (!navigator.canShare({ files })) throw new Error("This device doesn't hand over this kind of file. It is in the Files app, under Comet.");
      await navigator.share({ files });
    } catch (error) { if ((error as Error)?.name !== "AbortError") app.say(error instanceof Error ? error.message : "It couldn't be handed over."); }
  };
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
      <Header title={title} subtitle={leaf.of ? `Page ${leaf.page} of ${leaf.of}` : (named || kind === "whiteboard") && !app.wide ? undefined : where} quiet={named} floats={named || (kind === "whiteboard" && !problem)}>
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
                ? <NoteEditor text={text} revision={file.revision} path={path} place={seat} writing={writing} onWriting={write} head={head} label={`Text of ${title}`} onChange={file.change} onLink={follow} loadPicture={loadPicture} loadAddress={loadAddress} mentions={mentions} templates={templates} embeds={embeds} />
                : (
                  <Held className="scroll note-scroll" place={seat}>
                    {head}
                    {writing
                      // Nothing is written into an empty file for the person: no words stand where theirs will.
                      ? <textarea className="note-editor" value={text} onChange={(event) => file.change(event.target.value)} onBlur={() => void file.save()} autoCapitalize="sentences" spellCheck aria-label={`Text of ${title}`} />
                      : <pre className="note-plain">{text}</pre>}
                  </Held>
                )}
              <p className={file.saving === "failed" ? "save-state is-failed" : "save-state"} role="status">{state}</p>
            </>
          )
        ) : kind === "todo" ? (text === null ? <div className="scroll" /> : <TodoPage place={seat} text={text} revision={file.revision} onChange={file.change} state={state} failed={file.saving === "failed"} />)
        : kind === "whiteboard" ? (text === null ? <div className="scroll" /> : <WhiteboardPage text={text} revision={file.revision} onChange={file.change} state={state} failed={file.saving === "failed"} workspace={workspace} path={path} onLink={follow} />)
        : kind === "flowchart" && text !== null && !readFlowchartFile(text) ? <div className="scroll"><pre className="note-plain">{text}</pre></div>
        : kind === "mindmap" || kind === "flowchart" ? (text === null ? <div className="scroll" /> : <MindMapPage place={seat} kind={kind} text={text} revision={file.revision} onChange={file.change} />)
        : kind === "image" ? (
          <div className="scroll picture-scroll">{picture ? <img className="picture" src={picture} alt={title} onError={() => setOtherProblem("This device can't show this kind of picture.")} /> : null}</div>
        ) : kind === "spreadsheet" ? (
          whole ? <SpreadsheetPage place={seat} path={path} bytes={whole} /> : <div className="scroll"><p className="notice">Opening spreadsheet…</p></div>
        ) : kind === "pdf" ? (
          <Suspense fallback={<div className="scroll" />}>{whole ? <PdfPage place={seat} bytes={whole} wanted={wanted} onPlace={(page, of) => setLeaf({ page, of })} onProblem={setOtherProblem} /> : <div className="scroll" />}</Suspense>
        ) : kind === "video" || kind === "audio" ? <MediaPage workspace={workspace} path={path} kind={kind} onProblem={setOtherProblem} /> : (
          <div className="scroll">
            <Empty title={nameOf(path)} text={`${kindLabel(path)}${size === null ? "" : `, ${sizeText(size)}`}`}>
              <p>Comet Mobile can't open this kind of file. It is kept here and synced like every other file.</p>
              {sharing ? <button type="button" className="button is-main" onClick={() => void shareFile()}>Open in another app</button> : null}
            </Empty>
          </div>
        )}
      {sheet?.kind === "more" ? <EntrySheet workspace={workspace} entry={{ path, dir: false }} onClose={() => setSheet(null)} through={file.move} discard={file.discard} copy={named ? copyNote : undefined}
        extra={named ? [
          { label: writing ? "Read" : "Edit", icon: writing ? Art.eye() : Icon.edit(), quick: true, run: () => write(!writing) },
          { label: "Find", icon: Icon.search(), quick: true, run: () => { write(false); setFinding(true); } },
          ...(typeof navigator.share === "function" ? [{ label: "Share", icon: Art.share(), quick: true, run: share }] : []),
          ...(isTemplate(path) ? [{ label: "New note from this", icon: Art.template(), run: () => void save().then(() => fromTemplate(app, path)) }] : []),
        ] : [
          ...(leaf.of > 1 ? [{ label: "Go to page", icon: Art.numbers(), stay: true, run: () => setSheet({ kind: "page" }) }] : []),
          ...(sharing && !board ? [{ label: "Open in another app", icon: Art.share(), run: () => void shareFile() }] : []),
        ]} /> : null}
      {sheet?.kind === "page" ? <NameSheet title="Go to page" label={`Page, 1 to ${leaf.of}`} action="Go" initial={String(leaf.page)} onClose={() => setSheet(null)}
        check={(page) => (/^\d+$/.test(page) && +page >= 1 && +page <= leaf.of ? "" : `This PDF has ${leaf.of} pages.`)} submit={async (page) => setWanted({ page: +page })} /> : null}
      {sheet?.kind === "link" ? <LinkSheet address={sheet.address} onClose={() => setSheet(null)} copy={copy} /> : null}
    </>
  );
}
