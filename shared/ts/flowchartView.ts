/**
 * The flowchart block: steps are added, answered, joined and moved on the
 * chart itself (`flowchart.ts` holds the chart, its text and where everything
 * stands; `mapBlock.ts` what this shares with a mind map). Both apps show it.
 *
 * An arrow is chosen, written on and removed the way a step is: its words are
 * a card too, under the arrow's name (`s1>s2`).
 */
import { Node, type Editor } from "@tiptap/core";
import type { CommandProps, JSONContent, MarkdownParseHelpers, MarkdownRendererHelpers, NodeViewRendererProps } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { ALONE, drawLines, icon, make, MapBlockView, PLUS, press, SVG_NS, undoRedoKey, type CardElement } from "./mapBlock";
import { nearestOn, sideOf, type FlowSide, type RoutePoint } from "./flowRoute";
import { withoutRefs } from "./footnotes";
import {
  addChart, addStep, answersLeft, arrangeAgain, arrowAt, arrowId, branchOff, flowchartFence, flowchartWords, formatFlowchart, givePlace, insertStep, isPlaced, join, keepPlaces, kindOf, layoutFlowchart, leadArrow, makeRoom,
  parseFlowchart, pointOn, readFlowOptions, removeArrow, removeStep, setKind, stepAt, turnArrow, writeFlowOptions, ANSWERS, FLOWCHART_LANGUAGE, FLOWCHART_START, NEW_QUESTION, NEW_STEP, STEP_KINDS,
  type Flowchart, type FlowLayout, type HeldFrame, type FlowWay, type StepKind,
} from "./flowchart";

const KINDS: Record<StepKind, [string, string]> = {
  step: ["Step", icon('<rect x="3.5" y="7" width="17" height="10" rx="2.5"/>')],
  question: ["Question", icon('<path d="M12 4l8.5 8-8.5 8-8.5-8z"/>')],
  end: ["Start or end", icon('<rect x="3" y="7.5" width="18" height="9" rx="4.5"/>')],
  input: ["Something put in or given out", icon('<path d="M7.5 7H21l-4.5 10H3z"/>')],
  data: ["Stored data", icon('<ellipse cx="12" cy="6.5" rx="7" ry="2.5"/><path d="M5 6.5v11c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-11"/>')],
  part: ["A process of its own", icon('<rect x="3.5" y="7" width="17" height="10" rx="1.5"/><path d="M7.5 7v10M16.5 7v10"/>')],
  ready: ["Preparation", icon('<path d="M7.5 6.5h9L21 12l-4.5 5.5h-9L3 12z"/>')],
  circle: ["Circle", icon('<circle cx="12" cy="12" r="7.5"/>')],
  join: ["Where arrows meet", ""],
};
const WAYS: Record<FlowWay, [string, string]> = {
  down: ["Tidy up, growing downwards", icon('<rect x="8" y="3" width="8" height="5" rx="1.5"/><path d="M12 8v12M8.5 16.5L12 20l3.5-3.5"/>')],
  right: ["Tidy up, growing to the right", icon('<rect x="3" y="8" width="5" height="8" rx="1.5"/><path d="M8 12h12M16.5 8.5L20 12l-3.5 3.5"/>')],
};
const SIDES: [FlowSide, string][] = [["t", "above"], ["r", "to the right"], ["b", "below"], ["l", "to the left"]];
const isArrow = (id: string) => id.includes(">");
/** How near the middle of another step has to be for a dragged one to line up with it. */
const SNAP = 7;
let heads = 0;

class FlowchartView extends MapBlockView<FlowLayout> {
  protected kind = "flowchart";
  protected layout: FlowLayout = { cards: [], links: [], width: 0, height: 0, origin: { x: 0, y: 0 } };
  protected fieldLabel = "Words";
  protected fades = true;
  /** Without steps when the block's words are no chart Comet can draw; nothing is written then. */
  private chart: Flowchart = { way: "down", steps: [], arrows: [] };
  /** Wide lines over the arrows, to press them by. */
  private hits: SVGElement;
  private hitPaths = new Map<string, SVGPathElement>();
  /** Something was pulled out of a button, so letting go of it is no press. */
  private pulled = false;
  /** The frame of the picture while a step is dragged in it. */
  private held: HeldFrame | undefined;
  /** The two ends of the chosen arrow, to lead it somewhere else by. */
  private ends: Record<"from" | "to", HTMLElement>;
  /** The head of a dashed arrow. */
  private headMark: SVGElement;

  constructor(node: ProseMirrorNode, editor: Editor, getPos: () => number | undefined, touch = false) {
    super(editor, getPos, touch);
    this.dom.classList.add("is-flow");
    this.map.setAttribute("role", "group");
    this.hits = this.doc.createElementNS(SVG_NS, "svg") as SVGElement;
    this.hits.setAttribute("class", "comet-flow-hits");
    this.hits.setAttribute("aria-hidden", "true");
    this.svg.after(this.hits);
    this.headMark = this.doc.createElementNS(SVG_NS, "defs") as SVGElement;
    this.headMark.innerHTML = `<marker id="comet-flow-head-${(heads += 1)}" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" refX="8" refY="8" orient="auto"><path d="M3 3.7 L8 8 L3 12.3"/></marker>`;
    const end = (which: "from" | "to") => { const dom = make(this.doc, "div", "comet-flow-end"); dom.dataset.end = which; dom.hidden = true; return dom; };
    this.ends = { from: end("from"), to: end("to") };
    this.canvas.append(this.ends.from, this.ends.to);
    this.map.addEventListener("focusin", () => this.mind());
    this.map.addEventListener("focusout", () => this.mind(""));
    this.begin(node);
  }

