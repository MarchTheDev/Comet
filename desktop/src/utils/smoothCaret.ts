/**
 * A caret that glides between places while typing, in notes and canvas text boxes.
 * shortcut: rich editors only; plain inputs keep the system caret (their caret place cannot be read).
 *
 * Two speeds, because the two moves are different: a letter typed beside the
 * last one slides the caret by a few pixels and reads as one motion, while a
 * click somewhere else on the page is a jump and is shown at once. Gliding
 * across a jump would look like the caret was being dragged.
 */
export function startSmoothCaret(): void {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const caret = document.createElement("div");
  caret.className = "comet-smooth-caret";
  caret.hidden = true;
  document.body.appendChild(caret);
  let frame = 0;
  let last: { x: number; y: number } | null = null;
  let lastEditor: Element | null = null;
  const place = () => {
    frame = 0;
    const selection = document.getSelection();
    const node = selection?.anchorNode;
    const element = node instanceof Element ? node : node?.parentElement;
    const editor = element?.closest<HTMLElement>('.ProseMirror[contenteditable="true"]');
    document.querySelector(".has-smooth-caret")?.classList.remove("has-smooth-caret");
    caret.hidden = true;
    if (!selection?.isCollapsed || !element || !editor || editor !== document.activeElement) {
      last = null;
      lastEditor = null;
      return;
    }
    const range = selection.getRangeAt(0);
    let rect = range.getClientRects?.()[0];
    if (!rect?.height) {
      // an empty line has no box of its own: stand at its start
      const box = element.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(element).lineHeight) || box.height;
      rect = new DOMRect(box.left, box.top, 0, Math.min(line, box.height));
    }
    const clip = editor.parentElement?.getBoundingClientRect();
    if (!rect.height || (clip && (rect.top < clip.top - 4 || rect.bottom > clip.bottom + 4))) return;
    const zoom = Number(document.documentElement.style.zoom) || 1;
    caret.hidden = false;
    caret.style.height = `${rect.height / zoom}px`;
    // A move within the same line, from the same editor, is typing: it glides.
    // Everything else (a press, an arrow key into another line, another note)
    // lands where it landed.
    const near = last !== null && lastEditor === editor
      && Math.abs(rect.top - last.y * zoom) < 2 && Math.abs(rect.left - last.x * zoom) < 160;
    // Decided before the move, and left as decided: the next move says its own
    // mind, so a jump never gets the slide that belongs to typing.
    caret.style.transition = near ? "" : "none";
    caret.style.transform = `translate(${rect.left / zoom}px, ${rect.top / zoom}px)`;
    caret.style.background = getComputedStyle(element).color;
    editor.classList.add("has-smooth-caret");
    last = { x: rect.left / zoom, y: rect.top / zoom };
    lastEditor = editor;
  };
  const queue = () => { frame ||= requestAnimationFrame(place); };
  for (const type of ["selectionchange", "input", "focusin", "focusout", "scroll", "resize"]) {
    window.addEventListener(type, queue, true);
    if (type === "selectionchange") document.addEventListener(type, queue);
  }
}
