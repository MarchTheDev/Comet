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
import { parseCalendarDate } from "./calendar";
import { brandIconForName } from "./siteIcons";
import { pathParts } from "./svgPath";
import { joinPath } from "./vault";
// The list itself and the sums are shared with Comet Mobile.
import { PAYMENT_OPTIONS, SUBSCRIPTIONS_FILE, SUBSCRIPTIONS_FOLDER, formatMoney, inkOn, type PaymentOption, type Subscription } from "../../../shared/ts/subscriptions";
export * from "../../../shared/ts/subscriptions";

export const subscriptionsPath = (vault: string) => joinPath(joinPath(vault, SUBSCRIPTIONS_FOLDER), SUBSCRIPTIONS_FILE);

export interface PaymentMethod extends PaymentOption { icon: SimpleIcon | null }
const PAYMENT_ICONS: Record<string, SimpleIcon> = { visa: siVisa, mastercard: siMastercard, amex: siAmericanexpress, paypal: siPaypal, applepay: siApplepay, googlepay: siGooglepay, samsungpay: siSamsungpay, klarna: siKlarna, revolut: siRevolut, wise: siWise, n26: siN26, monzo: siMonzo, sepa: siSepa, stripe: siStripe, discover: siDiscover, dinersclub: siDinersclub, jcb: siJcb, venmo: siVenmo, cashapp: siCashapp, alipay: siAlipay, wechat: siWechat, bitcoin: siBitcoin, ethereum: siEthereum };
/** Ways of paying. The brands are drawn with their own mark; the rest get a plain symbol. */
export const PAYMENT_METHODS: PaymentMethod[] = PAYMENT_OPTIONS.map((option) => ({ ...option, icon: PAYMENT_ICONS[option.id] ?? null }));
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

export const subscriptionBrand = (subscription: Pick<Subscription, "name">) => brandIconForName(subscription.name);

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
