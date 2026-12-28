/**
 * Swiping along the bar at the bottom of a phone goes to the page beside this
 * one: it comes along with the finger, and goes on at its speed when the
 * finger lets go. After the last page there is nothing, and it gives only a little.
 */
import { useEffect, useRef, type RefObject } from "react";
import { glideTime, restingPlace } from "./drawers";
import { feel, whenReady } from "./motion";
import { moves } from "./settings";

interface Tabs { count: number; tab: number; /** Which of them is seen beside the page: -1, 1, or 0 for none. */ peek(side: number): void; go(tab: number): void }
/** How far the page goes along with a finger that went `dx`, where there is a page beside it or not. */
export const follow = (dx: number, width: number, there: boolean) => (there ? Math.max(-width, Math.min(width, dx)) : Math.sign(dx) * (Math.abs(dx) * width * 0.3) / (width + Math.abs(dx)));

export function useTabSwipe(frame: RefObject<HTMLElement | null>, tabs: Tabs): void {
  const now = useRef(tabs); now.current = tabs;
  useEffect(() => {
    const app = frame.current;
    if (!app) return;
    let held: { x: number; y: number; going: boolean; side: number; trail: Array<{ x: number; t: number }> } | null = null, resting = 0;
    const settle = () => { app.classList.remove("is-swiping", "is-settling"); app.style.removeProperty("--swipe"); now.current.peek(0); };
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      held = null;
      if (resting || event.touches.length !== 1 || !(event.target instanceof Element) || !event.target.closest(".dock")) return;
      held = { x: touch.clientX, y: touch.clientY, going: false, side: 0, trail: [{ x: touch.clientX, t: event.timeStamp }] };
    };
    const move = (event: TouchEvent) => {
      if (!held) return;
      const touch = event.touches[0], dx = touch.clientX - held.x;
      if (!held.going) {
        if (Math.hypot(dx, touch.clientY - held.y) < 10) return;
        if (Math.abs(dx) < Math.abs(touch.clientY - held.y)) { held = null; return; }
        held.going = true;
        app.classList.add("is-swiping");
      }
      if (event.cancelable) event.preventDefault();
      const { tab, count, peek } = now.current, side = dx < 0 ? 1 : -1, there = tab + side >= 0 && tab + side < count;
      if (side !== held.side) { held.side = side; peek(there ? side : 0); }
      held.trail = [...held.trail.slice(-4), { x: touch.clientX, t: event.timeStamp }];
      app.style.setProperty("--swipe", `${follow(dx, app.clientWidth, there)}px`);
    };
    const end = (event: TouchEvent) => {
      const was = held;
      held = null;
      if (!was?.going) return;
      const first = was.trail[0], last = was.trail[was.trail.length - 1], width = app.clientWidth || 390, { tab, count, go } = now.current, to = tab + was.side;
      const rest = event.type === "touchcancel" || to < 0 || to >= count ? 0 : restingPlace(last.x - was.x, (last.x - first.x) / Math.max(1, last.t - first.t), [0, -was.side * width]);
      const done = () => {
        resting = 0;
        // What was beside the page stays over it for a moment, until the page itself is there.
        const beside = rest && moves() && "animate" in app ? app.querySelector<HTMLElement>(".beside") : null, copy = beside?.cloneNode(true) as HTMLElement | undefined;
        if (copy) { copy.inert = true; copy.classList.add("is-leaving"); copy.style.cssText = "transform: none; left: 0"; beside!.parentElement!.append(copy); }
        if (rest) go(to);
        settle();
        // It goes once the page has read its file, not before.
        if (copy) window.setTimeout(() => whenReady(app, () => { copy.animate({ opacity: 0 }, { duration: 160, fill: "forwards" }).onfinish = () => copy.remove(); }), 30);
      };
      if (!moves()) { done(); return; }
      const time = Math.round(glideTime(rest - (last.x - was.x), (last.x - first.x) / Math.max(1, last.t - first.t)));
      if (rest) feel("tick");
      app.style.setProperty("--settle", `${time}ms`);
      app.classList.add("is-settling");
      app.style.setProperty("--swipe", `${rest}px`);
      resting = window.setTimeout(done, time);
    };
    app.addEventListener("touchstart", start, { passive: true });
    app.addEventListener("touchmove", move, { passive: false });
    app.addEventListener("touchend", end); app.addEventListener("touchcancel", end);
    return () => { window.clearTimeout(resting); app.removeEventListener("touchstart", start); app.removeEventListener("touchmove", move); app.removeEventListener("touchend", end); app.removeEventListener("touchcancel", end); };
  }, [frame]);
}
