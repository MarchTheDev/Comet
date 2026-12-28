/**
 * The window's own buttons, drawn by Comet.
 *
 * On Windows the frame is taken off the window at startup, so the top bar is
 * the title bar and has to carry minimize, maximize and close itself. Linux
 * and macOS keep the frame their desktop draws, so nothing here is shown there.
 */
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type DesktopOs = "windows" | "linux" | "other";

/** Which desktop this window runs on, from what the web view reports. */
export function desktopOs(userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): DesktopOs {
  if (/windows/i.test(userAgent)) return "windows";
  if (/linux|x11/i.test(userAgent)) return "linux";
  return "other";
}

/** Whether the window has no frame of its own and Comet supplies the buttons. */
export function hasCustomTitleBar(): boolean {
  return isTauri() && desktopOs() === "windows";
}

export async function minimizeWindow(): Promise<void> {
  try {
    await getCurrentWindow().minimize();
  } catch {
    /* The window is going away; nothing to report. */
  }
}

/** Maximize, or put the window back: whichever it is not doing now. */
export async function toggleMaximizeWindow(): Promise<void> {
  try {
    await getCurrentWindow().toggleMaximize();
  } catch {
    /* Not ours to resize any more. */
  }
}

/**
 * Fill the whole screen with the window (no taskbar, no title bar of the
 * desktop), or go back: whichever it is not doing now. This is the window
 * itself, the same as F11 in a browser; the full screen of a single panel
 * (a whiteboard, the tree) is separate and works inside either.
 */
export async function toggleWindowFullScreen(): Promise<void> {
  try {
    const current = getCurrentWindow();
    await current.setFullscreen(!(await current.isFullscreen()));
  } catch {
    /* The window is going away, or the desktop refused. */
  }
}

/** Whether a key press is the plain F11 that switches the window's full screen. */
export function isFullScreenKey(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "repeat">): boolean {
  return event.key === "F11" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.repeat;
}

let fullScreenKeyStarted = false;

/**
 * F11 switches the window's full screen, wherever the keyboard is in the app.
 * In a browser the key is left alone: the browser does the same thing itself.
 */
export function startFullScreenKey(): void {
  if (fullScreenKeyStarted || typeof window === "undefined") return;
  fullScreenKeyStarted = true;
  window.addEventListener("keydown", (event) => {
    if (!isFullScreenKey(event) || !isTauri()) return;
    event.preventDefault();
    void toggleWindowFullScreen();
  }, true);
}

/** The same close path as a frame's button, so "keep running in the tray" still applies. */
export async function closeWindow(): Promise<void> {
  try {
    await getCurrentWindow().close();
  } catch {
    /* Already closing. */
  }
}

/** Watch whether the window is maximized, so the middle button draws the right glyph. */
export function watchMaximized(onChange: (maximized: boolean) => void): () => void {
  let stopped = false;
  let unlisten = () => {};
  try {
    const current = getCurrentWindow();
    const read = () =>
      void current
        .isMaximized()
        .then((value) => {
          if (!stopped) onChange(value);
        })
        .catch(() => undefined);
    read();
    void current
      .onResized(read)
      .then((stop) => {
        if (stopped) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
  } catch {
    /* No window to watch. */
  }
  return () => {
    stopped = true;
    unlisten();
  };
}
