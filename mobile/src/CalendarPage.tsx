/**
 * The calendar of a workspace: a month to look over, and the events of the
 * day chosen in it. The events travel with the workspace, so they are the
 * ones the desktop app shows; the payments of the workspace's subscriptions
 * are shown among them, worked out from the list and not kept as events.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { calendarDate, calendarId, dateKey, monthDays, parseCalendarDate, validCalendarEvent, type CalendarEvent } from "../../shared/ts/calendar";
import { isSubscriptionEvent, subscriptionEvents, type Subscription } from "../../shared/ts/subscriptions";
import { useApp } from "./App";
import { Icon, More as Art } from "./icons";
import { feel } from "./motion";
import { NoWorkspace } from "./marks";
import { readEvents, removeEvent, saveEvent } from "./stores";
import { loadSubscriptions } from "./SubscriptionsPage";
import { Header, IconButton, Sheet, TextField, Tile } from "./ui";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarPage() {
  const app = useApp();
  const { workspace, device } = app;
  const today = dateKey(new Date());
  const [month, setMonth] = useState(() => { const now = new Date(); return { year: now.getFullYear(), month: now.getMonth() }; });
  const [chosen, setChosen] = useState(today);
  const [sheet, setSheet] = useState<{ event: CalendarEvent; fresh: boolean } | null>(null);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const events = useMemo(() => (workspace ? readEvents(workspace) : []), [workspace, app.marksVersion]);
  useEffect(() => {
    if (!workspace) { setSubscriptions([]); return; }
    let alive = true;
    loadSubscriptions(device, workspace).then((read) => { if (alive) setSubscriptions(read.subscriptions); }, () => { if (alive) setSubscriptions([]); });
    return () => { alive = false; };
  }, [device, workspace, app.filesVersion]);

  const days = useMemo(() => monthDays(month.year, month.month), [month]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const all = [...(events ?? []), ...subscriptionEvents(subscriptions, dateKey(days[0]), dateKey(days[days.length - 1]))];
    for (const event of all) map.set(event.date, [...(map.get(event.date) ?? []), event]);
    return map;
  }, [events, subscriptions, days]);
  /** Which way the month shown came from, so it slides in from there. */
  const [turned, setTurned] = useState(0);
  const from = useRef<{ x: number; y: number } | null>(null), swiped = useRef(false);
  const touched = (event: React.TouchEvent) => { swiped.current = false; from.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null; };
  const let_go = (event: React.TouchEvent) => {
    const was = from.current, touch = event.changedTouches[0];
    from.current = null;
    if (!was || Math.abs(touch.clientX - was.x) < 50 || Math.abs(touch.clientX - was.x) < Math.abs(touch.clientY - was.y) * 1.5) return;
    swiped.current = true; feel("tick"); step(touch.clientX < was.x ? 1 : -1);
  };
  const step = (by: number) => { setTurned(Math.sign(by)); const next = calendarDate(month.year, month.month + by, 1); if (next.getFullYear() >= 1 && next.getFullYear() <= 9999) setMonth({ year: next.getFullYear(), month: next.getMonth() }); };
  const goToday = () => { const now = new Date(); setMonth({ year: now.getFullYear(), month: now.getMonth() }); setChosen(today); };
  const choose = (date: Date) => { setChosen(dateKey(date)); if (date.getMonth() !== month.month || date.getFullYear() !== month.year) setMonth({ year: date.getFullYear(), month: date.getMonth() }); };
  const chosenDate = parseCalendarDate(chosen);
  const dayEvents = (byDay.get(chosen) ?? []).slice().sort((a, b) => (a.time || "99").localeCompare(b.time || "99") || a.title.localeCompare(b.title));
  const save = (event: CalendarEvent) => { if (!saveEvent(workspace, event)) throw new Error("That couldn't be kept just now."); app.dataChanged(workspace, "calendar"); setChosen(event.date); const day = parseCalendarDate(event.date); if (day) setMonth({ year: day.getFullYear(), month: day.getMonth() }); };
  const remove = (id: string) => { if (!removeEvent(workspace, id)) throw new Error("That couldn't be removed just now."); app.dataChanged(workspace, "calendar"); };
  return (
    <>
      <Header title="Calendar" subtitle={workspace} large>
        {workspace && events !== null ? <IconButton label="New event" onClick={() => setSheet({ event: { id: calendarId(), title: "", date: chosen, time: "", notes: "" }, fresh: true })}>{Icon.plus()}</IconButton> : null}
      </Header>
      <div className="scroll">
        {!workspace ? <NoWorkspace what="Events" /> : events === null ? <p className="problem" role="alert">The calendar of this workspace couldn't be read just now.</p> : (
          <div className="calendar">
            <div className="month-bar">
              <h2 aria-live="polite">{new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(calendarDate(month.year, month.month, 1))}</h2>
              <button type="button" className="text-button" onClick={goToday}>Today</button>
              <IconButton label="The month before" onClick={() => step(-1)}>{Icon.back()}</IconButton>
              <IconButton label="The month after" onClick={() => step(1)}><span className="flip">{Icon.back()}</span></IconButton>
            </div>
            <div key={`${month.year}-${month.month}`} className={turned > 0 ? "month from-after" : turned < 0 ? "month from-before" : "month"} role="grid" aria-label="Month" data-own-swipe onTouchStart={touched} onTouchEnd={let_go}>
              {WEEKDAYS.map((name) => <span key={name} className="weekday" role="columnheader">{name}</span>)}
              {days.map((date) => {
                const key = dateKey(date), count = byDay.get(key)?.length ?? 0;
                const classes = ["day", date.getMonth() !== month.month ? "is-outside" : "", key === today ? "is-today" : "", key === chosen ? "is-chosen" : ""].filter(Boolean).join(" ");
                return (
                  <button key={key} type="button" role="gridcell" className={classes} aria-pressed={key === chosen} aria-label={`${new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long" }).format(date)}${count ? `, ${count} ${count === 1 ? "event" : "events"}` : ""}`} onClick={() => { if (!swiped.current) choose(date); }}>
                    <span>{date.getDate()}</span>
                    <i className={count ? "has-events" : ""} />
                  </button>
                );
              })}
            </div>
            <h2 className="section">{chosenDate ? new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(chosenDate) : ""}{chosen === today ? " · today" : ""}</h2>
            {dayEvents.length === 0 ? <p className="quiet">Nothing on this day.</p> : (
              <ul className="rows">
                {dayEvents.map((event) => {
                  const payment = isSubscriptionEvent(event);
                  return (
                    <li key={event.id} className="row">
                      <button type="button" className="row-main" onClick={() => (payment ? app.say("A payment of a subscription: change it under Subscriptions.") : setSheet({ event, fresh: false }))}>
                        <span className="row-icon">{payment ? <Tile tone="violet">{Art.card()}</Tile> : <Tile tone="rose">{Art.calendar()}</Tile>}</span>
                        <span className="row-text"><span className="row-title">{event.title}</span><span className="row-meta">{[event.time || "All day", event.notes.split("\n")[0]].filter(Boolean).join(" · ")}</span></span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
      {sheet ? <EventSheet event={sheet.event} fresh={sheet.fresh} save={save} remove={remove} onClose={() => setSheet(null)} /> : null}
    </>
  );
}

function EventSheet({ event, fresh, save, remove, onClose }: { event: CalendarEvent; fresh: boolean; save: (event: CalendarEvent) => void; remove: (id: string) => void; onClose: () => void }) {
  const [title, setTitle] = useState(event.title), [date, setDate] = useState(event.date), [time, setTime] = useState(event.time), [notes, setNotes] = useState(event.notes);
  const [problem, setProblem] = useState("");
  const go = () => {
    const next: CalendarEvent = { id: event.id, title: title.trim().slice(0, 200), date, time, notes: notes.slice(0, 5000) };
    if (!next.title) { setProblem("Give the event a title."); return; }
    if (!validCalendarEvent(next)) { setProblem("Choose a day, and a time like 14:30 or none."); return; }
    try { save(next); onClose(); } catch (failure) { setProblem(failure instanceof Error ? failure.message : "That didn't work."); }
  };
  return (
    <Sheet title={fresh ? "New event" : "Event"} onClose={onClose}>
      <form className="form" onSubmit={(submitted) => { submitted.preventDefault(); go(); }}>
        <TextField label="Title" value={title} onChange={(value) => { setTitle(value); setProblem(""); }} />
        <div className="pair"><TextField label="Day" type="date" value={date} onChange={(value) => { setDate(value); setProblem(""); }} /><TextField label="Time (optional)" type="time" value={time} onChange={(value) => { setTime(value); setProblem(""); }} /></div>
        <TextField label="Notes" value={notes} onChange={setNotes} multiline />
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        <div className="form-actions">
          {fresh ? <button type="button" className="button" onClick={onClose}>Cancel</button> : <button type="button" className="button is-quiet-danger" onClick={() => { try { remove(event.id); onClose(); } catch (failure) { setProblem(failure instanceof Error ? failure.message : "That didn't work."); } }}>Remove</button>}
          <button type="submit" className="button is-main">{fresh ? "Add" : "Save"}</button>
        </div>
      </form>
    </Sheet>
  );
}
