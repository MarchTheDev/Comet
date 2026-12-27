/**
 * How things leave and change places. What appears is moved by the style
 * sheet; what goes away is gone from the page at once, and a still copy of it
 * moves off, so nothing ever waits for a movement to end. All of it keeps to
 * the setting for animations and to the system's wish for less movement.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { moves } from "./settings";

export const EASE = "cubic-bezier(.32,.72,.24,1)";
const SCROLLED = ".scroll, .sheet, .menu, .quick-list, .side-list";

/** Leave a copy of `node` in `into`, just as it looks now, which goes away by `frames`. Null when nothing may move. */
export function leaveBehind(node: HTMLElement, into: Element, frames: PropertyIndexedKeyframes, ms = 240, before: Element | null = null): HTMLElement | null {
  if (typeof node.animate !== "function" || !moves()) return null;
  const copy = node.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.classList.add("is-leaving");
  into.insertBefore(copy, before);
  // A copy starts at its top; it is put where the one it was made from is.
  const from = [node, ...node.querySelectorAll<HTMLElement>(SCROLLED)], to = [copy, ...copy.querySelectorAll<HTMLElement>(SCROLLED)];
  from.forEach((element, index) => { if (element.scrollTop) to[index].scrollTop = element.scrollTop; });
  const away = copy.animate(frames, { duration: ms, easing: EASE, fill: "forwards" });
  away.onfinish = away.oncancel = () => copy.remove();
  return copy;
}

/** When this is no longer shown, a copy of it fades, and `also` moves the rest of it. */
export function useLeaving(node: RefObject<HTMLElement | null>, also?: (copy: HTMLElement) => void): void {
  const act = useRef(also); act.current = also;
  useLayoutEffect(() => {
    const element = node.current;
    return () => {
      const into = element?.parentElement;
      const copy = element && into ? leaveBehind(element, into, { opacity: 0 }) : null;
      if (!copy) return;
      act.current?.(copy);
      // Not gone after all: React only looked whether it can be.
      queueMicrotask(() => { if (element?.isConnected) copy.remove(); });
    };
  }, [node]);
}
export const slide = (element: Element | null, frames: PropertyIndexedKeyframes, ms = 240) => { element?.animate?.(frames, { duration: ms, easing: EASE, fill: "forwards" }); };

/**
 * The things of a list go to their new places when it changes, and new ones
 * fade in: a folder opens and closes, a list is sorted, a card is closed.
 * Each has its name in `data-key`; `when` changes with the list.
 */
export function useGlide(list: RefObject<HTMLElement | null>, when: unknown): void {
  const places = useRef(new Map<string, { left: number; top: number }>());
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const before = places.current, now = new Map<string, { left: number; top: number }>(), move = before.size > 0 && moves();
    const height = box.clientHeight;
    for (const item of box.querySelectorAll<HTMLElement>("[data-key]")) {
      const key = item.dataset.key!, at = { left: item.offsetLeft, top: item.offsetTop }, was = before.get(key);
      now.set(key, at);
      // Only what is seen is worth moving.
      if (!move || typeof item.animate !== "function" || Math.min(at.top, was?.top ?? at.top) > box.scrollTop + height) continue;
      if (!was) item.animate({ opacity: [0, 1], transform: ["translateY(-8px)", "none"] }, { duration: 220, easing: EASE });
      else if (was.top !== at.top || was.left !== at.left) item.animate({ transform: [`translate(${was.left - at.left}px, ${was.top - at.top}px)`, "none"] }, { duration: 260, easing: EASE });
    }
    places.current = now;
  }, [list, when]);
}

/** Run `then` once the page that is on the screen has read its file, or after half a second: until then it is blank. */
export function whenReady(app: ParentNode | null | undefined, then: () => void, tries = 30): void {
  if (tries && app?.querySelector(".stage > .page:not(.is-leaving) .scroll:empty")) window.setTimeout(() => whenReady(app, then, tries - 1), 16);
  else then();
}

/** A short tap that is felt: `tick` when something snaps into place, `bump` when something held gives way. */
export function feel(kind: "tick" | "bump"): void {
  try {
    if ("__TAURI_INTERNALS__" in window) void import("@tauri-apps/api/core").then(({ invoke }) => (kind === "tick" ? invoke("plugin:haptics|selection_feedback") : invoke("plugin:haptics|impact_feedback", { style: "medium" }))).catch(() => undefined);
    else navigator.vibrate?.(kind === "tick" ? 4 : 8);
  } catch { /* feeling it is a nicety */ }
}
