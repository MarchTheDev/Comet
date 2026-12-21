/**
 * Subscriptions: what is paid for regularly, how much, when, and with what.
 *
 * The list is one small file inside the workspace, `.comet/subscriptions.json`,
 * so it travels with the workspace to the other computers it is synced to.
 */
import {
  siAlipay, siAmericanexpress, siApplepay, siBitcoin, siCashapp, siDinersclub, siDiscover, siEthereum, siGooglepay,
  siJcb, siKlarna, siMastercard, siMonzo, siN26, siPaypal, siRevolut, siSamsungpay, siSepa, siStripe, siVenmo, siVisa,
  siWechat, siWise, type SimpleIcon,
} from "simple-icons";
import { calendarDate, dateKey, parseCalendarDate, type CalendarEvent } from "./calendar";
import { brandIconForName } from "./siteIcons";
import { joinPath } from "./vault";

export type SubscriptionCycle = "once" | "weekly" | "monthly" | "quarterly" | "halfyearly" | "yearly";
export interface Subscription {
  id: string;
  name: string;
  /** Optional web address, used only to find the icon of a brand Comet has no icon for. */
  website: string;
  amount: number;
  currency: string;
  cycle: SubscriptionCycle;
  /** A day it is paid on, `YYYY-MM-DD`. Later payments follow from it by the cycle. */
  date: string;
  payment: string;
  notes: string;
}
interface SubscriptionDocument { format: "comet-subscriptions"; version: 1; subscriptions: Subscription[] }

export const SUBSCRIPTIONS_FOLDER = ".comet";
export const SUBSCRIPTIONS_FILE = "subscriptions.json";
export const MAX_SUBSCRIPTIONS = 500;
export const subscriptionsPath = (vault: string) => joinPath(joinPath(vault, SUBSCRIPTIONS_FOLDER), SUBSCRIPTIONS_FILE);

export const CYCLES: { id: SubscriptionCycle; label: string; each: string; months: number }[] = [
  { id: "weekly", label: "Every week", each: "week", months: 0 },
  { id: "monthly", label: "Every month", each: "month", months: 1 },
  { id: "quarterly", label: "Every 3 months", each: "3 months", months: 3 },
  { id: "halfyearly", label: "Every 6 months", each: "6 months", months: 6 },
  { id: "yearly", label: "Every year", each: "year", months: 12 },
  { id: "once", label: "One payment", each: "once", months: 0 },
];
const CYCLE_IDS = new Set<string>(CYCLES.map((cycle) => cycle.id));

export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON", "BRL", "MXN", "INR", "CNY", "TRY"];

