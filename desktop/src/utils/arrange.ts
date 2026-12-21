/**
 * Live "make room" movement while something is dragged to a new place.
 *
 * While an item is dragged among its neighbours, the neighbours slide aside to
 * show the order as it would be if the item were dropped now, and the item
 * itself is shown, lifted, in the gap. Every list and grid in Comet that can be
 * arranged by dragging uses this.
 *
 * The item being dragged follows the pointer (`liftForDrag`), so the hand is
 * always holding it; on a drop it glides from where it was let go into its
 * place.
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
/** Items on their way back to where they rest; they are still off their place for a moment. */
const returning = new Set<HTMLElement>();

/** The item held by the pointer: where it was pressed, and how far it may go. */
interface Lift {
  source: HTMLElement;
  pressX: number;
  pressY: number;
  zoom: number;
  free: boolean;
  /** How far the item may travel from its resting place, in its own units. */
  room: { left: number; right: number; up: number; down: number };
  /** Where the neighbours have left room for it, as a slide from its resting place. */
  place: { x: number; y: number } | null;
  stop: () => void;
}
let lift: Lift | null = null;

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
  if (!shown && !lift && !returning.size) return { x, y };
  const group = shown?.group ?? lift?.source.parentElement ?? null;
  for (let at: Element | null = element; at && at !== group; at = at.parentElement) {
    if (!shown?.moved.has(at as HTMLElement) && at !== shown?.source && at !== lift?.source && !returning.has(at as HTMLElement)) continue;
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
  // A row sliding past can be under the pointer while the pointer is over the
  // space between two resting places. Then the nearest resting place counts,
  // not the row that happens to be passing (which can be the dragged row itself).
  let near: T | null = null;
  let nearDistance = Infinity;
  for (const row of scope.querySelectorAll<T>(selector)) {
    if (!row.offsetWidth && !row.offsetHeight) continue;
    const rect = restRect(row);
    const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
    const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    if (!dx && !dy) return row;
    const distance = Math.hypot(dx, dy);
    if (distance < nearDistance) { near = row; nearDistance = distance; }
  }
  return near && nearDistance <= 40 ? near : seen;
}

/**
 * The row whose resting place is at the point, or the nearest one within
 * `reach` pixels. For when nothing is under the pointer: it is between two
 * rows, in the room made for the dragged item, or just past the end of a list.
 * Without this the list would close up and open again each time the pointer
 * crossed such a spot.
 */
export function nearestRestingRow<T extends HTMLElement>(selector: string, x: number, y: number, reach = 28): T | null {
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const row of document.querySelectorAll<T>(selector)) {
    if (!row.offsetWidth && !row.offsetHeight) continue;
    const rect = restRect(row);
    const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
    const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) { best = row; bestDistance = distance; }
  }
  return bestDistance <= reach ? best : null;
}

