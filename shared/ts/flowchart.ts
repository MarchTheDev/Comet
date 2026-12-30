/**
 * A flowchart in a note: steps joined by arrows, with questions whose answers
 * ("Yes", "No") lead on to different steps.
 *
 * It is saved as a Mermaid flowchart in a ` ```mermaid ` fence, so GitHub,
 * Obsidian and every other reader that knows Mermaid draws it too, and one
 * written there opens here. Only the plain part of Mermaid is read: anything
 * with more in it (`parseFlowchart` says null) is left as the code it is.
 *
 * Nobody places anything by hand. Where the steps stand and how the arrows run
 * is a pure calculation (`layoutFlowchart`), so it can be checked without a window.
 */
import { MIND_MAP_LOOKS, type MindMapLook } from "./mindMap";

export type StepKind = "step" | "question" | "end" | "input";
export const STEP_KINDS: readonly StepKind[] = ["step", "question", "end", "input"];
export type FlowWay = "down" | "right";

export interface FlowStep { id: string; text: string; kind: StepKind }
export interface FlowArrow { from: string; to: string; text: string }
export interface Flowchart { way: FlowWay; steps: FlowStep[]; arrows: FlowArrow[] }

export const FLOWCHART_LANGUAGE = "mermaid";
export const NEW_STEP = "New step";
export const NEW_QUESTION = "New question";
/** What a question is answered with until it says otherwise. */
const ANSWERS = ["Yes", "No"];

/** An arrow's name. No step's id has a `>` in it. */
export const arrowId = (arrow: { from: string; to: string }) => `${arrow.from}>${arrow.to}`;
export const stepAt = (chart: Flowchart, id: string) => chart.steps.find((step) => step.id === id);
export const arrowAt = (chart: Flowchart, id: string) => chart.arrows.find((arrow) => arrowId(arrow) === id);

// --- the text ------------------------------------------------------------------

