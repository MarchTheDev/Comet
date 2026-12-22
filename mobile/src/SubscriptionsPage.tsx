/**
 * Subscriptions: what is paid for regularly, how much, when, and with what.
 * The list is the workspace's `.comet/subscriptions.json`, the same file the
 * desktop app reads and writes, so it is the same list on every device.
 */
import { useCallback, useEffect, useState } from "react";
import { dateKey, parseCalendarDate } from "../../shared/ts/calendar";
import {
  CURRENCIES, CYCLES, MAX_SUBSCRIPTIONS, PAYMENT_OPTIONS, SUBSCRIPTIONS_FILE, SUBSCRIPTIONS_FOLDER, blankSubscription, daysUntil, formatMoney, nextPayment,
  parseAmount, parseSubscriptions, paymentOption, serializeSubscriptions, sortByNextPayment, subscriptionTotals, tileHue, validSubscription,
  type Subscription, type SubscriptionCycle, type SubscriptionsRead,
} from "../../shared/ts/subscriptions";
import { useApp } from "./App";
import { SiteIcon } from "./SiteIcon";
import type { Device } from "./device";
import { Icon } from "./icons";
import { NoWorkspace, WorkspaceChoice } from "./ListPages";
import { ConfirmSheet, Empty, Fab, Header, SelectField, Sheet, TextField } from "./ui";

const FILE = `${SUBSCRIPTIONS_FOLDER}/${SUBSCRIPTIONS_FILE}`;
/** The list of a workspace. A file that is not there is an empty list; one Comet did not write is reported, never written over. */
export async function loadSubscriptions(device: Pick<Device, "read">, workspace: string): Promise<SubscriptionsRead> {
  const raw = await device.read(workspace, FILE);
  return raw === null ? { status: "ready", subscriptions: [] } : parseSubscriptions(raw);
}
/** Change the list as it is in the file right now, so nothing another device added meanwhile is lost. */
async function changeSubscriptions(device: Device, workspace: string, change: (list: Subscription[]) => Subscription[]): Promise<Subscription[]> {
  const held = await loadSubscriptions(device, workspace);
  if (held.status !== "ready") throw new Error("The subscriptions file of this workspace can't be read, so it was left as it is.");
  const next = change(held.subscriptions);
  if (next.length > MAX_SUBSCRIPTIONS) throw new Error(`A workspace holds up to ${MAX_SUBSCRIPTIONS} subscriptions.`);
  await device.write(workspace, FILE, serializeSubscriptions(next));
  device.poke(workspace);
  return next;
}

const CYCLE_OPTIONS = CYCLES.map((cycle) => ({ id: cycle.id, label: cycle.label }));
const CURRENCY_OPTIONS = CURRENCIES.map((currency) => ({ id: currency, label: currency }));
export function dueText(days: number | null): string {
  return days === null ? "Paid" : days === 0 ? "Today" : days === 1 ? "Tomorrow" : days < 0 ? "Paid" : `In ${days} days`;
}

