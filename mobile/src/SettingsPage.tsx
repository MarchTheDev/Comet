/** Settings: how the app looks, where the files are, and which version this is. */
import { useState } from "react";
import { APP_VERSION } from "virtual:comet-mobile-version";
import { useApp } from "./App";
import { Header } from "./ui";

export type Theme = "system" | "light" | "dark";
const THEME = "comet-mobile:theme";
export function readTheme(): Theme { try { const kept = localStorage.getItem(THEME); return kept === "light" || kept === "dark" ? kept : "system"; } catch { return "system"; } }
export function applyTheme(theme: Theme): void {
  const dark = theme === "dark" || (theme === "system" && typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
/** Follow the system's light and dark while the person has not chosen one. */
export function followSystemTheme(): void {
  applyTheme(readTheme());
  if (typeof matchMedia === "function") matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(readTheme()));
}

export function SettingsPage() {
  const app = useApp();
  const [theme, setTheme] = useState<Theme>(readTheme);
  const choose = (next: Theme) => { setTheme(next); try { if (next === "system") localStorage.removeItem(THEME); else localStorage.setItem(THEME, next); } catch { /* it lasts until the app is closed */ } applyTheme(next); };
  const apple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
  return (
    <>
      <Header title="Settings" onBack={app.closeDetail} />
      <div className="scroll">
        <h2 className="section">Appearance</h2>
        <div className="card">
          <div className="segments" role="radiogroup" aria-label="Appearance">
            {(["system", "light", "dark"] as const).map((option) => (
              <button key={option} type="button" role="radio" aria-checked={theme === option} className={theme === option ? "segment is-on" : "segment"} onClick={() => choose(option)}>{option === "system" ? "Like the system" : option === "light" ? "Light" : "Dark"}</button>
            ))}
          </div>
        </div>

        <h2 className="section">Where your files are</h2>
        <div className="card">
          {app.device.sample
            ? <p>This is a preview in a browser: the sample notes are kept in this browser only.</p>
            : apple
              ? <p>Your workspaces are ordinary folders in Comet's own space on this device. The Files app shows them under <strong>On My iPhone</strong> (or iPad), in <strong>Comet</strong>.</p>
              : <p>Your workspaces are ordinary folders in Comet's own space on this device. With the device connected to a computer they are in <strong>Android › data › com.comet.mobile › files › Documents</strong>.</p>}
          {app.device.sample ? null : <p className="hint">Removing the app removes these folders too. A workspace that syncs with a computer is still there.</p>}
        </div>

        <h2 className="section">About</h2>
        <div className="card">
          <p><strong>Comet Mobile {APP_VERSION}</strong></p>
          <p className="hint">Notes, folders, favorites and pins and search; the feeds you follow; the calendar; the calculator, dates, percentages, units and subscriptions; and sync with Comet on your computers over your own network. Whiteboards and to-do boards are opened on a computer: their files are kept and synced untouched.</p>
        </div>
      </div>
    </>
  );
}
