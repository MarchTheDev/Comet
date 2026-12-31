import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { unzipSync } from "fflate";
import { convertFileSrc } from "@tauri-apps/api/core";
import { FileQuestion, Search } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { NoteReadOnly } from "./NoteReadOnly";
import { fileKind, fileKindLabel } from "./utils/fileTypes";
import { sampleVault } from "./utils/sampleVault";
import { parseTodo } from "./utils/todo";
import { displayEntryName, isMarkdown, normalizePath, noteTitle, relativePath, type Entry } from "./utils/vault";
import { desktopAvailable, isSamplePath, readNote } from "./utils/vaultBridge";
import { parseWhiteboard } from "./utils/whiteboard";
import { parseSpreadsheet } from "../../shared/ts/spreadsheet";
import type { DrawingKind } from "../../shared/ts/drawingFile";
import { drawingCardSize, drawingSize, showDrawing } from "../../shared/ts/drawingView";

/** The name a file is shown by: a note without ".md", a board without its own ending. */
export const fileCardName = (name: string) => (isMarkdown(name) ? noteTitle(name) : displayEntryName(name));

/** The file a card points at, if it is still in the workspace. */
export function findWorkspaceFile(entries: readonly Entry[], vault: string, place: string): Entry | undefined {
  const wanted = `${normalizePath(vault)}/${place}`;
  return entries.find((entry) => entry.kind === "file" && normalizePath(entry.path) === wanted);
}

type Preview =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "image"; src: string }
  | { kind: "text"; text: string }
  | { kind: "note"; text: string }
  | { kind: "drawing"; drawing: DrawingKind; text: string }
  | { kind: "todo"; done: number; total: number; first: { text: string; done: boolean }[] }
  | { kind: "board"; width: number; height: number; boxes: { x: number; y: number; width: number; height: number; color: string; round: boolean }[] }
  | { kind: "sheet"; rows: string[][]; more: boolean };