  protected buildHead(): void {
    const add = press(this.doc, "comet-mindmap-press comet-mindmap-add", "Add a step after the chosen one", `${PLUS}<span>Step</span>`, () => this.add(this.chosen() || this.lastId()));
    const kinds = make(this.doc, "div", "comet-mindmap-choice comet-flow-kinds");
    kinds.append(...STEP_KINDS.map((kind) => {
      const button = press(this.doc, "comet-mindmap-press", KINDS[kind][0], KINDS[kind][1], () => {
        if (this.pulled) { this.pulled = false; return; }
        if (stepAt(this.chart, this.chosen())) this.turn(kind); else this.put(kind);
      });
      button.dataset.turn = kind;
      button.addEventListener("pointerdown", (event) => this.pullShape(event, kind, button));
      return button;
    }));
    // What an arrow can be, in the same place while one is chosen.
    const lines = make(this.doc, "div", "comet-mindmap-choice comet-flow-lines");
    const line = (name: string, label: string, body: string, run: (id: string) => string | false) => {
      const button = press(this.doc, "comet-mindmap-press", label, icon(body), () => { const id = this.chosen(); if (isArrow(id)) this.change(() => run(id)); });
      button.dataset.line = name;
      return button;
    };
    const flag = (id: string, name: "dashed" | "open") => { const arrow = arrowAt(this.chart, id)!; if (arrow[name]) delete arrow[name]; else arrow[name] = true; return id; };
    lines.append(
      line("dashed", "Dashed", '<path d="M3 12h3.5M10.2 12h3.6M17.5 12H21"/>', (id) => flag(id, "dashed")),
      line("open", "Without a head", '<path d="M3 12h18"/>', (id) => flag(id, "open")),
      line("turn", "Turn the arrow round", '<path d="M4 9h15M15 5l4 4-4 4M20 16H5M8.500 12.500L5 16l3.500 3.500"/>', (id) => turnArrow(this.chart, id)),
    );
    const ways = make(this.doc, "div", "comet-mindmap-choice");
    ways.append(...(["down", "right"] as const).map((way) => {
      const button = press(this.doc, "comet-mindmap-press", WAYS[way][0], WAYS[way][1], () => {
        if (!this.editor.isEditable) return;
        this.finish();
        arrangeAgain(this.chart, way);
        this.glides = true;
        this.save(true);
      });
      button.dataset.way = way;
      return button;
    }));
    const file = () => ({ text: this.whole(), name: this.name(), ending: ".flowchart" });
    this.head.append(add, this.buildNote(), this.buildFootnote(), kinds, lines, ways, this.buildLooks(), ...this.buildEnd("flowchart", file));
    if (!this.touch) return;
    // A finger writes nothing by being put on a step: that, and taking it away, have buttons of their own.
    const rename = press(this.doc, "comet-mindmap-press", "Write in the chosen step or arrow", icon('<path d="M4 20l4-1 11-11-3-3L5 16z"/>'), () => { const id = this.chosen(); if (id) this.write(id, "all"); });
    const drop = press(this.doc, "comet-mindmap-press", "Remove the chosen step or arrow", icon('<path d="M5 12h14"/>'), () => { const id = this.chosen(); if (id) this.remove(id); });
    add.after(rename, drop);
  }

  /** What a copy of it is called: its first question says more than "Start". */
  private name(): string {
    const { steps } = this.chart;
    return withoutRefs((steps.find((step) => step.kind === "question") ?? steps.find((step) => step.kind !== "end") ?? steps[0])?.text ?? "").replace(/[?？]+$/, "") || "Flowchart";
  }
  private lastId(): string { return this.chart.steps[this.chart.steps.length - 1]?.id ?? ""; }

  protected read(node: ProseMirrorNode): void {
    this.chart = parseFlowchart(this.takeFootnotes(node.textContent.trim() ? node.textContent : FLOWCHART_START)) ?? { way: "down", steps: [], arrows: [] };
    const { look, scale } = readFlowOptions(String(node.attrs.options ?? ""));
    this.look = look;
    this.scale = scale;
    this.draw();
  }

  protected written() {
    return this.chart.steps.length ? { words: formatFlowchart(this.chart), options: writeFlowOptions(this.look, this.scale) } : null;
  }

  protected whole() { return flowchartFence(writeFlowOptions(this.look), this.withFootnotes(formatFlowchart(this.chart))); }

  protected subject(id: string) { return isArrow(id) ? arrowAt(this.chart, id) : stepAt(this.chart, id); }

  protected all() { return [...this.chart.steps, ...this.chart.arrows]; }

  protected near(id: string): string {
    // An arrow that is gone leaves the keyboard to the step it came from, and a step to what it hung from.
    const from = isArrow(id) ? id.slice(0, id.indexOf(">")) : this.layout.links.find((link) => link.to.endsWith(`>${id}`))?.from ?? "";
    return stepAt(this.chart, from) ? from : this.chart.steps[0]?.id ?? "";
  }

  // --- drawing ----------------------------------------------------------------

