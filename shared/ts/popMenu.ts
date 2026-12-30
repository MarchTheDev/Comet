import type { EditorView } from "@tiptap/pm/view";

/**
 * A small list beside something in a note: put on the page at `anchor`, moved
 * with the arrow keys, closed by a press elsewhere, a scroll or Escape. There
 * is one open at a time.
 */
let close: (() => void) | null = null;
export const closePopMenu = () => close?.();

export function popMenu(view: EditorView, menu: HTMLElement, anchor: { x: number; top: number; bottom: number }): void {
  close?.();
  const page = view.dom.ownerDocument;
  // The words keep the caret, and a phone its keyboard.
  menu.addEventListener("mousedown", (event) => { if (!(event.target instanceof Element && event.target.closest("input"))) event.preventDefault(); });
  page.body.append(menu);
  const win = page.defaultView, scale = Number(page.documentElement.style.zoom) || 1, box = menu.getBoundingClientRect();
  const width = win?.innerWidth ?? 1024, height = win?.visualViewport?.height ?? win?.innerHeight ?? 768, { x, top, bottom } = anchor;
  menu.style.left = `${Math.max(8, Math.min(x, width - box.width - 8)) / scale}px`;
  menu.style.top = `${(bottom + 6 + box.height > height - 8 ? Math.max(8, top - box.height - 6) : bottom + 6) / scale}px`;
  menu.querySelector("[aria-checked=true]")?.scrollIntoView?.({ block: "nearest" });
  const outside = (event: Event) => { if (!menu.contains(event.target as globalThis.Node)) close?.(); };
  const key = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close?.(); view.focus(); return; }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) { if (!menu.contains(page.activeElement)) close?.(); return; }
    event.preventDefault(); event.stopPropagation();
    const buttons = [...menu.querySelectorAll("button")], at = buttons.indexOf(page.activeElement as HTMLButtonElement);
    buttons[at < 0 ? Math.max(0, buttons.findIndex((button) => button.getAttribute("aria-checked") === "true")) : (at + step + buttons.length) % buttons.length]?.focus();
  };
  page.addEventListener("pointerdown", outside, true); page.addEventListener("scroll", outside, true); page.addEventListener("keydown", key, true);
  close = () => {
    close = null; menu.remove();
    page.removeEventListener("pointerdown", outside, true); page.removeEventListener("scroll", outside, true); page.removeEventListener("keydown", key, true);
  };
}
