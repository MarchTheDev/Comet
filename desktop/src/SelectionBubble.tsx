import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { HIGHLIGHT_PALETTE, PALETTE } from "./ColorMenu";
import { SelectionToolbar } from "./SelectionToolbar";
import { firstVisibleLine } from "./utils/selectionLine";

/** The formatting bar over the selected words of one editor, inside the part of the window that scrolls it. */
export function SelectionBubble({ editor, scroller, hidden, onAddLink }: { editor: Editor; scroller: RefObject<HTMLElement | null>; hidden: boolean; onAddLink: () => void }) {
  const formatting = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      headingLevel: [1, 2, 3, 4].find((level) => current.isActive("heading", { level })) ?? 0,
      code: current.isActive("code"),
      codeBlock: current.isActive("codeBlock"),
      underline: current.isActive("underline"),
      strike: current.isActive("strike"),
      highlight: current.isActive("highlight"),
      highlightColor: String(current.getAttributes("highlight").color || ""),
      textAlign: String(current.getAttributes("paragraph").textAlign || current.getAttributes("heading").textAlign || "left"),
      orderedList: current.isActive("orderedList"),
      fontSize: String(current.getAttributes("textStyle").fontSize || ""),
      textColor: String(current.getAttributes("textStyle").color || "#e6a17f"),
      bulletList: current.isActive("bulletList"),
      taskList: current.isActive("taskList"),
      quote: current.isActive("blockquote"),
      link: current.isActive("link"),
      undo: current.can().undo(),
      redo: current.can().redo(),
    }),
  });

  // The floating bar that follows a selection, the way AFFiNE puts its
  // formatting where the words are instead of only at the top of the note.
  const [bubble, setBubble] = useState<{ x: number; y: number; below: boolean } | null>(null);
  useEffect(() => {
    let dragging = false;
    let timer: number | undefined;
    const show = () => {
      if (editor.isDestroyed || !editor.isEditable) { setBubble(null); return; }
      const { empty } = editor.state.selection;
      if (empty || "node" in editor.state.selection) { setBubble(null); return; }
      try {
        const scale = Number(document.documentElement.style.zoom) || 1;
        const domSelection = editor.view.dom.ownerDocument.getSelection();
        const view = scroller.current?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
        const line = domSelection?.rangeCount ? firstVisibleLine(domSelection.getRangeAt(0), view) : null;
        if (!line) { setBubble(null); return; }
        // Over the line, or under it when there is no room left above.
        const below = line.top < view.top + 60 * scale;
        setBubble({
          x: (line.left + line.right) / 2 / scale,
          y: (below ? line.bottom : line.top) / scale,
          below,
        });
      } catch {
        setBubble(null);
      }
    };
    // While a selection is being dragged the bar stays away entirely; it
    // arrives shortly after the selection comes to rest — the mouse button
    // released, or a keyboard selection paused. Chasing the drag with a
    // moving toolbar is exactly the jitter this avoids.
    const update = () => {
      if (dragging) { setBubble(null); return; }
      window.clearTimeout(timer);
      timer = window.setTimeout(show, 110);
    };
    const down = (event: { button: number }) => {
      if (event.button !== 0) return;
      dragging = true;
      window.clearTimeout(timer);
      setBubble(null);
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      update();
    };
    const hide = () => setBubble(null);
    // Scrolling puts the bar away; it comes back over the words that are on
    // screen once the note rests.
    const host = scroller.current;
    const scrolled = () => { setBubble(null); if (editor.isFocused) update(); };
    host?.addEventListener("scroll", scrolled);
    editor.on("selectionUpdate", update);
    editor.on("blur", hide);
    editor.view.dom.addEventListener("mousedown", down);
    window.addEventListener("mouseup", up, true);
    return () => {
      window.clearTimeout(timer);
      editor.off("selectionUpdate", update);
      editor.off("blur", hide);
      host?.removeEventListener("scroll", scrolled);
      editor.view.dom.removeEventListener("mousedown", down);
      window.removeEventListener("mouseup", up, true);
    };
  }, [editor]);
  // The bubble is centred on the selection by measuring it: guessing its
  // width (as the bar once did, at 600px) pushed it visibly off the words
  // whenever the selection sat left of centre.
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [bubbleHalf, setBubbleHalf] = useState(200);
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el || !bubble) return;
    const scale = Number(document.documentElement.style.zoom) || 1;
    setBubbleHalf(Math.ceil(el.getBoundingClientRect().width / scale / 2));
  }, [bubble]);
  if (!bubble || hidden) return null;
  return (
    <div ref={bubbleRef} className="selection-bubble" role="toolbar" aria-label="Formatting for the selected text"
      style={{
        left: (() => { const scale = Number(document.documentElement.style.zoom) || 1; const vw = window.innerWidth / scale; const noteLeft = (scroller.current?.getBoundingClientRect().left ?? 0) / scale; return Math.max(noteLeft + bubbleHalf + 8, Math.min(bubble.x, vw - bubbleHalf - 8)); })(),
        top: bubble.y,
        translate: bubble.below ? "-50% 10px" : "-50% calc(-100% - 10px)",
      }}
      onMouseDown={(event) => event.preventDefault()}>
      <SelectionToolbar
        editor={editor}
        formatting={formatting}
        disabled={false}
        onAddLink={onAddLink}
        onCopy={() => { void navigator.clipboard?.writeText(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, "\n")); }}
        palette={PALETTE}
        highlightPalette={HIGHLIGHT_PALETTE}
      />
    </div>
  );
}