  private makeCard(id: string): CardElement {
    const arrow = isArrow(id);
    const dom = make(this.doc, "div", arrow ? "comet-flow-word" : "comet-mindmap-card");
    dom.dataset.mindmapCard = id;
    dom.setAttribute("role", "button");
    dom.tabIndex = -1;
    const words = make(this.doc, "span", "comet-mindmap-text");
    dom.append(words);
    if (!arrow) {
      const button = (className: string, label: string, html: string, run: () => void) => {
        const made = press(this.doc, className, label, html, () => { if (!this.pulled) run(); this.pulled = false; });
        made.tabIndex = -1;
        return made;
      };
      const grow = make(this.doc, "span", "comet-mindmap-grow");
      const more = button("comet-mindmap-more", "Add the next step, or pull an arrow to another one", PLUS, () => this.add(id));
      const [yes, no] = ANSWERS.map((said) => {
        const made = button("comet-flow-answer", `Add the answer ${said}, or pull it to another step`, said, () => this.grow(id, said));
        made.dataset.said = said;
        return made;
      });
      grow.append(yes, more, no);
      dom.append(grow, ...SIDES.map(([side, where]) => {
        const dot = button("comet-flow-dot", `Add a step ${where}, or pull an arrow from this side`, "", () => this.grow(id, "", side));
        dot.dataset.out = side;
        return dot;
      }));
    }
    return { dom, words };
  }

  protected show(): Set<string> {
    const shown = new Set<string>();
    const show = (id: string, text: string): CardElement => {
      shown.add(id);
      let card = this.cards.get(id);
      if (!card) {
        card = this.makeCard(id);
        this.cards.set(id, card);
        this.canvas.append(card.dom);
      }
      if (this.writing?.id !== id || this.writing.note) this.fill(card.words, text);
      else if (this.writing.field.value.replace(/\s+/g, " ").trim() !== text && this.writing.field.value.trim()) {
        // Undone, or changed somewhere else, while it was being written.
        this.writing.field.value = card.words.textContent = text;
      }
      return card;
    };
    for (const { id, text, kind, note } of this.chart.steps) {
      const card = show(id, text), { dom } = card;
      dom.dataset.kind = kind;
      this.showNote(id, card);
      const left: string[] = answersLeft(this.chart, id);
      for (const answer of dom.querySelectorAll<HTMLElement>("[data-said]")) {
        const hide = !left.includes(answer.dataset.said!);
        if (answer.hidden !== hide) answer.hidden = hide;
      }
      dom.setAttribute("aria-label", `${KINDS[kind][0]}${text ? `: ${withoutRefs(text)}` : ""}${note ? `. Note: ${withoutRefs(note)}` : ""}`);
    }
    for (const arrow of this.chart.arrows) {
      const { dom } = show(arrowId(arrow), arrow.text);
      dom.classList.toggle("is-empty", !arrow.text);
      dom.setAttribute("aria-label", `Arrow from ${stepAt(this.chart, arrow.from)?.text} to ${stepAt(this.chart, arrow.to)?.text}${arrow.text ? `: ${arrow.text}` : ""}`);
    }
    // The page of a flowchart file looks for the first card, and Tab begins there.
    for (const [id, { dom }] of this.cards) dom.tabIndex = id === this.chart.steps[0]?.id ? 0 : -1;
    this.dom.dataset.side = this.chart.way;
    for (const button of this.head.querySelectorAll<HTMLElement>("[data-way]")) button.setAttribute("aria-pressed", String(button.dataset.way === this.chart.way && !isPlaced(this.chart)));
    this.map.setAttribute("aria-label", `Flowchart: ${withoutRefs(flowchartWords(this.chart))}`);
    this.mind();
    return shown;
  }

  /** The head tells what is chosen, and a chosen arrow is lit and can be taken by its ends. */
  private mind(id = this.chosen()): void {
    const kind = stepAt(this.chart, id)?.kind, arrow = arrowAt(this.chart, id);
    this.dom.classList.toggle("has-arrow", Boolean(arrow));
    for (const button of this.head.querySelectorAll<HTMLButtonElement>("[data-turn]")) button.setAttribute("aria-pressed", String(button.dataset.turn === kind));
    for (const button of this.head.querySelectorAll<HTMLElement>("[data-line]")) if (button.dataset.line !== "turn") button.setAttribute("aria-pressed", String(Boolean(arrow?.[button.dataset.line as "dashed" | "open"])));
    for (const [name, path] of this.hitPaths) path.classList.toggle("is-chosen", name === id);
    const points = arrow && this.editor.isEditable ? this.layout.links.find((link) => link.to === id)?.points : undefined;
    for (const which of ["from", "to"] as const) {
      const dom = this.ends[which];
      if (dom.hidden === Boolean(points)) dom.hidden = !points;
      if (!points) continue;
      const [x, y] = which === "from" ? points[0] : points[points.length - 1];
      dom.style.left = `${x + this.padX}px`;
      dom.style.top = `${y + this.padY}px`;
      dom.dataset.arrow = id;
    }
  }

  /** How large a card is; one that is not there yet, about. */
  private sizeOf = (id: string): { width: number; height: number } => {
    const dom = this.cards.get(id)?.dom, kind = stepAt(this.chart, id)?.kind;
    if (kind === "join") return { width: 10, height: 10 };
    const [width, height] = isArrow(id) ? [34, 20] : kind === "question" ? [170, 66] : [110, 38];
    return { width: dom?.offsetWidth || width, height: dom?.offsetHeight || height };
  };

