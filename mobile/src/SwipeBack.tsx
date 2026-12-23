/**
 * Going back by swiping in from the left edge of the screen, as a phone's own
 * apps do. A thin strip lies along that edge; a finger that starts on it and
 * moves right pulls the page being looked at along with it — the page follows
 * the finger — and letting go far enough goes one step back, while letting
 * go early settles the page where it was. A tap on the strip is handed to
 * whatever lies under it, so nothing at the edge is harder to press. (On
 * Android the system's own back gesture and button do the same; they reach
 * the app through the window's history.)
 *
 * The page follows the finger through one CSS custom property on the app
 * frame (`--swipe-pull`, read by `.pane-detail` in styles.css), so this file
 * never reaches into React's tree: it only moves a number the stylesheet
 * already knows how to use.
 */
import { useRef, useState } from "react";
import { Icon } from "./icons";

/** How far the finger has to travel for the swipe to count. */
export const SWIPE_FAR_ENOUGH = 64;

/** How far the page itself travels, however far the finger goes. */
const PAGE_TRAVEL = 160;

export function SwipeBack({ onBack }: { onBack: () => void }) {
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; frame: HTMLElement | null } | null>(null);
  const [pull, setPull] = useState<{ far: number; y: number } | null>(null);

  const frameOf = (element: HTMLElement): HTMLElement | null =>
    element.closest<HTMLElement>(".app");

  /** Let the page settle back where it was (the stylesheet transitions the change). */
  const settle = (frame: HTMLElement | null) => {
    if (!frame) return;
    frame.style.removeProperty("--swipe-pull");
    frame.classList.remove("is-swiping");
  };

  const done = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const held = drag.current;
    if (!held || held.id !== event.pointerId) return;
    drag.current = null;
    setPull(null);
    settle(held.frame);
    const strip = event.currentTarget;
    if (cancelled) return;
    const dx = event.clientX - held.x, dy = event.clientY - held.y;
    if (held.moved) {
      if (dx >= SWIPE_FAR_ENOUGH && dx > Math.abs(dy)) {
        try { navigator.vibrate?.(8); } catch { /* a buzz is a nicety, never a requirement */ }
        onBack();
      }
      return;
    }
    // A tap: it was meant for what lies under the strip.
    strip.style.pointerEvents = "none";
    const under = document.elementFromPoint(event.clientX, event.clientY);
    strip.style.pointerEvents = "";
    if (!(under instanceof HTMLElement)) return;
    const field = under.closest<HTMLElement>("input, textarea, select, [contenteditable='true']");
    if (field) field.focus(); else under.click();
  };

  return (
    <>
      <div className="swipe-edge" aria-hidden="true"
        onPointerDown={(event) => {
          const frame = frameOf(event.currentTarget);
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, frame };
          if (frame) frame.classList.add("is-swiping");
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the swipe still works while the finger stays on the strip */ }
        }}
        onPointerMove={(event) => {
          const held = drag.current;
          if (!held || held.id !== event.pointerId || event.pointerType === "mouse") return;
          const dx = event.clientX - held.x, dy = event.clientY - held.y;
          if (Math.abs(dx) > 8 || Math.abs(dy) > 8) held.moved = true;
          if (dx > 8 && held.frame) {
            held.frame.style.setProperty("--swipe-pull", `${Math.min(dx, PAGE_TRAVEL)}px`);
          }
          setPull(dx > 8 ? { far: dx, y: held.y } : null);
        }}
        onPointerUp={(event) => done(event, false)} onPointerCancel={(event) => done(event, true)} />
      {pull ? <div className={pull.far >= SWIPE_FAR_ENOUGH ? "swipe-hint is-ready" : "swipe-hint"} aria-hidden="true" style={{ top: pull.y, transform: `translate(${Math.min(pull.far, 110) * 0.45 - 30}px, -50%)`, opacity: Math.min(1, pull.far / SWIPE_FAR_ENOUGH) }}>{Icon.back()}</div> : null}
    </>
  );
}
