import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Banknote, CalendarClock, CreditCard, GripVertical, Landmark, Pencil, Plus, Trash2, Wallet, WalletCards, X } from "lucide-react";
import { AppSelect } from "./AppSelect";
import { SiteIcon } from "./SiteIcon";
import { ToolDateField } from "./ToolDateField";
import { dateKey, parseCalendarDate } from "./utils/calendar";
import { siteForName } from "./utils/siteIcons";
import {
  blankSubscription, CURRENCIES, CYCLES, daysUntil, formatMoney, inkOn, MAX_SUBSCRIPTIONS, nextPayment, parseAmount, parseSubscriptions,
  PAYMENT_METHODS, paymentArt, paymentMethod, serializeSubscriptions, sortByNextPayment, subscriptionBrand, SUBSCRIPTIONS_FILE, subscriptionTotals, tileHue,
  type PaymentMethod, type Subscription, type SubscriptionCycle,
} from "./utils/subscriptions";
import { readAppFile, writeAppFile } from "./utils/vaultBridge";

/** The mark of the service: its own logo when Comet carries it, its site's icon when allowed, or its first letter. */
export function SubscriptionIcon({ subscription, online }: { subscription: Pick<Subscription, "name" | "website">; online: boolean }) {
  const brand = subscriptionBrand(subscription);
  if (brand) {
    return <span className="subscription-icon is-brand" style={{ background: `#${brand.hex}` }} title={brand.title}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill={inkOn(brand.hex)} d={brand.path} /></svg>
    </span>;
  }
  // The letter tile has a colour of its own, also when it stands in for a site icon that could not be fetched.
  const letter = <span className="subscription-letter" style={{ background: `hsl(${tileHue(subscription.name)} 46% 46%)` }} aria-hidden="true">{(subscription.name.trim()[0] ?? "?").toUpperCase()}</span>;
  const site = online ? siteForName(subscription.name, subscription.website) : "";
  return <span className={`subscription-icon${site ? " is-site" : " is-letter"}`}>
    {site ? <SiteIcon website={site} fallback={letter} /> : letter}
  </span>;
}

/**
 * A way of paying, drawn as a small badge in the shape of a card: the brand's
 * mark in its own colours, or a symbol on a coloured tile for the ways of
 * paying that have no mark. `size` is the height; the badge is half as wide again.
 */
export function PaymentIcon({ method, size = 20 }: { method: PaymentMethod; size?: number }) {
  const art = paymentArt(method), width = Math.round(size * 1.5);
  const Icon = method.kind === "card" ? CreditCard : method.kind === "bank" ? Landmark : method.kind === "cash" ? Banknote : Wallet;
  return <span className={`payment-icon${art.tile.toLowerCase() === "#ffffff" ? " is-light" : ""}`} data-payment={method.id || "none"} style={{ width, height: size, background: art.tile, borderRadius: Math.max(3, Math.round(size * 0.2)) }} aria-hidden="true">
    {art.box
      ? <svg viewBox={art.box.join(" ")} preserveAspectRatio="xMidYMid meet">{art.shapes.map((shape, index) => <path key={index} fill={shape.fill} d={shape.d} transform={shape.transform} />)}</svg>
      : <Icon size={Math.round(size * 0.7)} color={art.ink} strokeWidth={2.1} />}
  </span>;
}

const shortDate = (key: string) => { const date = parseCalendarDate(key); return date ? new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(date) : key; };
function when(days: number | null): string {
  if (days === null) return "";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return days < 0 ? `${-days} days ago` : `in ${days} days`;
}

type Draft = { item: Subscription; amount: string; editing: boolean };

/**
 * The list of subscriptions of a workspace. It is read from, and saved to, a
 * file inside the workspace, so it is the same list on every computer the
 * workspace is synced to.
 */
