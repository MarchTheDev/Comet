/**
 * A mind map file, or a flowchart: the map the desktop app draws, alone on a surface that a finger moves and two fingers zoom. The
 * editor under it holds that one block and nothing else, so a map is written and saved the same way inside a note.
 */
import { useEffect, useRef, useState } from "react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { DRAWINGS, drawingContent, drawingDocument, type DrawingKind } from "../../shared/ts/drawingFile";
import { keepPlace, readPlace } from "../../shared/ts/lastPlace";
import { MIND_MAP_ARRANGED, stillPoint } from "../../shared/ts/mapBlock";

import { useApp } from "./App";
import { More as Art } from "./icons";
import { openInBrowser } from "./LinkSheet";

const SMALLEST = 0.3, LARGEST = 2;

export function MindMapPage({ place = "", kind, text, revision, onChange, inNote = false }: { /** Under what its last place is remembered. */ place?: string; kind: DrawingKind; text: string; revision: number; /** It is a card of an edgeless, not a file. */ inNote?: boolean; onChange: (text: string) => void }) {
  const stage = useRef<HTMLDivElement>(null), made = useRef<Editor | null>(null), written = useRef(text), change = useRef(onChange);
  const [steps, setSteps] = useState({ undo: false, redo: false });
  const app = useRef(useApp());
  change.current = onChange;
  // A new name for the file is no reason to draw it anew.
  const seat = useRef(place); seat.current = place;

  useEffect(() => {
    const el = stage.current!;
    let x = 0, y = 0, zoom = 1, stood: { x: number; y: number; side?: string } | null = null;
    const show = () => { el.style.setProperty("--pan-x", `${x}px`); el.style.setProperty("--pan-y", `${y}px`); el.style.setProperty("--map-scale", String(zoom)); };
    /** From the middle of the stage to the centre of the map: neither the screen nor the map need be as large next time. */
    const keep = () => { if (stood && el.clientWidth) keepPlace(seat.current, { x: x + stood.x * zoom - el.clientWidth / 2, y: y + stood.y * zoom - el.clientHeight / 2, zoom }); };
    const left = readPlace(seat.current);
    const centre = () => el.querySelector<HTMLElement>('[data-mindmap-card]');
    // The first time the centre comes to the middle; after that it stays where it is while the map grows round it.
    const arranged = () => {
      const card = centre(), canvas = el.querySelector<HTMLElement>(".comet-mindmap-canvas");
      if (!card?.offsetWidth || !canvas) return;
      const now = stillPoint(card);
      if (!stood && left) {
        zoom = Math.max(SMALLEST, Math.min(LARGEST, left.zoom || 1));
        x = el.clientWidth / 2 + left.x - now.x * zoom; y = el.clientHeight / 2 + left.y - now.y * zoom;
        stood = now; show(); return;
      }
      if (!stood || stood.side !== now.side) {
        zoom = Math.max(0.8, Math.min(1, (el.clientWidth - 24) / canvas.offsetWidth, (el.clientHeight - 140) / canvas.offsetHeight));
        x = canvas.offsetWidth * zoom <= el.clientWidth ? (el.clientWidth - canvas.offsetWidth * zoom) / 2 : el.clientWidth / 2 - (card.offsetLeft + card.offsetWidth / 2) * zoom;
        y = el.clientHeight / 2 - (card.offsetTop + card.offsetHeight / 2) * zoom;
        // A flowchart is read from its top: all of it in the middle when there is room, else its first step first.
        if (kind === "flowchart") y = Math.max(76, (el.clientHeight - canvas.offsetHeight * zoom) / 2);
      } else { x += (stood.x - now.x) * zoom; y += (stood.y - now.y) * zoom; }
      stood = now; show(); reveal();
    };
    // The card being written or just made is brought into view, also above the keyboard.
    const reveal = () => {
      const card = document.activeElement?.closest("[data-mindmap-card]");
      if (!card || !el.contains(card) || el.querySelector(".is-moving")) return;
      const own = card.getBoundingClientRect(), room = el.getBoundingClientRect();
      const into = (from: number, to: number, low: number, high: number) => (from < low ? low - from : to > high ? Math.max(low - from, high - to) : 0);
      const dx = into(own.left, own.right, room.left + 16, room.right - 16), dy = into(own.top, own.bottom, room.top + 64, room.bottom - 96);
      if (dx || dy) { x += dx; y += dy; show(); keep(); }
    };
    el.addEventListener(MIND_MAP_ARRANGED, arranged);
    el.addEventListener("focusin", reveal);
    /** A link in a footnote. */
    const follow = (event: MouseEvent) => { const link = (event.target as Element).closest("a"); if (link) { event.preventDefault(); openInBrowser(app.current, link.href); } };
    el.addEventListener("click", follow);
    const editor = new Editor({
      element: el,
      content: drawingContent(kind, written.current),
      extensions: [drawingDocument(kind), StarterKit.configure({ document: false, trailingNode: false }), DRAWINGS[kind].block(true, inNote)],
      editorProps: {
        attributes: { "aria-label": DRAWINGS[kind].name, inputmode: "none" },
        // The block is the whole file: nothing typed beside it may replace it.
        handleTextInput: () => true, handlePaste: () => true, handleDrop: () => true,
        handleKeyDown: (_view, event) => !(event.ctrlKey || event.metaKey),
      },
      onTransaction: ({ editor: now }) => setSteps((was) => { const undo = now.can().undo(), redo = now.can().redo(); return was.undo === undo && was.redo === redo ? was : { undo, redo }; }),
      onUpdate: ({ editor: now }) => {
        const map = now.state.doc.firstChild;
        if (!map) return;
        written.current = DRAWINGS[kind].fence(String(map.attrs.options ?? ""), map.textContent);
        change.current(written.current);
      },
    });
    made.current = editor;

    // One finger on the empty surface moves it, two zoom round the place between them.
    const fingers = new Map<number, { x: number; y: number }>();
    const down = (event: PointerEvent) => {
      const on = event.target as Element;
      if (on.closest(".comet-mindmap-head, .comet-mindmap-footnotes, textarea, button")) return;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    };
    const move = (event: PointerEvent) => {
      const was = fingers.get(event.pointerId);
      if (!was) return;
      const now = { x: event.clientX, y: event.clientY };
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const box = el.getBoundingClientRect();
        const before = Math.hypot(was.x - other.x, was.y - other.y), after = Math.hypot(now.x - other.x, now.y - other.y);
        const next = before ? Math.max(SMALLEST, Math.min(LARGEST, (zoom * after) / before)) : zoom;
        const px = (now.x + other.x) / 2 - box.left, py = (now.y + other.y) / 2 - box.top;
        x = px - ((px - x) * next) / zoom + (now.x - was.x) / 2; y = py - ((py - y) * next) / zoom + (now.y - was.y) / 2; zoom = next;
      } else { x += now.x - was.x; y += now.y - was.y; }
      fingers.set(event.pointerId, now); show(); keep();
    };
    const up = (event: PointerEvent) => { fingers.delete(event.pointerId); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("pointerleave", up);
    return () => {
      el.removeEventListener(MIND_MAP_ARRANGED, arranged); el.removeEventListener("focusin", reveal); el.removeEventListener("click", follow);
      el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); el.removeEventListener("pointerleave", up);
      made.current = null; editor.destroy();
    };
  }, [kind, inNote]);
  // Changed on another device.
  useEffect(() => {
    if (!made.current || text === written.current) return;
    written.current = text;
    made.current.commands.setContent(drawingContent(kind, text), { emitUpdate: false });
  }, [kind, text, revision]);

  return (
    <div className="map-page">
      <div ref={stage} className="map-stage is-mindmap" data-own-swipe />
      <div className="map-steps board-bar">
        <button type="button" className="bar-button" aria-label="Undo" disabled={!steps.undo} onClick={() => made.current?.commands.undo()}>{Art.undo()}</button>
        <button type="button" className="bar-button" aria-label="Redo" disabled={!steps.redo} onClick={() => made.current?.commands.redo()}>{Art.redo()}</button>
      </div>
    </div>
  );
}
