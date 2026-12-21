/**
 * A short record of how key presses reach Comet, for tracking down typing
 * problems that only show on one machine (a press delivered twice, say).
 *
 * It lives in memory only, holds the last few hundred events, and never the
 * text itself: a letter is written as "char", only keys such as Enter,
 * Backspace or Shift are named. Nothing leaves the app unless the person
 * copies the log and sends it.
 */
const LIMIT = 400;
const rows: string[] = [];
const rowOf = new WeakMap<Event, number>();
let dropped = 0;
let listening = false;

const EVENTS = ["keydown", "keypress", "keyup", "beforeinput", "input", "compositionstart", "compositionupdate", "compositionend"] as const;

function where(target: EventTarget | null): string {
  const element = target as (Element & { closest?: Element["closest"] }) | null;
  if (!element || typeof element.closest !== "function") return "other";
  const prose = element.closest(".ProseMirror");
  if (prose) return `${prose.classList.contains("whiteboard-prose") ? "board-text" : "note"} blocks=${prose.children.length}`;
  const tag = element.tagName?.toLowerCase() ?? "other";
  return tag === "textarea" || tag === "input" ? tag : "other";
}

function describe(event: Event): string {
  const parts = [`${Math.round(event.timeStamp)}`, event.type];
  const key = event as KeyboardEvent;
  if (typeof key.key === "string") {
    parts.push(`key=${key.key.length === 1 ? "char" : key.key}`);
    if (key.key.length !== 1 && key.code) parts.push(`code=${key.code}`);
    parts.push(`kc=${key.keyCode}`);
    if (key.repeat) parts.push("repeat");
    if (key.shiftKey) parts.push("shift");
    if (key.ctrlKey) parts.push("ctrl");
    if (key.altKey) parts.push("alt");
    if (key.metaKey) parts.push("meta");
  }
  const input = event as InputEvent;
  if (typeof input.inputType === "string") {
    parts.push(`type=${input.inputType || "none"}`);
    const data = input.data;
    parts.push(data == null ? "data=none" : /^[\r\n]+$/.test(data) ? "data=newline" : `data=text(${data.length})`);
  }
  if ((event as KeyboardEvent | InputEvent).isComposing) parts.push("composing");
  if (!event.isTrusted) parts.push("made-by-app");
  parts.push(`in=${where(event.target)}`);
  return parts.join(" ");
}

function capture(event: Event): void {
  if (rows.length >= LIMIT) {
    rows.shift();
    dropped += 1;
  }
  rows.push(describe(event));
  rowOf.set(event, rows.length - 1 + dropped);
}

function settled(event: Event): void {
  const index = rowOf.get(event);
  if (index === undefined) return;
  const at = index - dropped;
  if (at < 0 || at >= rows.length) return;
  rows[at] += `${event.defaultPrevented ? " handled-by-app" : " left-to-browser"} after=${where(event.target).replace(/^.*blocks=/, "blocks=")}`;
}

/** A line from the app itself, between the key events: "the text box was reset", say. */
export function noteTypingEvent(text: string): void {
  if (!listening) return;
  if (rows.length >= LIMIT) {
    rows.shift();
    dropped += 1;
  }
  rows.push(`${Math.round(typeof performance === "undefined" ? 0 : performance.now())} app ${text}`);
}

/** Begin recording. Safe to call more than once. */
export function startTypingLog(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  for (const type of EVENTS) {
    window.addEventListener(type, capture, true);
    window.addEventListener(type, settled, false);
  }
}

/** Forget everything recorded so far. */
export function clearTypingLog(): void {
  rows.length = 0;
  dropped = 0;
}

export function typingLogSize(): number {
  return rows.length;
}

/** The log as text, with what is needed to read it: the app version and the browser engine. */
export function typingLogText(version: string): string {
  const engine = typeof navigator === "undefined" ? "unknown" : navigator.userAgent;
  return [`Comet ${version} typing log`, engine, `events: ${rows.length}${dropped ? ` (${dropped} older ones dropped)` : ""}`, "time(ms) event details", ...rows].join("\n");
}
