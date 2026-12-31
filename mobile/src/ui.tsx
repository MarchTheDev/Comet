/** The few building blocks every page of the app is made of. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { holdPlace } from "../../shared/ts/lastPlace";
import { useApp } from "./App";
import { FolderPicker } from "./marks";
import { restingPlace } from "./drawers";
import { feel, slide, useLeaving } from "./motion";
import { moves } from "./settings";
import { partOf } from "./nav";
import { routeTitle } from "./Tabs";
import { bringIn, create, folderHere, openToday } from "./create";
import { Icon, More } from "./icons";
import { TemplateSheet } from "./TemplatesPage";
import { freeName, joinPath, nameProblem } from "./paths";

/**
 * The top of a page. A page below another has the way back at its left (held, it says where else one was); any other
 * page of a phone has the way to the drawer there, which a tablet has in the row of tabs above.
 * `large`: the first page of a part of the app, whose name is written big. `quiet`: the page says its own name,
 * so the top only says where it is.
 */
export function Header({ title, subtitle, children, large, quiet, floats }: { title: string; subtitle?: string; children?: ReactNode; large?: boolean; quiet?: boolean; /** On a phone its buttons lie over the page, which has the whole screen. */ floats?: boolean }) {
  const app = useApp();
  // A file has the way to the sidebar here, as it is the other files that are looked for from it.
  const below = app.route.kind === "file" && !partOf(app.route) ? null : app.back, hold = useHold(() => app.lookBack(), () => app.goUp());
  return (
    <header className={`bar${large ? " is-large" : ""}${quiet ? " is-quiet" : ""}${floats ? " floats" : ""}`}>
      {below ? <button type="button" className="bar-button is-glass" aria-label={`Back to ${routeTitle(below)}`} {...hold}>{Icon.back()}</button> : app.wide ? <span className="bar-gap" aria-hidden="true" /> : <button type="button" className="bar-button is-glass" onClick={() => app.toggleSide("left")} aria-label="Sidebar">{More.sidebar()}</button>}
      <div className="bar-title">
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {children ? <div className="bar-actions">{children}</div> : null}
    </header>
  );
}

export function IconButton({ label, onClick, children, active }: { label: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return <button type="button" className={active ? "bar-button is-active" : "bar-button"} onClick={onClick} aria-label={label} title={label}>{children}</button>;
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={on ? "switch is-on" : "switch"} onClick={() => { feel("tick"); onChange(!on); }}><span /></button>;
}

/** How to put away each sheet that is open, the one on top last: the system's way of going back asks for it. */
export const openSheets: Array<() => void> = [];
/** A tap beside what lies over the page puts it away; the end of the long press that opened it does not. */
export const beside = (onClose: () => void) => {
  const at = (event: React.SyntheticEvent<HTMLElement>, act: () => void) => { if (event.target === event.currentTarget) act(); };
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => at(event, () => { event.currentTarget.dataset.pressed = ""; }),
    onClick: (event: React.MouseEvent<HTMLElement>) => at(event, () => { if ("pressed" in event.currentTarget.dataset) onClose(); }),
  };
};
/** Something that comes up from the bottom of a phone, or sits in the middle of a tablet, and is closed by tapping beside it. */
export function Sheet({ title, onClose, children, alert }: { title: string; onClose: () => void; children: ReactNode; /** One question, asked in the middle of the page as the system asks its own. */ alert?: boolean }) {
  useOver(onClose);
  const back = useRef<HTMLDivElement>(null);
  useLeaving(back, (copy) => slide(copy.querySelector(".sheet"), { transform: back.current?.matches(".is-alert, .is-wide *") ? "scale(.96)" : "translateY(100%)" }));
  usePull(back, onClose);
  // It lies over the whole app, also when it was asked for in a drawer.
  return createPortal(
    <div ref={back} className={alert ? "sheet-back is-alert" : "sheet-back"} {...beside(onClose)}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head"><h2>{title}</h2>{alert ? null : <button type="button" className="bar-button" onClick={onClose} aria-label="Close">{Icon.close()}</button>}</div>
        {children}
      </div>
    </div>,
    document.querySelector(".app") ?? document.body,
  );
}