  /** A question is as large as what stands in it needs inside a diamond, and a circle round it. */
  private pad(ids: string[]): void {
    // All are measured before any is changed: taking turns, the page would be laid out once for every question.
    for (const id of ids) { const style = this.cards.get(id)?.dom.style; if (style?.padding) style.padding = ""; }
    const pads = ids.map((id) => this.padding(id));
    ids.forEach((id, index) => { if (pads[index]) this.cards.get(id)!.dom.style.padding = pads[index]; });
  }
  private padding(id: string): string {
    const card = this.cards.get(id), kind = stepAt(this.chart, id)?.kind;
    if (!card || (kind !== "question" && kind !== "circle")) return "";
    const { words } = card, note = card.note?.dom;
    let wide = words.offsetWidth, high = words.offsetHeight;
    // A note stands under the words, its sign alone beside them.
    if (note?.offsetWidth) {
      wide = Math.max(words.offsetLeft + wide, note.offsetLeft + note.offsetWidth) - Math.min(words.offsetLeft, note.offsetLeft);
      high = Math.max(words.offsetTop + high, note.offsetTop + note.offsetHeight) - Math.min(words.offsetTop, note.offsetTop);
    }
    if (!wide) return "";
    if (kind === "circle") {
      const across = Math.max(56, Math.hypot(wide, high) + 12);
      return `${Math.round((across - high) / 2)}px ${Math.round((across - wide) / 2)}px`;
    }
    const tall = high * 1.55 + 24;
    return `${Math.round((tall - high) / 2)}px ${Math.round((wide / (1 - (high * 0.92) / tall) - wide) / 2 + 6)}px`;
  }

  protected takesNote(id: string): boolean { const kind = stepAt(this.chart, id)?.kind; return Boolean(kind) && kind !== "join"; }
  protected measure(id: string) { this.pad([id]); return this.sizeOf(id); }
  protected resized(id: string, before: { width: number; height: number }, after: { width: number; height: number }): void { makeRoom(this.chart, id, before, after); }

  protected lay(): FlowLayout {
    this.pad(this.chart.steps.map(({ id }) => id));
    const layout = layoutFlowchart(this.chart, this.sizeOf, this.held);
    // What stays where it is on the page while the chart changes round it.
    this.dom.dataset.origin = `${layout.origin.x} ${layout.origin.y}`;
    // Without the head, which is a second line of its own.
    this.hitPaths = drawLines(this.hits, this.hitPaths, layout.links.map(({ to, path }) => ({ id: to, d: path.slice(0, path.lastIndexOf("M") || undefined) })));
    for (const [id, path] of this.hitPaths) path.dataset.arrow = id;
    return layout;
  }

  protected arrange(...given: Parameters<MapBlockView<FlowLayout>["arrange"]>): void {
    super.arrange(...given);
    this.hits.setAttribute("viewBox", this.svg.getAttribute("viewBox") ?? "");
    if (!this.headMark.parentNode) this.svg.append(this.headMark);
    for (const arrow of this.chart.arrows) {
      const path = this.paths.get(arrowId(arrow));
      path?.classList.toggle("is-dashed", Boolean(arrow.dashed));
      if (arrow.dashed && !arrow.open) path?.setAttribute("marker-end", `url(#${this.headMark.firstElementChild!.id})`);
      else path?.removeAttribute("marker-end");
    }
    this.mind();
  }

  // --- changing the chart -------------------------------------------------------

  /** Change the chart, if it can be, as one step to undo, and go to a card. */
  private change(run: () => string | false | void): string {
    if (!this.editor.isEditable || !this.chart.steps.length) return "";
    this.finish();
    const before = JSON.stringify(this.chart);
    const to = run();
    if (!to) { this.chart = JSON.parse(before); return ""; }
    if (isPlaced(this.chart)) for (const step of this.chart.steps) if (step.x === undefined) givePlace(this.chart, step.id, this.sizeOf);
    this.glides = true;
    this.save(true);
    this.focusCard(to);
    return to;
  }

  /** The next step after a step, or one put into an arrow; it is written at once. */
  private add(id: string, kind: StepKind = "step"): void {
    const added = this.change(() => {
      const text = kind === "question" ? NEW_QUESTION : NEW_STEP;
      let made = "";
      if (isArrow(id)) { made = branchOff(this.chart, "", text); insertStep(this.chart, id, made); } else made = addStep(this.chart, id, "step", text);
      if (kind !== "step") setKind(this.chart, made, kind);
      return made;
    });
    if (added) this.write(added, "all", true);
  }

  /** A step beside another one, by its own arrow: an answer to a question, or on a side of its own. */
  private grow(id: string, said: string, side?: FlowSide): void {
    const made = this.change(() => {
      if (side) keepPlaces(this.chart, this.layout);
      const next = branchOff(this.chart, id, NEW_STEP, "step", said);
      if (side) { this.chart.arrows[this.chart.arrows.length - 1].out = side; givePlace(this.chart, next, this.sizeOf, side); }
      return next;
    });
    if (made) this.write(made, "all", true);
  }