export interface PaymentMethod { id: string; label: string; icon: SimpleIcon | null; kind: "brand" | "card" | "bank" | "cash" | "other" }
/** Ways of paying. The brands are drawn with their own mark; the rest get a plain symbol. */
export const PAYMENT_METHODS: PaymentMethod[] = [
  { id: "", label: "Not set", icon: null, kind: "other" },
  { id: "card", label: "Card", icon: null, kind: "card" },
  { id: "visa", label: "Visa", icon: siVisa, kind: "brand" },
  { id: "mastercard", label: "Mastercard", icon: siMastercard, kind: "brand" },
  { id: "amex", label: "American Express", icon: siAmericanexpress, kind: "brand" },
  { id: "paypal", label: "PayPal", icon: siPaypal, kind: "brand" },
  { id: "applepay", label: "Apple Pay", icon: siApplepay, kind: "brand" },
  { id: "googlepay", label: "Google Pay", icon: siGooglepay, kind: "brand" },
  { id: "samsungpay", label: "Samsung Pay", icon: siSamsungpay, kind: "brand" },
  { id: "klarna", label: "Klarna", icon: siKlarna, kind: "brand" },
  { id: "revolut", label: "Revolut", icon: siRevolut, kind: "brand" },
  { id: "wise", label: "Wise", icon: siWise, kind: "brand" },
  { id: "n26", label: "N26", icon: siN26, kind: "brand" },
  { id: "monzo", label: "Monzo", icon: siMonzo, kind: "brand" },
  { id: "sepa", label: "SEPA direct debit", icon: siSepa, kind: "brand" },
  { id: "bank", label: "Bank transfer", icon: null, kind: "bank" },
  { id: "stripe", label: "Stripe", icon: siStripe, kind: "brand" },
  { id: "discover", label: "Discover", icon: siDiscover, kind: "brand" },
  { id: "dinersclub", label: "Diners Club", icon: siDinersclub, kind: "brand" },
  { id: "jcb", label: "JCB", icon: siJcb, kind: "brand" },
  { id: "venmo", label: "Venmo", icon: siVenmo, kind: "brand" },
  { id: "cashapp", label: "Cash App", icon: siCashapp, kind: "brand" },
  { id: "alipay", label: "Alipay", icon: siAlipay, kind: "brand" },
  { id: "wechat", label: "WeChat Pay", icon: siWechat, kind: "brand" },
  { id: "bitcoin", label: "Bitcoin", icon: siBitcoin, kind: "brand" },
  { id: "ethereum", label: "Ethereum", icon: siEthereum, kind: "brand" },
  { id: "cash", label: "Cash", icon: null, kind: "cash" },
  { id: "other", label: "Other", icon: null, kind: "other" },
];
const PAYMENT_IDS = new Set(PAYMENT_METHODS.map((method) => method.id));
export const paymentMethod = (id: string): PaymentMethod => PAYMENT_METHODS.find((method) => method.id === id) ?? PAYMENT_METHODS[0];

export function subscriptionId(): string {
  try { return crypto.randomUUID(); } catch { return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
}
export const blankSubscription = (date: string, currency = "EUR"): Subscription => ({ id: subscriptionId(), name: "", website: "", amount: 0, currency, cycle: "monthly", date, payment: "", notes: "" });

const KEYS = ["id", "name", "website", "amount", "currency", "cycle", "date", "payment", "notes"];
export function validSubscription(value: unknown): value is Subscription {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Subscription;
  return Object.keys(item).every((key) => KEYS.includes(key)) &&
    typeof item.id === "string" && !!item.id && item.id.length <= 100 &&
    typeof item.name === "string" && !!item.name.trim() && item.name.length <= 120 &&
    typeof item.website === "string" && item.website.length <= 300 &&
    typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount >= 0 && item.amount <= 1_000_000_000 &&
    typeof item.currency === "string" && /^[A-Z]{3}$/.test(item.currency) &&
    typeof item.cycle === "string" && CYCLE_IDS.has(item.cycle) &&
    typeof item.date === "string" && !!parseCalendarDate(item.date) &&
    typeof item.payment === "string" && PAYMENT_IDS.has(item.payment) &&
    typeof item.notes === "string" && item.notes.length <= 2000;
}

export type SubscriptionsRead = { status: "ready"; subscriptions: Subscription[] } | { status: "invalid"; subscriptions: [] };
/** The list in a file's text. Text that is not a list Comet wrote is reported, never guessed at. */
export function parseSubscriptions(raw: string): SubscriptionsRead {
  try {
    if (!raw.trim()) return { status: "ready", subscriptions: [] };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { status: "invalid", subscriptions: [] };
    const doc = parsed as SubscriptionDocument;
    if (doc.format !== "comet-subscriptions" || doc.version !== 1 || !Array.isArray(doc.subscriptions) || doc.subscriptions.length > MAX_SUBSCRIPTIONS ||
      !doc.subscriptions.every(validSubscription) || new Set(doc.subscriptions.map((item) => item.id)).size !== doc.subscriptions.length) return { status: "invalid", subscriptions: [] };
    return { status: "ready", subscriptions: doc.subscriptions };
  } catch { return { status: "invalid", subscriptions: [] }; }
}
export function serializeSubscriptions(subscriptions: Subscription[]): string {
  return `${JSON.stringify({ format: "comet-subscriptions", version: 1, subscriptions } satisfies SubscriptionDocument, null, 2)}\n`;
}

const daysInMonth = (year: number, month: number) => calendarDate(year, month + 1, 0).getDate();
/** The same day of a later month; the 31st becomes the last day of a shorter month. */
function monthsLater(start: Date, months: number): Date {
  const total = start.getFullYear() * 12 + start.getMonth() + months;
  const year = Math.floor(total / 12), month = total % 12;
  return calendarDate(year, month, Math.min(start.getDate(), daysInMonth(year, month)));
}
const DAY = 86_400_000;
const dayNumber = (date: Date) => Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);

