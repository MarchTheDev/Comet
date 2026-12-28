/**
 * The tools: a calculator, sums with dates, percentages and tax, a unit
 * converter, currency exchange, and the subscriptions of a workspace. The sums are the desktop
 * app's own (shared/ts/toolsMath.ts); the pages are made for a thumb.
 */
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import {
  CONVERSION_CATEGORIES, addToDate, adjustedByPercent, calculateTax, civilDay, cleanToolNumber, convertUnits, evaluateCalculation, formatToolNumber,
  parseToolNumber, percentOf, percentageChange, percentageOf, weekdaysBetween, type DateUnit,
} from "../../shared/ts/toolsMath";
import { createCurrencyPage, type CurrencyAmount, type Side } from "../../shared/ts/currency";
import { dateKey } from "../../shared/ts/calendar";
import { useApp } from "./App";
import { Icon, More as Art } from "./icons";
import type { ToolId } from "./nav";
import { SubscriptionsTool } from "./SubscriptionsPage";
import { Header, Segments, SelectField, Sheet, TextField, Tile } from "./ui";

const TOOLS: Array<{ id: ToolId; name: string; line: string; icon: () => ReactNode; tone: "accent" | "green" | "violet" | "amber" | "rose" }> = [
  { id: "calculator", name: "Calculator", line: "Sums, brackets, powers and percentages", icon: Art.calculator, tone: "accent" },
  { id: "dates", name: "Dates", line: "Days between two dates, or a date some time away", icon: Art.calendar, tone: "rose" },
  { id: "percent", name: "Percent & tax", line: "Shares, changes, and adding or removing tax", icon: Art.percent, tone: "green" },
  { id: "units", name: "Unit converter", line: "Length, weight, temperature and more", icon: Art.ruler, tone: "amber" },
  { id: "currency", name: "Currency exchange", line: "Live rates, and your favorites", icon: Art.coins, tone: "violet" },
  { id: "subscriptions", name: "Subscriptions", line: "What you pay for regularly, and when", icon: Art.card, tone: "violet" },
];
const nameOfTool = (tool: ToolId) => TOOLS.find((item) => item.id === tool)?.name ?? "Tool";