/** On a phone a sheet goes with the finger that pulls it down, and is put away when it is let go far enough down, or fast enough. */
function usePull(back: React.RefObject<HTMLDivElement | null>, onClose: () => void): void {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const sheet = back.current?.querySelector<HTMLElement>(".sheet");
    if (!sheet || back.current?.matches(".is-alert, .is-wide *")) return;
    let held: { x: number; y: number; going: boolean; trail: Array<{ y: number; t: number }> } | null = null;
    const start = (event: TouchEvent) => {
      const touch = event.touches[0], target = event.target as Element;
      held = event.touches.length === 1 && sheet.scrollTop <= 0 && !target.closest("input, textarea, select") ? { x: touch.clientX, y: touch.clientY, going: false, trail: [] } : null;
    };
    const move = (event: TouchEvent) => {
      if (!held) return;
      const touch = event.touches[0], dy = touch.clientY - held.y;
      if (!held.going) {
        if (Math.hypot(touch.clientX - held.x, dy) < 8) return;
        if (dy < Math.abs(touch.clientX - held.x) || sheet.scrollTop > 0) { held = null; return; }
        held.going = true; held.y = touch.clientY;
        sheet.style.animation = "none"; sheet.style.transition = "none";
      }
      if (event.cancelable) event.preventDefault();
      held.trail = [...held.trail.slice(-4), { y: touch.clientY, t: event.timeStamp }];
      const down = touch.clientY - held.y;
      sheet.style.transform = `translateY(${down > 0 ? down : down * 0.12}px)`;
    };
    const end = (event: TouchEvent) => {
      const was = held;
      held = null;
      if (!was?.trail.length) return;
      const first = was.trail[0], last = was.trail[was.trail.length - 1];
      if (event.type === "touchend" && restingPlace(last.y - was.y, (last.y - first.y) / Math.max(1, last.t - first.t), [0, sheet.offsetHeight])) { close.current(); return; }
      sheet.style.transition = moves() ? "transform .3s cubic-bezier(.32,.72,.24,1)" : "none";
      sheet.style.transform = "";
    };
    sheet.addEventListener("touchstart", start, { passive: true });
    sheet.addEventListener("touchmove", move, { passive: false });
    sheet.addEventListener("touchend", end); sheet.addEventListener("touchcancel", end);
    return () => { sheet.removeEventListener("touchstart", start); sheet.removeEventListener("touchmove", move); sheet.removeEventListener("touchend", end); sheet.removeEventListener("touchcancel", end); };
  }, [back]);
}

/** While this lies over the page, Escape and the system's way of going back put it away. */
export function useOver(onClose: () => void): void {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const away = () => close.current();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && openSheets[openSheets.length - 1] === away) away(); };
    openSheets.push(away);
    window.addEventListener("keydown", onKey);
    return () => { openSheets.splice(openSheets.indexOf(away), 1); window.removeEventListener("keydown", onKey); };
  }, []);
}