/** The days a subscription is paid on, from `from` to `to` (both included, `YYYY-MM-DD`). */
export function paymentDays(subscription: Pick<Subscription, "date" | "cycle">, from: string, to: string, limit = 400): string[] {
  const start = parseCalendarDate(subscription.date), first = parseCalendarDate(from), last = parseCalendarDate(to);
  if (!start || !first || !last || last < first) return [];
  const days: string[] = [];
  const cycle = CYCLES.find((item) => item.id === subscription.cycle);
  if (!cycle || subscription.cycle === "once") return subscription.date >= from && subscription.date <= to ? [subscription.date] : [];
  if (subscription.cycle === "weekly") {
    let index = Math.max(0, Math.ceil((dayNumber(first) - dayNumber(start)) / 7));
    for (; days.length < limit; index++) {
      const day = calendarDate(start.getFullYear(), start.getMonth(), start.getDate() + index * 7);
      if (day > last) break;
      days.push(dateKey(day));
    }
    return days;
  }
  const apart = (first.getFullYear() - start.getFullYear()) * 12 + first.getMonth() - start.getMonth();
  let index = Math.max(0, Math.floor(apart / cycle.months) - 1);
  for (; days.length < limit; index++) {
    const day = monthsLater(start, index * cycle.months);
    if (day > last || day.getFullYear() > 9999) break;
    if (day >= first) days.push(dateKey(day));
  }
  return days;
}

/** The next day it is paid on, today included. Null when a single payment is already past. */
export function nextPayment(subscription: Pick<Subscription, "date" | "cycle">, today: string): string | null {
  if (subscription.date >= today) return subscription.date;
  const from = parseCalendarDate(today);
  if (!from) return null;
  const horizon = dateKey(calendarDate(Math.min(9999, from.getFullYear() + 2), from.getMonth(), from.getDate()));
  return paymentDays(subscription, today, horizon, 1)[0] ?? null;
}
export function daysUntil(day: string, today: string): number | null {
  const a = parseCalendarDate(day), b = parseCalendarDate(today);
  return a && b ? dayNumber(a) - dayNumber(b) : null;
}