export function ToolsPage() {
  const app = useApp();
  return (
    <>
      <Header title="Tools" large />
      <div className="scroll">
        <div className="tool-grid">
          {TOOLS.filter((tool) => tool.id !== "subscriptions").map((tool) => (
            <button key={tool.id} type="button" className="tool-card" onClick={() => app.open({ kind: "tool", tool: tool.id })}>
              <Tile tone={tool.tone}>{tool.icon()}</Tile>
              <strong>{tool.name}</strong>
              <span>{tool.line}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function ToolPage({ tool }: { tool: ToolId }) {
  if (tool === "subscriptions") return <SubscriptionsTool />;
  return (
    <>
      <Header title={nameOfTool(tool)} />
      <div className="scroll">
        <div className="tool-page">
          {tool === "calculator" ? <Calculator /> : tool === "dates" ? <Dates /> : tool === "percent" ? <Percent /> : tool === "currency" ? <Currencies /> : <Converter />}
        </div>
      </div>
    </>
  );
}

function Result({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return <div className="result" aria-live="polite"><span>{label}</span><strong>{children}</strong>{note ? <small>{note}</small> : null}</div>;
}
const said = (failure: unknown, otherwise: string) => (failure instanceof Error ? failure.message : otherwise);

// --- calculator ---------------------------------------------------------------------------------------------------------
const KEYS: Array<{ label: string; put?: string; kind: "number" | "operator" | "subtle" | "equals"; name?: string }> = [
  { label: "AC", kind: "subtle", name: "Clear" }, { label: "(", put: "(", kind: "subtle" }, { label: ")", put: ")", kind: "subtle" }, { label: "⌫", kind: "subtle", name: "Delete the last one" },
  { label: "7", put: "7", kind: "number" }, { label: "8", put: "8", kind: "number" }, { label: "9", put: "9", kind: "number" }, { label: "÷", put: "÷", kind: "operator", name: "Divided by" },
  { label: "4", put: "4", kind: "number" }, { label: "5", put: "5", kind: "number" }, { label: "6", put: "6", kind: "number" }, { label: "×", put: "×", kind: "operator", name: "Times" },
  { label: "1", put: "1", kind: "number" }, { label: "2", put: "2", kind: "number" }, { label: "3", put: "3", kind: "number" }, { label: "−", put: "−", kind: "operator", name: "Minus" },
  { label: "0", put: "0", kind: "number" }, { label: ".", put: ".", kind: "number" }, { label: "%", put: "%", kind: "operator", name: "Percent" }, { label: "+", put: "+", kind: "operator", name: "Plus" },
  { label: "^", put: "^", kind: "operator", name: "To the power of" }, { label: "=", kind: "equals", name: "Calculate" },
];
function Calculator() {
  const [expression, setExpression] = useState("");
  const [history, setHistory] = useState<Array<{ expression: string; result: string }>>([]);
  const [problem, setProblem] = useState("");
  /** A result is on show: the next digit starts a new sum, the next sign goes on with the result. */
  const [finished, setFinished] = useState(false);
  const preview = useMemo(() => { try { return expression.trim() ? formatToolNumber(evaluateCalculation(expression)) : ""; } catch { return ""; } }, [expression]);
  const press = (key: (typeof KEYS)[number]) => {
    setProblem("");
    if (key.label === "AC") { setExpression(""); setFinished(false); return; }
    if (key.label === "⌫") { setExpression(expression.slice(0, -1)); setFinished(false); return; }
    if (key.label === "=") {
      if (!expression.trim()) return;
      try {
        const result = String(cleanToolNumber(evaluateCalculation(expression)));
        setHistory((items) => [{ expression, result }, ...items].slice(0, 20));
        setExpression(result); setFinished(true);
      } catch (failure) { setProblem(said(failure, "Check the sum and try again.")); }
      return;
    }
    const fresh = finished && /^[0-9.(]$/.test(key.put!);
    const next = (fresh ? "" : expression) + key.put!;
    if (next.length <= 256) setExpression(next);
    setFinished(false);
  };
  return (
    <>
      <div className="calc">
        <div className="calc-screen" aria-live="polite">
          <output className="calc-sum" aria-label="The sum">{expression || "0"}</output>
          <span className="calc-preview">{problem ? problem : !finished && preview ? `= ${preview}` : "\u00a0"}</span>
        </div>
        <div className="calc-keys">
          {KEYS.map((key) => <button key={key.label} type="button" className={`calc-key is-${key.kind}`} aria-label={key.name ?? key.label} onClick={() => press(key)}>{key.label === "⌫" ? Art.erase() : key.label}</button>)}
        </div>
      </div>
      {history.length ? (
        <>
          <div className="section-row"><h2 className="section">Earlier sums</h2><button type="button" className="text-button" onClick={() => setHistory([])}>Clear</button></div>
          <ul className="rows">
            {history.map((item, index) => (
              <li key={`${index}:${item.expression}`} className="row"><button type="button" className="row-main is-sum" onClick={() => { setExpression(item.expression); setFinished(false); setProblem(""); }}><span className="row-text"><span className="row-meta">{item.expression}</span><span className="row-title">= {formatToolNumber(Number(item.result))}</span></span></button></li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

// --- dates ----------------------------------------------------------------------------------------------------------------
const UNITS: Array<{ id: DateUnit; label: string }> = [{ id: "days", label: "Days" }, { id: "weekdays", label: "Weekdays" }, { id: "weeks", label: "Weeks" }, { id: "months", label: "Months" }, { id: "years", label: "Years" }];
function Dates() {
  const [today] = useState(() => dateKey(new Date()));
  const [start, setStart] = useState(today), [end, setEnd] = useState(today);
  const [base, setBase] = useState(today), [amount, setAmount] = useState("30"), [unit, setUnit] = useState<DateUnit>("days"), [direction, setDirection] = useState<"add" | "subtract">("add");
  const startDay = civilDay(start), endDay = civilDay(end);
  const between = startDay === null || endDay === null ? null : { days: Math.abs(endDay - startDay), weekdays: Math.abs(weekdaysBetween(startDay, endDay)), order: Math.sign(endDay - startDay) };
  let landed = "", problem = "";
  try {
    const count = parseToolNumber(amount);
    if (count === null || !Number.isSafeInteger(count)) throw new Error("Enter a whole number.");
    landed = addToDate(base, Math.abs(count) * (direction === "add" ? 1 : -1), unit);
  } catch (failure) { problem = said(failure, "Choose a valid date."); }
  const written = (key: string) => { const day = civilDay(key); return day === null ? "" : new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(day * 86_400_000)); };
  return (
    <>
      <section className="card">
        <h2 className="card-title">Between two dates</h2>
        <div className="pair"><TextField label="From" type="date" value={start} onChange={setStart} /><TextField label="To" type="date" value={end} onChange={setEnd} /></div>
        {between ? <div className="pair"><Result label="Days">{formatToolNumber(between.days)}</Result><Result label="Weekdays">{formatToolNumber(between.weekdays)}</Result></div> : <p className="hint">Choose two dates.</p>}
        <p className="hint">{between ? (between.order === 0 ? "The two dates are the same day. " : between.order < 0 ? "The second date is before the first. " : "") : ""}Weekdays are Monday to Friday; public holidays are not left out.</p>
      </section>
      <section className="card">
        <h2 className="card-title">A date some time away</h2>
        <Segments label="Direction" value={direction} onChange={setDirection} options={[{ id: "add", label: "After" }, { id: "subtract", label: "Before" }]} />
        <TextField label="Starting from" type="date" value={base} onChange={setBase} />
        <div className="pair"><TextField label="How many" value={amount} onChange={setAmount} inputMode="numeric" /><SelectField label="Of what" value={unit} onChange={(value) => setUnit(value as DateUnit)} options={UNITS} /></div>
        <Result label="That is" note={landed ? undefined : problem}>{landed ? written(landed) : "—"}</Result>
      </section>
    </>
  );
}

// --- percent and tax ---------------------------------------------------------------------------------------------------------
function two(first: string, second: string, sum: (a: number, b: number) => number, suffix = ""): string {
  const a = parseToolNumber(first), b = parseToolNumber(second);
  if (a === null || b === null) return "—";
  try { return `${formatToolNumber(sum(a, b))}${suffix}`; } catch (failure) { return said(failure, "—"); }
}
function Percent() {
  const [share, setShare] = useState("15"), [of, setOf] = useState("200");
  const [part, setPart] = useState("30"), [whole, setWhole] = useState("200");
  const [from, setFrom] = useState("100"), [to, setTo] = useState("120");
  const [price, setPrice] = useState("100"), [rate, setRate] = useState("20"), [mode, setMode] = useState<"add" | "included">("add");
  const [base, setBase] = useState("100"), [change, setChange] = useState("10");
  const money = (value: number) => formatToolNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let tax: { net: number; tax: number; total: number } | null = null, adjusted: { increase: number; decrease: number } | null = null;
  try { const a = parseToolNumber(price), b = parseToolNumber(rate); if (a !== null && b !== null) tax = calculateTax(a, b, mode === "included"); } catch { tax = null; }
  try { const a = parseToolNumber(base), b = parseToolNumber(change); if (a !== null && b !== null) adjusted = adjustedByPercent(a, b); } catch { adjusted = null; }
  return (
    <>
      <section className="card">
        <h2 className="card-title">A percentage of a number</h2>
        <div className="pair"><TextField label="Percent" value={share} onChange={setShare} inputMode="decimal" suffix="%" /><TextField label="Of" value={of} onChange={setOf} inputMode="decimal" /></div>
        <Result label="Is">{two(share, of, percentOf)}</Result>
      </section>
      <section className="card">
        <h2 className="card-title">What percent is it?</h2>
        <div className="pair"><TextField label="Part" value={part} onChange={setPart} inputMode="decimal" /><TextField label="Whole" value={whole} onChange={setWhole} inputMode="decimal" /></div>
        <Result label="Is">{two(part, whole, percentageOf, "%")}</Result>
      </section>
      <section className="card">
        <h2 className="card-title">Change in percent</h2>
        <div className="pair"><TextField label="From" value={from} onChange={setFrom} inputMode="decimal" /><TextField label="To" value={to} onChange={setTo} inputMode="decimal" /></div>
        <Result label="Change">{two(from, to, percentageChange, "%")}</Result>
      </section>
      <section className="card">
        <h2 className="card-title">Raise or lower by a percentage</h2>
        <div className="pair"><TextField label="Amount" value={base} onChange={setBase} inputMode="decimal" /><TextField label="By" value={change} onChange={setChange} inputMode="decimal" suffix="%" /></div>
        <div className="pair"><Result label="Raised">{adjusted ? formatToolNumber(adjusted.increase) : "—"}</Result><Result label="Lowered">{adjusted ? formatToolNumber(adjusted.decrease) : "—"}</Result></div>
      </section>
      <section className="card">
        <h2 className="card-title">Tax and VAT</h2>
        <Segments label="Tax" value={mode} onChange={setMode} options={[{ id: "add", label: "Add tax" }, { id: "included", label: "Tax is included" }]} />
        <div className="pair"><TextField label={mode === "add" ? "Price before tax" : "Price with tax"} value={price} onChange={setPrice} inputMode="decimal" /><TextField label="Rate" value={rate} onChange={setRate} inputMode="decimal" suffix="%" /></div>
        {tax ? <div className="triple"><Result label="Before tax">{money(tax.net)}</Result><Result label="Tax">{money(tax.tax)}</Result><Result label="Total">{money(tax.total)}</Result></div> : <p className="hint">Enter a price and a rate.</p>}
      </section>
      <p className="foot-note">A comma or a point may be used for decimals. Leave out the separators of thousands.</p>
    </>
  );
}

// --- units ------------------------------------------------------------------------------------------------------------------
function Converter() {
  const [categoryId, setCategoryId] = useState(CONVERSION_CATEGORIES[0].id);
  const [from, setFrom] = useState(CONVERSION_CATEGORIES[0].from), [to, setTo] = useState(CONVERSION_CATEGORIES[0].to), [value, setValue] = useState("1");
  const category = CONVERSION_CATEGORIES.find((item) => item.id === categoryId) ?? CONVERSION_CATEGORIES[0];
  const amount = parseToolNumber(value);
  let converted: number | null = null, problem = "";
  try { if (amount === null) throw new Error("Enter a number."); converted = convertUnits(amount, category.id, from, to); } catch (failure) { problem = said(failure, "That can't be converted."); }
  const swap = () => { if (converted !== null) setValue(String(cleanToolNumber(converted))); setFrom(to); setTo(from); };
  const labelOf = (id: string) => category.units.find((unit) => unit.id === id)?.label ?? "";
  return (
    <section className="card">
      <SelectField label="What is measured" value={category.id} options={CONVERSION_CATEGORIES} onChange={(id) => { const next = CONVERSION_CATEGORIES.find((item) => item.id === id); if (next) { setCategoryId(next.id); setFrom(next.from); setTo(next.to); } }} />
      <TextField label="Amount" value={value} onChange={setValue} inputMode="decimal" />
      <div className="swap-row">
        <SelectField label="From" value={from} onChange={setFrom} options={category.units} />
        <button type="button" className="swap" onClick={swap} aria-label="Swap the two units" title="Swap the two units">{Art.swap()}</button>
        <SelectField label="To" value={to} onChange={setTo} options={category.units} />
      </div>
      <Result label={converted === null ? "Result" : labelOf(to)} note={converted === null ? problem : category.note}>{converted === null ? "—" : formatToolNumber(converted)}</Result>
    </section>
  );
}

// --- currencies --------------------------------------------------------------------------------------------------------------
function Currencies() {
  const app = useApp(), latest = useRef(app);
  latest.current = app;
  const [picking, setPicking] = useState<Side | null>(null), [, show] = useReducer((count: number) => count + 1, 0);
  const [money] = useState(() => createCurrencyPage({ fetchText: async (url) => (await latest.current.device.fetchText(url)).body, changed: () => latest.current.dataChanged(latest.current.workspace, "currencies"), show, seen: () => !document.hidden }));
  useEffect(() => money.open(), [money]);
  // Something came from another device, or was changed on this one.
  useEffect(() => { money.reread(); }, [money, app.marksVersion]);
  const { from, to, rate, back, status, failed, favorites } = money.state();
  const side = (name: Side, label: string, item: CurrencyAmount) => (
    <div className="money-side">
      <button type="button" className="money-pick" aria-label={`${label}: ${item.name}`} onClick={() => setPicking(name)}><span className="money-sign" aria-hidden="true">{item.sign}</span><span className="money-code">{item.code}</span></button>
      <label className="money-body">
        <span className="money-name">{item.name}</span>
        <input aria-label={`${label} amount`} inputMode="decimal" autoComplete="off" enterKeyHint="done" placeholder="—" value={item.value}
          onFocus={(event) => { const field = event.currentTarget; field.select(); money.focus(name); requestAnimationFrame(() => { if (money.untouched()) field.select(); }); }} onBlur={() => money.focus("")}
          onChange={(event) => money.type(name, event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
      </label>
    </div>
  );
  return (
    <>
      <section className="card money-converter">
        {side("from", "From", from)}
        <div className="money-between"><button type="button" className="swap" onClick={money.swap} aria-label="Swap the two currencies">{Art.swap()}</button></div>
        {side("to", "To", to)}
        <div className="money-rate"><strong>{rate || "—"}</strong><span>{back}</span><small role="status" className={failed ? "is-failed" : ""}>{status}</small></div>
      </section>
      <h2 className="section">Favorites</h2>
      {favorites.length ? (
        <ul className="rows money-favorites">
          {favorites.map((item) => (
            <li key={item.code} className="row">
              <button type="button" className="row-main" aria-label={`Convert to ${item.name}`} onClick={() => { if (item.code !== from.code) money.pick("to", item.code); }}>
                <span className="money-sign" aria-hidden="true">{item.sign}</span>
                <span className="row-text"><span className="row-title">{item.name}</span><span className="row-meta">{item.rate || item.code}</span></span>
                <output>{item.value || "—"}</output>
              </button>
              <StarButton on name={item.name} onClick={() => money.star(item.code)} />
            </li>
          ))}
        </ul>
      ) : <p className="hint">Star a currency in the converter's list and it stays here.</p>}
      {picking ? <CurrencySheet list={money.list} chosen={picking === "from" ? from.code : to.code} onStar={money.star} onPick={(code) => { money.pick(picking, code); setPicking(null); }} onClose={() => setPicking(null)} /> : null}
    </>
  );
}
function StarButton({ on, name, onClick }: { on: boolean; name: string; onClick: () => void }) {
  return <button type="button" className={on ? "row-more money-star is-on" : "row-more money-star"} aria-pressed={on} aria-label={`Favorite: ${name}`} onClick={onClick}>{Icon.star()}</button>;
}
/** Every currency: a tap on a name chooses it, a tap on its star keeps it below the converter. */
function CurrencySheet({ list, chosen, onPick, onStar, onClose }: { list: ReturnType<typeof createCurrencyPage>["list"]; chosen: string; onPick: (code: string) => void; onStar: (code: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  // The order stays as it was when the list was opened, so a row does not run off when its star is tapped.
  const order = useMemo(() => list(query).map((item) => item.code), [list, query]);
  const known = new Map(list(query).map((item) => [item.code, item])), found = order.flatMap((code) => known.get(code) ?? []);
  return (
    <Sheet title="Choose a currency" onClose={onClose}>
      <label className="search-field is-in-sheet">{Icon.search()}<input type="search" aria-label="Find a currency" placeholder="Name or code" value={query} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" onChange={(event) => setQuery(event.target.value)} /></label>
      <ul className="rows money-list">
        {found.map((item) => (
          <li key={item.code} className={item.code === chosen ? "row is-selected" : "row"}>
            <button type="button" className="row-main" aria-label={item.name} onClick={() => onPick(item.code)}><span className="money-code">{item.code}</span><span className="row-title">{item.name}</span></button>
            <StarButton on={item.starred} name={item.name} onClick={() => onStar(item.code)} />
          </li>
        ))}
      </ul>
      {found.length ? null : <p className="hint">No currency is called that.</p>}
    </Sheet>
  );
}
