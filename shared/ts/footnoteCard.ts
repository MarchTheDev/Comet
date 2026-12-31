/**
 * The card a footnote's number opens: the note beside its number, to read and
 * to write, so nobody has to go down to the list for it. Notes, mind maps and
 * flowcharts all open the same one. There is one open at a time.
 */
import { icon, press } from "./mapBlock";

export interface FootnoteCardHost {
  /** The number on the page the card stands beside; asked again when the page moves. */
  anchor: () => Element | null;
  number: string;
  /** What the note says, as it is written. */
  text: string;
  /** The note as it reads. */
  shown: () => HTMLElement;
  /** Without it the note can only be read. */
  change?: (text: string) => void;
  remove?: () => void;
  /** Go to the note in the list. */
  list?: () => void;
  /** It was just made: it is written at once, and left empty it goes again. */
  fresh?: boolean;
  /** Closed with the keyboard or its button: writing goes on where the number is. */
  back?: () => void;
}

/** Drawn when they are needed: `mapBlock.ts` opens this card too, and may not be ready before it. */
const pencil = () => icon('<path d="M4 20l4-1 11-11-3-3L5 16z"/>');
const check = () => icon('<path d="M5 12.5l4.5 4.5L19 7.5"/>');
const down = () => icon('<path d="M12 5v13M6.5 12.5L12 18l5.5-5.5"/>');
const bin = () => icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');

let close: ((back?: boolean) => void) | null = null;
export const closeFootnoteCard = (): void => close?.();

export function openFootnoteCard(page: Document, host: FootnoteCardHost): void {
  close?.();
  const win = page.defaultView!, card = page.createElement("div"), head = page.createElement("div"), number = page.createElement("span");
  card.className = "comet-footnote-card"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", `Footnote ${host.number}`);
  head.className = "comet-footnote-card-head"; number.textContent = host.number;
  let text = host.text, field: HTMLTextAreaElement | null = null, body: HTMLElement = page.createElement("div");

  const place = () => {
    const at = host.anchor()?.getBoundingClientRect(), view = win.visualViewport;
    if (!at) { close?.(); return; }
    const scale = Number(page.documentElement.style.zoom) || 1, box = card.getBoundingClientRect();
    const width = view?.width ?? win.innerWidth, top = view?.offsetTop ?? 0, bottom = top + (view?.height ?? win.innerHeight);
    const under = at.bottom + 8, over = at.top - box.height - 8;
    card.style.left = `${Math.max(8, Math.min(at.left - 20, width - box.width - 8)) / scale}px`;
    card.style.top = `${Math.max(top + 8, Math.min(under + box.height > bottom - 8 && over > top + 8 ? over : under, bottom - box.height - 8)) / scale}px`;
  };
  const grow = () => { if (field) { field.style.height = "auto"; field.style.height = `${field.scrollHeight}px`; } place(); };
  const put = (next: HTMLElement) => { body.replaceWith(next); body = next; };

  const read = () => {
    field = null;
    const words = host.shown();
    words.classList.add("comet-footnote-card-text");
    put(words);
    head.replaceChildren(number, ...(host.change ? [press(page, "comet-footnote-press", "Edit", pencil(), write)] : []), ...ends());
    place();
  };
  const ends = () => [
    ...(host.list ? [press(page, "comet-footnote-press", "Show in the list", down(), () => { const go = host.list!; host.fresh = false; close?.(); go(); })] : []),
    ...(host.remove ? [press(page, "comet-footnote-press", "Remove", bin(), () => { const go = host.remove!; host.fresh = false; close?.(); go(); })] : []),
  ];
  const write = () => {
    field = page.createElement("textarea");
    field.className = "comet-footnote-field"; field.rows = 1; field.value = text; field.placeholder = "Write the note"; field.setAttribute("aria-label", `Footnote ${host.number}`);
    field.addEventListener("input", () => { text = field!.value; host.change!(text); grow(); });
    put(field);
    head.replaceChildren(number, press(page, "comet-footnote-press", "Done", check(), () => close?.(true)), ...ends());
    field.focus({ preventScroll: true });
    field.setSelectionRange(text.length, text.length);
    grow();
  };

  const outside = (event: Event) => { if (!card.contains(event.target as Node)) close?.(); };
  card.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.isComposing) return;
    // On a phone's keyboard Enter is the only way to a new line.
    if (event.key === "Escape" || (event.key === "Enter" && field && event.target === field && !event.shiftKey && !win.matchMedia?.("(pointer: coarse)").matches)) { event.preventDefault(); close?.(true); }
  });
  // Escape also closes a card that is only read, while the keyboard is still with the text.
  const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !card.contains(event.target as Node)) { event.preventDefault(); event.stopPropagation(); close?.(true); } };
  close = (back = false) => {
    close = null;
    page.removeEventListener("pointerdown", outside, true); page.removeEventListener("keydown", key, true); page.removeEventListener("scroll", moved, true);
    win.removeEventListener("resize", place); win.visualViewport?.removeEventListener("resize", place);
    card.remove();
    if (host.fresh && !text.trim()) host.remove?.();
    if (back) host.back?.();
  };
  const moved = (event: Event) => { if (!card.contains(event.target as Node)) place(); };
  card.append(head, body);
  page.body.append(card);
  if (host.change && (host.fresh || !text.trim())) write(); else read();
  page.addEventListener("pointerdown", outside, true); page.addEventListener("keydown", key, true); page.addEventListener("scroll", moved, true);
  win.addEventListener("resize", place); win.visualViewport?.addEventListener("resize", place);
}