  /** A shape on its own: where it was dropped, or under everything. */
  private put(kind: StepKind, at?: { x: number; y: number }): void {
    const made = this.change(() => {
      keepPlaces(this.chart, this.layout);
      const id = branchOff(this.chart, "", kind === "question" ? NEW_QUESTION : NEW_STEP, kind);
      if (at) Object.assign(stepAt(this.chart, id)!, at);
      return id;
    });
    if (made) this.write(made, "all", true);
  }

  protected write(id: string, how: "all" | "end" | "replace", fresh = false): void {
    if (stepAt(this.chart, id)?.kind !== "join") super.write(id, how, fresh);
  }

  private turn(kind: StepKind): void {
    const id = this.chosen();
    if (!stepAt(this.chart, id)) return;
    const writing = this.writing?.id === id ? this.writing.fresh : null;
    this.change(() => { setKind(this.chart, id, kind); return id; });
    if (writing !== null) this.write(id, "all", writing);
  }

  private remove(id: string, back = false): void {
    const { arrows, steps } = this.chart;
    const before = isArrow(id) ? id.slice(0, id.indexOf(">")) : arrows.find((arrow) => arrow.to === id)?.from;
    const after = arrows.find((arrow) => arrow.from === id)?.to;
    this.change(() => {
      if (isArrow(id)) removeArrow(this.chart, id);
      else if (!removeStep(this.chart, id)) return false;
      return [before, back ? undefined : after, steps[0].id, this.chart.steps[0].id].find((next) => next && stepAt(this.chart, next));
    });
  }

  // --- the keyboard ------------------------------------------------------------

  protected onKey(event: KeyboardEvent): void {
    const id = this.chosen();
    if (!id || event.isComposing) return;
    const done = () => { event.preventDefault(); event.stopPropagation(); };

    const undo = undoRedoKey(event);
    if (undo) {
      done();
      this.glides = true;
      if (undo === "undo") this.editor.commands.undo(); else this.editor.commands.redo();
      if (!this.dom.isConnected) this.editor.view.focus();
      return;
    }

    if (this.writing) {
      if (event.key === "Enter" || event.key === "Escape" || event.key === "Tab") {
        done();
        const { fresh, field } = this.writing;
        const unnamed = fresh && (!field.value.trim() || field.value === NEW_STEP || field.value === NEW_QUESTION);
        this.finish();
        if (unnamed && event.key !== "Tab") this.remove(id, true);
        else if (event.key === "Tab") this.next(id, event.shiftKey ? -1 : 1);
        // Writing one step after another, Enter goes on to the next.
        else if (!this.touch && event.key === "Enter" && !isArrow(id) && (fresh || event.shiftKey)) this.add(id, event.shiftKey ? "question" : "step");
        else this.focusCard(id);
      }
      else if (!event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === "Enter" && !isArrow(id)) { done(); this.add(id, event.shiftKey ? "question" : "step"); }
    else if (event.key === "Tab") { done(); this.next(id, event.shiftKey ? -1 : 1); }
    else if (event.key === "Delete" || event.key === "Backspace") { done(); this.remove(id); }
    else if (event.key === "F2" || event.key === " " || event.key === "Enter") { done(); this.write(id, "end"); }
    else if (event.key === "Escape") { done(); this.editor.view.focus(); }
    else if (event.key.startsWith("Arrow")) { done(); const to = this.ahead(id, event.key.slice(5).toLowerCase()); if (to) this.focusCard(to); }
    // The letter itself lands in the field that has just opened.
    else if (event.key.length === 1) { event.stopPropagation(); this.write(id, "replace"); }
  }

  /** Tab: the next step as the chart is read, and round to the first after the last. */
  private next(id: string, by: 1 | -1): void {
    const down = this.chart.way === "down";
    const ids = this.layout.cards.filter((card) => !isArrow(card.id))
      .sort((a, b) => (down ? a.y + a.height / 2 - b.y - b.height / 2 || a.x - b.x : a.x + a.width / 2 - b.x - b.width / 2 || a.y - b.y)).map((card) => card.id);
    const at = ids.indexOf(isArrow(id) ? id.slice(id.indexOf(">") + 1) : id) - (isArrow(id) && by > 0 ? 1 : 0);
    this.focusCard(ids[(at + by + ids.length) % ids.length]);
  }

  protected onClipboard(event: ClipboardEvent): void {
    const id = this.chosen();
    if (!id || !event.clipboardData) return;
    event.stopPropagation();
    if (event.type === "paste") {
      const brought = this.bringFootnotes(event);
      if (brought === null) return;
      const chart = parseFlowchart(brought);
      if (chart) { event.preventDefault(); this.change(() => addChart(this.chart, chart)); return; }
      const lines = brought.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      // One line, pasted while writing, is simply words.
      if (!lines.length || isArrow(id) || (this.writing && lines.length === 1)) return;
      event.preventDefault();
      this.change(() => lines.reduce((after, line) => addStep(this.chart, after, kindOf(line), line), id));
      return;
    }
    if (this.writing) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", this.withFootnotes(this.subject(id)?.text ?? "", false));
    if (event.type === "cut") this.remove(id);
  }

  // --- the pointer ---------------------------------------------------------------

  /** A place on the chart as the places given by hand are counted. */
  private placeAt(event: PointerEvent): { x: number; y: number } {
    const { x, y } = this.pointAt(event);
    return { x: Math.round(x - this.padX - this.layout.origin.x), y: Math.round(y - this.padY - this.layout.origin.y) };
  }

  /** The step or arrow under the pointer. */
  private under(event: PointerEvent): string {
    for (const on of this.doc.elementsFromPoint?.(event.clientX, event.clientY) ?? []) {
      if (!this.canvas.contains(on) || on.closest(".comet-flow-end, .is-ghost")) continue;
      const id = on.closest<SVGElement>("[data-arrow]")?.dataset.arrow ?? on.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard;
      if (id) return id;
    }
    return "";
  }

  /** The side of a step the pointer is at, or none when it is in its middle. */
  private sideAt(id: string, event: PointerEvent, always = false): FlowSide | undefined {
    const card = this.layout.cards.find((one) => one.id === id);
    if (!card || stepAt(this.chart, id)?.kind === "join") return undefined;
    const { x, y } = this.pointAt(event);
    const across = ((x - this.padX - card.x) / card.width) * 2 - 1, down = ((y - this.padY - card.y) / card.height) * 2 - 1;
    if (!always && Math.max(Math.abs(across), Math.abs(down)) < 0.6) return undefined;
    return Math.abs(across) > Math.abs(down) ? (across < 0 ? "l" : "r") : down < 0 ? "t" : "b";
  }

  /** Follow the pointer until it is lifted. Escape, and a press the system takes over, leave everything as it was. */
  private follow(event: PointerEvent, move: (next: PointerEvent) => void, end: (last: PointerEvent | null) => void): void {
    this.stopDrag?.();
    const view = this.doc.defaultView!;
    const moved = (next: PointerEvent) => { if (next.pointerId === event.pointerId) move(next); };
    const stop = (last: PointerEvent | null = null) => {
      view.removeEventListener("pointermove", moved);
      view.removeEventListener("pointerup", up);
      view.removeEventListener("pointercancel", cancel);
      view.removeEventListener("keydown", escape, true);
      this.stopDrag = null;
      end(last);
    };
    const up = (last: PointerEvent) => { if (last.pointerId === event.pointerId) stop(last); };
    const cancel = (last: PointerEvent) => { if (last.pointerId === event.pointerId) stop(); };
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      stop();
    };
    this.stopDrag = () => stop();
    view.addEventListener("pointermove", moved);
    view.addEventListener("pointerup", up);
    view.addEventListener("pointercancel", cancel);
    view.addEventListener("keydown", escape, true);
  }

