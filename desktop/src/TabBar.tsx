import { useEffect, useLayoutEffect, useRef } from "react";
import { LayoutGrid, Plus, X } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { motionAllowed } from "./utils/useGlide";
import type { Entry } from "./utils/vault";

export interface TabItem { id: number; title: string; /** The file or folder it shows; none for a page such as All files. */ entry?: Entry }

/** The open tabs. It is only seen with two or more: one tab is just the window. */
export function TabBar({ hidden, tabs, active, onSelect, onClose, onNew, onMove }: { hidden: boolean; tabs: TabItem[]; active: number; onSelect: (id: number) => void; onClose: (id: number) => void; onNew: () => void; onMove: (id: number, onto: number) => void }) {
  const dragged = useRef<number | null>(null), bar = useRef<HTMLDivElement>(null);
  useEffect(() => { bar.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [active, tabs.length]);
  // Tabs glide to their new place when one is opened, closed or moved, and a new one grows in.
  const places = useRef(new Map<number, number>());
  useLayoutEffect(() => {
    const was = places.current, now = new Map<number, number>();
    const changed = [...was.keys()].join() !== tabs.map((tab) => tab.id).join();
    bar.current?.querySelectorAll<HTMLElement>(".tab-bar-tab").forEach((tab, index) => {
      const id = tabs[index].id, from = was.get(id), at = tab.offsetLeft;
      now.set(id, at);
      if (!changed || !was.size || from === at || !motionAllowed()) return;
      tab.animate(from === undefined ? [{ opacity: 0, transform: "scale(.85)" }, {}] : [{ transform: `translateX(${from - at}px)` }, {}], { duration: 200, easing: "cubic-bezier(.2, 0, 0, 1)" });
    });
    places.current = now;
  });
  return <div className={`tab-bar${hidden ? " is-hidden" : ""}`} inert={hidden} ref={bar} role="tablist" aria-label="Open tabs">
    {tabs.map((tab) => <div key={tab.id} className={`tab-bar-tab${tab.id === active ? " is-active" : ""}`} draggable
      onDragStart={(event) => { dragged.current = tab.id; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-comet-tab", String(tab.id)); }}
      onDragOver={(event) => { if (dragged.current === null) return; event.preventDefault(); if (dragged.current !== tab.id && !event.currentTarget.getAnimations().length) onMove(dragged.current, tab.id); }}
      onDragEnd={() => { dragged.current = null; }}
      onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
      onAuxClick={(event) => { if (event.button === 1) onClose(tab.id); }}>
      <button type="button" role="tab" aria-selected={tab.id === active} title={tab.title} onClick={() => onSelect(tab.id)}>{tab.entry ? <FileIcon entry={tab.entry} size={14} /> : <LayoutGrid size={14} />}<span>{tab.title}</span></button>
      <button type="button" className="tab-bar-close" aria-label={`Close ${tab.title}`} title="Close tab" onClick={() => onClose(tab.id)}><X size={13} /></button>
    </div>)}
    <button type="button" className="icon-button tab-bar-new" aria-label="New tab" title="New tab" onClick={onNew}><Plus size={15} /></button>
  </div>;
}
