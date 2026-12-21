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
import { pathParts } from "./svgPath";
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

/** One shape of a payment mark: what to fill it with, and its path. */
export interface PaymentShape { fill: string; d: string; transform?: string }
/**
 * How a way of paying is drawn: a small badge in the shape of a card, with the
 * mark in the colours people know it by. `box` is the part of the 24 × 24
 * drawing the mark really takes up, so a wide word like VISA fills the badge
 * instead of sitting in the middle of an empty square. A way of paying without
 * a mark of its own (card, bank transfer, cash) has no shapes: it gets a
 * symbol on a tile of its own colour.
 */
export interface PaymentArt { tile: string; ink: string; box: [number, number, number, number] | null; shapes: PaymentShape[] }
type Look = { tile: string; ink: string; box: [number, number, number, number]; paint?: Array<[fill: string, parts: number[]]> };

const WHITE = "#ffffff";
/**
 * The colours of each mark. `paint` gives single shapes of the mark their own
 * colour (the numbers are the shapes in the order `pathParts` returns them);
 * every other shape is drawn in `ink`. An empty colour leaves the shapes out.
 * The boxes were measured from the drawings in a browser.
 */
const PAYMENT_LOOKS: Record<string, Look> = {
  visa: { tile: WHITE, ink: "#1434cb", box: [0, 8.12, 24, 7.75] },
  mastercard: { tile: WHITE, ink: "#eb001b", box: [0, 4.58, 24, 14.83], paint: [["#eb001b", [0]], ["#f79e1b", [1]], ["#ff5f00", [2]]] },
  amex: { tile: WHITE, ink: "#006fcf", box: [0, 0, 24, 24] },
  paypal: { tile: WHITE, ink: "#003087", box: [1.82, 0, 20.36, 24], paint: [["#003087", [0]], ["#009cde", [1]], ["#012169", [2]]] },
  applepay: { tile: WHITE, ink: "#000000", box: [0, 4.32, 24, 15.37] },
  // The G is drawn again in its four colours; the rest of the mark says "Pay".
  googlepay: { tile: WHITE, ink: "#5f6368", box: [0, 7.23, 24, 9.53], paint: [["", [0]]] },
  samsungpay: { tile: "#1428a0", ink: WHITE, box: [0, 6.61, 24, 10.77] },
  klarna: { tile: "#ffb3c7", ink: "#0b051d", box: [0, 2, 24, 20] },
  revolut: { tile: "#191c1f", ink: WHITE, box: [2.42, 0, 19.15, 24] },
  wise: { tile: "#9fe870", ink: "#163300", box: [0, 0.6, 24, 22.81] },
  n26: { tile: "#36a18b", ink: WHITE, box: [0, 3.8, 24, 16.4] },
  monzo: { tile: "#14233c", ink: "#ff4f40", box: [0, 1.17, 24, 21.66] },
  sepa: { tile: WHITE, ink: "#10298e", box: [0, 8.72, 24, 6.56], paint: [["#ffbe00", [2]]] },
  stripe: { tile: "#635bff", ink: WHITE, box: [3.43, 0, 17.13, 24] },
  discover: { tile: WHITE, ink: "#231f20", box: [0, 9.98, 24, 4.05], paint: [["#f47216", [0]]] },
  dinersclub: { tile: WHITE, ink: "#004c97", box: [0, 1.63, 24, 20.75] },
  jcb: { tile: WHITE, ink: "#0b4ea2", box: [0, 8.86, 24, 6.29], paint: [["#e21836", [0]], ["#007b40", [3, 1, 2]], ["#0b4ea2", [4]]] },
  venmo: { tile: "#008cff", ink: WHITE, box: [0, 9.73, 24, 4.55] },
  cashapp: { tile: WHITE, ink: "#00d632", box: [0, 0, 24, 24] },
  alipay: { tile: WHITE, ink: "#1677ff", box: [0.1, 0, 23.8, 24] },
  wechat: { tile: WHITE, ink: "#07c160", box: [0, 2.19, 24, 19.62] },
  bitcoin: { tile: WHITE, ink: "#f7931a", box: [0, 0, 24, 24] },
  ethereum: { tile: WHITE, ink: "#62688f", box: [4.58, 0, 14.84, 24], paint: [["#62688f", [0]], ["#8a92b2", [1]]] },
};
/** The tiles of the ways of paying that have no mark of their own. */
const PLAIN_TILES: Record<PaymentMethod["kind"], string> = { brand: "#5b6b7a", card: "#3b5bdb", bank: "#0f766e", cash: "#2f9e44", other: "#7c5cc4" };

// Google's G in its four colours, drawn where the one-colour G of the mark was.
const GOOGLE_G: PaymentShape[] = [
  ["#ea4335", "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"],
  ["#4285f4", "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"],
  ["#fbbc05", "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"],
  ["#34a853", "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"],
].map(([fill, d]) => ({ fill, d, transform: "translate(0 7.23) scale(0.1646)" }));

const paymentArtCache = new Map<string, PaymentArt>();
export function paymentArt(method: PaymentMethod): PaymentArt {
  const known = paymentArtCache.get(method.id);
  if (known) return known;
  const look = method.icon ? PAYMENT_LOOKS[method.id] : undefined;
  let art: PaymentArt;
  if (!method.icon) art = { tile: PLAIN_TILES[method.kind], ink: WHITE, box: null, shapes: [] };
  else if (!look) art = { tile: `#${method.icon.hex}`, ink: inkOn(method.icon.hex), box: [0, 0, 24, 24], shapes: [{ fill: inkOn(method.icon.hex), d: method.icon.path }] };
  else {
    const parts = pathParts(method.icon.path), painted = new Set((look.paint ?? []).flatMap(([, list]) => list));
    // Shapes that share a colour stay one path, so a hole cut into a letter stays a hole.
    const rest = parts.filter((_, index) => !painted.has(index)).join("");
    const shapes: PaymentShape[] = rest ? [{ fill: look.ink, d: rest }] : [];
    for (const [fill, list] of look.paint ?? []) {
      const d = list.map((index) => parts[index] ?? "").join("");
      if (fill && d) shapes.push({ fill, d });
    }
    if (method.id === "googlepay") shapes.push(...GOOGLE_G);
    art = { tile: look.tile, ink: look.ink, box: look.box, shapes };
  }
  paymentArtCache.set(method.id, art);
  return art;
}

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
