/**
 * A wide surface seen through a small window: one finger moves across it (the
 * window simply scrolls), two fingers move it and make it larger and smaller around the
 * point between them. Used by the whiteboard and by the map of a workspace.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface Box { left: number; top: number; right: number; bottom: number }
export const ZOOM_MOST = 2;
/** The zoom at which a box is seen whole in a view, with a little air around it; never larger than life, never smaller than `least`. */
export function zoomToFit(bounds: Box | null, view: { width: number; height: number }, least: number): number {
  if (!bounds) return 1;
  return Math.max(least, Math.min(1, view.width / (bounds.right - bounds.left + 48), view.height / (bounds.bottom - bounds.top + 48)));
}

export interface ZoomView {
  view: RefObject<HTMLDivElement | null>;
  zoom: number;
  /** The zoom as it is right now, for handlers that outlive a render. */
  now: { current: number };
  /** The size of the window. */
  room: { width: number; height: number };
  zoomTo(next: number, at?: { x: number; y: number }): void;
  /** Show everything. */
  fit(): void;
  least: number;
}

/** `ready` says the surface is there and can be seen (a page that is hidden has no size to fit to). */
export function useZoomView(bounds: Box | null, ready: boolean, least = 0.2): ZoomView {
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const now = useRef(1);
  const [room, setRoom] = useState({ width: 360, height: 560 });
  const keep = useCallback((value: number) => Math.max(least, Math.min(ZOOM_MOST, value)), [least]);

  const zoomTo = useCallback((next: number, at?: { x: number; y: number }) => {
    const element = view.current, before = now.current, after = keep(next);
    if (after === before) return;
    const point = at ?? { x: (element?.clientWidth ?? 0) / 2, y: (element?.clientHeight ?? 0) / 2 };
    const world = { x: ((element?.scrollLeft ?? 0) + point.x) / before, y: ((element?.scrollTop ?? 0) + point.y) / before };
    now.current = after;
    setZoom(after);
    // The window is moved once the surface has its new size, so the point stays under the fingers.
    requestAnimationFrame(() => { if (element) { element.scrollLeft = world.x * after - point.x; element.scrollTop = world.y * after - point.y; } });
  }, [keep]);

  const latest = useRef(bounds);
  latest.current = bounds;
  const fit = useCallback(() => {
    const element = view.current, box = latest.current;
    const next = zoomToFit(box, { width: element?.clientWidth || 360, height: element?.clientHeight || 560 }, least);
    now.current = next; setZoom(next);
    requestAnimationFrame(() => { if (element && box) { element.scrollLeft = Math.max(0, (box.left - 24) * next); element.scrollTop = Math.max(0, (box.top - 24) * next); } });
  }, [least]);

  // The size of the window, and everything in sight the first time there is something to see.
  const fitted = useRef(false);
  useLayoutEffect(() => {
    const element = view.current;
    if (!element || !ready) return;
    const measure = () => setRoom({ width: element.clientWidth || 360, height: element.clientHeight || 560 });
    measure();
    if (!fitted.current) { fitted.current = true; fit(); }
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, [ready, fit]);

  useEffect(() => {
    const element = view.current;
    if (!element || !ready) return;
    let from: { span: number; zoom: number } | null = null, middle = { x: 0, y: 0 };
    const middleOf = (event: TouchEvent) => { const box = element.getBoundingClientRect(); return { x: (event.touches[0].clientX + event.touches[1].clientX) / 2 - box.left, y: (event.touches[0].clientY + event.touches[1].clientY) / 2 - box.top }; };
    const span = (event: TouchEvent) => Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY);
    const start = (event: TouchEvent) => { from = event.touches.length === 2 ? { span: span(event) || 1, zoom: now.current } : null; if (from) middle = middleOf(event); };
    const move = (event: TouchEvent) => {
      if (!from || event.touches.length !== 2) return;
      event.preventDefault();
      // The surface goes along with the two fingers as well as growing between them.
      const next = middleOf(event);
      element.scrollLeft += middle.x - next.x; element.scrollTop += middle.y - next.y;
      middle = next;
      zoomTo(from.zoom * (span(event) / from.span), next);
    };
    const end = () => { from = null; };
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end); element.addEventListener("touchcancel", end);
    return () => { element.removeEventListener("touchstart", start); element.removeEventListener("touchmove", move); element.removeEventListener("touchend", end); element.removeEventListener("touchcancel", end); };
  }, [zoomTo, ready]);

  return { view, zoom, now, room, zoomTo, fit, least };
}
