/**
 * A mind map file: the map the desktop app draws, alone on a surface that a finger moves and two fingers zoom. The
 * editor under it holds that one block and nothing else, so a map is written and saved the same way inside a note.
 */
import { useEffect, useRef } from "react";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { mindMapFence, readMindMapFile } from "../../shared/ts/mindMap";
import { CometMindMap, MIND_MAP_ARRANGED } from "../../shared/ts/mindMapView";

const MapDocument = Node.create({ name: "doc", topNode: true, content: "mindMap" });
const mapDocument = (text: string) => {
  const { options, outline } = readMindMapFile(text);
  return { type: "doc", content: [{ type: "mindMap", attrs: { options }, ...(outline ? { content: [{ type: "text", text: outline }] } : {}) }] };
};
const SMALLEST = 0.3, LARGEST = 2;

export function MindMapPage({ text, revision, onChange }: { text: string; revision: number; onChange: (text: string) => void }) {
  const stage = useRef<HTMLDivElement>(null), made = useRef<Editor | null>(null), written = useRef(text), change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    const el = stage.current!;
    let x = 0, y = 0, zoom = 1, stood: { x: number; y: number; side?: string } | null = null;
    const show = () => { el.style.setProperty("--pan-x", `${x}px`); el.style.setProperty("--pan-y", `${y}px`); el.style.setProperty("--map-scale", String(zoom)); };
    const centre = () => el.querySelector<HTMLElement>('[data-mindmap-card="0"]');
    // The first time the centre comes to the middle; after that it stays where it is while the map grows round it.
    const arranged = () => {
      const card = centre(), canvas = el.querySelector<HTMLElement>(".comet-mindmap-canvas");
      if (!card?.offsetWidth || !canvas) return;
      const now = { x: card.offsetLeft, y: card.offsetTop, side: card.closest<HTMLElement>(".comet-mindmap")?.dataset.side };
      if (!stood || stood.side !== now.side) {
        zoom = Math.max(0.8, Math.min(1, (el.clientWidth - 24) / canvas.offsetWidth, (el.clientHeight - 140) / canvas.offsetHeight));
        x = canvas.offsetWidth * zoom <= el.clientWidth ? (el.clientWidth - canvas.offsetWidth * zoom) / 2 : el.clientWidth / 2 - (now.x + card.offsetWidth / 2) * zoom;
        y = el.clientHeight / 2 - (now.y + card.offsetHeight / 2) * zoom;
      } else { x += (stood.x - now.x) * zoom; y += (stood.y - now.y) * zoom; }
      stood = now; show(); reveal();
    };
    // The card being written or just made is brought into view, also above the keyboard.
    const reveal = () => {
      const card = document.activeElement?.closest("[data-mindmap-card]");
      if (!card || !el.contains(card)) return;
      const own = card.getBoundingClientRect(), room = el.getBoundingClientRect();
      const into = (from: number, to: number, low: number, high: number) => (from < low ? low - from : to > high ? Math.max(low - from, high - to) : 0);
      const dx = into(own.left, own.right, room.left + 16, room.right - 16), dy = into(own.top, own.bottom, room.top + 64, room.bottom - 96);
      if (dx || dy) { x += dx; y += dy; show(); }
    };
    el.addEventListener(MIND_MAP_ARRANGED, arranged);
    el.addEventListener("focusin", reveal);
    const editor = new Editor({
      element: el,
      content: mapDocument(written.current),
      extensions: [MapDocument, StarterKit.configure({ document: false, trailingNode: false }), CometMindMap.configure({ usual: "both", touch: true })],
      editorProps: {
        attributes: { "aria-label": "Mind map", inputmode: "none" },
        // The block is the whole file: nothing typed beside it may replace it.
        handleTextInput: () => true, handlePaste: () => true, handleDrop: () => true,
        handleKeyDown: (_view, event) => !(event.ctrlKey || event.metaKey),
      },
      onUpdate: ({ editor: now }) => {
        const map = now.state.doc.firstChild;
        if (!map) return;
        written.current = mindMapFence(String(map.attrs.options ?? ""), map.textContent);
        change.current(written.current);
      },
    });
    made.current = editor;

    // One finger on the empty surface moves it, two zoom round the place between them.
    const fingers = new Map<number, { x: number; y: number }>();
    const down = (event: PointerEvent) => {
      const on = event.target as Element;
      if (on.closest(".comet-mindmap-head, textarea, button")) return;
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
      fingers.set(event.pointerId, now); show();
    };
    const up = (event: PointerEvent) => { fingers.delete(event.pointerId); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("pointerleave", up);
    return () => {
      el.removeEventListener(MIND_MAP_ARRANGED, arranged); el.removeEventListener("focusin", reveal);
      el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); el.removeEventListener("pointerleave", up);
      made.current = null; editor.destroy();
    };
  }, []);
  // Changed on another device.
  useEffect(() => {
    if (!made.current || text === written.current) return;
    written.current = text;
    made.current.commands.setContent(mapDocument(text), { emitUpdate: false });
  }, [text, revision]);

  return <div ref={stage} className="map-stage is-mindmap" data-own-swipe />;
}
