/** Everything that is open, over the whole screen: each page as a card. The page shrinks into its card, and grows out of the one that is tapped. A card pulled to the side is closed; one that is held says what else can be done. */
import { useLayoutEffect, useRef, useState } from "react";
import { useApp } from "./App";
import { restingPlace } from "./drawers";
import { Icon, More as Art } from "./icons";
import { EASE, feel, leaveBehind, useGlide } from "./motion";
import type { Place } from "./nav";
import { Preview } from "./Preview";
import { moves } from "./settings";
import { routeIcon, routeTitle } from "./Tabs";
import { ChoiceSheet, useHold, useOver } from "./ui";

function Card({ tab, on, open, more, close }: { tab: Place; on: boolean; open: () => void; more: () => void; close: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const pulled = useRef<{ x: number; y: number; going: boolean; trail: Array<{ x: number; t: number }> } | null>(null);
  /** The tap that ends a pull is not a tap on the card. */
  const wasPulled = useRef(false);
  const hold = useHold(more, () => { if (!wasPulled.current) open(); });
  const start = (event: React.TouchEvent) => { const touch = event.touches[0]; wasPulled.current = false; pulled.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, going: false, trail: [] } : null; };
  const move = (event: React.TouchEvent) => {
    const held = pulled.current, touch = event.touches[0], box = card.current;
    if (!held || !box) return;
    const dx = touch.clientX - held.x;
    if (!held.going) {
      if (Math.hypot(dx, touch.clientY - held.y) < 10) return;
      if (Math.abs(dx) < Math.abs(touch.clientY - held.y)) { pulled.current = null; return; }
      held.going = true; wasPulled.current = true;
    }
    held.trail = [...held.trail.slice(-4), { x: touch.clientX, t: event.timeStamp }];
    Object.assign(box.style, { transition: "none", zIndex: "2", transform: `translateX(${dx}px)`, opacity: String(1 - Math.min(0.6, Math.abs(dx) / (box.offsetWidth * 2))) });
  };
  const end = (event: React.TouchEvent) => {
    const held = pulled.current, box = card.current;
    pulled.current = null;
    if (!held?.trail.length || !box) return;
    const first = held.trail[0], last = held.trail[held.trail.length - 1], width = box.offsetWidth;
    const rest = event.type === "touchcancel" ? 0 : restingPlace(last.x - held.x, (last.x - first.x) / Math.max(1, last.t - first.t), [0, width, -width]);
    if (rest) { feel("tick"); leaveBehind(box, box.parentElement!, { transform: `translateX(${Math.sign(rest) * width * 2}px)`, opacity: 0 }, 220)?.style.setProperty("inset", `${box.offsetTop}px auto auto ${box.offsetLeft}px`); close(); return; }
    Object.assign(box.style, { transition: `transform .3s ${EASE}, opacity .3s`, transform: "", opacity: "", zIndex: "" });
  };
  return (
    <div ref={card} data-key={tab.id} className={on ? "tab-card is-on" : "tab-card"} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
      <div className="tab-look"><div className="tab-page"><Preview route={tab.route} /></div></div>
      <span className="tab-card-title">{routeIcon(tab.route)}<strong>{routeTitle(tab.route)}</strong></span>
      <button type="button" className="tab-open" aria-label={routeTitle(tab.route)} aria-current={on ? "page" : undefined} {...hold} />
      <button type="button" className="tab-close" aria-label={`Close ${routeTitle(tab.route)}`} onClick={close}><span>{Icon.close()}</span></button>
    </div>
  );
}