  protected onPointerDown(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (event.button !== 0 || !target || target.closest("textarea")) return;
    this.pulled = false;
    const id = target.closest<HTMLElement>("[data-arrow]")?.dataset.arrow ?? target.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard ?? "";
    if (this.signed) { if (this.touch) event.stopPropagation(); return; }
    const end = target.closest<HTMLElement>(".comet-flow-end")?.dataset.end as "from" | "to" | undefined;
    const button = target.closest<HTMLElement>("button");
    if (end) { event.preventDefault(); event.stopPropagation(); this.pullEnd(event, id, end); return; }
    // A finger inside a step means the step, also where the browser takes it for the button nearby.
    const box = this.touch && button ? this.cards.get(id)?.dom.getBoundingClientRect() : undefined;
    const inside = box && event.clientX > box.left + 6 && event.clientX < box.right - 6 && event.clientY > box.top + 6 && event.clientY < box.bottom - 6;
    if (button && !inside) { if (this.editor.isEditable) this.pullArrow(event, id, button.dataset.said ?? "", button.dataset.out as FlowSide | undefined); return; }

    const was = this.chosen();
    // A finger may only be moving the chart: a step is chosen when it lifts without having moved.
    if (!this.touch) { if (id) this.focusCard(id); else if (was) this.editor.view.focus(); }
    // With a finger only the step that is chosen already is moved, or the chart could not be held anywhere.
    if (stepAt(this.chart, id) && this.editor.isEditable && (!this.touch || was === id)) {
      if (this.touch) event.stopPropagation();
      this.moveStep(event, id, was === id);
      return;
    }
    const start = { x: event.clientX, y: event.clientY, left: this.map.scrollLeft, top: this.map.scrollTop };
    let moving = false;
    this.follow(event, (next) => {
      moving ||= Math.hypot(next.clientX - start.x, next.clientY - start.y) >= 5;
      if (moving) { this.map.scrollLeft = start.left - (next.clientX - start.x); this.map.scrollTop = start.top - (next.clientY - start.y); }
    }, (last) => {
      if (moving || !last) return;
      if (id) { if (this.touch) this.focusCard(id); if (was === id) this.writeAt(id, target); }
      // Elsewhere on the chart: what was being written is done, and the keyboard goes.
      else if (this.touch) (this.doc.activeElement as HTMLElement | null)?.blur();
    });
  }

