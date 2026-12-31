import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadDevice } from "./device";
import { followSystem } from "./settings";
import "../../shared/editor.css";
import "../../shared/callouts.css";
import "../../shared/codeBlocks.css";
import "../../shared/footnotes.css";
import "../../shared/flowchart.css";
import "../../shared/documents.css";
import "./styles.css";

followSystem();

// On an iPhone the keyboard lies over the bottom of the page instead of making the page smaller. The app is kept to
// the part that can be seen, so the line being typed and the bar under a note stay above the keyboard.
const seen = window.visualViewport;
if (seen) {
  // How high the page is without a keyboard, at this width: an Android phone makes the window itself smaller for one.
  let tall = 0, width = 0;
  const fit = () => {
    // zoomed in with two fingers, the part seen is smaller for another reason: the app keeps its size
    if (Math.abs(seen.scale - 1) > 0.01) return;
    document.documentElement.style.setProperty("--seen-height", `${Math.round(seen.height)}px`);
    // with the keyboard up, the home indicator's room is under the keyboard and need not be kept
    if (width !== seen.width) { width = seen.width; tall = 0; }
    tall = Math.max(tall, seen.height);
    const typing = document.activeElement?.matches("input, textarea, [contenteditable=true]") ?? false, keyboard = Math.max(window.innerHeight, typing ? tall : 0) - seen.height;
    // A keyboard put away by the system (Android's way back) leaves the caret in the note: it is taken out, and the bar over the keyboard goes too.
    if (keyboard <= 120 && document.documentElement.classList.contains("keyboard-up") && document.activeElement instanceof HTMLElement && document.activeElement.matches(".note-rich:not([inputmode=none])")) document.activeElement.blur();
    document.documentElement.classList.toggle("keyboard-up", keyboard > 120);
    // What takes the keyboard's place in a note is as high as the keyboard, so nothing jumps.
    if (keyboard > 120) document.documentElement.style.setProperty("--keys", `${Math.round(Math.max(240, Math.min(380, keyboard - 50)))}px`);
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