export function SubscriptionsTool({ vault, iconsOnline, onCalendar }: { vault: string; iconsOnline: boolean; onCalendar: boolean }) {
  const [today] = useState(() => dateKey(new Date()));
  const [state, setState] = useState<"loading" | "ready" | "invalid" | "unavailable">("loading");
  const [list, setList] = useState<Subscription[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState("");
  // "My order" shows the list as the file keeps it, and lets rows be dragged
  // into a new order; "Next payment" (the default) sorts by what is due.
  const [orderMode, setOrderMode] = useState<"due" | "manual">("due");
  const [dragId, setDragId] = useState("");
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);
  const [error, setError] = useState("");
  const exists = useRef(false), busy = useRef(false), request = useRef(0);

  const load = useCallback(async () => {
    const mine = ++request.current;
    try {
      const raw = await readAppFile(vault, SUBSCRIPTIONS_FILE);
      if (mine !== request.current) return;
      exists.current = raw !== null;
      const read = parseSubscriptions(raw ?? "");
      setList(read.subscriptions);
      setState(read.status);
    } catch {
      if (mine === request.current) setState("unavailable");
    }
  }, [vault]);
  useEffect(() => { void load(); }, [load]);
  // Another computer may have changed the list while this window was in the background.
  useEffect(() => {
    const refresh = () => { if (!document.hidden && !busy.current) void load(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);

  const store = async (next: Subscription[]): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    try {
      await writeAppFile(vault, SUBSCRIPTIONS_FILE, serializeSubscriptions(next), exists.current);
      exists.current = true;
      setList(next);
      setError("");
      return true;
    } catch (failure) {
      setError(`Couldn't save the list${failure instanceof Error && failure.message ? `: ${failure.message}` : "."} Nothing was changed.`);
      return false;
    } finally { busy.current = false; }
  };

  const sorted = useMemo(() => sortByNextPayment(list, today), [list, today]);
  const totals = useMemo(() => subscriptionTotals(list), [list]);
  const soonest = sorted.find((item) => nextPayment(item, today));
  const lastCurrency = list.length ? list[list.length - 1].currency : "EUR";

  const begin = (item?: Subscription) => {
    setDeleting(""); setError("");
    setDraft(item ? { item: { ...item }, amount: String(item.amount).replace(".", ","), editing: true } : { item: blankSubscription(today, lastCurrency), amount: "", editing: false });
  };
  const change = (patch: Partial<Subscription>) => setDraft((current) => current ? { ...current, item: { ...current.item, ...patch } } : current);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const name = draft.item.name.trim(), amount = parseAmount(draft.amount);
    if (!name) { setError("Give the subscription a name."); return; }
    if (amount === null) { setError("Enter the amount as a number, such as 12,99."); return; }
    if (!parseCalendarDate(draft.item.date)) { setError("Choose the day it is paid on."); return; }
    const item = { ...draft.item, name, amount, website: draft.item.website.trim(), notes: draft.item.notes.trim() };
    const next = draft.editing ? list.map((existing) => existing.id === item.id ? item : existing) : [...list, item];
    if (await store(next)) setDraft(null);
  };
  const remove = async (id: string) => { if (await store(list.filter((item) => item.id !== id))) { setDeleting(""); setDraft(null); } };
  const shown = orderMode === "due" ? sorted : list;
  const moveItem = (fromId: string, toId: string, after: boolean) => {
    const from = list.findIndex((item) => item.id === fromId);
    if (from < 0 || fromId === toId) return;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    let to = next.findIndex((item) => item.id === toId);
    if (to < 0) return;
    if (after) to += 1;
    next.splice(to, 0, moved);
    void store(next);
  };

  if (state === "loading") return <div className="tool-surface subscriptions-empty"><span>Opening your subscriptions…</span></div>;
  if (state !== "ready") return <div className="tool-surface subscriptions-empty" role="alert">
    <strong>{state === "invalid" ? "This list can't be read" : "The list isn't available"}</strong>
    <span>{state === "invalid" ? "The subscriptions file in this workspace was written by a newer Comet, or is damaged. It has not been changed." : "Comet couldn't read the subscriptions file in this workspace. It has not been changed."}</span>
    <button type="button" className="secondary-button" onClick={() => void load()}>Try again</button>
  </div>;

  return <div className="subscriptions">
    <div className="subscriptions-summary">
      <div className="subscriptions-stat"><span>PER MONTH</span>{totals.length ? totals.map((total) => <strong key={total.currency}>{formatMoney(total.monthly, total.currency)}</strong>) : <strong>—</strong>}</div>
      <div className="subscriptions-stat"><span>PER YEAR</span>{totals.length ? totals.map((total) => <strong key={total.currency}>{formatMoney(total.yearly, total.currency)}</strong>) : <strong>—</strong>}</div>
      <div className="subscriptions-stat is-next"><span>NEXT PAYMENT</span>{soonest ? <><strong>{soonest.name}</strong><small>{shortDate(nextPayment(soonest, today)!)} · {when(daysUntil(nextPayment(soonest, today)!, today))}</small></> : <strong>—</strong>}</div>
      <button type="button" className="primary-button subscriptions-add" disabled={list.length >= MAX_SUBSCRIPTIONS} onClick={() => begin()}><Plus size={15} /> Add subscription</button>
    </div>
    {error && !draft && <div className="dialog-error" role="alert">{error}</div>}

    {draft && <form className="tool-surface subscription-form" onSubmit={(event) => void save(event)} aria-label={draft.editing ? "Edit subscription" : "New subscription"}>
      <div className="subscription-form-heading">
        <SubscriptionIcon subscription={draft.item} online={iconsOnline} />
        <div><span className="tools-kicker">{draft.editing ? "EDIT" : "NEW"}</span><h2>{draft.item.name.trim() || "Subscription"}</h2></div>
        <button type="button" className="subscription-close" aria-label="Close without saving" onClick={() => { setDraft(null); setError(""); }}><X size={17} /></button>
      </div>
      <div className="subscription-form-grid">
        <label className="tool-field is-wide"><span>Name</span><span className="tool-input-wrap"><input autoFocus required maxLength={120} aria-label="Name" placeholder="Netflix, Spotify, gym…" value={draft.item.name} onChange={(event) => change({ name: event.target.value })} /></span></label>
        <label className="tool-field"><span>Amount</span><span className="tool-input-wrap"><input required inputMode="decimal" aria-label="Amount" placeholder="0,00" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /></span></label>
        <div className="tool-field"><span>Currency</span><AppSelect label="Currency" value={draft.item.currency} onChange={(value) => change({ currency: value })}>{[...new Set([draft.item.currency, ...CURRENCIES])].map((code) => <option key={code} value={code}>{code}</option>)}</AppSelect></div>
        <div className="tool-field"><span>How often</span><AppSelect label="How often" value={draft.item.cycle} onChange={(value) => change({ cycle: value as SubscriptionCycle })}>{CYCLES.map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.label}</option>)}</AppSelect></div>
        <ToolDateField label={draft.item.cycle === "once" ? "Paid on" : "A day it is paid on"} value={draft.item.date} onChange={(value) => change({ date: value })} />
        <div className="tool-field is-wide"><span>Paid with</span>
          <div className="payment-choices" role="radiogroup" aria-label="Paid with">{PAYMENT_METHODS.filter((method) => method.id).map((method) =>
            <button type="button" role="radio" key={method.id} aria-checked={draft.item.payment === method.id} className={`payment-choice${draft.item.payment === method.id ? " is-chosen" : ""}`} onClick={() => change({ payment: draft.item.payment === method.id ? "" : method.id })}>
              <PaymentIcon method={method} size={22} /><span>{method.label}</span>
            </button>)}</div>
        </div>
        <label className="tool-field is-wide"><span>Notes <small>optional</small></span><textarea className="subscription-notes" maxLength={2000} aria-label="Notes" placeholder="Plan, who shares it, when to cancel…" value={draft.item.notes} onChange={(event) => change({ notes: event.target.value })} /></label>
        <label className="tool-field is-wide"><span>Website <small>optional, only used to find the icon</small></span><span className="tool-input-wrap"><input maxLength={300} aria-label="Website" placeholder="example.com" value={draft.item.website} onChange={(event) => change({ website: event.target.value })} /></span></label>
      </div>
      {error && <div className="dialog-error" role="alert">{error}</div>}
      <div className="subscription-form-actions">
        {draft.editing && (deleting === draft.item.id
          ? <span className="subscription-delete-confirm">Delete it?<button type="button" className="danger-button" onClick={() => void remove(draft.item.id)}>Delete</button><button type="button" className="secondary-button" onClick={() => setDeleting("")}>Keep</button></span>
          : <button type="button" className="subscription-delete" onClick={() => setDeleting(draft.item.id)}><Trash2 size={14} /> Delete</button>)}
        <span className="subscription-form-spacer" />
        <button type="button" className="secondary-button" onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
        <button type="submit" className="primary-button">{draft.editing ? "Save" : "Add"}</button>
      </div>
    </form>}

    {list.length > 1 && <div className="subscriptions-order-bar">
      <div className="subscriptions-order-toggle" role="group" aria-label="Subscription order">
        <button type="button" className={orderMode === "due" ? "is-active" : ""} aria-pressed={orderMode === "due"} onClick={() => setOrderMode("due")}>Next payment</button>
        <button type="button" className={orderMode === "manual" ? "is-active" : ""} aria-pressed={orderMode === "manual"} onClick={() => setOrderMode("manual")}>My order</button>
      </div>
      {orderMode === "manual" && <span className="subscriptions-order-hint">Drag a row to put it where you want it.</span>}
    </div>}
    {shown.length ? <div className="subscription-list">{shown.map((item) => {
      const next = nextPayment(item, today), method = paymentMethod(item.payment), cycle = CYCLES.find((entry) => entry.id === item.cycle);
      const days = next ? daysUntil(next, today) : null;
      return <article
        className={`subscription-card${draft?.item.id === item.id ? " is-open" : ""}${next ? "" : " is-over"}${dragId === item.id ? " is-dragging" : ""}${dropTarget?.id === item.id ? (dropTarget.after ? " is-drop-after" : " is-drop-before") : ""}`}
        key={item.id}
        draggable={orderMode === "manual"}
        onDragStart={(event) => { setDragId(item.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); }}
        onDragOver={(event) => {
          if (orderMode !== "manual" || !dragId || dragId === item.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const rect = event.currentTarget.getBoundingClientRect();
          const after = event.clientY > rect.top + rect.height / 2;
          setDropTarget((current) => (current?.id === item.id && current.after === after ? current : { id: item.id, after }));
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (dragId && dropTarget?.id === item.id) moveItem(dragId, item.id, dropTarget.after);
          setDragId(""); setDropTarget(null);
        }}
        onDragEnd={() => { setDragId(""); setDropTarget(null); }}>
        {orderMode === "manual" && <span className="subscription-grip" aria-hidden="true"><GripVertical size={15} /></span>}
        <SubscriptionIcon subscription={item} online={iconsOnline} />
        <div className="subscription-main">
          <strong>{item.name}</strong>
          <span className="subscription-when"><CalendarClock size={13} aria-hidden="true" />{next ? <>{shortDate(next)} <em className={days !== null && days <= 3 ? "is-soon" : ""}>{when(days)}</em></> : <>Paid on {shortDate(item.date)}</>}</span>
          {item.notes && <p>{item.notes}</p>}
        </div>
        <div className="subscription-cost">
          <strong>{formatMoney(item.amount, item.currency)}</strong>
          <small>{item.cycle === "once" ? "one payment" : `every ${cycle?.each ?? "month"}`}</small>
          {method.id && <span className="payment-chip" title={`Paid with ${method.label}`}><PaymentIcon method={method} size={18} /><span>{method.label}</span></span>}
        </div>
        <span className="subscription-row-actions">
          {deleting === item.id
            ? <span className="subscription-row-confirm" role="alert">Delete it?<button type="button" className="danger-button" onClick={() => void remove(item.id)}>Delete</button><button type="button" className="secondary-button" onClick={() => setDeleting("")}>Keep</button></span>
            : <>
                <button type="button" className="subscription-delete-row" aria-label={`Delete ${item.name}`} title="Delete" onClick={() => setDeleting(item.id)}><Trash2 size={15} /></button>
                <button type="button" className="subscription-edit" aria-label={`Edit ${item.name}`} title="Edit" onClick={() => begin(item)}><Pencil size={15} /></button>
              </>}
        </span>
      </article>;
    })}</div> : !draft && <div className="tool-surface subscriptions-empty">
      <Wallet size={24} aria-hidden="true" />
      <strong>Nothing here yet</strong>
      <span>Add what you pay for regularly, and see what it comes to each month and when the next payment is due.</span>
      <button type="button" className="primary-button" onClick={() => begin()}><Plus size={15} /> Add subscription</button>
    </div>}
    <p className="tool-footnote subscriptions-footnote">Kept in this workspace, so it is the same on every computer the workspace is synced to. {onCalendar ? "Payments are shown on the calendar." : "To see payments on the calendar, turn that on in Settings."}</p>
  </div>;
}

/** Subscriptions as a page of its own, opened from the sidebar. */
export function SubscriptionsView({ vault, iconsOnline, onCalendar }: { vault: string; iconsOnline: boolean; onCalendar: boolean }) {
  return <section className="tools-page subscriptions-page" aria-labelledby="subscriptions-title">
    <header className="tools-detail-heading"><span className="tools-detail-icon"><WalletCards size={22} aria-hidden="true" /></span><div><span className="tools-kicker">WHAT YOU PAY FOR</span><h1 id="subscriptions-title">Subscriptions</h1><p>Keep track of what you pay for regularly, and when the next payment is due.</p></div></header>
    <SubscriptionsTool vault={vault} iconsOnline={iconsOnline} onCalendar={onCalendar} />
  </section>;
}