const MARKS: Record<string, string> = { '"': "#quot;", "#": "#35;", "<": "#lt;", ">": "#gt;", "`": "#96;" };
const quoted = (text: string) => `"${text.replace(/\s+/g, " ").trim().replace(/["#<>`]|&(?=\w+;)/g, (mark) => MARKS[mark] ?? "#amp;")}"`;
const NAMES: Record<string, string> = { quot: '"', lt: "<", gt: ">", amp: "&" };
const plain = (text: string) =>
  text.replace(/<br\s*\/?>/gi, " ").replace(/#(?:(\d{1,6})|(quot|lt|gt|amp));/g, (all, code: string, name: string) => (name ? NAMES[name] : Number(code) > 31 && Number(code) < 0x110000 ? String.fromCodePoint(Number(code)) : all)).replace(/\s+/g, " ").trim();

const FORMS: Record<StepKind, [string, string]> = { step: ["[", "]"], question: ["{", "}"], end: ["([", "])"], input: ["[/", "/]"] };
/** The forms as they are looked for: the longer sign before the one it begins with. A round box is a step like any other. */
const READ: [string, string, StepKind][] = [["([", "])", "end"], ["[/", "/]", "input"], ["[", "]", "step"], ["{", "}", "question"], ["(", ")", "step"]];

/** The flowchart a Mermaid text describes, or null when there is anything in it that Comet does not draw. */
export function parseFlowchart(source: string): Flowchart | null {
  const text = source.replace(/\r\n?/g, "\n");
  let at = 0;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const sticky = new RegExp(pattern.source, "uy");
    sticky.lastIndex = at;
    const found = sticky.exec(text);
    if (found) at = sticky.lastIndex;
    return found;
  };
  const head = take(/\s*(?:flowchart|graph)(?:[ \t]+(TD|TB|LR))?[ \t]*(?:;|\n|$)/);
  if (!head) return null;
  const chart: Flowchart = { way: head[1] === "LR" ? "right" : "down", steps: [], arrows: [] };

  /** Words in quotes, or without them as far as they are plain. Undefined when they are neither. */
  const words = (close: string): string | undefined => {
    const found = take(/\s*"([^"]*)"\s*/) ?? take(new RegExp(`([^"[\\](){}|<>\\n;\`]*?)(?=${close.replace(/[[\](){}|/]/g, "\\$&")})`));
    if (!found || /^\s*`/.test(found[1]) || !text.startsWith(close, at)) return undefined;
    at += close.length;
    return plain(found[1]);
  };
  const step = (): string | null => {
    const id = take(/[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/u)?.[0];
    if (!id) return null;
    let known = stepAt(chart, id);
    if (!known) chart.steps.push((known = { id, text: id, kind: "step" }));
    const form = READ.find(([open]) => text.startsWith(open, at));
    if (form) {
      at += form[0].length;
      const said = words(form[1]);
      // `[/words\]` and the like are other shapes.
      if (said === undefined || /^[/\\]|[/\\]$/.test(said)) return null;
      known.text = said || id;
      known.kind = form[2];
    }
    return id;
  };

  while (take(/[\s;]+/), at < text.length) {
    let from = step();
    if (!from) return null;
    while (take(/[ \t]*(?=-)/)) {
      let said: string | undefined = "";
      if (take(/-->[ \t]*/)) { if (take(/\|/)) said = words("|"); }
      else if (take(/--[ \t]+/)) said = words("-->");
      else return null;
      take(/[ \t]*/);
      const to = said === undefined ? null : step();
      if (!to || to === from || arrowAt(chart, arrowId({ from, to }))) return null;
      chart.arrows.push({ from, to, text: said! });
      from = to;
    }
    if (!take(/[ \t]*(?:;|\n|$)/)) return null;
  }
  return chart.steps.length ? chart : null;
}

export function formatFlowchart(chart: Flowchart): string {
  return [
    `flowchart ${chart.way === "right" ? "LR" : "TD"}`,
    ...chart.steps.map(({ id, text, kind }) => `  ${id}${FORMS[kind][0]}${quoted(text || NEW_STEP)}${FORMS[kind][1]}`),
    ...chart.arrows.map(({ from, to, text }) => `  ${from} -->${text ? `|${quoted(text)}|` : ""} ${to}`),
  ].join("\n");
}

/** How it is shown, kept in the fence after its name: ` ```mermaid outline scale=1.2 `. */
export function readFlowOptions(options: string): { look: MindMapLook; scale: string } {
  const words = options.split(/\s+/);
  return { look: MIND_MAP_LOOKS.find((look) => words.includes(look)) ?? "color", scale: words.find((word) => /^scale=[\d.]+$/.test(word)) ?? "" };
}
export const writeFlowOptions = (look: MindMapLook, scale = "") => [look === "color" ? "" : look, scale].filter(Boolean).join(" ");

/** A flowchart as the fence a note keeps it in; a `.flowchart` file holds this and nothing else. */
export const flowchartFence = (options: string, body: string) => ["```" + [FLOWCHART_LANGUAGE, options].filter(Boolean).join(" "), body, "```"].join("\n");

/** A `.flowchart` file, with the fence or without it. Null when it is not one Comet can draw; an empty one is a new one. */
export function readFlowchartFile(text: string): { options: string; body: string } | null {
  const fence = /^\s*```mermaid\b([^\n]*)\n([\s\S]*?)\n?```\s*$/.exec(text.replace(/\r\n?/g, "\n"));
  const body = fence ? fence[2] : text;
  if (!body.trim()) return { options: "", body: FLOWCHART_START };
  return parseFlowchart(body) ? { options: fence?.[1].trim() ?? "", body } : null;
}

/** What a new one begins with: a question, its two answers, and a way back. */
export const FLOWCHART_START = formatFlowchart({
  way: "down",
  steps: [{ id: "s1", text: "Start", kind: "end" }, { id: "s2", text: "Does it work?", kind: "question" }, { id: "s3", text: "Done", kind: "end" }, { id: "s4", text: "Fix it", kind: "step" }],
  arrows: [{ from: "s1", to: "s2", text: "" }, { from: "s2", to: "s3", text: "Yes" }, { from: "s2", to: "s4", text: "No" }, { from: "s4", to: "s2", text: "" }],
});

/** Lines of a note as steps, one after another. One that asks something is a question. */
export function flowchartOfLines(lines: string[]): Flowchart {
  const chart: Flowchart = { way: "down", steps: [], arrows: [] };
  for (const line of lines) addStep(chart, chart.steps[chart.steps.length - 1]?.id ?? "", kindOf(line), line);
  for (const step of [...chart.steps]) if (step.kind === "question") answer(chart, step.id);
  return chart;
}
export const kindOf = (text: string): StepKind => (/[?？]\s*$/.test(text) ? "question" : "step");

// --- changing it -----------------------------------------------------------------

const newId = (chart: Flowchart) => { for (let n = chart.steps.length + 1; ; n += 1) if (!stepAt(chart, `s${n}`)) return `s${n}`; };
const outOf = (chart: Flowchart, id: string) => chart.arrows.filter((arrow) => arrow.from === id);
/** The answer a question does not have yet. */
const nextAnswer = (chart: Flowchart, id: string) =>
  (stepAt(chart, id)?.kind === "question" ? ANSWERS.find((word) => !outOf(chart, id).some((arrow) => arrow.text.toLowerCase() === word.toLowerCase())) : undefined) ?? "";

/** A question has at least two answers, and says which is which. */
function answer(chart: Flowchart, id: string): void {
  for (const arrow of outOf(chart, id)) if (!arrow.text) arrow.text = nextAnswer(chart, id);
  while (outOf(chart, id).length < 2) branchOff(chart, id);
}

/** A new step with an arrow of its own from another one, beside whatever follows that already. */
export function branchOff(chart: Flowchart, from: string, text = NEW_STEP, kind: StepKind = "step"): string {
  const id = newId(chart);
  const said = nextAnswer(chart, from);
  chart.steps.push({ id, text, kind });
  if (from) chart.arrows.push({ from, to: id, text: said });
  return id;
}

/** A new step after another one. What followed that one now follows the new one, except after a question, which gets another answer. */
export function addStep(chart: Flowchart, after: string, kind: StepKind = "step", text = NEW_STEP): string {
  const moved = stepAt(chart, after)?.kind === "question" ? [] : outOf(chart, after);
  const id = branchOff(chart, after, text, kind);
  for (const arrow of moved) arrow.from = id;
  return id;
}

/** A step put into an arrow. The answer the arrow stood for still leads to it. */
export function insertStep(chart: Flowchart, arrow: string, step: string): void {
  const at = arrowAt(chart, arrow);
  if (!at || at.from === step || at.to === step) return;
  const to = at.to;
  at.to = step;
  join(chart, step, to);
}

/** An arrow between two steps that are there; false when it cannot be. */
export function join(chart: Flowchart, from: string, to: string): boolean {
  if (from === to || !stepAt(chart, from) || !stepAt(chart, to) || arrowAt(chart, arrowId({ from, to }))) return false;
  chart.arrows.push({ from, to, text: nextAnswer(chart, from) });
  return true;
}

export function setKind(chart: Flowchart, id: string, kind: StepKind): void {
  const step = stepAt(chart, id);
  if (!step) return;
  step.kind = kind;
  if (kind === "question") answer(chart, id);
}

/** Take a step's arrows away and join what came before it to what came after. */
function free(chart: Flowchart, id: string): void {
  const before = chart.arrows.filter((arrow) => arrow.to === id), after = outOf(chart, id);
  const kept: FlowArrow[] = [];
  for (const arrow of chart.arrows) {
    if (arrow.from === id) continue;
    if (arrow.to !== id) { kept.push(arrow); continue; }
    // In the place the arrow had, so that the answers of a question keep their sides.
    for (const next of after) {
      const joined = { from: arrow.from, to: next.to, text: arrow.text || (before.length && after.length > 1 ? next.text : "") };
      if (joined.from !== joined.to && ![...kept, ...chart.arrows].some((other) => arrowId(other) === arrowId(joined))) kept.push(joined);
    }
  }
  chart.arrows = kept;
}

/** Remove a step; the last one stays. Answers of a question that nobody has written yet go with it. */
export function removeStep(chart: Flowchart, id: string): boolean {
  const step = stepAt(chart, id);
  if (!step || chart.steps.length < 2) return false;
  if (step.kind === "question") {
    for (const { to } of outOf(chart, id)) {
      if (stepAt(chart, to)?.text !== NEW_STEP || outOf(chart, to).length || chart.arrows.some((arrow) => arrow.to === to && arrow.from !== id)) continue;
      chart.steps = chart.steps.filter((other) => other.id !== to);
      chart.arrows = chart.arrows.filter((arrow) => arrow.to !== to);
    }
  }
  if (chart.steps.length < 2) return false;
  free(chart, id);
  chart.steps = chart.steps.filter((other) => other.id !== id);
  return true;
}

export function removeArrow(chart: Flowchart, id: string): void {
  chart.arrows = chart.arrows.filter((arrow) => arrowId(arrow) !== id);
}

/** Move a step: into an arrow, to the place of another answer to the same step, or after another step. */
export function moveStep(chart: Flowchart, id: string, target: string): boolean {
  if (id === target || !stepAt(chart, id)) return false;
  const arrow = arrowAt(chart, target);
  if (arrow) {
    if (arrow.from === id || arrow.to === id) return false;
    free(chart, id);
    insertStep(chart, target, id);
    return true;
  }
  if (!stepAt(chart, target)) return false;
  const mine = chart.arrows.findIndex((one) => one.to === id && arrowAt(chart, arrowId({ from: one.from, to: target })));
  if (mine >= 0) {
    // Side by side after the same step: they change places, and so do the ways that lead to them.
    const other = chart.arrows.findIndex((one) => one.from === chart.arrows[mine].from && one.to === target);
    [chart.arrows[mine], chart.arrows[other]] = [chart.arrows[other], chart.arrows[mine]];
    return true;
  }
  free(chart, id);
  const moved = stepAt(chart, target)!.kind === "question" ? [] : outOf(chart, target);
  for (const one of moved) one.from = id;
  join(chart, target, id);
  return true;
}

// --- where everything stands -------------------------------------------------------

export interface FlowCard { id: string; tone: number; x: number; y: number; width: number; height: number }
export interface FlowLayout { cards: FlowCard[]; links: { from: string; to: string; tone: number; path: string }[]; width: number; height: number }

/** Something in a row: a step, or the place where a longer arrow passes through. `size` is along the row, `deep` across it, `room` what it keeps free. */
interface Cell { step?: string; row: number; at: number; size: number; deep: number; room: number; up: Piece[]; down: Piece[] }
interface Piece { from: Cell; to: Cell; arrow: FlowArrow; pull: number }
type Point = [at: number, deep: number];

const GAP = 36;
const PASS_GAP = 22;
/** Beside a question: how far the next step stands from its corner, apart from the answer written there. */
const CORNER = 34;
const TRACK = 14;
const LANE = 24;
const HEAD = 22;
/** Room under a step for its plus. */
const STUB = 24;
/** The tones of the four kinds, as `data-tone` counts them. */
const TONE: Record<StepKind, number> = { step: 5, question: 2, end: 4, input: 0 };

/** The nearest places to those wanted that keep their order and their distances (isotonic regression). */
function settle(cells: Cell[], wanted: number[], weight: number[], apart: (a: Cell, b: Cell) => number): void {
  const groups: { sum: number; weight: number; count: number }[] = [];
  const shift: number[] = [];
  cells.forEach((cell, index) => {
    shift.push(index ? shift[index - 1] + apart(cells[index - 1], cell) : 0);
    let group = { sum: (wanted[index] - shift[index]) * weight[index], weight: weight[index], count: 1 };
    while (groups.length && groups[groups.length - 1].sum / groups[groups.length - 1].weight >= group.sum / group.weight) {
      const last = groups.pop()!;
      group = { sum: last.sum + group.sum, weight: last.weight + group.weight, count: last.count + group.count };
    }
    groups.push(group);
  });
  let index = 0;
  for (const group of groups) for (let n = 0; n < group.count; n += 1, index += 1) cells[index].at = group.sum / group.weight + shift[index];
}

/** A line through these points with its corners rounded, and a head at its end. */
function drawLine(points: Point[], way: FlowWay): string {
  const all = points.filter((point, index) => !index || Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1]) > 0.5)
    .filter((point, index, list) => {
      const a = list[index - 1], b = list[index + 1];
      return !a || !b || Math.abs((point[0] - a[0]) * (b[1] - point[1]) - (point[1] - a[1]) * (b[0] - point[0])) > 0.5;
    });
  const put = ([at, deep]: Point) => { const [x, y] = way === "down" ? [at, deep] : [deep, at]; return `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`; };
  const toward = (a: Point, b: Point, by: number): Point => { const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + ((b[0] - a[0]) * by) / far, a[1] + ((b[1] - a[1]) * by) / far]; };
  let path = `M ${put(all[0])}`;
  for (let index = 1; index < all.length - 1; index += 1) {
    const [a, b, c] = [all[index - 1], all[index], all[index + 1]];
    const round = Math.min(8, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2);
    path += ` L ${put(toward(b, a, round))} Q ${put(b)} ${put(toward(b, c, round))}`;
  }
  const end = all[all.length - 1], back = toward(end, all[all.length - 2] ?? end, 7);
  const [aside, along] = [(end[1] - back[1]) * 0.62, (end[0] - back[0]) * 0.62];
  return `${path} L ${put(end)} M ${put([back[0] + aside, back[1] - along])} L ${put(end)} L ${put([back[0] - aside, back[1] + along])}`;
}

