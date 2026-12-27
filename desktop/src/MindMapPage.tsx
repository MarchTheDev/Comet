import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, LoaderCircle, Maximize2, Minimize2, Minus, Plus, Scan } from "lucide-react";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { mindMapFence, readMindMapFile } from "../../shared/ts/mindMap";
import { CometMindMap, MIND_MAP_ARRANGED } from "./utils/mindMapExtension";
import { undoRedoKey } from "./utils/undoHistory";
import { useFullScreen } from "./utils/useFullScreen";

const SMALLEST = 0.2, LARGEST = 2;
/** Room kept free round the map: the name above it, the tools below it. */
const EDGE = { top: 76, right: 48, bottom: 90, left: 48 };

const MapDocument = Node.create({ name: "doc", topNode: true, content: "mindMap" });
const mapDocument = (text: string) => {
  const { options, outline } = readMindMapFile(text);
  return { type: "doc", content: [{ type: "mindMap", attrs: { options }, ...(outline ? { content: [{ type: "text", text: outline }] } : {}) }] };
};

/**
 * A mind map file: the map of a note (`utils/mindMapExtension.ts`), alone on a
 * plane that is moved by dragging or the wheel and zoomed with Ctrl and the
 * wheel. The editor under it holds that one block and nothing else, so the
 * map is written, undone and saved by the same code in both places.
 */
