import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motionAllowed } from "./utils/useGlide";

/** What a folder holds: it unrolls when opened and rolls up when closed, and only then leaves the page. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), was = useRef(open), rolling = useRef<Animation | null>(null);
  const [kept, setKept] = useState(open);
  useLayoutEffect(() => {
    const element = box.current;
    if (was.current === open) return;
    was.current = open;
    // Pressed again halfway: it turns back from where it is.
    const from = rolling.current ? element?.offsetHeight ?? 0 : null;
    rolling.current?.cancel(); rolling.current = null;
    if (!element || !motionAllowed()) { setKept(open); return; }
    setKept(true);
    const full = element.scrollHeight, start = from ?? (open ? 0 : full);
    const at = (height: number) => ({ height: `${height}px`, opacity: full ? height / full : 1, overflow: "hidden" });
    const roll = element.animate([at(start), at(open ? full : 0)], { duration: Math.min(320, 160 + full / 4), easing: "cubic-bezier(.2, 0, 0, 1)", fill: open ? "none" : "forwards" });
    rolling.current = roll;
    roll.onfinish = () => { rolling.current = null; if (!open) setKept(false); };
  }, [open]);
  return open || kept ? <div ref={box} inert={!open}>{children}</div> : null;
}