/**
 * Where every step stands and how every arrow runs. Steps are put in rows, each
 * one below everything that leads to it; the rows are ordered so that few
 * arrows cross, and the steps in them pulled into line with what they are
 * joined to. An arrow back to an earlier step goes round the outside.
 *
 * It is worked out for a chart that grows down; one that grows to the right is
 * the same with across and down changed round.
 */
export function layoutFlowchart(chart: Flowchart, sizeOf: (id: string) => { width: number; height: number }): FlowLayout {
  const down = chart.way === "down";
  const measured = (id: string) => { const { width, height } = sizeOf(id); return down ? { size: width, deep: height } : { size: height, deep: width }; };
  const cells = new Map<string, Cell>(chart.steps.map((step) => {
    const { size, deep } = measured(step.id);
    return [step.id, { step: step.id, row: 0, at: 0, size, deep, room: size, up: [], down: [] }];
  }));
  const said = new Map(chart.arrows.filter((arrow) => arrow.text).map((arrow) => [arrow, measured(arrowId(arrow))]));
  const kinds = new Map(chart.steps.map((step) => [step.id, step.kind]));
  const outs = new Map<string, FlowArrow[]>(chart.steps.map((step) => [step.id, []]));
  for (const arrow of chart.arrows) outs.get(arrow.from)!.push(arrow);
  const led = new Set(chart.arrows.map((arrow) => arrow.to));

  // Which arrows go back to a step they came from.
  const back = new Set<FlowArrow>();
  const seen = new Map<string, "open" | "done">();
  const later: string[] = [];
  const visit = (id: string) => {
    seen.set(id, "open");
    for (const arrow of outs.get(id)!) {
      if (seen.get(arrow.to) === "open") back.add(arrow);
      else if (!seen.has(arrow.to)) visit(arrow.to);
    }
    seen.set(id, "done");
    later.push(id);
  };
  // From the first step on, then from any other beginning.
  const starts = [chart.steps[0], ...chart.steps.filter((step) => !led.has(step.id)), ...chart.steps].map((step) => step.id);
  for (const id of starts) if (!seen.has(id)) visit(id);
  const forward = (id: string) => outs.get(id)!.filter((arrow) => !back.has(arrow));

  // The rows.
  const inOrder = [...later].reverse();
  for (const id of inOrder) for (const arrow of forward(id)) cells.get(arrow.to)!.row = Math.max(cells.get(arrow.to)!.row, cells.get(id)!.row + 1);
  // A second beginning stands right above the step it leads to.
  for (const id of inOrder) if (!led.has(id) && forward(id).length) cells.get(id)!.row = Math.min(...forward(id).map((arrow) => cells.get(arrow.to)!.row)) - 1;
  const rows: Cell[][] = Array.from({ length: Math.max(...[...cells.values()].map((cell) => cell.row)) + 1 }, () => []);
  const pieces: Piece[] = [];
  const placed = new Set<string>();
  const put = (id: string) => {
    placed.add(id);
    const cell = cells.get(id)!;
    rows[cell.row].push(cell);
    for (const arrow of forward(id)) {
      const end = cells.get(arrow.to)!;
      const words = said.get(arrow)?.size ?? 0;
      let from = cell;
      const link = (to: Cell) => {
        const piece: Piece = { from, to, arrow, pull: 1 };
        from.down.push(piece); to.up.push(piece); pieces.push(piece);
        if (from === cell) to.room = Math.max(to.room, words);
        from = to;
      };
      for (let row = cell.row + 1; row < end.row; row += 1) {
        const pass: Cell = { row, at: 0, size: 0, deep: 0, room: 0, up: [], down: [] };
        rows[row].push(pass);
        link(pass);
      }
      if (!placed.has(arrow.to)) put(arrow.to);
      link(end);
    }
  };
  for (const id of starts) if (!placed.has(id)) put(id);
  for (const piece of pieces) piece.pull = !piece.from.step && !piece.to.step ? 8 : piece.from.down.length === 1 && piece.to.up.length === 1 ? 6 : 1;

  // The order in the rows: the one they were written in, unless another has fewer crossings.
  const spot = new Map<Cell, number>();
  const number = (row: Cell[]) => row.forEach((cell, index) => spot.set(cell, index));
  const crossings = () => {
    let count = 0;
    for (const row of rows) {
      const between = row.flatMap((cell) => cell.down);
      for (let a = 0; a < between.length; a += 1) for (let b = a + 1; b < between.length; b += 1) {
        if ((spot.get(between[a].from)! - spot.get(between[b].from)!) * (spot.get(between[a].to)! - spot.get(between[b].to)!) < 0) count += 1;
      }
    }
    return count;
  };
  rows.forEach(number);
  let fewest = crossings();
  let best = rows.map((row) => [...row]);
  for (let turn = 0; turn < 8 && fewest; turn += 1) {
    const upward = turn % 2 === 1;
    for (const row of upward ? [...rows].reverse() : rows) {
      const middle = (cell: Cell) => {
        const next = upward ? cell.down.map((piece) => piece.to) : cell.up.map((piece) => piece.from);
        return next.length ? next.reduce((sum, other) => sum + spot.get(other)!, 0) / next.length : spot.get(cell)!;
      };
      const by = new Map(row.map((cell) => [cell, middle(cell)]));
      row.sort((a, b) => by.get(a)! - by.get(b)!);
      number(row);
    }
    const now = crossings();
    if (now < fewest) { fewest = now; best = rows.map((row) => [...row]); }
  }
  best.forEach((row, index) => { rows[index] = row; number(row); });

  // Along the rows. The steps after a question stand clear of its corners, so that its answers can be written there.
  const wide = new Map<Cell, number>();
  for (const cell of cells.values()) {
    if (kinds.get(cell.step!) !== "question" || cell.down.length < 2) continue;
    const words = Math.max(...cell.down.map((piece) => said.get(piece.arrow)?.size ?? 0));
    wide.set(cell, (cell.size + 2 * (words + CORNER)) / (cell.down.length - 1));
  }
  const apart = (a: Cell, b: Cell) => {
    const usual = (a.room + b.room) / 2 + (a.step && b.step ? GAP : PASS_GAP);
    const same = a.up.find((piece) => wide.has(piece.from) && b.up.some((other) => other.from === piece.from));
    return Math.max(usual, same ? wide.get(same.from)! : 0);
  };
  for (const row of rows) row.forEach((cell, index) => { cell.at = index ? row[index - 1].at + apart(row[index - 1], cell) : 0; });
  // ponytail: a fixed number of rounds; more would only matter for charts of hundreds of steps.
  for (let round = 0; round < 80; round += 1) {
    for (const row of round % 2 ? [...rows].reverse() : rows) {
      const wanted: number[] = [], weight: number[] = [];
      for (const cell of row) {
        let sum = 0, all = 0;
        for (const piece of cell.up) { sum += piece.from.at * piece.pull; all += piece.pull; }
        for (const piece of cell.down) { sum += piece.to.at * piece.pull; all += piece.pull; }
        wanted.push(all ? sum / all : cell.at);
        weight.push(all || 0.01);
      }
      settle(row, wanted, weight, apart);
    }
  }
  // An arrow that could be straight is straight.
  const canStand = (cell: Cell, at: number) => {
    const row = rows[cell.row], index = spot.get(cell)!;
    return (!index || at - row[index - 1].at >= apart(row[index - 1], cell) - 0.01) && (index === row.length - 1 || row[index + 1].at - at >= apart(cell, row[index + 1]) - 0.01);
  };
  for (const row of rows) for (const cell of row) for (const { from, to, pull } of cell.down) {
    if (pull === 1 || Math.abs(from.at - to.at) < 0.01) continue;
    if (canStand(to, from.at)) to.at = from.at;
    else if (canStand(from, to.at) && from.up.every((piece) => piece.pull === 1)) from.at = to.at;
  }

  // The ways out of the steps, and round the outside for what goes back.
  const deepOf = rows.map((row) => Math.max(...row.map((cell) => cell.deep)));
  const last = rows.length - 1;
  const used = new Map<string, "out" | "in">();
  const clear = (cell: Cell, from: number, to: number) => !rows[cell.row].some((other) => other !== cell && other.at + other.size / 2 > Math.min(from, to) && other.at - other.size / 2 < Math.max(from, to));
  type Run = { arrow: FlowArrow; row: number; a: number; b: number; from?: Cell; to?: Cell; track: number };
  const runs: Run[] = [];
  /** Which pieces leave a question at its corner, and on which side. */
  const corners = new Map<Piece, -1 | 1>();
  for (const cell of cells.values()) {
    if (kinds.get(cell.step!) !== "question") continue;
    for (const side of [-1, 1] as const) {
      const outer = cell.down.reduce<Piece | null>((most, piece) => (!most || (piece.to.at - most.to.at) * side > 0 ? piece : most), null);
      const corner = cell.at + (side * cell.size) / 2;
      if (!outer || (outer.to.at - corner) * side < 14 || !clear(cell, corner, outer.to.at + side * 8)) continue;
      corners.set(outer, side);
      used.set(`${cell.step}${side}`, "out");
    }
  }
  for (const piece of pieces) if (!corners.has(piece) && Math.abs(piece.from.at - piece.to.at) > 0.5) runs.push({ arrow: piece.arrow, row: piece.from.row, a: piece.from.at, b: piece.to.at, from: piece.from, to: piece.to, track: 0 });

  const lanes: { side: -1 | 1; at: number; top: number; end: number; to: Cell }[] = [];
  const returns = [...back].map((arrow) => ({ arrow, from: cells.get(arrow.from)!, to: cells.get(arrow.to)! }))
    .sort((a, b) => a.from.row - a.to.row - (b.from.row - b.to.row))
    .map(({ arrow, from, to }) => {
      const free = (cell: Cell, side: -1 | 1, as: "out" | "in") => {
        const taken = used.get(`${cell.step}${side}`);
        return (!taken || (as === "in" && taken === "in")) && clear(cell, cell.at, side * 1e9);
      };
      const words = said.get(arrow)?.size ?? 0;
      const side = free(from, 1, "out") || !free(from, -1, "out") ? 1 : -1;
      const byside = free(from, side, "out");
      if (byside) used.set(`${from.step}${side}`, "out");
      const into = free(to, side, "in");
      if (into) used.set(`${to.step}${side}`, "in");
      // Outside everything it passes, and beside the lanes that are there.
      let at = Math.max(...rows.slice(to.row, from.row + 1).flat().map((cell) => cell.at * side + cell.size / 2)) + LANE;
      if (byside && words) at = Math.max(at, from.at * side + from.size / 2 + words + 20);
      for (const lane of [...lanes].sort((a, b) => a.at - b.at)) if (lane.side === side && lane.to !== to && lane.top <= from.row && lane.end >= to.row && Math.abs(lane.at - at) < TRACK) at = lane.at + TRACK;
      lanes.push({ side, at, top: to.row, end: from.row, to });
      const lane = at * side;
      const leave: Run | null = byside ? null : { arrow, row: from.row, a: from.at, b: lane, from, track: 0 };
      const enter: Run | null = into ? null : { arrow, row: to.row - 1, a: lane, b: to.at, to, track: 0 };
      if (leave) runs.push(leave);
      if (enter) runs.push(enter);
      return { arrow, from, to, side, lane, leave, enter };
    });

  // Between two rows every sideways run has a track, shared only with those that begin or end at the same step.
  const tracks = new Map<number, Run[][]>();
  for (const run of runs.sort((a, b) => Math.abs(a.a - a.b) - Math.abs(b.a - b.b))) {
    const here = tracks.get(run.row) ?? tracks.set(run.row, []).get(run.row)!;
    const [low, high] = [Math.min(run.a, run.b) - 6, Math.max(run.a, run.b) + 6];
    const fits = (track: Run[]) => track.every((other) => (run.from && other.from === run.from) || (run.to && other.to === run.to) || Math.max(other.a, other.b) < low || Math.min(other.a, other.b) > high);
    let index = here.findIndex(fits);
    if (index < 0) index = here.push([]) - 1;
    here[index].push(run);
    run.track = index;
  }

  // Where the answers are written: beside a corner, right under the step when it is the only way out there, else over the step it leads to.
  const words = new Map<FlowArrow, { row: number; place: "corner" | "under" | "over"; at: number }>();
  const under = new Map<Cell, number>();
  for (const piece of pieces) if (piece.from.step && !corners.has(piece)) under.set(piece.from, (under.get(piece.from) ?? 0) + 1);
  for (const { from, leave } of returns) if (leave) under.set(from, (under.get(from) ?? 0) + 1);
  for (const [piece, side] of corners) {
    const size = said.get(piece.arrow)?.size;
    if (!size) continue;
    const corner = piece.from.at + (side * piece.from.size) / 2;
    words.set(piece.arrow, (piece.to.at - corner) * side >= size + 12
      ? { row: piece.from.row, place: "corner", at: (corner + piece.to.at) / 2 }
      : { row: piece.from.row, place: "over", at: piece.to.at });
  }
  for (const piece of pieces) if (piece.from.step && !words.has(piece.arrow) && said.has(piece.arrow)) {
    words.set(piece.arrow, under.get(piece.from) === 1 ? { row: piece.from.row, place: "under", at: piece.from.at } : { row: piece.from.row, place: "over", at: piece.to.at });
  }
  for (const { arrow, from, side, lane, leave } of returns) if (said.has(arrow)) {
    words.set(arrow, leave ? { row: from.row, place: "under", at: under.get(from) === 1 ? from.at : lane } : { row: from.row, place: "corner", at: (from.at + (side * from.size) / 2 + lane) / 2 });
  }

  // Down the rows, with room between them for the tracks and the words.
  const top: number[] = [], firstTrack: number[] = [], wordsUnder: number[] = [], wordsOver: number[] = [];
  let deep = 0;
  for (let row = -1; row <= last; row += 1) {
    const band = (place: string) => Math.max(0, ...[...words].filter(([, word]) => word.row === row && word.place === place).map(([arrow]) => said.get(arrow)!.deep + 8));
    const count = tracks.get(row)?.length ?? 0;
    const [before, after] = [band("under"), band("over")];
    if (row >= 0) deep = (top[row] = deep) + deepOf[row];
    wordsUnder[row] = deep + 4 + before / 2;
    firstTrack[row] = deep + before + (row < 0 ? 0 : STUB);
    const end = firstTrack[row] + Math.max(0, count - 1) * TRACK;
    wordsOver[row] = end + 6 + after / 2;
    if (row < last) deep = row < 0 && !count ? 0 : Math.max(end + after + HEAD, deep + (row < 0 ? 0 : 46));
    else if (count) deep = end + 4;
  }
  const middleOf = (cell: Cell) => top[cell.row] + deepOf[cell.row] / 2;
  const trackOf = (run: Run) => firstTrack[run.row] + run.track * TRACK;
  const runOf = new Map(runs.filter((run) => run.from && run.to).map((run) => [`${arrowId(run.arrow)} ${run.row}`, run]));

  const lines = new Map<FlowArrow, Point[]>();
  for (const piece of pieces) {
    const { from, to, arrow } = piece;
    const line = lines.get(arrow) ?? lines.set(arrow, []).get(arrow)!;
    const side = corners.get(piece);
    if (side) line.push([from.at + (side * from.size) / 2, middleOf(from)], [to.at, middleOf(from)]);
    else {
      line.push([from.at, from.step ? middleOf(from) + from.deep / 2 : top[from.row]]);
      const run = runOf.get(`${arrowId(arrow)} ${from.row}`);
      if (run) line.push([from.at, trackOf(run)], [to.at, trackOf(run)]);
    }
    if (to.step) line.push([to.at, middleOf(to) - to.deep / 2]);
  }
  for (const { arrow, from, to, side, lane, leave, enter } of returns) {
    const line: Point[] = leave ? [[from.at, middleOf(from) + from.deep / 2], [from.at, trackOf(leave)], [lane, trackOf(leave)]] : [[from.at + (side * from.size) / 2, middleOf(from)], [lane, middleOf(from)]];
    if (enter) line.push([lane, trackOf(enter)], [to.at, trackOf(enter)], [to.at, middleOf(to) - to.deep / 2]);
    else line.push([lane, middleOf(to)], [to.at + (side * to.size) / 2, middleOf(to)]);
    lines.set(arrow, line);
  }

  // Everything moved so that the top left corner is 0,0.
  const boxes = [
    ...chart.steps.map((step) => { const cell = cells.get(step.id)!; return { id: step.id, tone: TONE[step.kind], at: cell.at, deep: middleOf(cell), size: cell.size, high: cell.deep }; }),
    ...chart.arrows.map((arrow) => {
      const word = words.get(arrow), own = measured(arrowId(arrow));
      if (word) {
        const place = word.place === "corner" ? middleOf(cells.get(arrow.from)!) : word.place === "under" ? wordsUnder[word.row] : wordsOver[word.row];
        return { id: arrowId(arrow), tone: -1, at: word.at, deep: place, size: own.size, high: own.deep };
      }
      // Without words: the middle of its longest straight part, where they would be written.
      const line = lines.get(arrow)!;
      let far = -1, at = line[0][0], deepAt = line[0][1];
      for (let index = 1; index < line.length; index += 1) {
        const [a, b] = [line[index - 1], line[index]], long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (long > far) { far = long; at = (a[0] + b[0]) / 2; deepAt = (a[1] + b[1]) / 2; }
      }
      return { id: arrowId(arrow), tone: -1, at, deep: deepAt, size: own.size, high: own.deep };
    }),
  ];
  const points = [...lines.values()].flat();
  const left = Math.min(...boxes.map((box) => box.at - box.size / 2), ...points.map((point) => point[0]));
  const right = Math.max(...boxes.map((box) => box.at + box.size / 2), ...points.map((point) => point[0]));
  const high = Math.min(...boxes.map((box) => box.deep - box.high / 2), ...points.map((point) => point[1]));
  const low = Math.max(...boxes.map((box) => box.deep + box.high / 2), ...points.map((point) => point[1]));
  const turned = (at: number, along: number, size: number, across: number) => (down ? { x: at, y: along, width: size, height: across } : { x: along, y: at, width: across, height: size });
  return {
    cards: boxes.map(({ id, tone, at, deep: middle, size, high: tall }) => ({ id, tone, ...turned(Math.round(at - size / 2 - left), Math.round(middle - tall / 2 - high), size, tall) })),
    links: chart.arrows.map((arrow) => ({ from: arrow.from, to: arrowId(arrow), tone: -1, path: drawLine(lines.get(arrow)!.map(([at, along]): Point => [at - left, along - high]), chart.way) })),
    width: Math.ceil(down ? right - left : low - high),
    height: Math.ceil(down ? low - high : right - left),
  };
}

/** Everything the chart says, for a reader who is not looking at the picture. */
export function flowchartWords(chart: Flowchart): string {
  return chart.steps.map((step) => {
    const next = outOf(chart, step.id).map((arrow) => `${arrow.text ? `${arrow.text}: ` : ""}${stepAt(chart, arrow.to)!.text}`).join(", ");
    return next ? `${step.text}, then ${next}` : step.text;
  }).join(". ");
}
