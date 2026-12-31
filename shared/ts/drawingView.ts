/**
 * A flowchart or mind map file, drawn to be looked at: all of it, as large as
 * its place allows, by the code that draws it where it is written. Nothing here
 * is saved. For a card of the edgeless, and wherever else a file is shown.
 */
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { DRAWINGS, drawingContent, drawingDocument, type DrawingKind } from "./drawingFile";
import { MIND_MAP_ARRANGED } from "./mapBlock";

export interface Size { width: number; height: number }

const drawn = (place: HTMLElement, kind: DrawingKind, text: string, inNote: boolean) => new Editor({
  element: place, editable: false,
  extensions: [drawingDocument(kind), StarterKit.configure({ document: false, trailingNode: false }), DRAWINGS[kind].block(false, inNote)],
  content: drawingContent(kind, text),
});

/** Draws it into a note as a block of the note would be: whole, with the buttons to make it larger. What comes back takes it away again. */
export function showDrawingInNote(place: HTMLElement, kind: DrawingKind, text: string): () => void {
  const editor = drawn(place, kind, text, true);
  return () => editor.destroy();
}

/** Draws it into `place` and keeps it fitted there, no larger than `most`. `sized` hears how large it is at 100%. What comes back takes it away again. */
export function showDrawing(place: HTMLElement, kind: DrawingKind, text: string, { sized, most = 1, inNote = false }: { sized?: (size: Size) => void; most?: number; inNote?: boolean } = {}): () => void {
  const view = place.ownerDocument.createElement("div");
  view.className = "drawing-view";
  place.append(view);
  const fit = () => {
    const canvas = view.querySelector<HTMLElement>(".comet-mindmap-canvas");
    // Before it is on the page its words have no width, and what is made of them means nothing.
    if (!canvas?.offsetWidth || !view.querySelector<HTMLElement>("[data-mindmap-card]")?.offsetWidth) return;
    sized?.({ width: canvas.offsetWidth, height: canvas.offsetHeight });
    if (view.clientWidth && view.clientHeight) view.style.setProperty("--map-scale", String(Math.min(most, view.clientWidth / canvas.offsetWidth, view.clientHeight / canvas.offsetHeight)));
  };
  // The page around it may be listening for a map of its own.
  view.addEventListener(MIND_MAP_ARRANGED, (event) => { event.stopPropagation(); fit(); });
  const editor = drawn(view, kind, text, inNote);
  fit();
  const watch = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
  watch?.observe(view);
  return () => { watch?.disconnect(); editor.destroy(); view.remove(); };
}

/** How large it is at 100%. Null when it can't be measured. */
export function drawingSize(host: HTMLElement, kind: DrawingKind, text: string): Promise<Size | null> {
  return new Promise((done) => {
    const place = host.ownerDocument.createElement("div");
    place.className = "drawing-measure";
    host.append(place);
    let size: Size | null = null;
    const away = showDrawing(place, kind, text, { sized: (now) => { size = now; } });
    // Its first drawing is followed by one with the real widths.
    setTimeout(() => { away(); place.remove(); done(size); }, 60);
  });
}

/** The size a chart is first shown at: whole, and small enough to leave room for what is around it. `add` is what the card itself takes. */
export function drawingCardSize(size: Size | null, add: Size, most: Size = { width: 760, height: 620 }): Size {
  if (!size) return { width: 520, height: 420 };
  const by = Math.min(1, (most.width - add.width) / size.width, (most.height - add.height) / size.height);
  return { width: Math.round(Math.max(240, size.width * by + add.width)), height: Math.round(Math.max(160, size.height * by + add.height)) };
}
