/**
 * Live "make room" movement while something is dragged to a new place.
 *
 * While an item is dragged among its neighbours, the neighbours slide aside to
 * show the order as it would be if the item were dropped now, and the item
 * itself is shown, lifted, in the gap. Every list and grid in Comet that can be
 * arranged by dragging uses this.
 *
 * Two rules keep it steady:
 *  - where things rest is read without the slide (`restRect`), so an item
 *    sliding out from under the pointer does not change what the pointer is
 *    over, and the list cannot flicker between two orders;
 *  - on a drop the slide is held until the list has really been reordered, so
 *    nothing jumps back for a moment first.
 */

const SLIDE = "transform 190ms cubic-bezier(0.2, 0, 0, 1)";

interface Shown {
  group: HTMLElement;
  source: HTMLElement;
  moved: Set<HTMLElement>;
}

let shown: Shown | null = null;
let holding: { stop: () => void } | null = null;

const canMove = () =>
  typeof window !== "undefined" &&
  !(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

/** Whether neighbours are slid aside right now. */
export function arranging(): boolean {
  return shown !== null;
}

function slideOf(element: Element): { x: number; y: number } {
  let x = 0;
  let y = 0;
  if (!shown) return { x, y };
  for (let at: Element | null = element; at && at !== shown.group; at = at.parentElement) {
    if (!shown.moved.has(at as HTMLElement) && at !== shown.source) continue;
    const value = window.getComputedStyle(at).transform;
    if (!value || value === "none") continue;
    const parts = value.match(/-?[\d.]+(?:e-?\d+)?/g);
    if (!parts) continue;
    // On a zoomed board one unit of slide is not one pixel on screen.
    const wide = (at as HTMLElement).offsetWidth;
    const zoom = wide > 0 ? at.getBoundingClientRect().width / wide || 1 : 1;
    // matrix(a, b, c, d, x, y) or matrix3d(…, x, y, z, 1)
    if (parts.length === 6) { x += Number(parts[4]) * zoom; y += Number(parts[5]) * zoom; }
    else if (parts.length === 16) { x += Number(parts[12]) * zoom; y += Number(parts[13]) * zoom; }
  }
  return { x, y };
}

export interface RestRect { left: number; top: number; right: number; bottom: number; width: number; height: number }

/** Where an element is when nothing is slid aside. */
export function restRect(element: Element): RestRect {
  const rect = element.getBoundingClientRect();
  const slide = slideOf(element);
  return { left: rect.left - slide.x, top: rect.top - slide.y, right: rect.right - slide.x, bottom: rect.bottom - slide.y, width: rect.width, height: rect.height };
}

/**
 * The row the pointer is over, going by where rows rest.
 * `seen` is the row actually under the pointer; it is the answer when nothing is slid aside.
 */
export function restingRow<T extends HTMLElement>(seen: T, selector: string, x: number, y: number): T {
  if (!shown) return seen;
  const scope = shown.group.contains(seen) || seen.contains(shown.group) ? shown.group : null;
  if (!scope) return seen;
  for (const row of scope.querySelectorAll<T>(selector)) {
    const rect = restRect(row);
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return row;
  }
  return seen;
}

function reset(element: HTMLElement, animate: boolean) {
  if (animate && element.style.transform) {
    element.style.transition = SLIDE;
    element.style.transform = "";
    window.setTimeout(() => {
      if (shown?.moved.has(element) || shown?.source === element) return;
      element.style.transition = "";
      element.style.willChange = "";
    }, 220);
  } else {
    element.style.transition = "none";
    element.style.transform = "";
    element.style.willChange = "";
    const restore = () => { if (!shown?.moved.has(element) && shown?.source !== element) element.style.transition = ""; };
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(() => window.requestAnimationFrame(restore));
    else restore();
  }
  delete element.dataset.arranging;
}

function putBack(animate: boolean) {
  if (!shown) return;
  const { group, source, moved } = shown;
  shown = null;
  for (const element of moved) reset(element, animate);
  reset(source, animate);
  delete group.dataset.arrangingGroup;
}

/**
 * Show `source` in its new place next to `target` (before it, or after it),
 * with the neighbours in between slid aside. Both must be children of one
 * parent; `isSlot` says which of that parent's children are items.
 * Returns whether anything is shown.
 */
export function showArrangement(source: HTMLElement | null, target: HTMLElement | null, after: boolean, isSlot: (element: Element) => boolean): boolean {
  if (holding) return shown !== null;
  if (!source || !target || source === target || !source.parentElement || source.parentElement !== target.parentElement || !canMove()) {
    putBack(true);
    return false;
  }
  const group = source.parentElement;
  if (shown && (shown.group !== group || shown.source !== source)) putBack(true);
  const slots = [...group.children].filter((child): child is HTMLElement => typeof (child as HTMLElement).offsetTop === "number" && isSlot(child));
  const from = slots.indexOf(source);
  if (from < 0 || !slots.includes(target)) { putBack(true); return false; }
  const order = slots.filter((slot) => slot !== source);
  order.splice(order.indexOf(target) + (after ? 1 : 0), 0, source);

  // Several items on one line means a grid; otherwise a list.
  const grid = slots.some((slot, index) => index > 0 && Math.abs(slot.offsetTop - slots[index - 1].offsetTop) < Math.min(slot.offsetHeight, slots[index - 1].offsetHeight) / 2);
  const places = new Map<HTMLElement, { x: number; y: number }>();
  if (grid) order.forEach((slot, index) => places.set(slot, { x: slots[index].offsetLeft - slot.offsetLeft, y: slots[index].offsetTop - slot.offsetTop }));
  else {
    // Items may differ in height, so each is stacked under the one before it.
    const gap = slots.length > 1 ? Math.max(0, slots[1].offsetTop - (slots[0].offsetTop + slots[0].offsetHeight)) : 0;
    let top = slots[0].offsetTop;
    for (const slot of order) {
      places.set(slot, { x: 0, y: top - slot.offsetTop });
      top += slot.offsetHeight + gap;
    }
  }

  const moved = shown?.moved ?? new Set<HTMLElement>();
  shown = { group, source, moved };
  group.dataset.arrangingGroup = "";
  for (const slot of slots) {
    const place = places.get(slot)!;
    slot.style.transition = SLIDE;
    slot.style.willChange = "transform";
    slot.style.transform = place.x || place.y ? `translate3d(${place.x}px, ${place.y}px, 0)` : "";
    if (slot === source) slot.dataset.arranging = "source";
    else { slot.dataset.arranging = "aside"; moved.add(slot); }
  }
  return true;
}

/** Nothing is being arranged any more: everything slides back to where it was. */
export function clearArrangement(): void {
  if (holding) return;
  putBack(true);
}

/**
 * The item was dropped. What is shown stays until the list itself changes
 * order (then the slide is dropped at once, with no movement), or slides back
 * if the drop turned out to change nothing.
 */
export function settleArrangement(): void {
  if (!shown || holding) return;
  const group = shown.group;
  let observer: MutationObserver | null = null;
  const stop = () => {
    observer?.disconnect();
    window.clearTimeout(timer);
    holding = null;
  };
  const timer = window.setTimeout(() => { stop(); putBack(true); }, 600);
  if (typeof MutationObserver !== "undefined") {
    observer = new MutationObserver(() => { stop(); putBack(false); });
    observer.observe(group, { childList: true });
  }
  holding = { stop };
}

/**
 * Drag one row of a list to a new place, from a press on its grip.
 *
 * `slotSelector` matches the rows; they must share one parent. The rows slide
 * aside as the pointer passes them. `onMove` is told which row the dragged one
 * was dropped next to (by position in the list) and on which side.
 */
export function beginListReorder(
  event: { button: number; pointerId: number; clientX: number; clientY: number; currentTarget: EventTarget & Element; preventDefault: () => void; stopPropagation: () => void },
  slotSelector: string,
  onMove: (from: number, to: number, after: boolean) => void,
): void {
  if (event.button !== 0) return;
  const source = event.currentTarget.closest<HTMLElement>(slotSelector);
  const group = source?.parentElement;
  if (!source || !group) return;
  event.preventDefault();
  event.stopPropagation();
  const pointer = event.pointerId;
  const startX = event.clientX;
  const startY = event.clientY;
  const isSlot = (element: Element) => element.matches(slotSelector);
  const rows = () => [...group.children].filter((child): child is HTMLElement => isSlot(child));
  let moving = false;
  let target: { row: HTMLElement; after: boolean } | null = null;
  const move = (next: PointerEvent) => {
    if (next.pointerId !== pointer) return;
    if (!moving && Math.hypot(next.clientX - startX, next.clientY - startY) < 4) return;
    if (!moving) {
      moving = true;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
    }
    next.preventDefault();
    const all = rows();
    // The row whose resting place the pointer is level with; past either end counts as that end.
    let found: { row: HTMLElement; after: boolean } | null = null;
    for (const row of all) {
      const rect = restRect(row);
      if (next.clientY >= rect.top && next.clientY <= rect.bottom) { found = { row, after: next.clientY >= rect.top + rect.height / 2 }; break; }
    }
    if (!found && all.length) {
      const first = restRect(all[0]);
      found = next.clientY < first.top ? { row: all[0], after: false } : { row: all[all.length - 1], after: true };
    }
    target = found && found.row !== source ? found : null;
    showArrangement(source, target?.row ?? null, !!target?.after, isSlot);
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  };
  const finish = (next: PointerEvent) => {
    if (next.pointerId !== pointer) return;
    stop();
    if (!moving || !target) { clearArrangement(); return; }
    const all = rows();
    const from = all.indexOf(source);
    const to = all.indexOf(target.row);
    if (from < 0 || to < 0) { clearArrangement(); return; }
    settleArrangement();
    onMove(from, to, target.after);
  };
  const cancel = () => { stop(); clearArrangement(); };
  const key = (next: KeyboardEvent) => { if (next.key === "Escape") { next.preventDefault(); next.stopPropagation(); cancel(); } };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
}

/** The list with the item at `from` put next to the item at `to`. */
export function movedInList<T>(list: readonly T[], from: number, to: number, after: boolean): T[] {
  if (from < 0 || to < 0 || from >= list.length || to >= list.length || from === to) return [...list];
  const moved = list[from];
  const rest = list.filter((_, index) => index !== from);
  const anchor = rest.indexOf(list[to]);
  rest.splice(anchor + (after ? 1 : 0), 0, moved);
  return rest;
}