/** The readable start of a note, without its Markdown marks. */
export function notePreviewText(markdown: string): string {
  return markdown
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/^\[[ xX]]\s+/gm, "")
    .replace(/[*_~`]+/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, 700);
}

async function loadPreview(vault: string, entry: Entry): Promise<Preview> {
  const kind = fileKind(entry.path);
  if (kind === "image") {
    if (isSamplePath(vault)) return { kind: "image", src: sampleVault.read(entry.path) };
    return desktopAvailable ? { kind: "image", src: convertFileSrc(entry.path) } : { kind: "none" };
  }
  // A workbook shows its own first cells, so a card made from one ("open a
  // copy in Canvas") looks like the sheet rather than like a file icon.
  if (kind === "spreadsheet") {
    try {
      const src = isSamplePath(vault) ? sampleVault.read(entry.path) : desktopAvailable ? convertFileSrc(entry.path) : "";
      if (!src) return { kind: "none" };
      const response = await fetch(src);
      if (!response.ok) return { kind: "none" };
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.byteLength > 8 * 1024 * 1024) return { kind: "none" };
      const sheet = parseSpreadsheet(new Map(Object.entries(unzipSync(data))), entry.name).sheets[0];
      if (!sheet || !sheet.width) return { kind: "none" };
      const cols = Math.min(sheet.width, 5);
      const rows = sheet.rows.slice(0, 7).map((row) => Array.from({ length: cols }, (_, col) => row[col]?.text ?? ""));
      return { kind: "sheet", rows, more: sheet.height > rows.length || sheet.width > cols };
    } catch {
      return { kind: "none" };
    }
  }
  if (kind === "flowchart" || kind === "mindmap") return { kind: "drawing", drawing: kind, text: await readNote(vault, entry.path) };
  if (kind !== "markdown" && kind !== "text" && kind !== "todo" && kind !== "whiteboard") return { kind: "none" };
  const content = await readNote(vault, entry.path);
  if (kind === "todo") {
    const board = parseTodo(content);
    if (!board) return { kind: "none" };
    return { kind: "todo", done: board.tasks.filter((task) => task.done).length, total: board.tasks.length, first: board.tasks.slice(0, 5).map((task) => ({ text: task.text, done: task.done })) };
  }
  if (kind === "whiteboard") {
    const board = parseWhiteboard(content);
    if (!board || !board.items.length) return { kind: "none" };
    const left = Math.min(...board.items.map((item) => item.x));
    const top = Math.min(...board.items.map((item) => item.y));
    const right = Math.max(...board.items.map((item) => item.x + item.width));
    const bottom = Math.max(...board.items.map((item) => item.y + item.height));
    return {
      kind: "board",
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
      boxes: board.items.slice(0, 200).map((item) => ({ x: item.x - left, y: item.y - top, width: item.width, height: item.height, color: item.color, round: item.type === "shape" && item.shape === "ellipse" })),
    };
  }
  // A note is shown as it reads; only its beginning, so a long note stays light.
  if (kind === "markdown") return content.trim() ? { kind: "note", text: content.slice(0, 6000) } : { kind: "none" };
  const text = content.slice(0, 1500).trim();
  return text ? { kind: "text", text } : { kind: "none" };
}

/** What a card takes beside the drawing in it: its head and its edges. */
const AROUND_DRAWING = { width: 24, height: 78 };
/** The size a flowchart or mind map file is put on the board at, shown in full. Null for any other file: those come as an icon. */
export async function drawingFileSize(vault: string, entry: Entry): Promise<{ width: number; height: number } | null> {
  const kind = fileKind(entry.path);
  if (kind !== "flowchart" && kind !== "mindmap") return null;
  const text = await readNote(vault, entry.path).catch(() => null);
  return text === null ? null : drawingCardSize(await drawingSize(document.body, kind, text), AROUND_DRAWING);
}

function Drawing({ kind, text }: { kind: DrawingKind; text: string }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => showDrawing(place.current!, kind, text), [kind, text]);
  return <div ref={place} className="whiteboard-file-drawing" />;
}

/**
 * What a file card shows.
 *
 * As an icon: the file's icon and its name, like a file on a desk. As a box:
 * what is in the file, for looking only (a note reads as a note, a picture
 * fills the box). Either way a click opens the quick view over the board, and
 * dragging moves the card.
 */
export function WhiteboardFileBody({ vault, place, entry, view, onQuickView, onGrab }: { vault: string; place: string; entry: Entry | undefined; view: "icon" | "preview"; onQuickView: () => void; onGrab: (event: ReactPointerEvent) => void }) {
  const [preview, setPreview] = useState<Preview>({ kind: "loading" });
  const path = entry?.path ?? "";
  useEffect(() => {
    if (!entry || view === "icon") { setPreview({ kind: "none" }); return; }
    let stale = false;
    setPreview({ kind: "loading" });
    loadPreview(vault, entry).then((value) => { if (!stale) setPreview(value); }, () => { if (!stale) setPreview({ kind: "none" }); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, path, view]);

  const name = place.split("/").pop() ?? place;
  const folder = place.includes("/") ? place.slice(0, place.lastIndexOf("/")) : "";
  if (!entry && view === "icon") {
    return (
      <div className="whiteboard-item-content whiteboard-file-body is-icon is-missing">
        <div className="whiteboard-file-tile" title={`Not found in this workspace. It was moved, renamed or deleted. It was at “${place}”.`}>
          <span className="whiteboard-file-icon"><FileQuestion size={28} /></span>
          <strong>{fileCardName(name)}</strong>
          <small>Not found</small>
        </div>
      </div>
    );
  }
  if (!entry) {
    return (
      <div className="whiteboard-item-content whiteboard-file-body is-missing">
        <div className="whiteboard-file-head">
          <span className="whiteboard-file-icon"><FileQuestion size={18} /></span>
          <span className="whiteboard-file-names"><strong>{fileCardName(name)}</strong><small>Not found in this workspace</small></span>
        </div>
        {view === "preview" && <p className="whiteboard-file-note">It was moved, renamed or deleted. It was at “{place}”.</p>}
      </div>
    );
  }
  const openByKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onQuickView();
  };
  if (view === "icon") {
    return (
      <div className="whiteboard-item-content whiteboard-file-body is-icon">
        <button type="button" className="whiteboard-file-tile" title={`${fileCardName(name)}${folder ? ` · ${folder}` : ""}\nClick for a quick view, drag to move`} onPointerDown={onGrab} onKeyDown={openByKey}>
          <span className={`whiteboard-file-icon ${fileKind(entry.path)}`}><FileIcon entry={entry} size={30} /></span>
          <strong>{fileCardName(name)}</strong>
        </button>
      </div>
    );
  }
  return (
    <div className="whiteboard-item-content whiteboard-file-body">
      <button type="button" className="whiteboard-file-head" onPointerDown={onGrab} onKeyDown={openByKey} title={`Quick view of ${fileCardName(name)}`}>
        <span className={`whiteboard-file-icon ${fileKind(entry.path)}`}><FileIcon entry={entry} size={18} /></span>
        <span className="whiteboard-file-names"><strong>{fileCardName(name)}</strong><small>{folder ? `${folder} · ` : ""}{fileKindLabel(entry.path)}</small></span>
      </button>
      <div className={`whiteboard-file-preview is-${preview.kind}`} title="Double-click for a quick view" onDoubleClick={onQuickView}>
        {preview.kind === "image" ? <img src={preview.src} alt="" draggable={false} />
          : preview.kind === "note" ? <NoteReadOnly vault={vault} path={entry.path} markdown={preview.text} className="whiteboard-file-read" />
          : preview.kind === "drawing" ? <Drawing kind={preview.drawing} text={preview.text} />
          : preview.kind === "text" ? <p>{preview.text}</p>
          : preview.kind === "todo" ? <div className="whiteboard-file-todo"><small>{preview.total ? `${preview.done} of ${preview.total} done` : "No to-dos yet"}</small>{preview.first.map((task, index) => <span key={index} className={task.done ? "is-done" : ""}>{task.text || "Untitled"}</span>)}</div>
          : preview.kind === "board" ? <svg viewBox={`-12 -12 ${preview.width + 24} ${preview.height + 24}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">{preview.boxes.map((box, index) => <rect key={index} x={box.x} y={box.y} width={box.width} height={box.height} rx={box.round ? Math.min(box.width, box.height) / 2 : 14} fill={box.color} fillOpacity=".28" stroke={box.color} strokeWidth="6" />)}</svg>
          : preview.kind === "sheet" ? <div className="whiteboard-file-sheet">{preview.rows.map((row, index) => <div className="whiteboard-file-sheet-row" key={index}>{row.map((cell, col) => <span key={col}>{cell}</span>)}</div>)}{preview.more && <small>…</small>}</div>
          : preview.kind === "loading" ? null
          : <span className="whiteboard-file-big-icon"><FileIcon entry={entry} size={44} /></span>}
      </div>
    </div>
  );
}

