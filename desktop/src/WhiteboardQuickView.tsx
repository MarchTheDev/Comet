import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ArrowUpRight, Check, Eye, LoaderCircle, Pencil, X } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { fileCardName } from "./WhiteboardFileCard";
import { fileKind, fileKindLabel, isTextFile } from "./utils/fileTypes";
import { NoteQuickEdit } from "./NoteReadOnly";
import { MindMapPage } from "./MindMapPage";
import { SpreadsheetView } from "./SpreadsheetView";
import { sampleVault } from "./utils/sampleVault";
import { parseTodo } from "./utils/todo";
import { relativePath, type Entry } from "./utils/vault";
import { desktopAvailable, isSamplePath, readNote, writeNote } from "./utils/vaultBridge";
import type { DrawingKind } from "../../shared/ts/drawingFile";
import { readFlowchartFile } from "../../shared/ts/flowchart";

const PdfView = lazy(() => import("./PdfView").then((module) => ({ default: module.PdfView })));

/** Where a picture, a sound or a film of the workspace can be loaded from, or "" when it cannot. */
export function workspaceMediaSource(vault: string, entry: Entry): string {
  if (isSamplePath(vault)) return sampleVault.read(entry.path);
  return desktopAvailable ? convertFileSrc(entry.path) : "";
}

type Loaded =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "text"; markdown: boolean }
  /** A flowchart or a mind map, drawn on right here. */
  | { kind: "drawing"; drawing: DrawingKind }
  | { kind: "todo"; tasks: { text: string; done: boolean }[] }
  | { kind: "media"; media: "image" | "audio" | "video"; src: string }
  /** A document the board can lay out itself: a PDF, or a workbook of them. */
  | { kind: "document"; document: "pdf" | "sheet"; src: string }
  | { kind: "other" };

/** How long the window takes to switch off, in milliseconds. Matches the CSS (`quick-view-off`). */
export const SWITCH_OFF_MS = 380;

/**
 * A file of the workspace, looked at without leaving the whiteboard.
 *
 * The window switches on over the board like a television: a bright line that
 * opens into the picture, and switches off the same way backwards. A note can
 * be changed right here, written the same way as in its own Write view (the
 * change is saved to the file); plain text is changed as plain text; a picture, a sound or a film is shown or
 * played; anything else gets its icon and a way to open it properly. "Open"
 * always goes to the file itself.
 */
