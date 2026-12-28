/**
 * Currency exchange: a converter between any two currencies, the favorite
 * currencies below it, and the live rates behind both. The pages themselves
 * are each app's own.
 *
 * The rates are Coinbase's public ones (docs.cdp.coinbase.com, "Exchange
 * rates"), which follow the market and need no account or key. All rates are
 * asked for at once, so the service never learns which currencies are looked
 * at, and the last ones are remembered for when there is no connection.
 *
 * The favorites belong to the person, not to one workspace. They travel the
 * way the keyboard shortcuts do: in `.comet/currencies.json` of every
 * workspace that is opened (see `workspaceData.ts`).
 */
import type { Records } from "./portable";
import { parseToolNumber } from "./toolsMath";
import { DATA_FILE_NAMES, type DataKindSpec } from "./workspaceData";

export const RATES_URL = "https://api.coinbase.com/v2/exchange-rates?currency=EUR";
export const STARTING_CURRENCIES = ["EUR", "USD", "GBP"];
/** The money in use today, the most used first. The service also lists coins, some under the code of a currency that is gone, so only these are taken from it. */
const CODES = ("EUR USD GBP CHF JPY CAD AUD CNY INR SEK NOK DKK PLN CZK HUF RON TRY BRL MXN "
  + "AED AFN ALL AMD AOA ARS AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BSD BTN BWP BYN BZD CDF CLP COP CRC CUP CVE DJF DOP DZD EGP ERN ETB FJD FKP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG "
  + "IDR ILS IQD IRR ISK JMD JOD KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MYR MZN NAD NGN NIO NPR NZD OMR PAB PEN PGK PHP PKR PYG "
  + "QAR RSD RUB RWF SAR SBD SCR SDG SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TTD TWD TZS UAH UGX UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG").split(" ");
const SAVED_KEY = "comet:currencies:v1", RATES_KEY = "comet:currency-rates:v2", PAIR_KEY = "comet:currency-pair:v1";
/** While the page is seen, the rates are asked for again this often. */
const EVERY_MS = 60 * 1000;

type Store = Pick<Storage, "getItem" | "setItem">;
const browserStore = (): Store | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };

// --- names and amounts -------------------------------------------------------------------------------------------------
const NAMES = (() => { try { return new Intl.DisplayNames("en", { type: "currency", fallback: "none" }); } catch { return null; } })();
export function currencyName(code: string): string { try { return NAMES?.of(code) ?? code; } catch { return code; } }
/** "€", "$", or the code itself when the currency has no short sign. */
export function currencySign(code: string): string {
  try {
    const sign = new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((part) => part.type === "currency")?.value ?? code;
    return sign.length <= 2 ? sign : code;
  } catch { return code; }
}
const decimals = (code: string) => { try { return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; } };
/** An amount with the decimals its currency has; one too small for them keeps three figures instead of becoming 0. */
export function amountText(value: number, code: string, grouped = true): string {
  const places = decimals(code), size = Math.abs(value);
  const small = size > 0 && size < 10 ** -places * 10;
  const options: Intl.NumberFormatOptions = small ? { maximumSignificantDigits: 3 } : { minimumFractionDigits: places, maximumFractionDigits: places };
  return new Intl.NumberFormat(grouped ? undefined : "en", { ...options, useGrouping: grouped }).format(value);
}
/** What one unit is worth, with enough figures to be of use for any pair. */
export const rateText = (value: number) => new Intl.NumberFormat(undefined, value >= 1000 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 6 }).format(value);

// --- the rates ---------------------------------------------------------------------------------------------------------
/** How much of each currency one euro is worth, and when that was asked. */
export interface Rates { at: number; perEuro: Record<string, number> }