/** Where a finger last went down: a menu comes out of what was pressed. */
let pressed = { left: 0, right: 0, top: 0, bottom: 0 };
export function usePressed(): void {
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      // A menu that leads to another one stays where it is.
      if (!target?.closest(".menu")) pressed = (target?.closest("button, [role=button]") ?? target)?.getBoundingClientRect() ?? pressed;
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, []);
}
/** The copy a menu that was just put away leaves: the menu it led to takes its place instead of coming out anew. */
let making: HTMLElement | null = null;
/** A menu beside what was pressed, under it or above it, whichever has the room. */
export function Menu({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useOver(onClose);
  const box = useRef<HTMLDivElement>(null), back = useRef<HTMLDivElement>(null);
  useLeaving(back, (copy) => { slide(copy.firstElementChild, { transform: "scale(.5)" }, 200); making = copy; queueMicrotask(() => { making = null; }); });
  useLayoutEffect(() => {
    const menu = box.current, frame = menu?.offsetParent;
    if (!menu || !frame) return;
    if (making) { making.remove(); menu.classList.add("in-place"); }
    const { width, height, left, top } = frame.getBoundingClientRect(), middle = (pressed.left + pressed.right) / 2 - left;
    const x = Math.max(10, Math.min(width - menu.offsetWidth - 10, middle - menu.offsetWidth * (middle / width)));
    const under = pressed.bottom - top + 8, over = pressed.top - top - 8, below = height - under >= Math.min(menu.scrollHeight, over);
    Object.assign(menu.style, { left: `${x}px`, maxHeight: `${Math.max(160, (below ? height - under : over) - 12)}px`, transformOrigin: `${middle - x}px ${below ? "top" : "bottom"}`, ...(below ? { top: `${Math.min(under, height - 180)}px` } : { bottom: `${height - over}px` }) });
  }, []);
  return createPortal(
    <div ref={back} className="sheet-back is-menu" {...beside(onClose)}><div ref={box} className="menu" role="menu" aria-label={title}>{children}</div></div>,
    document.querySelector(".app") ?? document.body,
  );
}

export interface Choice { label: string; icon?: ReactNode; danger?: boolean; /** It is on now. */ on?: boolean; /** One of the few that stand side by side at the top. */ quick?: boolean; /** A line comes before it. */ apart?: boolean; /** It leads to another step in the same sheet, which is not closed. */ stay?: boolean; run: () => void }
export function ChoiceSheet({ title, choices, onClose, none }: { title: string; choices: Choice[]; onClose: () => void; none?: string }) {
  const row = (choice: Choice, index: number) => (
    <button key={`${index}:${choice.label}`} type="button" role="menuitem" className={`choice${choice.danger ? " is-danger" : ""}${choice.apart ? " is-apart" : ""}${choice.on ? " is-on" : ""}`} onClick={() => { if (!choice.stay) onClose(); choice.run(); }}>
      <span className="choice-icon">{choice.icon}</span><span className="choice-label">{choice.label}</span>
    </button>
  );
  const quick = choices.filter((choice) => choice.quick);
  return (
    <Menu title={title} onClose={onClose}>
      <p className="menu-title">{title}</p>
      {quick.length ? <div className="menu-quick">{quick.map(row)}</div> : null}
      {choices.filter((choice) => !choice.quick).map(row)}
      {choices.length ? null : <p className="hint">{none}</p>}
    </Menu>
  );
}

/** How long a finger rests on something before what can be done with it is shown. */
const LONG = 450;

/** Handlers for something that is tapped, or held for more. */
export function useHold(hold: () => void, tap: () => void) {
  const timer = useRef(0), held = useRef(false), from = useRef({ x: 0, y: 0 });
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  return {
    onPointerDown: (event: React.PointerEvent) => { held.current = false; from.current = { x: event.clientX, y: event.clientY }; stop(); if (event.button === 0) timer.current = window.setTimeout(() => { held.current = true; feel("bump"); hold(); }, LONG); },
    onPointerMove: (event: React.PointerEvent) => { if (Math.hypot(event.clientX - from.current.x, event.clientY - from.current.y) > 8) stop(); },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop,
    onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); stop(); if (!held.current) { held.current = true; hold(); } },
    onClick: () => { stop(); if (held.current) held.current = false; else tap(); },
  };
}

