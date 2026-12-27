import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LayoutGrid, Plus, X } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { motionAllowed } from "./utils/useGlide";
import type { Entry } from "./utils/vault";

export interface TabItem { id: number; title: string; /** The file or folder it shows; none for a page such as All files. */ entry?: Entry }

const GLIDE = { duration: 240, easing: "cubic-bezier(.2, 0, 0, 1)" };
/** A tab with no width, and without the gap beside it. */
const NOTHING = { flexBasis: "0px", minWidth: "0px", marginRight: "-4px", borderWidth: "0px", opacity: 0, overflow: "hidden" };

/** The open tabs. It is only seen with two or more: one tab is just the window. */
export function TabBar({ hidden, tabs, active, onSelect, onClose, onNew, onMove }: { hidden: boolean; tabs: TabItem[]; active: number; onSelect: (id: number) => void; onClose: (id: number) => void; onNew: () => void; onMove: (id: number, onto: number) => void }) {
  const dragged = useRef<number | null>(null), bar = useRef<HTMLDivElement>(null);
  const show = () => bar.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  useEffect(() => { show(); }, [active, tabs.length]);
  // A new tab grows from nothing and a closed one shrinks to it, so the ones beside give way or take the room little by little.
  const before = useRef(tabs), places = useRef<Map<number, number> | null>(null);
  const [closing, setClosing] = useState<{ tab: TabItem; at: number }[]>([]);
  const elementOf = (id: number | string) => bar.current?.querySelector<HTMLElement>(`[data-tab="${id}"]`);
  useLayoutEffect(() => {
    const was = before.current, moved = places.current;
    before.current = tabs; places.current = null;
    if (!motionAllowed()) return;
    const gone = was.flatMap((tab, at) => tabs.some((item) => item.id === tab.id) ? [] : [{ tab, at }]);
    if (gone.length) setClosing((items) => [...items, ...gone]);
    for (const { id } of tabs) {
      const from = moved?.get(id), element = elementOf(id);
      if (!was.some((tab) => tab.id === id)) element?.animate([NOTHING, { overflow: "hidden" }], GLIDE).finished.then(show, () => undefined);
      else if (from !== undefined && element && from !== element.offsetLeft) element.animate([{ transform: `translateX(${from - element.offsetLeft}px)` }, {}], GLIDE);
    }
  }, [tabs]);
  useLayoutEffect(() => {
    for (const { tab } of closing) {
      const element = elementOf(`closed-${tab.id}`);
      if (!element || element.getAnimations().length) continue;
      element.animate([{ overflow: "hidden" }, NOTHING], { ...GLIDE, fill: "forwards" }).onfinish = () => setClosing((items) => items.filter((item) => item.tab !== tab));
    }
  }, [closing]);
  const move = (id: number, onto: number) => { places.current = new Map(tabs.map((tab) => [tab.id, elementOf(tab.id)?.offsetLeft ?? 0])); onMove(id, onto); };
  const face = (tab: TabItem) => <>{tab.entry ? <FileIcon entry={tab.entry} size={14} /> : <LayoutGrid size={14} />}<span>{tab.title}</span></>;
  const shown: ReactNode[] = tabs.map((tab) => <div key={tab.id} data-tab={tab.id} className={`tab-bar-tab${tab.id === active ? " is-active" : ""}`} draggable
    onDragStart={(event) => { dragged.current = tab.id; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-comet-tab", String(tab.id)); }}
    onDragOver={(event) => { if (dragged.current === null) return; event.preventDefault(); if (dragged.current !== tab.id && !event.currentTarget.getAnimations().length) move(dragged.current, tab.id); }}
    onDragEnd={() => { dragged.current = null; }}
    onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
    onAuxClick={(event) => { if (event.button === 1) onClose(tab.id); }}>
    <button type="button" role="tab" aria-selected={tab.id === active} title={tab.title} onClick={() => onSelect(tab.id)}>{face(tab)}</button>
    <button type="button" className="tab-bar-close" aria-label={`Close ${tab.title}`} title="Close tab" onClick={() => onClose(tab.id)}><X size={13} /></button>
  </div>);
  for (const { tab, at } of closing) shown.splice(at, 0, <div key={`closed-${tab.id}`} data-tab={`closed-${tab.id}`} className="tab-bar-tab" aria-hidden inert><button type="button" tabIndex={-1}>{face(tab)}</button></div>);
  return <div className={`tab-bar${hidden ? " is-hidden" : ""}`} inert={hidden} ref={bar} role="tablist" aria-label="Open tabs">
    {shown}
    <button type="button" className="icon-button tab-bar-new" aria-label="New tab" title="New tab" onClick={onNew}><Plus size={15} /></button>
  </div>;
}