/** The service's answer: `{ data: { currency: "EUR", rates: { USD: "1.12", … } } }`. Throws when it is anything else. */
export function parseRates(text: string, now: number): Rates {
  let data: { currency?: unknown; rates?: Record<string, unknown> } | undefined;
  try { data = JSON.parse(text)?.data; } catch { /* said below */ }
  const rates = data?.currency === "EUR" && data.rates && typeof data.rates === "object" ? data.rates : {};
  const known = CODES.map((code) => [code, Number(rates[code])] as const).filter(([, rate]) => Number.isFinite(rate) && rate > 0);
  if (known.length < 2) throw new Error("The rates came back in a form Comet doesn't know.");
  return { at: now, perEuro: { ...Object.fromEntries(known), EUR: 1 } };
}
/** Null when there is no rate for one of the two. */
export function convertCurrency(amount: number, from: string, to: string, rates: Rates | null): number | null {
  const a = rates?.perEuro[from], b = rates?.perEuro[to];
  return a && b ? (from === to ? amount : (amount / a) * b) : null;
}
function rememberedRates(): Rates | null {
  try {
    const kept = JSON.parse(browserStore()?.getItem(RATES_KEY) ?? "null") as Rates | null;
    return kept && typeof kept.at === "number" && kept.perEuro?.EUR === 1 ? kept : null;
  } catch { return null; }
}

// --- the favorites ---------------------------------------------------------------------------------------------------
const LIST = "currencies";
const cleanCodes = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.filter((code): code is string => typeof code === "string" && /^[A-Z]{3}$/.test(code)))] : []);
/** No records when none were chosen yet; null when they can't be read just now, which is never taken for "none". */
function readRecords(store: Store | undefined): Records | null {
  if (!store) return null;
  try {
    const raw = store.getItem(SAVED_KEY);
    if (raw === null) return {};
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? { [LIST]: cleanCodes(list) } : null;
  } catch { return null; }
}
export const readCurrencies = (store: Store | undefined = browserStore()): string[] => (readRecords(store)?.[LIST] as string[] | undefined) ?? STARTING_CURRENCIES;
export function saveCurrencies(codes: readonly string[], store: Store | undefined = browserStore()): boolean {
  try { if (!store) return false; store.setItem(SAVED_KEY, JSON.stringify(cleanCodes(codes))); return true; } catch { return false; }
}
/** How the keeper of the `.comet` files reads and writes them. */
export const currenciesKind = (store?: Store): DataKindSpec => ({
  id: "currencies", file: DATA_FILE_NAMES.currencies, shared: true,
  read: () => readRecords(store ?? browserStore()),
  write: (_vault, records) => !(LIST in records) || saveCurrencies(cleanCodes(records[LIST]), store ?? browserStore()),
});

// --- the page --------------------------------------------------------------------------------------------------------------
export type Side = "from" | "to";
export interface Currency { code: string; name: string; sign: string }
export interface CurrencyAmount extends Currency { /** What its field says; "" when there is no rate for it. */ value: string }

function rememberedPair(): Record<Side, string> {
  try {
    const kept = JSON.parse(browserStore()?.getItem(PAIR_KEY) ?? "null") as Record<Side, string> | null;
    if (kept && CODES.includes(kept.from) && CODES.includes(kept.to) && kept.from !== kept.to) return { from: kept.from, to: kept.to };
  } catch { /* it starts as new */ }
  return { from: "EUR", to: "USD" };
}

/**
 * What the page holds: the two currencies of the converter, either of which
 * can be typed in, and what the same amount is in each favorite. `show` is
 * called whenever the page has to be drawn again, `changed` when the
 * favorites were changed here, and `seen` says whether anyone is looking.
 */