/** Ask for a name. `check` says what is wrong with it, or "" when it will do; `submit` may still fail, and what it says is shown. */
export function NameSheet({ title, label, initial = "", action, check, submit, onClose, hint }: { title: string; label: string; initial?: string; action: string; check: (name: string) => string; submit: (name: string) => Promise<void>; onClose: () => void; hint?: string }) {
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { const input = field.current; if (!input) return; input.focus(); const dot = initial.lastIndexOf("."); input.setSelectionRange(0, dot > 0 ? dot : initial.length); }, [initial]);
  const go = async () => {
    const wrong = check(name.trim());
    if (wrong) { setProblem(wrong); return; }
    setBusy(true);
    try { await submit(name.trim()); onClose(); } catch (error) { setProblem(error instanceof Error ? error.message : "That didn't work."); setBusy(false); }
  };
  return (
    <Sheet title={title} onClose={onClose} alert>
      <form className="form" onSubmit={(event) => { event.preventDefault(); void go(); }}>
        <label className="field"><span>{label}</span>
          <input ref={field} value={name} onChange={(event) => { setName(event.target.value); setProblem(""); }} autoCapitalize="sentences" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" />
        </label>
        {hint ? <p className="hint">{hint}</p> : null}
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="button is-main" disabled={busy || !name.trim()}>{action}</button>
        </div>
      </form>
    </Sheet>
  );
}

export function ConfirmSheet({ title, text, action, danger, run, onClose }: { title: string; text: string; action: string; danger?: boolean; run: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const go = async () => { setBusy(true); try { await run(); onClose(); } catch (error) { setProblem(error instanceof Error ? error.message : "That didn't work."); setBusy(false); } };
  return (
    <Sheet title={title} onClose={onClose} alert>
      <div className="form">
        <p className="sheet-text">{text}</p>
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="button" className={danger ? "button is-danger" : "button is-main"} disabled={busy} onClick={() => void go()}>{action}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** What scrolls on the page of a file: it opens where it was left, and `place` is what that is remembered under. */
export function Held({ className, place, children }: { className: string; place: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => holdPlace(box.current!, place), [place]);
  return <div ref={box} className={className}>{children}</div>;
}
export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{text ? <p>{text}</p> : null}{children}</div>;
}

/** True while the window is wide enough for lists and a note side by side: a tablet, or a large phone on its side. */
export function useWide(): boolean {
  const query = "(min-width: 700px)";
  const [wide, setWide] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const media = matchMedia(query), heard = () => setWide(media.matches);
    heard();
    media.addEventListener("change", heard);
    return () => media.removeEventListener("change", heard);
  }, []);
  return wide;
}

/** What can be made. It goes beside the file that is open, or into `folder`. */
export function NewSheet({ folder, onClose }: { folder?: string; onClose: () => void }) {
  const app = useApp();
  const [naming, setNaming] = useState(false), [templates, setTemplates] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [into, setInto] = useState(() => folder ?? folderHere(app));
  const [picking, setPicking] = useState(false);
  const make = (kind: Parameters<typeof create>[1]) => { onClose(); void create(app, kind, into); };
  const made = (kind: string, label: string, name: string, icon: ReactNode, run: () => void) => <button type="button" className="new-kind" aria-label={name} onClick={run}><span className={`kind kind-${kind}`}>{icon}</span>{label}</button>;
  if (templates) return <TemplateSheet into={into} onClose={onClose} />;
  if (picking) return <FolderPicker workspace={app.workspace} title="Where to create it" action="Choose" initial={into} onPick={(chosen) => { setInto(chosen); setPicking(false); }} onClose={() => setPicking(false)} />;
  if (naming) {
    return (
      <NameSheet title="New folder" label="Name" action="Create" initial="New folder" onClose={onClose} check={nameProblem}
        submit={async (name) => {
          const taken = (await app.device.list(app.workspace, into)).map((entry) => entry.name);
          if (freeName(taken, name) !== name) throw new Error("There is already something with that name here.");
          await app.device.createFolder(app.workspace, joinPath(into, name)); app.device.poke(app.workspace); app.filesChanged();
        }} />
    );
  }
  return (
    <>
      <Sheet title="New" onClose={onClose}>
        {/* Everything that can be made, each with the drawing and the colour its file has in the list. */}
        {app.workspace ? <button type="button" className="new-where" aria-label="Folder" onClick={() => setPicking(true)}><span className="kind kind-folder">{Icon.folder()}</span><span>In <strong>{into ? into.split("/").join(" › ") : app.workspace}</strong></span>{Icon.chevron()}</button> : null}
        <div className="new-grid">
          {made("note", "Note", "New note", Icon.note(), () => make("note"))}
          {made("whiteboard", "Edgeless", "New edgeless", More.pen(), () => make("whiteboard"))}
          {made("todo", "To-do board", "New to-do board", More.todo(), () => make("todo"))}
          {made("mindmap", "Mind map", "New mind map", More.tree(), () => make("mindmap"))}
          {made("flowchart", "Flowchart", "New flowchart", More.flow(), () => make("flowchart"))}
          {made("folder", "Folder", "New folder", Icon.folder(), () => (app.workspace ? setNaming(true) : make("note")))}
          {made("note", "Template", "New from a template", More.template(), () => (app.workspace ? setTemplates(true) : make("note")))}
          {made("image", "Today's note", "Today's note", More.today(), () => { onClose(); void openToday(app); })}
          {made("other", "Bring in files", "Bring in files", More.clip(), () => (app.workspace ? picker.current?.click() : make("note")))}
        </div>
      </Sheet>
      <input ref={picker} type="file" multiple hidden aria-label="Files to bring in" onChange={(event) => { const files = [...(event.target.files ?? [])]; onClose(); void bringIn(app, files, into).then((paths) => { if (paths.length === 1) app.open({ kind: "file", workspace: app.workspace, path: paths[0] }); else if (paths.length) app.say(`${paths.length} files brought in.`); }); }} />
    </>
  );
}

