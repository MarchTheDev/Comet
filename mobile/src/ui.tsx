/** The few building blocks every page of the app is made of. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";

export function Header({ title, subtitle, onBack, children }: { title: string; subtitle?: string; onBack?: () => void; children?: ReactNode }) {
  return (
    <header className="bar">
      {onBack ? <button type="button" className="bar-button" onClick={onBack} aria-label="Back">{Icon.back()}</button> : <span className="bar-gap" />}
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
