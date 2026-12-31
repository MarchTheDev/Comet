/**
 * A wide surface seen through a small window: one finger moves across it (the
 * window simply scrolls), two fingers move it and make it larger and smaller around the
 * point between them. Used by the whiteboard and by the map of a workspace.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { keepPlace, readPlace } from "../../shared/ts/lastPlace";

export interface Box { left: number; top: number; right: number; bottom: number }
export const ZOOM_MOST = 2;
/** The zoom at which a box is seen whole in a view, with a little air around it; never larger than life, never smaller than `least`. */
export function zoomToFit(bounds: Box | null, view: { width: number; height: number }, least: number): number {
  if (!bounds) return 1;
  return Math.max(least, Math.min(1, view.width / (bounds.right - bounds.left + 48), view.height / (bounds.bottom - bounds.top + 48)));
}

/** The zoom a surface opens at: near enough to read, and the whole of it only when that fits. */
export const zoomToRead = (bounds: Box | null, view: { width: number; height: number }) => zoomToFit(bounds, view, 0.85);
/** What floats over the top of the view: the surface begins under it. */
const topOf = (element: Element | null | undefined) => (element ? Number.parseFloat(getComputedStyle(element).paddingTop) || 0 : 0);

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
  /** Bring one thing on it into sight, near enough to be written in. */
  show(box: Box): void;
  /** Where on the surface a point of the window is. */
  place(point: { clientX: number; clientY: number }): { x: number; y: number };
  least: number;
}

