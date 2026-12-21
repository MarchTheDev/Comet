/**
 * One press of Enter makes one new line, in every plain text field of Comet
 * (the Markdown view of a note, a plain text file, any multi-line field).
 *
 * On some systems a single press reaches the app twice: as two key events a
 * few milliseconds apart, or as one key event followed by two requests to add
 * a line. The rich editors have their own guard (`CometTypingGuards`); this is
 * the same idea for ordinary fields, in one place, so no field is left out.
 *
 * A second real press is never dropped: it has its own key event, and nobody
 * presses a key twice within `DOUBLE_ENTER_MS`. Holding the key down still
 * repeats, because each repeat is a key event of its own.
 */
import { DOUBLE_ENTER_MS, ENTER_ECHO_MS } from "./noteExtensions";
import { noteTypingEvent } from "./typingLog";

export interface EnterWatch {
  /** When the last Enter that was let through was pressed, by the system's clock. */
  pressedAt: number;
  /** When it was seen here. */
  seenAt: number;
  /** New lines that press has made so far. */
  lines: number;
}

export const newEnterWatch = (): EnterWatch => ({ pressedAt: -Infinity, seenAt: -Infinity, lines: 0 });

/** A key went down. True when it is the Enter before it, delivered again. */
export function isRepeatedEnterKey(watch: EnterWatch, key: { enter: boolean; repeat: boolean; pressedAt: number; quiet?: boolean }, now: number): boolean {
  if (!key.enter) {
    // Any other key ends the watch: what follows is new typing.
    if (!key.quiet) { watch.pressedAt = -Infinity; watch.seenAt = -Infinity; watch.lines = 0; }
    return false;
  }
  if (!key.repeat && Math.abs(key.pressedAt - watch.pressedAt) < DOUBLE_ENTER_MS) return true;
  watch.pressedAt = key.pressedAt;
  watch.seenAt = now;
  watch.lines = 0;
  return false;
}

/** A new line is about to be added. True when the press before it already made its line. */
export function isRepeatedLine(watch: EnterWatch, now: number): boolean {
  if (now - watch.seenAt >= ENTER_ECHO_MS) return false;
  if (watch.lines >= 1) return true;
  watch.lines += 1;
  return false;
}

function plainField(target: EventTarget | null): boolean {
  const element = target as Element | null;
  if (!element || typeof element.closest !== "function") return false;
  if (element.closest(".ProseMirror")) return false;
  const tag = element.tagName?.toLowerCase();
  return tag === "textarea" || tag === "input";
}

let started = false;

/** Begin guarding plain text fields. Safe to call more than once. */
export function startEnterGuard(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  const watch = newEnterWatch();
  let field: EventTarget | null = null;
  const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  window.addEventListener("keydown", (event) => {
    if (!plainField(event.target)) return;
    if (event.target !== field) { field = event.target; Object.assign(watch, newEnterWatch()); }
    const enter = event.key === "Enter" || event.keyCode === 13;
    if (enter && (event.ctrlKey || event.metaKey || event.altKey || event.isComposing)) return;
    const now = clock();
    const pressedAt = event.isTrusted && event.timeStamp > 0 ? event.timeStamp : now;
    if (!isRepeatedEnterKey(watch, { enter, repeat: event.repeat, pressedAt, quiet: event.key === "Shift" || event.keyCode === 229 }, now)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    noteTypingEvent("field: an Enter delivered twice was dropped (key)");
  }, true);
  window.addEventListener("beforeinput", (event) => {
    if (!plainField(event.target) || event.target !== field) return;
    const input = event as InputEvent;
    const kind = input.inputType;
    const newline = kind === "insertLineBreak" || kind === "insertParagraph" || (kind === "insertText" && (input.data === "\n" || input.data === "\r" || input.data === "\r\n"));
    if (!newline || !isRepeatedLine(watch, clock())) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    noteTypingEvent("field: an Enter delivered twice was dropped (line)");
  }, true);
}
