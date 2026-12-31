/** Mind maps, flowcharts and files of the workspace on an edgeless: how they look on it, the page they are drawn on, and how a file is picked. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DRAWINGS, type DrawingKind } from "../../shared/ts/drawingFile";
import { drawingCardSize, drawingSize, showDrawing } from "../../shared/ts/drawingView";
import { readFlowchartFile } from "../../shared/ts/flowchart";
import { useApp } from "./App";
import type { Device } from "./device";
import { Icon } from "./icons";
import { useEntries } from "./marks";
import { MindMapPage } from "./MindMapPage";
import { fileKind, parentOf, shownTitle } from "./paths";
import { fileIcon } from "./Tabs";
import { Empty, Sheet, useOver } from "./ui";
import { useFile } from "./useFile";

/** The kind of drawing a file is, when it is one. */
export const drawingFile = (path: string): DrawingKind | null => { const kind = fileKind(path); return kind === "flowchart" || kind === "mindmap" ? kind : null; };
/** What a card takes beside the drawing in it. A drawing of the surface's own has no name above it. */
const EDGES = { width: 24, height: 24 }, NAMED = { width: 24, height: 58 };
export const ownSize = (size: { width: number; height: number }, scale: number) => ({ width: size.width * scale + EDGES.width, height: size.height * scale + EDGES.height });
/** The size a file is put on the board at, shown in full. Null when it comes as an icon. */
export async function fullSize(device: Device, workspace: string, path: string): Promise<{ width: number; height: number } | null> {
  const kind = drawingFile(path), text = kind && await device.read(workspace, path).catch(() => null);
  return kind && text ? drawingCardSize(await drawingSize(document.body, kind, text), NAMED) : null;
}

export function DrawingCard({ kind, text, most, inNote = false }: { kind: DrawingKind; text: string; most?: number; inNote?: boolean }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => showDrawing(place.current!, kind, text, { most, inNote }), [kind, text, most, inNote]);
  return <div ref={place} className="card-drawing" />;
}

export function FileCard({ workspace, path, full }: { workspace: string; path: string; full: boolean }) {
  const { device, filesVersion } = useApp();
  const kind = drawingFile(path), shown = full && kind !== null;
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!shown) return;
    let alive = true;
    device.read(workspace, path).then((now) => { if (alive) setText(now); }, () => { if (alive) setText(null); });
    return () => { alive = false; };
  }, [device, workspace, path, shown, filesVersion]);
  const name = shownTitle(path) || "File";
  if (!shown || !text) return <div className="card-file">{fileIcon(path)}<span>{name}</span></div>;
  return <><div className="card-file-name">{fileIcon(path)}<span>{name}</span></div><DrawingCard kind={kind} text={text} /></>;
}

/** A mind map or flowchart of the board, on the whole screen to be drawn on. */
export function DrawingSheet({ name, kind, text, revision, onChange, onClose, inNote = false }: { name: string; kind: DrawingKind; text: string; revision: number; onChange: (text: string) => void; onClose: () => void; inNote?: boolean }) {
  useOver(onClose);
  return createPortal(
    <div className={inNote ? "board-drawing is-own" : "board-drawing"} role="dialog" aria-modal="true" aria-label={name}>
      <div className="board-drawing-top"><h2>{name}</h2><button type="button" className="button is-main" onClick={onClose}>Done</button></div>
      <MindMapPage kind={kind} text={text} revision={revision} onChange={onChange} inNote={inNote} />
    </div>,
    document.querySelector(".app") ?? document.body,
  );
}
/** The same for a file: what is drawn is saved in it. */
export function DrawingFileSheet({ workspace, path, onClose }: { workspace: string; path: string; onClose: () => void }) {
  const kind = drawingFile(path)!;
  // It is saved when it is put away, and the card on the board is drawn anew.
  const { text, revision, change, problem } = useFile(workspace, path, true);
  if (problem) return <Sheet title={shownTitle(path)} onClose={onClose}><Empty title="This file can't be opened" text={problem === "missing" ? "It was removed or renamed, here or on another device." : problem} /></Sheet>;
  if (text === null) return null;
  if (kind === "flowchart" && !readFlowchartFile(text)) return <Sheet title={shownTitle(path)} onClose={onClose}><Empty title="This flowchart can't be drawn" text="It holds something Comet doesn't know. Nothing in it was changed." /></Sheet>;
  return <DrawingSheet name={shownTitle(path) || DRAWINGS[kind].name} kind={kind} text={text} revision={revision} onChange={change} onClose={onClose} />;
}

/** Any file of the workspace, drawings first, as those are shown in full. */
export function FilePicker({ workspace, except, onPick, onClose }: { workspace: string; except: string; onPick: (path: string) => void; onClose: () => void }) {
  const entries = useEntries(workspace), [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const files = (entries ?? []).filter((entry) => !entry.dir && entry.path !== except && words.every((word) => entry.path.toLowerCase().includes(word)))
    .sort((a, b) => Number(!drawingFile(a.path)) - Number(!drawingFile(b.path)) || a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" })).slice(0, 200);
  return (
    <Sheet title="Add a file" onClose={onClose}>
      <div className="folder-window">
        <label className="search-field is-in-sheet">{Icon.search()}<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a file" aria-label="Find a file" autoComplete="off" /></label>
        <div className="folder-tree" role="listbox" aria-label="Files">
          {files.map((entry) => <button key={entry.path} type="button" role="option" aria-selected={false} className="folder-row" onClick={() => { onClose(); onPick(entry.path); }}>{fileIcon(entry.path)}<span className="file-names"><span>{shownTitle(entry.path)}</span>{parentOf(entry.path) ? <small>{parentOf(entry.path).split("/").join(" › ")}</small> : null}</span></button>)}
          {entries && !files.length ? <p className="hint">{words.length ? "No file matches." : "This workspace has no other files yet."}</p> : null}
        </div>
      </div>
    </Sheet>
  );
}