/** A small coloured square with a drawing or a letter in it. `hue` (0 to 359) gives it a colour of its own. */
export function Tile({ children, tone, hue }: { children: ReactNode; tone?: "accent" | "green" | "violet" | "amber" | "rose" | "grey"; hue?: number }) {
  return <span className={`tile is-${tone ?? "accent"}`} style={hue === undefined ? undefined : { background: `hsl(${hue} 55% 46%)`, color: "#fff" }} aria-hidden="true">{children}</span>;
}
/** A colour for a name, steady for that name. */
export function hueOf(name: string): number {
  let hash = 0;
  for (const char of name.trim().toLowerCase()) hash = (hash * 31 + char.codePointAt(0)!) % 360;
  return hash;
}

export function TextField({ label, value, onChange, type = "text", placeholder, inputMode, suffix, multiline, autoFocus }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string; inputMode?: "decimal" | "numeric" | "url" | "text"; suffix?: string; multiline?: boolean; autoFocus?: boolean }) {
  return (
    <label className="field"><span>{label}</span>
      {multiline
        ? <textarea aria-label={label} value={value} placeholder={placeholder} rows={3} onChange={(event) => onChange(event.target.value)} />
        : <span className="field-box"><input aria-label={label} type={type} inputMode={inputMode} value={value} placeholder={placeholder} autoFocus={autoFocus} autoComplete="off" autoCorrect="off" autoCapitalize={type === "url" || inputMode === "url" ? "none" : undefined} spellCheck={false} onChange={(event) => onChange(event.target.value)} />{suffix ? <em>{suffix}</em> : null}</span>}
    </label>
  );
}
export function SelectField({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: ReadonlyArray<{ id: string; label: string }> }) {
  return (
    <label className="field"><span>{label}</span>
      <span className="field-box is-select"><select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></span>
    </label>
  );
}
/** Two or three choices side by side, one of them on. */
export function Segments<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (value: T) => void; options: ReadonlyArray<{ id: T; label: string }> }) {
  const at = options.findIndex((option) => option.id === value);
  return <div className="segments" role="group" aria-label={label}><i style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${at * 100}%)` }} />{options.map((option) => <button key={option.id} type="button" className={option.id === value ? "segment is-on" : "segment"} aria-pressed={option.id === value} onClick={() => { if (option.id !== value) feel("tick"); onChange(option.id); }}>{option.label}</button>)}</div>;
}