export function SubscriptionsTool() {
  const app = useApp();
  const { device, workspace } = app;
  const [list, setList] = useState<Subscription[] | null>(null);
  const [problem, setProblem] = useState("");
  const [sheet, setSheet] = useState<{ kind: "edit"; item: Subscription; fresh: boolean } | { kind: "delete"; item: Subscription } | null>(null);
  const today = dateKey(new Date());
  useEffect(() => {
    if (!workspace) { setList([]); return; }
    let alive = true;
    loadSubscriptions(device, workspace).then((read) => {
      if (!alive) return;
      setList(read.subscriptions);
      setProblem(read.status === "ready" ? "" : "The subscriptions file of this workspace was not written by Comet, or by a newer Comet. It is left as it is.");
    }, () => { if (alive) { setList([]); setProblem("The subscriptions of this workspace couldn't be read just now."); } });
    return () => { alive = false; };
  }, [device, workspace, app.filesVersion]);

  const change = useCallback(async (how: (list: Subscription[]) => Subscription[]) => { setList(await changeSubscriptions(device, workspace, how)); app.filesChanged(); }, [device, workspace, app]);
  const lastCurrency = list?.[list.length - 1]?.currency ?? "EUR";
  const shown = list ? sortByNextPayment(list, today) : [];
  const totals = list ? subscriptionTotals(list) : [];
  return (
    <>
      <Header title="Subscriptions" onBack={app.closeDetail}><WorkspaceChoice /></Header>
      <div className="scroll has-fab">
        {!workspace ? <NoWorkspace what="Subscriptions" /> : list === null ? null : (
          <div className="tool-page">
            {problem ? <p className="problem" role="alert">{problem}</p> : null}
            {totals.length ? (
              <section className="card totals">
                {totals.map((total) => (
                  <div key={total.currency} className="pair">
                    <div className="result"><span>Each month</span><strong>{formatMoney(total.monthly, total.currency)}</strong></div>
                    <div className="result"><span>Each year</span><strong>{formatMoney(total.yearly, total.currency)}</strong></div>
                  </div>
                ))}
              </section>
            ) : null}
            {shown.length === 0 && !problem ? <Empty title="No subscriptions yet" text="Add what you pay for regularly: Comet adds it up and tells you when the next payment is. The calendar shows the payments too." /> : null}
            {shown.length ? (
              <ul className="rows">
                {shown.map((item) => {
                  const next = nextPayment(item, today), cycle = CYCLES.find((known) => known.id === item.cycle);
                  return (
                    <li key={item.id} className="row">
                      <button type="button" className="row-main" onClick={() => setSheet({ kind: "edit", item, fresh: false })}>
                        <span className="row-icon"><SiteIcon name={item.name} website={item.website} online={app.settings.iconsOnline} hue={tileHue(item.name)} /></span>
                        <span className="row-text">
                          <span className="row-title">{item.name}</span>
                          <span className="row-meta">{[formatMoney(item.amount, item.currency), cycle?.id === "once" ? "one payment" : cycle ? `every ${cycle.each}` : "", item.payment ? paymentOption(item.payment).label : ""].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span className={next && daysUntil(next, today)! <= 3 ? "due is-soon" : "due"}>{dueText(next ? daysUntil(next, today) : null)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        )}
      </div>
      {workspace && list !== null && !problem ? <Fab label="Add a subscription" onClick={() => setSheet({ kind: "edit", item: blankSubscription(today, lastCurrency), fresh: true })}>{Icon.plus()}</Fab> : null}
      {sheet?.kind === "edit" ? (
        <SubscriptionSheet item={sheet.item} fresh={sheet.fresh} onClose={() => setSheet(null)} onDelete={() => setSheet({ kind: "delete", item: sheet.item })}
          save={(item) => change((held) => (held.some((known) => known.id === item.id) ? held.map((known) => (known.id === item.id ? item : known)) : [...held, item]))} />
      ) : null}
      {sheet?.kind === "delete" ? (
        <ConfirmSheet title={`Remove "${sheet.item.name}"?`} text="It is removed from the list of this workspace, on every device it syncs with." action="Remove" danger onClose={() => setSheet(null)}
          run={() => change((held) => held.filter((known) => known.id !== sheet.item.id))} />
      ) : null}
    </>
  );
}

function SubscriptionSheet({ item, fresh, save, onClose, onDelete }: { item: Subscription; fresh: boolean; save: (item: Subscription) => Promise<void>; onClose: () => void; onDelete: () => void }) {
  const [name, setName] = useState(item.name), [amount, setAmount] = useState(fresh ? "" : String(item.amount)), [currency, setCurrency] = useState(item.currency);
  const [cycle, setCycle] = useState<SubscriptionCycle>(item.cycle), [date, setDate] = useState(item.date), [payment, setPayment] = useState(item.payment), [notes, setNotes] = useState(item.notes), [website, setWebsite] = useState(item.website);
  const [problem, setProblem] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => {
    const sum = parseAmount(amount);
    if (!name.trim()) { setProblem("Give it a name."); return; }
    if (sum === null) { setProblem("Enter the amount as a number, like 9.99."); return; }
    if (!parseCalendarDate(date)) { setProblem("Choose the day it is paid on."); return; }
    const next: Subscription = { ...item, name: name.trim().slice(0, 120), amount: sum, website: website.trim().slice(0, 300), currency, cycle, date, payment, notes: notes.slice(0, 2000) };
    if (!validSubscription(next)) { setProblem("That can't be kept as it is. Check the name, the amount and the day."); return; }
    setBusy(true);
    try { await save(next); onClose(); } catch (failure) { setProblem(failure instanceof Error ? failure.message : "That didn't work."); setBusy(false); }
  };
  return (
    <Sheet title={fresh ? "New subscription" : "Subscription"} onClose={onClose}>
      <form className="form" onSubmit={(event) => { event.preventDefault(); void go(); }}>
        <TextField label="Name" value={name} onChange={(value) => { setName(value); setProblem(""); }} placeholder="A film service, the gym, the rent" />
        <div className="pair"><TextField label="Amount" value={amount} onChange={(value) => { setAmount(value); setProblem(""); }} inputMode="decimal" placeholder="0.00" /><SelectField label="Currency" value={currency} onChange={setCurrency} options={CURRENCY_OPTIONS} /></div>
        <div className="pair"><SelectField label="How often" value={cycle} onChange={(value) => setCycle(value as SubscriptionCycle)} options={CYCLE_OPTIONS} /><TextField label="A day it is paid on" type="date" value={date} onChange={(value) => { setDate(value); setProblem(""); }} /></div>
        <SelectField label="Paid with" value={payment} onChange={setPayment} options={PAYMENT_OPTIONS} />
        <TextField label="Website (optional, only for its icon)" value={website} onChange={setWebsite} inputMode="url" placeholder="example.com" />
        <TextField label="Notes" value={notes} onChange={setNotes} multiline />
        {problem ? <p className="problem" role="alert">{problem}</p> : null}
        <div className="form-actions">
          {fresh ? <button type="button" className="button" onClick={onClose}>Cancel</button> : <button type="button" className="button is-quiet-danger" onClick={onDelete}>Remove</button>}
          <button type="submit" className="button is-main" disabled={busy}>{fresh ? "Add" : "Save"}</button>
        </div>
      </form>
    </Sheet>
  );
}