function reset(element: HTMLElement, animate: boolean) {
  if (animate && element.style.transform) {
    element.style.transition = SLIDE;
    element.style.transform = "";
    returning.add(element);
    window.setTimeout(() => {
      returning.delete(element);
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
  // An item still in the hand stays there; only its neighbours go back.
  if (lift?.source === source) lift.place = null;
  else reset(source, animate);
  delete group.dataset.arrangingGroup;
}

function unlift(element: HTMLElement) {
  element.style.zIndex = "";
  element.style.pointerEvents = "";
  delete element.dataset.arranging;
  delete element.dataset.lifted;
}

/**
 * Take an item in hand: from now until the pointer is let go it follows the
 * pointer. Call once, when a drag has really started (the pointer has moved),
 * with the point where it was pressed.
 *
 * In a list the item moves up and down and only leans sideways; in a grid it
 * moves freely. It stays within its own list, so it is never clipped away at
 * the edge of a panel while the pointer goes on to another one. While held it
 * lets the pointer through, so whatever is underneath can be found.
 */
export function liftForDrag(source: HTMLElement | null, pressX: number, pressY: number): void {
  if (!source || !source.parentElement || lift || holding || !canMove()) return;
  const group = source.parentElement;
  const wide = source.offsetWidth;
  const zoom = wide > 0 ? source.getBoundingClientRect().width / wide || 1 : 1;
  const siblings = [...group.children].filter((child): child is HTMLElement => child !== source && typeof (child as HTMLElement).offsetTop === "number" && (child as HTMLElement).offsetHeight > 0);
  const free = siblings.some((other) => Math.abs(other.offsetTop - source.offsetTop) < Math.min(other.offsetHeight, source.offsetHeight) / 2);
  const half = source.offsetHeight / 2;
  const room = {
    left: source.offsetLeft - group.clientLeft + (free ? source.offsetWidth / 2 : 0),
    right: Math.max(0, group.scrollWidth - (source.offsetLeft + source.offsetWidth)) + (free ? source.offsetWidth / 2 : 0),
    up: Math.max(0, source.offsetTop - Math.min(...siblings.map((other) => other.offsetTop), source.offsetTop)) + half,
    down: Math.max(0, Math.max(...siblings.map((other) => other.offsetTop + other.offsetHeight), source.offsetTop + source.offsetHeight) - (source.offsetTop + source.offsetHeight)) + half,
  };
  const follow = (event: PointerEvent) => {
    if (!lift || lift.source !== source) return;
    const dx = (event.clientX - pressX) / zoom;
    const dy = (event.clientY - pressY) / zoom;
    const x = free ? Math.max(-room.left, Math.min(room.right, dx)) : Math.max(-10, Math.min(10, dx * 0.15));
    const y = Math.max(-room.up, Math.min(room.down, dy));
    source.style.transition = "none";
    source.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  };
  const stop = () => {
    window.removeEventListener("pointermove", follow, true);
    window.removeEventListener("pointerup", letGo, true);
    window.removeEventListener("pointercancel", letGo, true);
  };
  // Let go: wait for whoever runs the drag to say whether it was a drop
  // (settleArrangement) or nothing (then the item glides home).
  const letGo = () => {
    stop();
    window.setTimeout(() => {
      if (!lift || lift.source !== source) return;
      if (holding) {
        // A drop: glide into the room the neighbours made, and wait there for the list to change.
        if (lift.place) {
          source.style.transition = SLIDE;
          source.style.transform = lift.place.x || lift.place.y ? `translate3d(${lift.place.x}px, ${lift.place.y}px, 0)` : "";
        }
        return;
      }
      lift = null;
      unlift(source);
      if (shown?.source === source) putBack(true);
      else reset(source, true);
    }, 0);
  };
  lift = { source, pressX, pressY, zoom, free, room, place: null, stop };
  source.dataset.arranging = "source";
  source.dataset.lifted = "";
  source.style.willChange = "transform";
  source.style.zIndex = "6";
  source.style.pointerEvents = "none";
  window.addEventListener("pointermove", follow, true);
  window.addEventListener("pointerup", letGo, true);
  window.addEventListener("pointercancel", letGo, true);
}

/** How far an element is slid right now, in its own units. */
function slidNow(element: HTMLElement): { x: number; y: number } {
  const parts = window.getComputedStyle(element).transform.match(/-?[\d.]+(?:e-?\d+)?/g);
  if (parts?.length === 6) return { x: Number(parts[4]), y: Number(parts[5]) };
  if (parts?.length === 16) return { x: Number(parts[12]), y: Number(parts[13]) };
  return { x: 0, y: 0 };
}

/**
 * The drop is done. If the list changed order, the held item now rests in the
 * room that was made for it: it is kept where the eye last saw it and glides
 * the rest of the way. Otherwise it glides home.
 */
function landLift(changed: boolean, group?: HTMLElement) {
  const held = lift;
  if (!held) return;
  lift = null;
  held.stop();
  const source = held.source;
  unlift(source);
  if (!changed) { reset(source, true); return; }
  if (!held.place || !source.isConnected || (group && source.parentElement !== group)) { reset(source, false); return; }
  const now = slidNow(source);
  const dx = now.x - held.place.x;
  const dy = now.y - held.place.y;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) { reset(source, false); return; }
  source.style.transition = "none";
  source.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  void source.offsetWidth;
  reset(source, true);
}

/** The drag was called off while the item is still held: it glides home. */
export function cancelLift(): void {
  const held = lift;
  if (!held) return;
  lift = null;
  held.stop();
  unlift(held.source);
  if (shown?.source === held.source) putBack(true);
  else reset(held.source, true);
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
    // Only the stretch between where the item was and where it goes is
    // restacked; rows outside it stay exactly where they are.
    const gap = slots.length > 1 ? Math.max(0, slots[1].offsetTop - (slots[0].offsetTop + slots[0].offsetHeight)) : 0;
    const first = order.findIndex((slot, index) => slot !== slots[index]);
    let last = order.length - 1;
    while (last > first && order[last] === slots[last]) last -= 1;
    let top = first < 0 ? 0 : slots[first].offsetTop;
    order.forEach((slot, index) => {
      if (first < 0 || index < first || index > last) { places.set(slot, { x: 0, y: 0 }); return; }
      places.set(slot, { x: 0, y: top - slot.offsetTop });
      top += slot.offsetHeight + gap;
    });
  }

  const moved = shown?.moved ?? new Set<HTMLElement>();
  shown = { group, source, moved };
  group.dataset.arrangingGroup = "";
  for (const slot of slots) {
    const place = places.get(slot)!;
    // The item in the hand follows the pointer; its place is only remembered, for the drop.
    if (slot === source && lift?.source === source) {
      lift.place = place;
      slot.dataset.arranging = "source";
      continue;
    }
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
  const timer = window.setTimeout(() => { stop(); landLift(false); putBack(true); }, 400);
  if (typeof MutationObserver !== "undefined") {
    observer = new MutationObserver(() => {
      stop();
      const held = lift?.source ?? null;
      if (held && shown) shown.moved.delete(held);
      // Neighbours drop their slide at once; the held item glides from where it is.
      const group = shown?.group;
      const moved = shown ? [...shown.moved] : [];
      const source = shown?.source;
      shown = null;
      for (const element of moved) reset(element, false);
      if (source && source !== held) reset(source, false);
      if (group) delete group.dataset.arrangingGroup;
      landLift(true, group);
    });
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
  // Where the other rows rest, noted once before anything moves, and the place
  // among them the dragged row would take now.
  let others: HTMLElement[] = [];
  let middles: number[] = [];
  let home = 0;
  let place = 0;
  let zoom = 1;
  const level = (clientY: number) => clientY - group.getBoundingClientRect().top + group.scrollTop * zoom;
  const move = (next: PointerEvent) => {
    if (next.pointerId !== pointer) return;
    if (!moving && Math.hypot(next.clientX - startX, next.clientY - startY) < 4) return;
    if (!moving) {
      moving = true;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      const all = rows();
      zoom = group.offsetHeight > 0 ? group.getBoundingClientRect().height / group.offsetHeight || 1 : 1;
      const top = group.getBoundingClientRect().top - group.scrollTop * zoom;
      others = all.filter((row) => row !== source);
      middles = others.map((row) => { const rect = restRect(row); return rect.top + rect.height / 2 - top; });
      home = Math.max(0, all.indexOf(source));
      place = home;
      liftForDrag(source, startX, startY);
    }
    next.preventDefault();
    place = placeAmong(middles, level(next.clientY), place, 3 * zoom);
    target = place === home || !others.length ? null
      : place < others.length ? { row: others[place], after: false }
      : { row: others[others.length - 1], after: true };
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
  const cancel = () => { stop(); clearArrangement(); cancelLift(); };
  const key = (next: KeyboardEvent) => { if (next.key === "Escape") { next.preventDefault(); next.stopPropagation(); cancel(); } };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
}

/**
 * The place a dragged row takes among the other rows of its list: the number
 * of rows whose middle is above the pointer.
 *
 * `middles` are the middles of the other rows where they rest, top to bottom.
 * Only the pointer decides, never where a row happens to be on screen, so rows
 * sliding aside cannot change the answer, and a pointer in the space between
 * two rows has a place like anywhere else. `before` is the place held so far:
 * it is kept until the pointer is `slack` past a middle, so a hand resting on
 * the line between two places does not make the rows go back and forth.
 */
export function placeAmong(middles: readonly number[], pointer: number, before: number, slack = 3): number {
  let low = 0;
  let high = 0;
  for (const middle of middles) {
    if (middle < pointer - slack) low += 1;
    if (middle < pointer + slack) high += 1;
  }
  return Math.max(low, Math.min(high, before));
}

export type DropZone = "before" | "after" | "into";

/**
 * Which part of a row the pointer is in: its upper part (drop before it), its
 * lower part (after it) or, for a folder, its middle (into it).
 *
 * `ratio` is how far down the row the pointer is, 0 to 1, and `size` the
 * height of the row in pixels. `held` is the answer given for this same row a
 * moment ago: it is kept until the pointer is `slack` pixels past the line, so
 * a hand resting on a line does not flip between two answers.
 */
export function dropZone(ratio: number, size: number, folder: boolean, held: DropZone | null = null, slack = 4): DropZone {
  const give = size > 0 ? Math.min(0.12, slack / size) : 0;
  if (!folder) {
    const line = 0.5 + (held === "before" ? give : held === "after" ? -give : 0);
    return ratio < line ? "before" : "after";
  }
  const upper = 0.28 + (held === "before" ? give : held === "into" ? -give : 0);
  const lower = 0.72 + (held === "after" ? -give : held === "into" ? give : 0);
  if (ratio < upper) return "before";
  if (ratio > lower) return "after";
  return "into";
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

/**
 * A drag started on a row shows, by the browser's own doing, a see-through
 * copy of that row under the pointer. The row itself already moves to where it
 * would land, so the copy only covers the place being aimed at. This replaces
 * it with nothing.
 */
const BLANK_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
let blankImage: HTMLImageElement | null = null;
function blank(): HTMLImageElement | null {
  if (blankImage || typeof Image === "undefined") return blankImage;
  blankImage = new Image(1, 1);
  blankImage.src = BLANK_PIXEL;
  return blankImage;
}
// Made ahead of the first drag: an image still loading would be ignored.
blank();
export function hideDragGhost(dataTransfer: Pick<DataTransfer, "setDragImage"> | null | undefined): boolean {
  const image = blank();
  if (!dataTransfer || !image || typeof dataTransfer.setDragImage !== "function") return false;
  try {
    dataTransfer.setDragImage(image, 0, 0);
    return true;
  } catch {
    return false;
  }
}
