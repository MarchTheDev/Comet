/** The few building blocks every page of the app is made of. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";
import { readSettings } from "./settings";

/**
 * The top of a page. `large`: the first page of a part of the app, whose name is written big.
 *
 * Going back is the system's own business on a phone — Android's back button
 * or gesture, an iPhone's edge swipe (see SwipeBack) — so no back button is
 * drawn there unless the person turned one on in the settings. On a wide
 * screen (a tablet, or a window with a mouse) the button stays.
 */
export function Header({ title, subtitle, onBack, children, large }: { title: string; subtitle?: string; onBack?: () => void; children?: ReactNode; large?: boolean }) {
  const wide = useWide();
  const showBack = Boolean(onBack) && (wide || readSettings().showBackButton);
  return (
    <header className={large ? "bar is-large" : "bar"}>
      {showBack ? <button type="button" className="bar-button" onClick={onBack} aria-label="Back">{Icon.back()}</button> : <span className="bar-gap" aria-hidden="true" />}
      <div className="bar-title">
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      <div className="bar-actions">{children}</div>
    </header>
  );
}

export function IconButton({ label, onClick, children, active }: { label: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return <button type="button" className={active ? "bar-button is-active" : "bar-button"} onClick={onClick} aria-label={label} title={label}>{children}</button>;
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={on ? "switch is-on" : "switch"} onClick={() => onChange(!on)}><span /></button>;
}

/** Something that comes up from the bottom of a phone, or sits in the middle of a tablet, and is closed by tapping beside it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheet-back" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head"><h2>{title}</h2><button type="button" className="bar-button" onClick={onClose} aria-label="Close">{Icon.close()}</button></div>
        {children}
      </div>
    </div>
  );
}

export interface Choice { label: string; icon?: ReactNode; danger?: boolean; run: () => void }
export function ChoiceSheet({ title, choices, onClose }: { title: string; choices: Choice[]; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="choices">
        {choices.map((choice) => (
          <button key={choice.label} type="button" className={choice.danger ? "choice is-danger" : "choice"} onClick={() => { onClose(); choice.run(); }}>
            <span className="choice-icon">{choice.icon}</span>{choice.label}
          </button>
        ))}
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

/** The round button at the bottom of a list: the one thing most often done there. */
export function Fab({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="fab" onClick={onClick} aria-label={label} title={label}>{children}</button>;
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
