/** Everything that is open, over the whole screen: each page as a card. The page shrinks into its card, and grows out of the one that is tapped. */
import { useLayoutEffect, useRef } from "react";
import { useApp } from "./App";
import { Icon } from "./icons";
import { Preview } from "./Preview";
import { moves } from "./settings";
import { routeIcon, routeTitle } from "./Tabs";
import { useOver } from "./ui";

export function TabsView({ close, onClose, onNew }: { close: (index: number) => void; onClose: () => void; onNew: () => void }) {
  const app = useApp();
  const { tabs, tab: now } = app.nav;
  const view = useRef<HTMLDivElement>(null), going = useRef(false);
  /** Let a card be the whole page, or stop being it. */
  const zoom = (index: number, out: boolean, then?: () => void) => {
    const all = view.current, card = all?.querySelectorAll<HTMLElement>(".tab-look")[index];
    if (!all || !card?.animate || !moves()) { then?.(); return; }
    const page = all.getBoundingClientRect(), at = card.getBoundingClientRect(), scale = page.width / at.width;
    const whole = { transform: `translate(${page.left - at.left}px, ${page.top - at.top}px) scale(${scale})`, borderRadius: "0px" }, small = { transform: "none", borderRadius: "18px" };
    // The card is as wide as the page then, but not as high: the rest of the page fades with what lies around it.
    card.classList.add("is-going");
    const timing = { duration: 320, easing: "cubic-bezier(.32,.72,.24,1)" };
    all.querySelectorAll<HTMLElement>(".tab-card:not(:has(.is-going)), .tabs-foot").forEach((other) => other.animate([{ opacity: out ? 1 : 0 }, { opacity: out ? 0 : 1 }], { ...timing, fill: out ? "forwards" : "none" }));
    const moving = card.animate(out ? [small, whole] : [whole, small], { ...timing, fill: out ? "forwards" : "none" });
    moving.onfinish = () => { card.classList.remove("is-going"); then?.(); };
  };
  useLayoutEffect(() => {
    const all = view.current, card = all?.querySelector<HTMLElement>(".tab-look");
    if (!all || !card) return;
    all.style.setProperty("--shrink", String(card.clientWidth / (all.clientWidth || 390) || 0.45));
    all.querySelectorAll(".tab-card")[now]?.scrollIntoView?.({ block: "center" });
    zoom(now, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const leave = (index: number) => { if (going.current) return; going.current = true; zoom(index, true, () => { onClose(); if (tabs[index]) app.open(tabs[index].route); }); };
  useOver(() => leave(now));
  return (
    <div ref={view} className="tabs-view" role="dialog" aria-modal="true" aria-label="Open pages">
      <div className="tabs-grid">
        {tabs.map((tab, index) => (
          <div key={tab.id} className={index === now ? "tab-card is-on" : "tab-card"}>
            <div className="tab-look"><div className="tab-page"><Preview route={tab.route} /></div></div>
            <span className="tab-card-title">{routeIcon(tab.route)}<strong>{routeTitle(tab.route)}</strong></span>
            <button type="button" className="tab-open" aria-label={routeTitle(tab.route)} aria-current={index === now ? "page" : undefined} onClick={() => leave(index)} />
            <button type="button" className="tab-close" aria-label={`Close ${routeTitle(tab.route)}`} onClick={() => close(index)}><span>{Icon.close()}</span></button>
          </div>
        ))}
      </div>
      <div className="tabs-foot">
        <button type="button" className="bar-button" aria-label="Open another page" onClick={onNew}>{Icon.plus()}</button>
        <span>{tabs.length === 1 ? "1 page" : `${tabs.length} pages`}</span>
        <button type="button" className="text-button is-strong" onClick={() => leave(now)}>Done</button>
      </div>
    </div>
  );
}