  /** Put a step somewhere else. Its arrows come along, and it lines up with the middle of steps near it. */
  private moveStep(event: PointerEvent, id: string, again: boolean): void {
    const start = { x: event.clientX, y: event.clientY };
    const before = JSON.stringify(this.chart);
    let from: { x: number; y: number } | null = null;
    let grab = { x: 0, y: 0 };
    const guides = [0, 1].map(() => { const line = this.doc.createElementNS(SVG_NS, "path"); line.setAttribute("class", "comet-flow-guide"); return line; });
    const dom = this.cards.get(id)?.dom;
    this.follow(event, (next) => {
      if (!from) {
        if (Math.hypot(next.clientX - start.x, next.clientY - start.y) < 5) return;
        this.finish();
        this.stopGlide?.();
        keepPlaces(this.chart, this.layout);
        this.pulled = true;
        this.held = { frame: this.layout, moved: id };
        const step = stepAt(this.chart, id)!, at = this.placeAt(event);
        from = { x: step.x!, y: step.y! };
        grab = { x: at.x - from.x, y: at.y - from.y };
        this.dom.classList.add("is-moving");
        dom?.classList.add("is-held");
      }
      const at = this.placeAt(next);
      const others = this.chart.steps.filter((step) => step.id !== id);
      const near = (axis: "x" | "y", value: number) => others.map((step) => step[axis]!).filter((place) => Math.abs(place - value) < SNAP).sort((a, b) => Math.abs(a - value) - Math.abs(b - value))[0];
      const x = near("x", at.x - grab.x), y = near("y", at.y - grab.y);
      const step = Object.assign(stepAt(this.chart, id)!, { x: x ?? at.x - grab.x, y: y ?? at.y - grab.y });
      this.arrange();
      const { origin } = this.layout;
      const reach = (axis: "x" | "y", value: number | undefined) => {
        if (value === undefined) return "";
        const other = axis === "x" ? "y" : "x";
        const along = [...others.filter((one) => one[axis] === value), step].map((one) => one[other]! + origin[other]);
        const [low, high] = [Math.min(...along), Math.max(...along)], place = value + origin[axis];
        return axis === "x" ? `M ${place} ${low} L ${place} ${high}` : `M ${low} ${place} L ${high} ${place}`;
      };
      [reach("x", x), reach("y", y)].forEach((path, index) => guides[index].setAttribute("d", path));
      this.svg.append(...guides);
    }, (last) => {
      for (const line of guides) line.remove();
      this.dom.classList.remove("is-moving");
      dom?.classList.remove("is-held");
      this.held = undefined;
      if (!from) { if (last && again) this.writeAt(id, event.target); return; }
      if (!last) { this.chart = JSON.parse(before); this.draw(); return; }
      this.glides = true;
      this.save(true);
      this.focusCard(id);
    });
  }

  /** The line that follows the pointer from a place on the chart, and what it is over. */
  private pullLine(event: PointerEvent, from: RoutePoint, allowed: (id: string) => boolean, done: (on: string, last: PointerEvent, over: string) => void): void {
    const line = this.doc.createElementNS(SVG_NS, "path");
    line.setAttribute("class", "comet-flow-pull");
    let moving = false;
    const start = { x: event.clientX, y: event.clientY };
    const light = (id: string) => {
      for (const [other, { dom }] of this.cards) dom.classList.toggle("is-drop", other === id);
      for (const [other, path] of this.hitPaths) path.classList.toggle("is-chosen", other === id);
    };
    this.follow(event, (next) => {
      if (!moving) {
        if (Math.hypot(next.clientX - start.x, next.clientY - start.y) < 5) return;
        moving = this.pulled = true;
        this.finish();
        this.svg.append(line);
        this.dom.classList.add("is-pulling");
      }
      const { x, y } = this.pointAt(next);
      line.setAttribute("d", `M ${from[0]} ${from[1]} L ${x - this.padX} ${y - this.padY}`);
      const on = this.under(next);
      light(allowed(on) ? on : "");
    }, (last) => {
      const over = moving && last ? this.under(last) : "";
      line.remove();
      light("");
      this.dom.classList.remove("is-pulling");
      this.mind();
      if (moving && last) done(allowed(over) ? over : "", last, over);
    });
  }

  /** The point where an arrow let go over another one runs into it. */
  private meet(arrow: string, event: PointerEvent): string {
    const line = this.layout.links.find((link) => link.to === arrow)!.points;
    const { x, y } = this.pointAt(event), { origin } = this.layout;
    const at = nearestOn(line, [x - this.padX, y - this.padY]);
    return pointOn(this.chart, arrow, at[0] - origin.x, at[1] - origin.y);
  }

  /** Pull a new arrow out of a step: to another one, onto an arrow, or to an empty place, where a new step is made. */
  private pullArrow(event: PointerEvent, id: string, said: string, out?: FlowSide): void {
    const card = this.layout.cards.find((one) => one.id === id);
    if (!card) return;
    const side = out ?? (this.chart.way === "down" ? "b" : "r");
    const from = sideOf({ x: card.x + card.width / 2, y: card.y + card.height / 2, width: card.width, height: card.height }, side);
    this.pullLine(event, from, (on) => Boolean(on) && on !== id && !(isArrow(on) ? on.split(">").includes(id) : arrowAt(this.chart, `${id}>${on}`)), (on, last, over) => {
      if (!on && over) return;
      const into = on && !isArrow(on) ? this.sideAt(on, last) : undefined;
      const spot = this.placeAt(last);
      const more = { text: said, ...(out ? { out } : {}), ...(into ? { into } : {}) };
      const made = this.change(() => {
        // Between two steps, with no side asked for, a chart that arranges itself goes on doing so.
        if (out || into || !on || isArrow(on)) keepPlaces(this.chart, this.layout);
        let to = on;
        if (!on) { to = branchOff(this.chart, ""); Object.assign(stepAt(this.chart, to)!, spot); } else if (isArrow(on)) to = this.meet(on, last);
        return join(this.chart, id, to, more) && (on ? `${id}>${to}` : to);
      });
      if (made && !on) this.write(made, "all", true);
    });
  }

