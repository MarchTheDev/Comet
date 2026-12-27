/**
 * The drawers at the sides, moved with a finger. On a phone the page and the
 * drawer follow the finger from the first move and go on at its speed when it
 * lets go, and either can be caught on its way. On a tablet, where a drawer
 * stands beside the page, a swipe only puts it there or away.
 *
 * On a phone, a swipe that begins at the left edge goes back instead, where
 * there is a way back: this page goes off with the finger, and the one before
 * it is seen under it.
 */
import { useEffect, useRef, type RefObject } from "react";
import { feel, leaveBehind } from "./motion";
import { moves } from "./settings";

export type Side = "left" | "right";
interface Drawers { wide: boolean; shown: Record<Side, boolean>; /** There is something to show at the right. */ right: boolean; /** On a phone: pull this one in, or put away the one that is. */ put(side: Side | null): void; /** On a tablet: stand it beside the page, or away. */ stand(side: Side, on: boolean): void; /** There is a page to go back to. */ back: boolean; /** Have it seen under this one, or no longer. */ peek(on: boolean): void; goBack(): void; /** A file is open: a swipe from the left edge that brings the drawer is the way back off it. */ away?(): void }
/** A finger that goes down this near to the edge means to go back. */
const EDGE = 28;

/** Where a drawer comes to rest: `at` and the places in px, `speed` in px a millisecond. */
export function restingPlace(at: number, speed: number, places: readonly number[]): number {
  const going = at + speed * 180;
  return places.reduce((best, place) => (Math.abs(place - going) < Math.abs(best - going) ? place : best));
}
/** How long, in ms, something takes for the `left` px that are left when it is let go at `speed` px a ms: as long as it needs at that speed, within reason. */
export const glideTime = (left: number, speed: number) => (left * speed > 0 ? Math.max(160, Math.min(380, (Math.abs(left) / Math.abs(speed)) * 2.6)) : 340);
/** Something under the finger that moves sideways itself, or is worked with a finger. */
function hasItsOwn(target: Element, frame: Element): boolean {
  if (target.closest(".board-view, .dock, .tabs-view, .over, .writing, [data-own-swipe], .note-pdf, .comet-mindmap, .sheet-back, input, textarea, .comet-trigger-menu")) return true;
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
    let resting = 0, leaving = 0;
    let held: { x: number; y: number; from: number; back: boolean; edge: boolean; going: boolean; trail: Array<{ x: number; t: number }> } | null = null;
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      held = null;
      if (leaving || event.touches.length !== 1 || !(event.target instanceof Element)) return;
      const { wide, shown } = now.current;
      const back = !wide && now.current.back && !shown.left && !shown.right && touch.clientX <= EDGE && !event.target.closest(".dock, .tabs-view, .over, .sheet-back");
      const edge = !wide && !!now.current.away && !shown.left && !shown.right && touch.clientX <= EDGE && !event.target.closest(".dock, .tabs-view, .over, .sheet-back");
      if ((!back && !edge && hasItsOwn(event.target, app)) || !(window.getSelection()?.isCollapsed ?? true)) return;
      const stage = app.querySelector(".stage");
      const moved = !now.current.wide && stage && typeof DOMMatrixReadOnly !== "undefined" ? new DOMMatrixReadOnly(getComputedStyle(stage).transform).m41 : 0;
      held = { x: touch.clientX, y: touch.clientY, from: moved, back, edge, going: false, trail: [{ x: touch.clientX, t: event.timeStamp }] };
    };
    const move = (event: TouchEvent) => {
      if (!held) return;
      const touch = event.touches[0], dx = touch.clientX - held.x, dy = touch.clientY - held.y;
      if (!held.going) {
        if (Math.hypot(dx, dy) < 10) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.3) { held = null; return; }
        if (held.back && dx < 0) { held = null; return; }
        held.going = true;
        if (held.back) { app.classList.add("is-going-back"); now.current.peek(true); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }
        else if (!now.current.wide) app.classList.add("is-dragging");
      }
      if (event.cancelable) event.preventDefault();
      held.trail = [...held.trail.slice(-4), { x: touch.clientX, t: event.timeStamp }];
      if (held.back) { app.style.setProperty("--swipe", `${Math.max(0, dx)}px`); return; }
      if (now.current.wide) return;
      const width = app.querySelector<HTMLElement>(".side.is-left")?.offsetWidth || 300;
      const least = now.current.shown.left || !now.current.right ? 0 : -width, most = now.current.shown.right ? 0 : width;
      const wanted = held.from + dx, kept = Math.max(least, Math.min(most, wanted));
      // Past its end a drawer gives a little, and no more.
      app.style.setProperty("--x", `${kept + (wanted - kept) * 0.12}px`);
      app.style.setProperty("--pulled", String(Math.abs(kept) / width));
    };
    /** The page that was pulled goes the rest of the way at the finger's speed, or comes back. */
    const letGo = (was: NonNullable<typeof held>, stopped: boolean) => {
      const first = was.trail[0], last = was.trail[was.trail.length - 1], width = app.clientWidth || 390, at = Math.max(0, last.x - was.x), speed = (last.x - first.x) / Math.max(1, last.t - first.t);
      const rest = stopped ? 0 : restingPlace(at, speed, [0, width]);
      const done = () => {
        leaving = 0;
        // What was seen under the page stays for a moment, until the page itself is there.
        const under = rest ? app.querySelector<HTMLElement>(".beside.is-under") : null;
        if (under?.parentElement) leaveBehind(under, under.parentElement, { opacity: [1, 1, 0], offset: [0, 0.4, 1] }, 300);
        if (rest) now.current.goBack();
        app.classList.remove("is-going-back", "is-settling"); app.style.removeProperty("--swipe"); now.current.peek(false);
      };
      if (rest) feel("tick");
      if (!moves()) { done(); return; }
      const time = Math.round(glideTime(rest - at, speed));
      app.style.setProperty("--settle", `${time}ms`);
      app.classList.add("is-settling");
      app.style.setProperty("--swipe", `${rest}px`);
      leaving = window.setTimeout(done, time);
    };
    const end = (event: TouchEvent) => {
      const was = held;
      held = null;
      if (!was?.going) return;
      if (was.back) { letGo(was, event.type === "touchcancel"); return; }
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
      if (was.edge && to === "left") now.current.away?.();
    };
    app.addEventListener("touchstart", start, { passive: true });
    app.addEventListener("touchmove", move, { passive: false });
    app.addEventListener("touchend", end); app.addEventListener("touchcancel", end);
    return () => { window.clearTimeout(resting); window.clearTimeout(leaving); app.removeEventListener("touchstart", start); app.removeEventListener("touchmove", move); app.removeEventListener("touchend", end); app.removeEventListener("touchcancel", end); };
  }, [frame]);
}
