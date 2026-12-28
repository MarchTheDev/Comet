import { useEffect, useState } from "react";
import { closeWindow, hasCustomTitleBar, minimizeWindow, toggleMaximizeWindow, watchMaximized } from "./utils/windowChrome";

/**
 * Minimize, maximize / restore and close, drawn by Comet in its top bar.
 *
 * Shown only where the window has no frame of its own (Windows). Each button
 * fills the height of the bar and is 46 px wide, the size Windows gives them.
 * Every glyph is one 10 × 10 drawing with a 1 px stroke, so the three share a
 * centre and a weight. Close turns red under the pointer; the others brighten.
 */
export function WindowControls({ show = hasCustomTitleBar() }: { show?: boolean }) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => (show ? watchMaximized(setMaximized) : undefined), [show]);
  if (!show) return null;
  return (
    <div className="window-controls" role="group" aria-label="Window controls">
      <button type="button" title="Minimize" aria-label="Minimize" onClick={() => void minimizeWindow()}>
        <Glyph kind="min" />
      </button>
      <button
        type="button"
        title={maximized ? "Restore" : "Maximize"}
        aria-label={maximized ? "Restore" : "Maximize"}
        onClick={() => void toggleMaximizeWindow()}
      >
        <Glyph kind={maximized ? "restore" : "max"} />
      </button>
      <button type="button" className="window-close" title="Close" aria-label="Close" onClick={() => void closeWindow()}>
        <Glyph kind="close" />
      </button>
    </div>
  );
}

function Glyph({ kind }: { kind: "min" | "max" | "restore" | "close" }) {
  return (
    <svg
      className="window-glyph"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      aria-hidden="true"
      focusable="false"
      shapeRendering="crispEdges"
    >
      {kind === "min" && <path d="M0 5.5h10" />}
      {kind === "max" && <rect x="0.5" y="0.5" width="9" height="9" />}
      {kind === "restore" && (
        <>
          <path d="M2.5 2.5V0.5h7v7h-2.5" />
          <rect x="0.5" y="2.5" width="7" height="7" />
        </>
      )}
      {kind === "close" && <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />}
    </svg>
  );
}
