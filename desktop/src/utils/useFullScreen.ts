import { useCallback, useEffect, useState } from "react";
import { morph } from "./morph";

/**
 * Lets one panel fill the window ("full screen") and go back.
 *
 * The change is animated where the browser can do that. Escape leaves full
 * screen, unless the key already belongs to something else: a dialog or menu
 * that is open, or text being typed (the first press then only ends the
 * typing, so nothing is left by accident).
 */
export function useFullScreen(kind: string): [boolean, () => void] {
  const [fullScreen, setFullScreen] = useState(false);
  const toggle = useCallback(() => morph(kind, () => setFullScreen((value) => !value)), [kind]);

  useEffect(() => {
    if (!fullScreen) return;
    const root = document.documentElement;
    root.classList.add("has-full-screen-panel");
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector(".modal-backdrop, [role='dialog'], [role='menu'], .app-select-panel, .context-menu")) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        target.blur();
        return;
      }
      event.preventDefault();
      morph(kind, () => setFullScreen(false));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      root.classList.remove("has-full-screen-panel");
    };
  }, [fullScreen, kind]);

  return [fullScreen, toggle];
}