export function TabsView({ close, onClose, onNew }: { close: (index: number) => void; onClose: () => void; onNew: () => void }) {
  const app = useApp();
  const { tabs, tab: now } = app.nav;
  const view = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), going = useRef(false);
  const [held, setHeld] = useState<number | null>(null);
  useGlide(grid, tabs);
  /** Let a card be the whole page, or stop being it. */
  const zoom = (index: number, out: boolean, then?: () => void) => {
    const all = view.current, card = all?.querySelectorAll<HTMLElement>(".tab-look")[index];
    if (!all || !card?.animate || !moves()) { then?.(); return; }
    const page = all.getBoundingClientRect(), at = card.getBoundingClientRect(), scale = page.width / at.width;
    // A card shows the top of its page. While it moves it is as high as the whole page, and only cut to the card's size,
    // so the rest of the page is there all the way and not only once it has arrived. The margin keeps the other cards still.
    const tall = page.height / scale, more = Math.max(0, tall - at.height);
    const whole = { transform: `translate(${page.left - at.left}px, ${page.top - at.top}px) scale(${scale})`, clipPath: "inset(0px 0px 0px 0px round 0px)" }, small = { transform: "none", clipPath: `inset(0px 0px ${more}px 0px round 18px)` };
    card.classList.add("is-going");
    Object.assign(card.style, { height: `${at.height + more}px`, marginBottom: `${-more}px` });
    const done = () => { card.classList.remove("is-going"); Object.assign(card.style, { height: "", marginBottom: "" }); };
    const timing = { duration: 320, easing: "cubic-bezier(.32,.72,.24,1)" };
    all.querySelectorAll<HTMLElement>(".tab-card:not(:has(.is-going)), .tabs-foot").forEach((other) => other.animate([{ opacity: out ? 1 : 0 }, { opacity: out ? 0 : 1 }], { ...timing, fill: out ? "forwards" : "none" }));
    const moving = card.animate(out ? [small, whole] : [whole, small], { ...timing, fill: out ? "forwards" : "none" });
    // Going out it stays as it ends; the whole view is taken away after it.
    moving.onfinish = () => { if (!out) done(); then?.(); };
  };
  useLayoutEffect(() => {
    const all = view.current, card = all?.querySelector<HTMLElement>(".tab-look");
    if (!all || !card) return;
    all.style.setProperty("--shrink", String(card.clientWidth / (all.clientWidth || 390) || 0.45));
    all.querySelectorAll(".tab-card")[now]?.scrollIntoView?.({ block: "center" });
    zoom(now, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const leave = (index: number) => {
    if (going.current) return;
    going.current = true;
    // The page is put up first, out of sight under the cards: drawing it while its card grows would make the growing stutter.
    app.goTab(index);
    if (!view.current?.animate || !moves()) { onClose(); return; }
    requestAnimationFrame(() => requestAnimationFrame(() => zoom(index, true, () => {
      const all = view.current;
      if (!all) return;
      all.style.pointerEvents = "none";
      // Its card stays until the page under it has read its file, so no half-drawn page is seen.
      let tries = 30;
      const show = () => {
        if (--tries && all.parentElement?.querySelector(".stage > .page:not(.is-leaving) .scroll:empty")) window.setTimeout(show, 16);
        else all.animate({ opacity: 0 }, { duration: 140, fill: "forwards" }).onfinish = onClose;
      };
      show();
    })));
  };
  useOver(() => leave(now));
  return (
    <div ref={view} className="tabs-view" role="dialog" aria-modal="true" aria-label="Open pages">
      <div ref={grid} className="tabs-grid">
        {tabs.map((tab, index) => <Card key={tab.id} tab={tab} on={index === now} open={() => leave(index)} more={() => setHeld(index)} close={() => close(index)} />)}
      </div>
      <div className="tabs-foot">
        <button type="button" className="bar-button" aria-label="Open another page" onClick={onNew}>{Icon.plus()}</button>
        <span>{tabs.length === 1 ? "1 page" : `${tabs.length} pages`}</span>
        <button type="button" className="text-button is-strong" onClick={() => leave(now)}>Done</button>
      </div>
      {held !== null && tabs[held] ? <ChoiceSheet title={routeTitle(tabs[held].route)} onClose={() => setHeld(null)} choices={[
        { label: "Open", icon: routeIcon(tabs[held].route), run: () => leave(held) },
        { label: "Close this page", icon: Icon.close(), apart: true, run: () => close(held) },
        ...(tabs.length > 1 ? [{ label: "Close the others", icon: Art.trash(), run: () => { for (let index = tabs.length - 1; index >= 0; index--) if (index !== held) close(index); } }] : []),
      ]} /> : null}
    </div>
  );
}