export function MindMapPage({ text, name, saveState, actions, onChange, onRename, onRetry }: {
  text: string;
  name: string;
  saveState: "saved" | "saving" | "unsaved" | "error";
  actions?: ReactNode;
  onChange: (text: string) => void;
  onRename: () => void;
  onRetry: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const first = useRef(text);
  const written = useRef(text);
  const view = useRef({ x: 0, y: 0, zoom: 1 });
  const [zoom, setZoom] = useState(1);
  const [fullScreen, toggleFullScreen] = useFullScreen("panel");

  const show = useCallback((x: number, y: number, scale: number) => {
    view.current = { x, y, zoom: scale };
    const style = stage.current?.style;
    style?.setProperty("--pan-x", `${x}px`);
    style?.setProperty("--pan-y", `${y}px`);
    style?.setProperty("--map-scale", String(scale));
    setZoom(scale);
  }, []);
  /** Zoom round a place of the stage; what is there stays there. */
  const zoomAt = useCallback((wanted: number, px?: number, py?: number) => {
    const el = stage.current;
    if (!el) return;
    const { x, y, zoom: before } = view.current;
    const next = Math.min(LARGEST, Math.max(SMALLEST, wanted));
    const cx = px ?? el.clientWidth / 2, cy = py ?? el.clientHeight / 2;
    show(cx - ((cx - x) * next) / before, cy - ((cy - y) * next) / before, next);
  }, [show]);
  /** The whole map in view, but no smaller than `least`: a map too large for that begins at its centre. */
  const fit = useCallback((least = SMALLEST) => {
    const el = stage.current, canvas = el?.querySelector<HTMLElement>(".comet-mindmap-canvas"), centre = canvas?.querySelector<HTMLElement>('[data-mindmap-card="0"]');
    if (!el?.clientWidth || !canvas || !centre) return;
    const wide = el.clientWidth - EDGE.left - EDGE.right, high = el.clientHeight - EDGE.top - EDGE.bottom;
    const scale = Math.max(least, Math.min(1, wide / canvas.offsetWidth, high / canvas.offsetHeight));
    const along = (room: number, before: number, size: number, at: number, own: number) => {
      if (size * scale <= room + 1) return before + (room - size * scale) / 2;
      return Math.min(before, Math.max(before + room - size * scale, before + room / 2 - (at + own / 2) * scale));
    };
    show(along(wide, EDGE.left, canvas.offsetWidth, centre.offsetLeft, centre.offsetWidth), along(high, EDGE.top, canvas.offsetHeight, centre.offsetTop, centre.offsetHeight), scale);
  }, [show]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    /** Where the centre stood when the map was last arranged, and which way it grew. */
    let stood: { x: number; y: number; side?: string } | null = null;
    let pressed = false;
    // The page itself may be scaled in Settings.
    const at = (clientX: number, clientY: number) => {
      const box = el.getBoundingClientRect(), scale = box.width / (el.offsetWidth || 1) || 1;
      return { x: (clientX - box.left) / scale, y: (clientY - box.top) / scale };
    };
    /** Bring the card that has the keyboard into view. One that is pressed is already in sight. */
    const reveal = () => {
      const card = document.activeElement?.closest<HTMLElement>("[data-mindmap-card]");
      if (pressed || !card || !el.contains(card)) return;
      const { x, y, zoom: scale } = view.current;
      const left = x + card.offsetLeft * scale, top = y + card.offsetTop * scale;
      const into = (start: number, size: number, from: number, to: number) => start < from ? from - start : start + size > to ? Math.max(from - start, to - start - size) : 0;
      const dx = into(left, card.offsetWidth * scale, EDGE.left, el.clientWidth - EDGE.right);
      const dy = into(top, card.offsetHeight * scale, EDGE.top, el.clientHeight - EDGE.bottom);
      if (dx || dy) show(x + dx, y + dy, scale);
    };
    // A branch added above the centre makes the map taller on that side. The
    // centre stays where it is on the screen, and the map grows round it.
    const arranged = () => {
      const centre = el.querySelector<HTMLElement>('[data-mindmap-card="0"]');
      if (!centre?.offsetWidth) return;
      const now = { x: centre.offsetLeft, y: centre.offsetTop, side: centre.closest<HTMLElement>(".comet-mindmap")?.dataset.side };
      const before = stood;
      stood = now;
      if (!before || before.side !== now.side) { fit(0.6); return; }
      const { x, y, zoom: scale } = view.current;
      if (before.x !== now.x || before.y !== now.y) show(x + (before.x - now.x) * scale, y + (before.y - now.y) * scale, scale);
      reveal();
    };
    el.addEventListener(MIND_MAP_ARRANGED, arranged);
    el.addEventListener("focusin", reveal);

    const editor = new Editor({
      element: el,
      content: mapDocument(first.current),
      extensions: [MapDocument, StarterKit.configure({ document: false, trailingNode: false }), CometMindMap.configure({ usual: "spread" })],
      editorProps: {
        attributes: { class: "mindmap-page-editor", "aria-label": "Mind map" },
        // With no card chosen the block itself has the keyboard. It is the
        // whole file, so nothing typed may replace it: a key goes to the centre.
        handleKeyDown: (_view, event) => {
          if (undoRedoKey(event)) return false;
          if (event.ctrlKey || event.metaKey || event.altKey) return !["c", "a"].includes(event.key.toLowerCase());
          if (/^(?:Enter|Tab| |Arrow.*)$/.test(event.key)) { event.preventDefault(); el.querySelector<HTMLElement>('[data-mindmap-card="0"]')?.focus({ preventScroll: true }); }
          return event.key !== "Escape";
        },
        handleTextInput: () => true,
        handlePaste: () => true,
        handleDrop: () => true,
        handleDOMEvents: { cut: (_view, event) => { event.preventDefault(); return true; } },
      },
      onUpdate: ({ editor: current }) => {
        const map = current.state.doc.firstChild;
        if (!map) return;
        written.current = mindMapFence(String(map.attrs.options ?? ""), map.textContent);
        onChangeRef.current(written.current);
      },
    });
    editorRef.current = editor;
    el.querySelector<HTMLElement>('[data-mindmap-card="0"]')?.focus({ preventScroll: true });

    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const lines = event.deltaMode === 1 ? 32 : 1;
      if (event.ctrlKey || event.metaKey) {
        const turn = Math.max(-0.16, Math.min(0.16, -event.deltaY * (event.deltaMode === 1 ? 0.04 : 0.01)));
        const point = at(event.clientX, event.clientY);
        zoomAt(view.current.zoom * Math.exp(turn), point.x, point.y);
        return;
      }
      const { x, y, zoom: scale } = view.current;
      const sideways = event.altKey || (event.shiftKey && !event.deltaX);
      show(x - (sideways ? event.deltaY : event.deltaX) * lines, y - (sideways ? 0 : event.deltaY) * lines, scale);
    };
    // The empty plane is dragged with any button, a card only with the right or the middle one.
    let dragged = false;
    let endDrag = () => {};
    const down = (event: PointerEvent) => {
      const target = event.target as Element;
      if (target.closest(".comet-mindmap-head") || (event.button === 0 && target.closest('button, textarea, [data-mindmap-card]:not([data-mindmap-card="0"])')) || event.button > 2) return;
      endDrag();
      const start = at(event.clientX, event.clientY), from = view.current;
      dragged = false;
      const move = (next: PointerEvent) => {
        if (next.pointerId !== event.pointerId) return;
        const point = at(next.clientX, next.clientY);
        if (!dragged && Math.hypot(point.x - start.x, point.y - start.y) < 5) return;
        dragged = true;
        el.classList.add("is-panning");
        show(from.x + point.x - start.x, from.y + point.y - start.y, view.current.zoom);
      };
      endDrag = () => {
        el.classList.remove("is-panning");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", endDrag);
        window.removeEventListener("pointercancel", endDrag);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", endDrag);
      window.addEventListener("pointercancel", endDrag);
    };
    const press = () => { pressed = true; };
    const release = () => { pressed = false; };
    // The middle button would start the browser's own scrolling.
    const middle = (event: MouseEvent) => { if (event.button === 1) event.preventDefault(); };
    const menu = (event: MouseEvent) => { if (dragged) { event.preventDefault(); event.stopPropagation(); dragged = false; } };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerdown", press, true);
    el.addEventListener("pointerdown", down);
    el.addEventListener("mousedown", middle);
    el.addEventListener("contextmenu", menu, true);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      endDrag();
      el.removeEventListener(MIND_MAP_ARRANGED, arranged);
      el.removeEventListener("focusin", reveal);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", press, true);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("mousedown", middle);
      el.removeEventListener("contextmenu", menu, true);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      editorRef.current = null;
      editor.destroy();
    };
  }, [fit, show, zoomAt]);

  // Changed on another computer.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || text === written.current) return;
    written.current = text;
    editor.commands.setContent(mapDocument(text), { emitUpdate: false });
  }, [text]);

  const saveText = saveState === "error" ? "Save failed" : saveState === "saving" ? "Saving…" : saveState === "unsaved" ? "Unsaved changes" : "Saved";
  return (
    <section className={`mindmap-page can-full-screen${fullScreen ? " is-full-screen" : ""}`} aria-labelledby="mindmap-title">
      <header className="edgeless-top">
        <div className="edgeless-pill">
          <h2 id="mindmap-title"><button type="button" className="rename-title" title="Click to rename" onClick={onRename}>{name}</button></h2>
          <div className={`save-indicator ${saveState}`} role="status" title={saveText} aria-label={saveText}>
            {saveState === "saving" ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}
            {saveState === "error" && <><span>{saveText}</span><button type="button" onClick={onRetry}>Retry</button></>}
          </div>
        </div>
        <div className="edgeless-pill is-end">
          {actions}
          <button type="button" className={`icon-button full-screen-btn${fullScreen ? " active" : ""}`} aria-label={fullScreen ? "Leave full screen" : "Full screen"} aria-pressed={fullScreen} title={fullScreen ? "Leave full screen (Esc)" : "Full screen"} onClick={toggleFullScreen}>
            {fullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </header>
      <div className="mindmap-page-stage is-mindmap" ref={stage} />
      <div className="whiteboard-toolbar" role="toolbar" aria-label="Zoom">
        <div className="whiteboard-dock whiteboard-dock-view">
          <button type="button" className="is-icon" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(zoom / 1.2)}><Minus size={15} /></button>
          <button type="button" className="whiteboard-zoom-value" aria-label={`Zoom is ${Math.round(zoom * 100)}%. Back to 100%`} title="Back to 100%" onClick={() => zoomAt(1)}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="is-icon" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(zoom * 1.2)}><Plus size={15} /></button>
          <button type="button" className="is-icon" aria-label="Show the whole map" title="Show the whole map" onClick={() => fit()}><Scan size={16} /></button>
        </div>
      </div>
    </section>
  );
}
