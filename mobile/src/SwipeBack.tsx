/**
 * Going back by swiping in from the left edge of the screen, as a phone's own
 * apps do. A thin strip lies along that edge; a finger that starts on it and
 * moves right draws an arrow out, and letting go far enough goes one step
 * back. A tap on the strip is handed to whatever lies under it, so nothing at
 * the edge is harder to press. (On Android the system's own back gesture and
 * button do the same; they reach the app through the window's history.)
 */
import { useRef, useState } from "react";
import { Icon } from "./icons";

/** How far the finger has to travel for the swipe to count. */
export const SWIPE_FAR_ENOUGH = 64;

export function SwipeBack({ onBack }: { onBack: () => void }) {
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const [pull, setPull] = useState<{ far: number; y: number } | null>(null);
  const done = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const held = drag.current;
    if (!held || held.id !== event.pointerId) return;
    drag.current = null;
    setPull(null);
    const strip = event.currentTarget;
    if (cancelled) return;
    const dx = event.clientX - held.x, dy = event.clientY - held.y;
    if (held.moved) { if (dx >= SWIPE_FAR_ENOUGH && dx > Math.abs(dy)) onBack(); return; }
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
        onPointerDown={(event) => { drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }; try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the swipe still works while the finger stays on the strip */ } }}
        onPointerMove={(event) => {
          const held = drag.current;
          if (!held || held.id !== event.pointerId || event.pointerType === "mouse") return;
          const dx = event.clientX - held.x, dy = event.clientY - held.y;
          if (Math.abs(dx) > 8 || Math.abs(dy) > 8) held.moved = true;
          setPull(dx > 8 ? { far: dx, y: held.y } : null);
        }}
        onPointerUp={(event) => done(event, false)} onPointerCancel={(event) => done(event, true)} />
      {pull ? <div className={pull.far >= SWIPE_FAR_ENOUGH ? "swipe-hint is-ready" : "swipe-hint"} aria-hidden="true" style={{ top: pull.y, transform: `translate(${Math.min(pull.far, 110) * 0.45 - 30}px, -50%)`, opacity: Math.min(1, pull.far / SWIPE_FAR_ENOUGH) }}>{Icon.back()}</div> : null}
    </>
  );
}