export function WhiteboardQuickView({ vault, entry, onClose, onOpen, onSaved }: { vault: string; entry: Entry; onClose: () => void; onOpen: () => void; onSaved: () => void }) {
  const kind = fileKind(entry.path);
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState<"saved" | "saving" | "unsaved" | "error">("saved");
  const [closing, setClosing] = useState(false);
  const textRef = useRef("");
  const savedRef = useRef("");
  const timer = useRef(0);
  const changed = useRef(false);
  const windowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stale = false;
    setLoaded({ kind: "loading" });
    (async () => {
      if (kind === "image" || kind === "audio" || kind === "video") {
        const src = workspaceMediaSource(vault, entry);
        return src ? ({ kind: "media", media: kind, src } as Loaded) : ({ kind: "other" } as Loaded);
      }
      // A PDF or a workbook is laid out here, at the size of the window: these
      // used to be "this kind of file opens in its own view", which left the
      // one kind of file worth reading big to be read somewhere else.
      if (kind === "pdf" || kind === "spreadsheet") {
        const src = workspaceMediaSource(vault, entry);
        return src ? ({ kind: "document", document: kind === "pdf" ? "pdf" : "sheet", src } as Loaded) : ({ kind: "other" } as Loaded);
      }
      if (kind === "todo") {
        const board = parseTodo(await readNote(vault, entry.path));
        return board ? ({ kind: "todo", tasks: board.tasks.map((task) => ({ text: task.text, done: task.done })) } as Loaded) : ({ kind: "other" } as Loaded);
      }
      if (kind === "flowchart" || kind === "mindmap") {
        const content = await readNote(vault, entry.path);
        // One this version can't draw is left as it is.
        if (kind === "flowchart" && !readFlowchartFile(content)) return { kind: "other" } as Loaded;
        textRef.current = savedRef.current = content;
        return { kind: "drawing", drawing: kind } as Loaded;
      }
      if (kind === "markdown" || (kind === "text" && isTextFile(entry.path))) {
        const content = await readNote(vault, entry.path);
        if (content.includes("\0") || content.length > 400_000) return { kind: "other" } as Loaded;
        textRef.current = content;
        savedRef.current = content;
        if (!stale) setText(content);
        return { kind: "text", markdown: kind === "markdown" } as Loaded;
      }
      return { kind: "other" } as Loaded;
    })().then(
      (value) => { if (!stale) { setLoaded(value); if (value.kind === "text" && !value.markdown) setEditing(true); } },
      (error) => { if (!stale) setLoaded({ kind: "failed", message: error instanceof Error ? error.message : String(error) }); },
    );
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, entry.path]);

  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    const value = textRef.current;
    if (value === savedRef.current) return;
    setSaving("saving");
    try {
      await writeNote(vault, entry.path, value);
      savedRef.current = value;
      changed.current = true;
      setSaving(textRef.current === value ? "saved" : "unsaved");
    } catch {
      setSaving("error");
    }
  }, [vault, entry.path]);

  const change = (value: string) => {
    textRef.current = value;
    setText(value);
    setSaving("unsaved");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), 600);
  };

  // Switch off, then go: whatever was typed is saved first.
  const leave = useCallback((then: () => void) => {
    if (closing) return;
    setClosing(true);
    void save().finally(() => {
      window.setTimeout(() => {
        if (changed.current) onSaved();
        then();
      }, SWITCH_OFF_MS);
    });
  }, [closing, onSaved, save]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // While a step is being written, the key ends the writing.
      if (event.key !== "Escape" || (event.target instanceof Element && event.target.closest(".comet-mindmap-field"))) return;
      event.preventDefault();
      event.stopPropagation();
      leave(onClose);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [leave, onClose]);
  useEffect(() => { windowRef.current?.focus(); }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const name = fileCardName(entry.name);
  const place = relativePath(entry.path, vault);
  const folder = place.includes("/") ? place.slice(0, place.lastIndexOf("/")) : "";
  const canEdit = loaded.kind === "text" || loaded.kind === "drawing";
  return (
    <div className={`quick-view-backdrop${closing ? " is-closing" : ""}`} onPointerDown={(event) => { if (event.target === event.currentTarget) leave(onClose); }}>
      <div ref={windowRef} className={`quick-view ${loaded.kind === "media" ? `is-${loaded.media}` : loaded.kind === "document" ? `is-${loaded.document}` : `is-${loaded.kind}`}`} role="dialog" aria-modal="true" aria-label={`Quick view of ${name}`} tabIndex={-1}>
        <header className="quick-view-bar">
          <span className={`whiteboard-file-icon ${kind}`}><FileIcon entry={entry} size={17} /></span>
          <span className="quick-view-names"><strong>{name}</strong><small>{folder ? `${folder} · ` : ""}{fileKindLabel(entry.path)}</small></span>
          {canEdit && <span className={`quick-view-saved ${saving}`} role="status">{saving === "saving" ? <LoaderCircle size={13} className="spin" /> : saving === "saved" ? <Check size={13} /> : null}{saving === "saving" ? "Saving…" : saving === "unsaved" ? "Not saved yet" : saving === "error" ? "Couldn't save" : editing || loaded.kind === "drawing" ? "Saved" : ""}</span>}
          {loaded.kind === "text" && loaded.markdown && (
            <button type="button" className={editing ? "active" : ""} aria-pressed={editing} title={editing ? "Back to reading" : "Write in this note here"} onClick={() => setEditing((value) => !value)}>
              {editing ? <Eye size={15} /> : <Pencil size={15} />} {editing ? "Read" : "Edit"}
            </button>
          )}
          <button type="button" title="Go to this file" onClick={() => leave(onOpen)}><ArrowUpRight size={15} /> Open</button>
          <button type="button" className="is-icon" aria-label="Close quick view" title="Close (Esc)" onClick={() => leave(onClose)}><X size={16} /></button>
        </header>
        <div className="quick-view-screen">
          {loaded.kind === "loading" ? <div className="quick-view-note"><LoaderCircle size={18} className="spin" /> Opening…</div>
            : loaded.kind === "failed" ? <div className="quick-view-note">Couldn't read this file. {loaded.message}</div>
            : loaded.kind === "text" && !loaded.markdown ? <textarea className="quick-view-text" aria-label={`Text of ${name}`} spellCheck={false} value={text} placeholder="Start writing…" autoFocus onChange={(event) => change(event.target.value)} onBlur={() => void save()} />
            : loaded.kind === "text" ? (editing || text.trim()
              ? <NoteQuickEdit vault={vault} path={entry.path} markdown={textRef.current} editable={editing && !closing} label={`Text of ${name}`} className="quick-view-read" onChange={change} onBlur={() => void save()} />
              : <div className="quick-view-note">This note is empty. Choose Edit to write in it.</div>)
            : loaded.kind === "drawing" ? <MindMapPage kind={loaded.drawing} text={textRef.current} name={name} saveState={saving} onChange={change} onRename={() => {}} onRetry={() => void save()} />
            : loaded.kind === "todo" ? (
              <div className="quick-view-todo">
                <small>{loaded.tasks.length ? `${loaded.tasks.filter((task) => task.done).length} of ${loaded.tasks.length} done` : "No to-dos yet"}</small>
                {loaded.tasks.map((task, index) => <span key={index} className={task.done ? "is-done" : ""}>{task.text || "Untitled"}</span>)}
              </div>
            )
            : loaded.kind === "document" && loaded.document === "pdf" ? <Suspense fallback={<div className="quick-view-note"><LoaderCircle size={18} className="spin" /> Opening…</div>}><PdfView url={loaded.src} sample={isSamplePath(vault)} onOpenExternal={onOpen} /></Suspense>
            : loaded.kind === "document" ? <SpreadsheetView url={loaded.src} path={entry.path} sample={isSamplePath(vault)} onOpenExternal={onOpen} />
            : loaded.kind === "media" && loaded.media === "image" ? <img src={loaded.src} alt={name} draggable={false} />
            : loaded.kind === "media" && loaded.media === "video" ? <video src={loaded.src} controls autoPlay={false} />
            : loaded.kind === "media" ? <div className="quick-view-note is-stacked"><FileIcon entry={entry} size={46} /><audio src={loaded.src} controls /></div>
            : <div className="quick-view-note is-stacked"><FileIcon entry={entry} size={52} /><span>{kind === "whiteboard" ? "Open this board to see and change it." : "This kind of file opens in its own view."}</span><button type="button" onClick={() => leave(onOpen)}><ArrowUpRight size={15} /> Open {name}</button></div>}
        </div>
      </div>
    </div>
  );
}