/** `ready` says the surface is there and can be seen (a page that is hidden has no size to fit to). With `name` it opens near enough to read, or as it was last looked at; without, everything is shown. */
export function useZoomView(bounds: Box | null, ready: boolean, least = 0.2, name = ""): ZoomView {
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const now = useRef(1);
  const [room, setRoom] = useState({ width: 360, height: 560 });
  const keep = useCallback((value: number) => Math.max(least, Math.min(ZOOM_MOST, value)), [least]);

  /**
   * The surface made larger or smaller around a point of the window, on the page itself and all at once. Fingers
   * report faster than the page is drawn anew, and a window moved a frame later loses the point between them.
   */
  const scale = useCallback((next: number, at?: { x: number; y: number }) => {
    const element = view.current, space = element?.querySelector<HTMLElement>(".board-space"), layer = space?.querySelector<HTMLElement>(".board-layer");
    const before = now.current, after = keep(next);
    if (!element || !space || !layer || after === before) return;
    const point = at ?? { x: element.clientWidth / 2, y: element.clientHeight / 2 };
    const world = { x: (element.scrollLeft + point.x) / before, y: (element.scrollTop + point.y - topOf(element)) / before };
    now.current = after;
    space.style.width = `${Math.max((Number.parseFloat(layer.style.width) || 0) * after, element.clientWidth)}px`;
    space.style.height = `${Math.max((Number.parseFloat(layer.style.height) || 0) * after, element.clientHeight)}px`;
    layer.style.transform = `scale(${after})`;
    element.scrollLeft = world.x * after - point.x;
    element.scrollTop = world.y * after - point.y + topOf(element);
  }, [keep]);
  const zoomTo = useCallback((next: number, at?: { x: number; y: number }) => { scale(next, at); setZoom(now.current); }, [scale]);

  const latest = useRef(bounds);
  latest.current = bounds;
  const fit = useCallback(() => {
    const element = view.current, box = latest.current;
    const next = zoomToFit(box, { width: element?.clientWidth || 360, height: (element?.clientHeight || 560) - topOf(element) }, least);
    now.current = next; setZoom(next);
    if (box) scrollTo.current({ left: (box.left - 24) * next, top: (box.top - 24) * next });
  }, [least]);
  /** The window is moved once the surface has its new size. */
  const scrollTo = useRef((to: { left: number; top: number }) => { requestAnimationFrame(() => { const element = view.current; if (element) { element.scrollLeft = Math.max(0, to.left); element.scrollTop = Math.max(0, to.top); } }); });
  const begin = useCallback(() => {
    const element = view.current, box = latest.current, last = readPlace(name);
    if (!name) { fit(); return; }
    const next = last?.zoom ? keep(last.zoom) : zoomToRead(box, { width: element?.clientWidth || 360, height: (element?.clientHeight || 560) - topOf(element) });
    now.current = next; setZoom(next);
    scrollTo.current(last ? { left: last.left ?? 0, top: last.top ?? 0 } : { left: ((box?.left ?? 0) - 16) * next, top: ((box?.top ?? 0) - 16) * next });
  }, [name, fit, keep]);
  const show = useCallback((box: Box) => {
    const wide = view.current?.clientWidth || 360, next = Math.max(Math.min(now.current, 1.4), Math.min(1.1, (wide - 32) / (box.right - box.left)), 0.6);
    now.current = next; setZoom(next);
    scrollTo.current({ left: ((box.left + box.right) / 2) * next - wide / 2, top: (box.top - 12) * next });
  }, []);
  const place = useCallback((point: { clientX: number; clientY: number }) => {
    const element = view.current, box = element?.getBoundingClientRect();
    return { x: (point.clientX - (box?.left ?? 0) + (element?.scrollLeft ?? 0)) / now.current, y: (point.clientY - (box?.top ?? 0) + (element?.scrollTop ?? 0) - topOf(element)) / now.current };
  }, []);

  // The size of the window, and everything in sight the first time there is something to see.
  const fitted = useRef(false);
  useLayoutEffect(() => {
    const element = view.current;
    if (!element || !ready) return;
    const measure = () => setRoom({ width: element.clientWidth || 360, height: element.clientHeight || 560 });
    measure();
    if (!fitted.current) { fitted.current = true; begin(); }
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, [ready, begin]);
  useEffect(() => {
    const element = view.current;
    if (!element || !ready || !name) return;
    const keepLook = () => { keepPlace(name, { zoom: now.current, left: element.scrollLeft, top: element.scrollTop }); };
    element.addEventListener("scroll", keepLook, { passive: true });
    return () => element.removeEventListener("scroll", keepLook);
  }, [ready, name]);

  useEffect(() => {
    const element = view.current;
    if (!element || !ready) return;
    let from: { span: number; zoom: number } | null = null, middle = { x: 0, y: 0 };
    const middleOf = (event: TouchEvent) => { const box = element.getBoundingClientRect(); return { x: (event.touches[0].clientX + event.touches[1].clientX) / 2 - box.left, y: (event.touches[0].clientY + event.touches[1].clientY) / 2 - box.top }; };
    const span = (event: TouchEvent) => Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY);
    const start = (event: TouchEvent) => {
      from = event.touches.length === 2 ? { span: span(event) || 1, zoom: now.current } : null;
      if (!from) return;
      middle = middleOf(event);
      // A first finger may already be scrolling the window: it must not go on doing so under the pinch.
      element.style.overflow = "hidden";
    };
    const move = (event: TouchEvent) => {
      if (!from || event.touches.length !== 2) return;
      event.preventDefault();
      // The surface goes along with the two fingers as well as growing between them.
      const next = middleOf(event);
      element.scrollLeft += middle.x - next.x; element.scrollTop += middle.y - next.y;
      middle = next;
      scale(from.zoom * (span(event) / from.span), next);
    };
    // The page is drawn for the new size once, when the fingers are done.
    const end = () => { if (!from) return; from = null; element.style.overflow = ""; setZoom(now.current); };
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end); element.addEventListener("touchcancel", end);
    return () => { element.removeEventListener("touchstart", start); element.removeEventListener("touchmove", move); element.removeEventListener("touchend", end); element.removeEventListener("touchcancel", end); };
  }, [scale, ready]);

  return { view, zoom, now, room, zoomTo, fit, show, place, least };
}