/** What a subscription costs per month, on average. A single payment is not a running cost. */
export function monthlyCost(subscription: Pick<Subscription, "amount" | "cycle">): number {
  const cycle = CYCLES.find((item) => item.id === subscription.cycle);
  if (!cycle || subscription.cycle === "once") return 0;
  return subscription.cycle === "weekly" ? subscription.amount * 52 / 12 : subscription.amount / cycle.months;
}
/** Per month and per year, one line for each currency in use, largest first. */
export function subscriptionTotals(subscriptions: readonly Subscription[]): { currency: string; monthly: number; yearly: number }[] {
  const byCurrency = new Map<string, number>();
  for (const item of subscriptions) byCurrency.set(item.currency, (byCurrency.get(item.currency) ?? 0) + monthlyCost(item));
  return [...byCurrency].filter(([, monthly]) => monthly > 0).map(([currency, monthly]) => ({ currency, monthly, yearly: monthly * 12 })).sort((a, b) => b.monthly - a.monthly);
}
export function formatMoney(amount: number, currency: string): string {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount); }
  catch { return `${amount.toFixed(2)} ${currency}`; }
}
/** "12,50" or "12.50" as typed. Null when it is not an amount. */
export function parseAmount(text: string): number | null {
  const cleaned = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,10}(?:\.\d{0,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

/** Soonest payment first; single payments already made go to the end. */
export function sortByNextPayment(subscriptions: readonly Subscription[], today: string): Subscription[] {
  return [...subscriptions].sort((a, b) => (nextPayment(a, today) ?? "9999-99-99").localeCompare(nextPayment(b, today) ?? "9999-99-99") || a.name.localeCompare(b.name));
}

/** The brand mark Comet carries for a subscription's name, if any. */
export const subscriptionBrand = (subscription: Pick<Subscription, "name">) => brandIconForName(subscription.name);

/** A colour for the tile of a subscription that has no brand mark, steady for a given name. */
export function tileHue(name: string): number {
  let hash = 0;
  for (const char of name.trim().toLowerCase()) hash = (hash * 31 + char.codePointAt(0)!) % 360;
  return hash;
}
/** White or dark ink, whichever reads on a brand's colour. */
export function inkOn(hex: string): "#ffffff" | "#16212b" {
  const value = /^[0-9a-f]{6}$/i.test(hex) ? hex : "808080";
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? "#16212b" : "#ffffff";
}

export const SUBSCRIPTION_EVENT_PREFIX = "subscription:";
/** The payments of the list between two days, as calendar entries. They are worked out, not stored. */
export function subscriptionEvents(subscriptions: readonly Subscription[], from: string, to: string): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const item of subscriptions) {
    const method = paymentMethod(item.payment);
    const notes = [method.id ? `Paid with ${method.label}` : "", item.notes].filter(Boolean).join("\n");
    for (const day of paymentDays(item, from, to)) {
      events.push({ id: `${SUBSCRIPTION_EVENT_PREFIX}${item.id}:${day}`, title: `${item.name} · ${formatMoney(item.amount, item.currency)}`, date: day, time: "", notes });
    }
  }
  return events;
}
export const isSubscriptionEvent = (event: Pick<CalendarEvent, "id">) => event.id.startsWith(SUBSCRIPTION_EVENT_PREFIX);

const escapeIcs = (value: string) => value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
/** One repeating entry per subscription, for the calendar export. */
export function subscriptionIcsLines(subscriptions: readonly Subscription[], stamp: string): string[] {
  const lines: string[] = [];
  for (const item of subscriptions) {
    const start = parseCalendarDate(item.date);
    if (!start) continue;
    const day = start.getDate();
    const lastDays = day > 28 ? `;BYMONTHDAY=${Array.from({ length: day - 27 }, (_, index) => 28 + index).join(",")};BYSETPOS=-1` : "";
    const rule = item.cycle === "weekly" ? "FREQ=WEEKLY" : item.cycle === "monthly" ? `FREQ=MONTHLY${lastDays}` : item.cycle === "quarterly" ? `FREQ=MONTHLY;INTERVAL=3${lastDays}`
      : item.cycle === "halfyearly" ? `FREQ=MONTHLY;INTERVAL=6${lastDays}` : item.cycle === "yearly" ? (start.getMonth() === 1 && day === 29 ? "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1" : "FREQ=YEARLY") : "";
    const method = paymentMethod(item.payment);
    const notes = [method.id ? `Paid with ${method.label}` : "", item.notes].filter(Boolean).join("\n");
    lines.push("BEGIN:VEVENT", `UID:subscription-${escapeIcs(item.id)}@comet.local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${item.date.replace(/-/g, "")}`);
    if (rule) lines.push(`RRULE:${rule}`);
    lines.push(`SUMMARY:${escapeIcs(`${item.name} · ${formatMoney(item.amount, item.currency)}`)}`);
    if (notes) lines.push(`DESCRIPTION:${escapeIcs(notes)}`);
    lines.push("END:VEVENT");
  }
  return lines;
}