  /** Lead one end of an arrow somewhere else. */
  private pullEnd(event: PointerEvent, id: string, end: "from" | "to"): void {
    const points = this.layout.links.find((link) => link.to === id)?.points;
    if (!points) return;
    const [from, to] = id.split(">");
    const mine = end === "from" ? from : to, other = end === "from" ? to : from;
    this.pullLine(event, end === "from" ? points[points.length - 1] : points[0], (on) => Boolean(on) && on !== other && (isArrow(on) ? end === "to" && !on.split(">").some((step) => step === from || step === to) : true), (on, last) => {
      if (!on) return;
      const side = isArrow(on) ? undefined : this.sideAt(on, last, on === mine);
      this.change(() => {
        if (side || isArrow(on)) keepPlaces(this.chart, this.layout);
        return leadArrow(this.chart, id, end, isArrow(on) ? this.meet(on, last) : on, side);
      });
    });
    // The arrow keeps the keyboard.
    this.focusCard(id);
  }

  /** Pull a shape out of the head and put it anywhere. */
  private pullShape(event: PointerEvent, kind: StepKind, button: HTMLElement): void {
    this.pulled = false;
    if (event.button !== 0 || !this.editor.isEditable) return;
    const start = { x: event.clientX, y: event.clientY };
    let ghost: HTMLElement | null = null;
    this.follow(event, (next) => {
      if (!ghost) {
        if (Math.hypot(next.clientX - start.x, next.clientY - start.y) < 6) return;
        this.pulled = true;
        ghost = make(this.doc, "div", "comet-flow-shape is-ghost", button.innerHTML);
        this.canvas.append(ghost);
      }
      const { x, y } = this.pointAt(next);
      ghost.style.left = `${x}px`;
      ghost.style.top = `${y}px`;
    }, (last) => {
      const moved = Boolean(ghost);
      ghost?.remove();
      if (!moved) return;
      // The press that a browser still makes of it, when it ends on the same button, comes first.
      this.doc.defaultView!.setTimeout(() => { this.pulled = false; });
      const box = (this.dom.closest(ALONE) ?? this.dom).getBoundingClientRect(), head = this.head.getBoundingClientRect();
      const inside = (area: DOMRect) => last!.clientX >= area.left && last!.clientX <= area.right && last!.clientY >= area.top && last!.clientY <= area.bottom;
      if (last && inside(box) && !inside(head)) this.put(kind, this.placeAt(last));
    });
  }
}

/**
 * The block itself, one piece to the editor (`atom`) like the mind map. A
 * ` ```mermaid ` fence with anything in it that Comet does not draw is left to
 * the code block, so nothing in it is lost.
 */
export const CometFlowchart = Node.create<{ touch: boolean }>({
  name: "flowchart",
  group: "block",
  content: "text*",
  code: true,
  defining: true,
  atom: true,
  marks: "",
  // Above the code block and below the paragraph, for the reasons the mind map gives.
  priority: 889,
  addOptions() {
    return { touch: false };
  },
  addAttributes() {
    return {
      options: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-flowchart") ?? "",
        renderHTML: (attributes) => ({ "data-flowchart": String(attributes.options ?? "") }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "pre[data-flowchart]", preserveWhitespace: "full" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["pre", { ...HTMLAttributes, class: "comet-mindmap-outline-only" }, ["code", 0]];
  },
  markdownTokenName: "code",
  parseMarkdown: (token: { lang?: string; text?: string }, helpers: MarkdownParseHelpers) => {
    const [language, ...options] = (token.lang ?? "").trim().split(/\s+/);
    if (language !== FLOWCHART_LANGUAGE || !token.text || !parseFlowchart(token.text)) return [];
    return [helpers.createNode("flowchart", { options: options.join(" ") }, [helpers.createTextNode(token.text)])];
  },
  renderMarkdown: (node: JSONContent, helpers: MarkdownRendererHelpers) =>
    flowchartFence(String(node.attrs?.options ?? ""), node.content ? helpers.renderChildren(node.content) : ""),
  addCommands() {
    return {
      insertFlowchart: () => ({ chain }: CommandProps) =>
        chain().insertContent([{ type: "flowchart", content: [{ type: "text", text: FLOWCHART_START }] }, { type: "paragraph" }]).run(),
    };
  },
  addKeyboardShortcuts() {
    return {
      // Reached with the arrow keys, a chart is chosen as one block; Enter goes in.
      Enter: () => {
        const { selection } = this.editor.state;
        if (!(selection instanceof NodeSelection) || selection.node.type !== this.type) return false;
        const dom = this.editor.view.nodeDOM(selection.from);
        const first = dom instanceof HTMLElement ? dom.querySelector<HTMLElement>("[data-mindmap-card]") : null;
        first?.focus();
        return Boolean(first);
      },
    };
  },
  addNodeView() {
    const { touch } = this.options;
    return (props: NodeViewRendererProps) =>
      new FlowchartView(props.node, props.editor, () => (typeof props.getPos === "function" ? props.getPos() : undefined), touch);
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    flowchart: {
      /** Put a flowchart where the caret is, with a question to begin from. */
      insertFlowchart: () => ReturnType;
    };
  }
}
