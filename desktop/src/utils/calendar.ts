import { dataBus } from "./dataBus";
import { normalizePath } from "./vault";
import { MAX_CALENDAR_EVENTS, calendarDate, calendarId, dateKey, monthDays, parseCalendarDate, validCalendarEvent, type CalendarEvent } from "../../../shared/ts/calendar";
export { MAX_CALENDAR_EVENTS, calendarDate, calendarId, dateKey, monthDays, parseCalendarDate, validCalendarEvent };
export type { CalendarEvent };

interface CalendarDocument { format: "comet-calendar"; version: 1; events: CalendarEvent[] }
type Store = Pick<Storage, "getItem" | "setItem">;
export type CalendarRead = { status: "ready"; events: CalendarEvent[] } | { status: "unavailable" | "invalid"; events: [] };
const PREFIX = "comet:calendar:v1:";
const keyFor = (vault: string) => `${PREFIX}${encodeURIComponent(normalizePath(vault))}`;
function storage(): Store | undefined { try { return typeof window === "undefined" ? undefined : window.localStorage; } catch { return undefined; } }

export function readCalendar(vault: string, store: Store | undefined = storage()): CalendarRead {
  try {
    if (!store) return { status: "unavailable", events: [] };
    const raw = store.getItem(keyFor(vault));
    if (raw === null) return { status: "ready", events: [] };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { status: "invalid", events: [] };
    const doc = parsed as CalendarDocument;
    if (Object.keys(doc).some((key) => !["format", "version", "events"].includes(key)) || doc.format !== "comet-calendar" || doc.version !== 1 || !Array.isArray(doc.events) || doc.events.length > MAX_CALENDAR_EVENTS || !doc.events.every(validCalendarEvent) || new Set(doc.events.map((event) => event.id)).size !== doc.events.length) return { status: "invalid", events: [] };
    return { status: "ready", events: doc.events };
  } catch (error) { return { status: error instanceof SyntaxError ? "invalid" : "unavailable", events: [] }; }
}
export function saveCalendar(vault: string, events: CalendarEvent[], store: Store | undefined = storage(), expected?: CalendarEvent[]): boolean {
  try {
    if (!store || events.length > MAX_CALENDAR_EVENTS || !events.every(validCalendarEvent) || new Set(events.map((event) => event.id)).size !== events.length) return false;
    const current = readCalendar(vault, store);
    // Don't overwrite an unknown/newer document or another window's edits.
    if (current.status !== "ready" || (expected && JSON.stringify(current.events) !== JSON.stringify(expected))) return false;
    store.setItem(keyFor(vault), JSON.stringify({ format: "comet-calendar", version: 1, events } satisfies CalendarDocument));
    dataBus.touched("calendar", vault);
    return true;
  } catch { return false; }
}
const escapeIcs = (value: string) => value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
// RFC 5545 folds content lines at 75 UTF-8 octets, never inside a character.
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder(); let part = "", bytes = 0; const segments: string[] = [];
  for (const character of line) {
    const count = encoder.encode(character).length;
    if (bytes + count > 75) { segments.push(part); part = " "; bytes = 1; }
    part += character; bytes += count;
  }
  segments.push(part); return segments.join("\r\n");
}
/** Export floating local times and all-day dates without an implicit timezone conversion. */
/** `extra` are ready-made entries (repeating ones, say) put after the events. */
export function calendarIcs(events: CalendarEvent[], extra: (stamp: string) => string[] = () => []): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Comet//Calendar//EN", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    const date = event.date.replace(/-/g, "");
    lines.push("BEGIN:VEVENT", `UID:${escapeIcs(event.id)}@comet.local`, `DTSTAMP:${stamp}`,
      event.time ? `DTSTART:${date}T${event.time.replace(":", "")}00` : `DTSTART;VALUE=DATE:${date}`,
      `SUMMARY:${escapeIcs(event.title)}`);
    if (event.notes) lines.push(`DESCRIPTION:${escapeIcs(event.notes)}`);
    lines.push("END:VEVENT");
  }
  return [...lines, ...extra(stamp), "END:VCALENDAR"].map(foldIcsLine).join("\r\n") + "\r\n";
}
