/**
 * Currency exchange: the currencies a person keeps, the rates between them,
 * and what both apps' pages show. The pages themselves are each app's own.
 *
 * The rates come from frankfurter.dev, which puts together what central banks
 * publish each day; it needs no account or key. All rates are asked for at
 * once, so the service never learns which currencies are looked at, and they
 * are remembered, so the page works without a connection too.
 *
 * The kept currencies belong to the person, not to one workspace. They travel
 * the way the keyboard shortcuts do: in `.comet/currencies.json` of every
 * workspace that is opened (see `workspaceData.ts`).
 */
import type { Records } from "./portable";
import { parseToolNumber } from "./toolsMath";
import { DATA_FILE_NAMES, type DataKindSpec } from "./workspaceData";

export const RATES_URL = "https://api.frankfurter.dev/v2/rates?base=EUR";
export const STARTING_CURRENCIES = ["EUR", "USD", "GBP"];
const COMMON = ["EUR", "USD", "GBP", "CHF", "JPY", "CAD", "AUD", "CNY", "INR", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON", "TRY", "BRL", "MXN"];
const SAVED_KEY = "comet:currencies:v1", RATES_KEY = "comet:currency-rates:v1";
/** Rates change once a day, at an hour that differs from bank to bank. */
const FRESH_MS = 3 * 60 * 60 * 1000;
/** A rate this much older than the newest one is no longer published, and is left out. */
const STALE_DAYS = 30;

type Store = Pick<Storage, "getItem" | "setItem">;
const browserStore = (): Store | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };

// --- names and amounts -------------------------------------------------------------------------------------------------
const NAMES = (() => { try { return new Intl.DisplayNames("en", { type: "currency", fallback: "none" }); } catch { return null; } })();
/** The name of a currency, or "" for a code that is not one people pay with (metals, drawing rights, coins). */
export function currencyName(code: string): string {
  if (!/^[A-Z]{3}$/.test(code) || /^X(AU|AG|PT|PD|DR)$/.test(code)) return "";
  try { return NAMES?.of(code) ?? ""; } catch { return ""; }
}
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
export const rateText = (value: number) => new Intl.NumberFormat(undefined, value >= 1000 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 5 }).format(value);

// --- the rates ---------------------------------------------------------------------------------------------------------
/** How much of each currency one euro is worth, on the day of the newest rate. */
export interface Rates { date: string; fetchedAt: number; perEuro: Record<string, number> }

/** The service's answer: a list of `{ date, base, quote, rate }`. Throws when it is anything else. */
export function parseRates(text: string, now: number): Rates {
  const wrong = () => new Error("The exchange rates came back in a form Comet doesn't know.");
  let list: unknown;
  try { list = JSON.parse(text); } catch { throw wrong(); }
  if (!Array.isArray(list)) throw wrong();
  const rows = list.filter((row): row is { date: string; quote: string; rate: number } => !!row && row.base === "EUR" && typeof row.quote === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(row.rate) && row.rate > 0 && currencyName(row.quote) !== "");
  if (rows.length < 2) throw wrong();
  const date = rows.reduce((newest, row) => (row.date > newest ? row.date : newest), "");
  const oldest = Date.parse(date) - STALE_DAYS * 86_400_000;
  return { date, fetchedAt: now, perEuro: { ...Object.fromEntries(rows.filter((row) => Date.parse(row.date) >= oldest).map((row) => [row.quote, row.rate])), EUR: 1 } };
}
/** Null when there is no rate for one of the two. */
export function convertCurrency(amount: number, from: string, to: string, rates: Rates | null): number | null {
  const a = rates?.perEuro[from], b = rates?.perEuro[to];
  return a && b ? (from === to ? amount : (amount / a) * b) : null;
}
function rememberedRates(): Rates | null {
  try {
    const kept = JSON.parse(browserStore()?.getItem(RATES_KEY) ?? "null") as Rates | null;
    return kept && typeof kept.date === "string" && typeof kept.fetchedAt === "number" && kept.perEuro?.EUR === 1 ? kept : null;
  } catch { return null; }
}