/** Choose a file of the workspace to put on the board. */
export function WhiteboardFilePicker({ vault, entries, exclude, onPick, onCancel }: { vault: string; entries: readonly Entry[]; exclude: string; onPick: (entry: Entry) => void; onCancel: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const files = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return entries
      .filter((entry) => entry.kind === "file" && normalizePath(entry.path) !== normalizePath(exclude))
      .map((entry) => ({ entry, place: relativePath(entry.path, vault) }))
      .filter(({ place }) => words.every((word) => place.toLowerCase().includes(word)))
      .sort((a, b) => a.place.localeCompare(b.place, undefined, { numeric: true, sensitivity: "base" }))
      .slice(0, 200);
  }, [entries, exclude, query, vault]);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => { list.current?.querySelector<HTMLElement>(".is-active")?.scrollIntoView?.({ block: "nearest" }); }, [active]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
    else if (event.key === "ArrowDown") { event.preventDefault(); setActive((value) => Math.min(files.length - 1, value + 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((value) => Math.max(0, value - 1)); }
    else if (event.key === "Enter" && files[active]) { event.preventDefault(); onPick(files[active].entry); }
  };
  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div className="modal whiteboard-file-picker" role="dialog" aria-modal="true" aria-labelledby="file-picker-title" onMouseDown={(event) => event.stopPropagation()} onKeyDown={onKeyDown}>
        <h2 id="file-picker-title">Add a file to this surface</h2>
        <p>The card links to the file; the file itself stays where it is.</p>
        <label className="whiteboard-file-search"><Search size={15} aria-hidden="true" /><input ref={field} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a file…" aria-label="Find a file" /></label>
        <div className="whiteboard-file-list" ref={list} role="listbox" aria-label="Files in this workspace">
          {files.length === 0 && <p className="whiteboard-file-empty">{entries.some((entry) => entry.kind === "file") ? "No file matches." : "This workspace has no other files yet."}</p>}
          {files.map(({ entry, place }, index) => (
            <button type="button" role="option" aria-selected={index === active} key={entry.path} className={index === active ? "is-active" : ""} onMouseEnter={() => setActive(index)} onClick={() => onPick(entry)}>
              <span className={`whiteboard-file-icon ${fileKind(entry.path)}`}><FileIcon entry={entry} size={16} /></span>
              <span className="whiteboard-file-names"><strong>{fileCardName(entry.name)}</strong><small>{place.includes("/") ? place.slice(0, place.lastIndexOf("/")) : "Top of the workspace"}</small></span>
            </button>
          ))}
        </div>
        <div className="modal-actions"><button className="secondary-button" type="button" onClick={onCancel}>Cancel</button></div>
      </div>
    </div>
  );
}
