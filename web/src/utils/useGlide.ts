import { useEffect, useRef, useState } from "react";

export interface GlidePoint {
  x: number;
  y: number;
}

/** Whether this window asks for movement to be shown. Unknown counts as no. */
export function motionAllowed(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (typeof window.requestAnimationFrame !== "function") return false;
  try {
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Points that glide to where they belong instead of jumping there.
 *
 * `target` says where each point should be. What comes back is where each is
 * drawn now: on its way to the target, a little closer every frame. A point
 * that is new starts from the point `originOf` names (a folder's contents
 * unfold out of the folder), or in place when there is none.
 *
 * `instant` is for direct manipulation: while something is being dragged the
 * drawing must stay under the pointer, so nothing is eased.
 */
export function useGlidingPoints(
  target: Map<string, GlidePoint>,
  options: { enabled: boolean; instant: boolean; originOf?: (key: string) => string | undefined },
): Map<string, GlidePoint> {
  const shown = useRef(new Map<string, GlidePoint>());
  const targetRef = useRef(target);
  targetRef.current = target;
  const frame = useRef<number | null>(null);
  const last = useRef(0);
  const [, redraw] = useState(0);
  const live = options.enabled && !options.instant;

  if (!live) {
    shown.current = new Map(target);
  } else {
    for (const key of [...shown.current.keys()]) if (!target.has(key)) shown.current.delete(key);
    for (const [key, point] of target) {
      if (shown.current.has(key)) continue;
      const origin = options.originOf?.(key);
      const from = (origin !== undefined && shown.current.get(origin)) || point;
      shown.current.set(key, { x: from.x, y: from.y });
    }
  }

  let unsettled = false;
  if (live) {
    for (const [key, point] of target) {
      const at = shown.current.get(key)!;
      if (Math.abs(at.x - point.x) > 0.3 || Math.abs(at.y - point.y) > 0.3) {
        unsettled = true;
        break;
      }
    }
  }

  useEffect(() => {
    if (!live || !unsettled || frame.current !== null) return;
    last.current = 0;
    const step = (now: number) => {
      const elapsed = last.current ? Math.min(400, now - last.current) : 16;
      last.current = now;
      // Paced by the clock, not by frames: about a third of a second to arrive,
      // on a slow machine too, where it simply takes fewer and larger steps.
      const pull = 1 - Math.exp(-elapsed / 85);
      let moving = false;
      for (const [key, point] of targetRef.current) {
        const at = shown.current.get(key);
        if (!at) continue;
        const dx = point.x - at.x;
        const dy = point.y - at.y;
        if (Math.abs(dx) > 0.3 || Math.abs(dy) > 0.3) {
          at.x += dx * pull;
          at.y += dy * pull;
          moving = true;
        } else {
          at.x = point.x;
          at.y = point.y;
        }
      }
      redraw((n) => (n + 1) % 1_000_000);
      frame.current = moving ? window.requestAnimationFrame(step) : null;
    };
    frame.current = window.requestAnimationFrame(step);
  });

  useEffect(
    () => () => {
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
      frame.current = null;
    },
    [],
  );

  if (!live && frame.current !== null) {
    window.cancelAnimationFrame(frame.current);
    frame.current = null;
  }

  return live ? shown.current : target;
}