// --- the kept currencies ---------------------------------------------------------------------------------------------------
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
export interface CurrencyRow { code: string; name: string; sign: string; /** What its field says. */ value: string; /** "1 EUR = 1.157 USD"; "" for the one that is typed in. */ rate: string; known: boolean; active: boolean }

/**
 * What the page holds. Every kept currency is a row with an amount in it, and
 * whichever amount is typed in, the others follow. `show` is called whenever
 * the page has to be drawn again, `changed` when the list was changed here.
 */
export function createCurrencyPage({ fetchText, changed, show }: { fetchText: (url: string) => Promise<string>; changed: () => void; show: () => void }) {
  let saved = readCurrencies(), rates = rememberedRates(), typed = { code: "", text: "1" }, focused = "", fresh = false, loading = false, problem = "";
  const active = () => (saved.includes(typed.code) ? typed.code : saved[0] ?? "");
  const worth = (code: string) => { const amount = parseToolNumber(typed.text); return amount === null ? null : convertCurrency(amount, active(), code, rates); };
  const keep = (next: string[]) => { saved = next; saveCurrencies(next); changed(); show(); };
  const update = async () => {
    if (loading) return;
    loading = true; problem = ""; show();
    try {
      rates = parseRates(await fetchText(RATES_URL), Date.now());
      try { browserStore()?.setItem(RATES_KEY, JSON.stringify(rates)); } catch { /* they are fetched again next time */ }
    } catch (failure) { problem = failure instanceof Error ? failure.message : "The exchange rates couldn't be fetched."; }
    loading = false; show();
  };
  return {
    update,
    /** The page is seen: rates that are not of today are fetched. */
    open() { if (!rates || Math.abs(Date.now() - rates.fetchedAt) > FRESH_MS) void update(); },
    /** The list may have come from another device. */
    reread() { saved = readCurrencies(); show(); },
    state: () => ({
      loading, problem,
      date: rates ? new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(rates.date)) : "",
      rows: saved.map((code): CurrencyRow => {
        const from = active(), value = worth(code), one = convertCurrency(1, from, code, rates);
        return {
          code, name: currencyName(code) || code, sign: currencySign(code), active: code === from, known: !rates || code in rates.perEuro,
          value: code === from ? typed.text : value === null ? "" : amountText(value, code, code !== focused),
          rate: code === from || one === null ? "" : `1 ${from} = ${rateText(one)} ${code}`,
        };
      }),
    }),
    type(code: string, text: string) { typed = { code, text }; fresh = false; show(); },
    focus(code: string) { focused = code; fresh = code !== ""; show(); },
    /** Nothing was typed since the field was entered, so what is in it may still be selected. */
    untouched: () => fresh,
    add(code: string) { if (!saved.includes(code)) keep([...saved, code]); },
    remove(code: string) {
      const next = saved.filter((item) => item !== code);
      // The amounts stay as they are: the first one left is now the one they follow.
      if (code === active() && next.length) { const value = worth(next[0]); typed = { code: next[0], text: value === null ? "1" : amountText(value, next[0], false) }; }
      keep(next);
    },
    /** The currencies that can be added, those named like `query`; the most used first. */
    offers(query: string) {
      const words = query.trim().toLowerCase(), place = (code: string) => (COMMON.indexOf(code) + 1 || COMMON.length + 1), begins = (code: string) => Number(words !== "" && code.toLowerCase().startsWith(words));
      return Object.keys(rates?.perEuro ?? {}).filter((code) => !saved.includes(code)).map((code) => ({ code, name: currencyName(code), sign: currencySign(code) }))
        .filter((item) => item.name && `${item.code} ${item.name} ${item.sign}`.toLowerCase().includes(words))
        .sort((a, b) => begins(b.code) - begins(a.code) || place(a.code) - place(b.code) || a.name.localeCompare(b.name));
    },
  };
}
