/**
 * A caret that glides between places while typing, in notes and canvas text boxes.
 * shortcut: rich editors only; plain inputs keep the system caret (their caret place cannot be read).
 */
export function startSmoothCaret(): void {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const caret = document.createElement("div");
  caret.className = "comet-smooth-caret";
  caret.hidden = true;
  document.body.appendChild(caret);
  let frame = 0;
  const place = () => {
    frame = 0;
    const selection = document.getSelection();
    const node = selection?.anchorNode;
    const element = node instanceof Element ? node : node?.parentElement;
    const editor = element?.closest<HTMLElement>('.ProseMirror[contenteditable="true"]');
    document.querySelector(".has-smooth-caret")?.classList.remove("has-smooth-caret");
    caret.hidden = true;
    if (!selection?.isCollapsed || !element || !editor || editor !== document.activeElement) return;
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
    caret.style.transform = `translate(${rect.left / zoom}px, ${rect.top / zoom}px)`;
    caret.style.background = getComputedStyle(element).color;
    editor.classList.add("has-smooth-caret");
  };
  const queue = () => { frame ||= requestAnimationFrame(place); };
  for (const type of ["selectionchange", "input", "focusin", "focusout", "scroll", "resize"]) {
    window.addEventListener(type, queue, true);
    if (type === "selectionchange") document.addEventListener(type, queue);
  }
}
