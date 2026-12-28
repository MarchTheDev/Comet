/**
 * Calendar days and events, without anything about where they are kept.
 * Used by the desktop app and by Comet Mobile.
 */
export interface CalendarEvent { id: string; title: string; date: string; time: string; notes: string }
export const MAX_CALENDAR_EVENTS = 5000;

/** Create local dates without JavaScript's 1900 offset for years 1–99. */
export function calendarDate(year: number, month: number, day: number, hour = 12, minute = 0): Date {
  const date = new Date(0); date.setFullYear(year, month, day); date.setHours(hour, minute, 0, 0); return date;
}
/** Dates are local calendar days, not UTC instants. */
export function dateKey(date: Date): string {
  return `${date.getFullYear().toString().padStart(4, "0")}-${(date.getMonth() + 1).toString().padStart(2, "0")}-${date.getDate().toString().padStart(2, "0")}`;
}
export function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1 || year > 9999) return null;
  const date = calendarDate(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}
export function monthDays(year: number, month: number): Date[] {
  const first = calendarDate(year, month, 1);
  const mondayOffset = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => calendarDate(year, month, 1 - mondayOffset + index));
}
export const validCalendarEvent = (value: unknown): value is CalendarEvent => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const event = value as CalendarEvent;
  return Object.keys(value).every((key) => ["id", "title", "date", "time", "notes"].includes(key)) &&
    typeof event.id === "string" && !!event.id && event.id.length <= 200 && typeof event.title === "string" && !!event.title.trim() && event.title.length <= 200 &&
    typeof event.date === "string" && !!parseCalendarDate(event.date) && typeof event.time === "string" && (event.time === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)) &&
    typeof event.notes === "string" && event.notes.length <= 5000;
};
export function calendarId(): string { return globalThis.crypto?.randomUUID?.() ?? `event-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
