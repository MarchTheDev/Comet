import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadDevice } from "./device";
import { followSystemTheme } from "./SettingsPage";
import "./styles.css";

followSystemTheme();

// On an iPhone the keyboard lies over the bottom of the page instead of making the page smaller. The app is kept to
// the part that can be seen, so the line being typed and the bar under a note stay above the keyboard.
const seen = window.visualViewport;
if (seen) {
  const fit = () => {
    // zoomed in with two fingers, the part seen is smaller for another reason: the app keeps its size
    if (Math.abs(seen.scale - 1) > 0.01) return;
    document.documentElement.style.setProperty("--seen-height", `${Math.round(seen.height)}px`);
    // with the keyboard up, the home indicator's room is under the keyboard and need not be kept
    document.documentElement.classList.toggle("keyboard-up", window.innerHeight - seen.height > 120);
    if (seen.offsetTop) window.scrollTo(0, 0);
  };
  seen.addEventListener("resize", fit);
  seen.addEventListener("scroll", fit);
  fit();
}
const root = createRoot(document.getElementById("root")!);
loadDevice().then(
  (device) => root.render(<StrictMode><App device={device} /></StrictMode>),
  (error: unknown) => root.render(<div className="empty"><h2>Comet couldn't start</h2><p>{error instanceof Error ? error.message : String(error)}</p></div>),
);
