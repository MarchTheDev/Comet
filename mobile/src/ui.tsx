/** The few building blocks every page of the app is made of. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useApp } from "./App";
import { create, folderHere } from "./create";
import { Icon, More } from "./icons";
import { freeName, joinPath, nameProblem } from "./paths";

/**
 * The top of a page. A phone has the way to the drawer at its left; a tablet has it in the row of tabs above.
 * `large`: the first page of a part of the app, whose name is written big. `quiet`: the page says its own name,
 * so the top only says where it is.
 */
export function Header({ title, subtitle, children, large, quiet }: { title: string; subtitle?: string; children?: ReactNode; large?: boolean; quiet?: boolean }) {
  const app = useApp();
  return (
    <header className={`bar${large ? " is-large" : ""}${quiet ? " is-quiet" : ""}`}>
      {app.wide ? <span className="bar-gap" aria-hidden="true" /> : <button type="button" className="bar-button is-glass" onClick={() => app.toggleSide("left")} aria-label="Sidebar">{More.sidebar()}</button>}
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
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={on ? "switch is-on" : "switch"} onClick={() => onChange(!on)}><span /></button>;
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
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useOver(onClose);
  // It lies over the whole app, also when it was asked for in a drawer.
  return createPortal(
    <div className="sheet-back" {...beside(onClose)}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head"><h2>{title}</h2><button type="button" className="bar-button" onClick={onClose} aria-label="Close">{Icon.close()}</button></div>
        {children}
      </div>
    </div>,
    document.querySelector(".app") ?? document.body,
  );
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

export interface Choice { label: string; icon?: ReactNode; danger?: boolean; /** It leads to another step in the same sheet, which is not closed. */ stay?: boolean; run: () => void }
export function ChoiceSheet({ title, choices, onClose, none }: { title: string; choices: Choice[]; onClose: () => void; none?: string }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="choices">
        {choices.map((choice) => (
          <button key={choice.label} type="button" className={choice.danger ? "choice is-danger" : "choice"} onClick={() => { if (!choice.stay) onClose(); choice.run(); }}>
            <span className="choice-icon">{choice.icon}</span>{choice.label}
          </button>
        ))}
        {choices.length ? null : <p className="hint">{none}</p>}
      </div>
    </Sheet>
  );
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
    <Sheet title={title} onClose={onClose}>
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
    <Sheet title={title} onClose={onClose}>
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
  const [naming, setNaming] = useState(false);
  const into = folder ?? folderHere(app);
  const make = (kind: Parameters<typeof create>[1]) => { onClose(); void create(app, kind, into); };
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
    <Sheet title={into ? `New in ${into.split("/").pop()}` : "New"} onClose={onClose}>
      <div className="new-grid">
        <button type="button" className="new-card" onClick={() => make("note")}><Tile tone="accent">{Icon.note()}</Tile>Note</button>
        <button type="button" className="new-card" onClick={() => make("whiteboard")}><Tile tone="violet">{Icon.board()}</Tile>Edgeless</button>
        <button type="button" className="new-card" onClick={() => make("todo")}><Tile tone="amber">{More.todo()}</Tile>To-do board</button>
        <button type="button" className="new-card" onClick={() => (app.workspace ? setNaming(true) : make("note"))}><Tile tone="grey">{Icon.folder()}</Tile>Folder</button>
      </div>
    </Sheet>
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
  return <div className="segments" role="group" aria-label={label}>{options.map((option) => <button key={option.id} type="button" className={option.id === value ? "segment is-on" : "segment"} aria-pressed={option.id === value} onClick={() => onChange(option.id)}>{option.label}</button>)}</div>;
}
