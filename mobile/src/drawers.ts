/**
 * The drawers at the sides, moved with a finger. On a phone the page and the
 * drawer follow the finger from the first move and go on at its speed when it
 * lets go, and either can be caught on its way. On a tablet, where a drawer
 * stands beside the page, a swipe only puts it there or away.
 */
import { useEffect, useRef, type RefObject } from "react";
import { feel } from "./motion";

export type Side = "left" | "right";
interface Drawers { wide: boolean; shown: Record<Side, boolean>; /** There is something to show at the right. */ right: boolean; /** On a phone: pull this one in, or put away the one that is. */ put(side: Side | null): void; /** On a tablet: stand it beside the page, or away. */ stand(side: Side, on: boolean): void }

/** Where a drawer comes to rest: `at` and the places in px, `speed` in px a millisecond. */
export function restingPlace(at: number, speed: number, places: readonly number[]): number {
  const going = at + speed * 180;
  return places.reduce((best, place) => (Math.abs(place - going) < Math.abs(best - going) ? place : best));
}
/** How long, in ms, something takes for the `left` px that are left when it is let go at `speed` px a ms: as long as it needs at that speed, within reason. */
export const glideTime = (left: number, speed: number) => (left * speed > 0 ? Math.max(160, Math.min(380, (Math.abs(left) / Math.abs(speed)) * 2.6)) : 340);
/** Something under the finger that moves sideways itself, or is worked with a finger. */
function hasItsOwn(target: Element, frame: Element): boolean {
  if (target.closest(".board-view, .dock, .tabs-view, .over, .writing, .sheet-back, input, textarea, .comet-trigger-menu")) return true;
  for (let element: Element | null = target; element && element !== frame; element = element.parentElement) {
    if (element.scrollWidth > element.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(element).overflowX)) return true;
  }
  return false;
}

export function useDrawers(frame: RefObject<HTMLElement | null>, drawers: Drawers): void {
  const now = useRef(drawers); now.current = drawers;
  useEffect(() => {
    const app = frame.current;
    if (!app) return;
    let resting = 0;
    let held: { x: number; y: number; from: number; going: boolean; trail: Array<{ x: number; t: number }> } | null = null;
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      held = null;
      if (event.touches.length !== 1 || !(event.target instanceof Element) || hasItsOwn(event.target, app) || !(window.getSelection()?.isCollapsed ?? true)) return;
      const stage = app.querySelector(".stage");
      const moved = !now.current.wide && stage && typeof DOMMatrixReadOnly !== "undefined" ? new DOMMatrixReadOnly(getComputedStyle(stage).transform).m41 : 0;
      held = { x: touch.clientX, y: touch.clientY, from: moved, going: false, trail: [{ x: touch.clientX, t: event.timeStamp }] };
    };
    const move = (event: TouchEvent) => {
      if (!held) return;
      const touch = event.touches[0], dx = touch.clientX - held.x, dy = touch.clientY - held.y;
      if (!held.going) {
        if (Math.hypot(dx, dy) < 10) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.3) { held = null; return; }
        held.going = true;
        if (!now.current.wide) app.classList.add("is-dragging");
      }
      if (event.cancelable) event.preventDefault();
      held.trail = [...held.trail.slice(-4), { x: touch.clientX, t: event.timeStamp }];
      if (now.current.wide) return;
      const width = app.querySelector<HTMLElement>(".side.is-left")?.offsetWidth || 300;
      const least = now.current.shown.left || !now.current.right ? 0 : -width, most = now.current.shown.right ? 0 : width;
      const wanted = held.from + dx, kept = Math.max(least, Math.min(most, wanted));
      // Past its end a drawer gives a little, and no more.
      app.style.setProperty("--x", `${kept + (wanted - kept) * 0.12}px`);
      app.style.setProperty("--pulled", String(Math.abs(kept) / width));
    };
    const end = (event: TouchEvent) => {
      const was = held;
      held = null;
      if (!was?.going) return;
      app.classList.remove("is-dragging");
      app.style.removeProperty("--x"); app.style.removeProperty("--pulled");
      if (event.type === "touchcancel") return;
      const first = was.trail[0], last = was.trail[was.trail.length - 1], dx = last.x - was.x;
      const { shown, right, put, stand, wide } = now.current;
      if (wide) {
        if (Math.abs(dx) < 60) return;
        if (dx > 0) { if (shown.right) stand("right", false); else stand("left", true); }
        else if (shown.left) stand("left", false); else if (right) stand("right", true);
        return;
      }
      const width = app.querySelector<HTMLElement>(".side.is-left")?.offsetWidth || 300;
      const places = shown.left ? [0, width] : shown.right ? [0, -width] : right ? [0, width, -width] : [0, width];
      const rest = restingPlace(was.from + dx, (last.x - first.x) / Math.max(1, last.t - first.t), places);
      // It goes the rest of the way at the finger's speed: a flick is quick, a slow pull settles.
      const speed = (last.x - first.x) / Math.max(1, last.t - first.t);
      app.style.setProperty("--glide", `${Math.round(glideTime(rest - was.from - dx, speed))}ms cubic-bezier(.25,.8,.3,1)`);
      window.clearTimeout(resting);
      resting = window.setTimeout(() => app.style.removeProperty("--glide"), 420);
      const to = rest > 0 ? "left" : rest < 0 ? "right" : null;
      if (to !== (shown.left ? "left" : shown.right ? "right" : null)) feel("tick");
      put(to);
    };
    app.addEventListener("touchstart", start, { passive: true });
    app.addEventListener("touchmove", move, { passive: false });
    app.addEventListener("touchend", end); app.addEventListener("touchcancel", end);
    return () => { window.clearTimeout(resting); app.removeEventListener("touchstart", start); app.removeEventListener("touchmove", move); app.removeEventListener("touchend", end); app.removeEventListener("touchcancel", end); };
  }, [frame]);
}