export function createCurrencyPage({ fetchText, changed, show, seen }: { fetchText: (url: string) => Promise<string>; changed: () => void; show: () => void; seen: () => boolean }) {
  let favorites = readCurrencies(), rates = rememberedRates(), pair = rememberedPair(), typed: { side: Side; text: string } = { side: "from", text: "1" };
  let focused: Side | "" = "", untouched = false, loading = false, problem = "";
  const other = (side: Side): Side => (side === "from" ? "to" : "from");
  const worth = (code: string) => { const amount = parseToolNumber(typed.text); return amount === null ? null : convertCurrency(amount, pair[typed.side], code, rates); };
  const currency = (code: string): Currency => ({ code, name: currencyName(code), sign: currencySign(code) });
  const written = (code: string, grouped = true) => { const value = worth(code); return value === null ? "" : amountText(value, code, grouped); };
  const rate = (from: string, to: string) => { const one = convertCurrency(1, from, to, rates); return one === null ? "" : `1 ${from} = ${rateText(one)} ${to}`; };
  const choose = (next: Record<Side, string>) => { pair = next; try { browserStore()?.setItem(PAIR_KEY, JSON.stringify(pair)); } catch { /* it is remembered until the page closes */ } show(); };
  const update = async () => {
    if (loading) return;
    loading = true;
    try {
      rates = parseRates(await fetchText(RATES_URL), Date.now()); problem = "";
      try { browserStore()?.setItem(RATES_KEY, JSON.stringify(rates)); } catch { /* they are asked for again next time */ }
    } catch (failure) { problem = failure instanceof Error ? failure.message : "The rates couldn't be fetched."; }
    loading = false; show();
  };
  const when = (at: number) => new Intl.DateTimeFormat(undefined, { ...(Date.now() - at > 12 * 60 * 60 * 1000 ? { day: "numeric", month: "long" } as const : {}), hour: "numeric", minute: "2-digit" }).format(at);
  return {
    /** The page is opened: the rates are fetched now and again every minute, until what this returns is called. */
    open(): () => void {
      void update();
      const timer = setInterval(() => { if (seen()) void update(); }, EVERY_MS);
      return () => clearInterval(timer);
    },
    /** The favorites may have come from another device. */
    reread() { favorites = readCurrencies(); show(); },
    state() {
      const side = (name: Side): CurrencyAmount => ({ ...currency(pair[name]), value: name === typed.side ? typed.text : written(pair[name], name !== focused) });
      return {
        from: side("from"), to: side("to"), rate: rate(pair.from, pair.to), back: rate(pair.to, pair.from),
        /** How fresh the rates are, and what went wrong if they are not. */
        status: rates ? (problem ? `Couldn't reach the live rates. These are from ${when(rates.at)}.` : `Live market rate, updated ${when(rates.at)}`) : problem ? `Couldn't get the rates. ${problem}` : "Getting the rates",
        failed: problem !== "",
        favorites: favorites.map((code) => ({ ...currency(code), value: written(code), rate: code === pair.from ? "" : rate(pair.from, code) })),
      };
    },
    type(side: Side, text: string) { typed = { side, text }; untouched = false; show(); },
    focus(side: Side | "") { focused = side; untouched = side !== ""; show(); },
    /** Nothing was typed since the field was entered, so what is in it may still be selected. */
    untouched: () => untouched,
    /** Choosing the currency of the other side swaps the two. */
    pick(side: Side, code: string) { choose(code === pair[other(side)] ? { from: pair.to, to: pair.from } : { ...pair, [side]: code }); },
    swap() { choose({ from: pair.to, to: pair.from }); },
    star(code: string) { favorites = favorites.includes(code) ? favorites.filter((item) => item !== code) : [...favorites, code]; saveCurrencies(favorites); changed(); show(); },
    /** The currencies to choose from, those named like `query`; the favorites first, then the most used. */
    list(query: string) {
      const words = query.trim().toLowerCase(), begins = (code: string) => Number(words !== "" && code.toLowerCase().startsWith(words));
      return CODES.filter((code) => !rates || code in rates.perEuro).map((code) => ({ ...currency(code), starred: favorites.includes(code) }))
        .filter((item) => `${item.code} ${item.name} ${item.sign}`.toLowerCase().includes(words))
        .sort((a, b) => begins(b.code) - begins(a.code) || Number(b.starred) - Number(a.starred));
    },
  };
}
