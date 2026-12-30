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
import { icon, make, MapBlockView, PLUS, press, SVG_NS, undoRedoKey, type CardElement } from "./mapBlock";
import {
  addStep, arrowAt, arrowId, branchOff, flowchartFence, flowchartWords, formatFlowchart, insertStep, join, kindOf, layoutFlowchart, moveStep, parseFlowchart, readFlowOptions, removeArrow,
  removeStep, setKind, stepAt, writeFlowOptions, FLOWCHART_LANGUAGE, FLOWCHART_START, NEW_QUESTION, NEW_STEP, STEP_KINDS,
  type Flowchart, type FlowLayout, type FlowWay, type StepKind,
} from "./flowchart";

const KINDS: Record<StepKind, [string, string]> = {
  step: ["Step", icon('<rect x="3.5" y="7" width="17" height="10" rx="2.5"/>')],
  question: ["Question, with an arrow for each answer", icon('<path d="M12 4l8.5 8-8.5 8-8.5-8z"/>')],
  end: ["Start or end", icon('<rect x="3" y="7.5" width="18" height="9" rx="4.5"/>')],
  input: ["Something put in or given out", icon('<path d="M7.5 7H21l-4.5 10H3z"/>')],
};
const WAYS: Record<FlowWay, [string, string]> = {
  down: ["Grow downwards", icon('<rect x="8" y="3" width="8" height="5" rx="1.5"/><path d="M12 8v12M8.5 16.5L12 20l3.5-3.5"/>')],
  right: ["Grow to the right", icon('<rect x="3" y="8" width="5" height="8" rx="1.5"/><path d="M8 12h12M16.5 8.5L20 12l-3.5 3.5"/>')],
};
const isArrow = (id: string) => id.includes(">");

class FlowchartView extends MapBlockView<FlowLayout> {
  protected kind = "flowchart";
  protected layout: FlowLayout = { cards: [], links: [], width: 0, height: 0 };
  protected fieldLabel = "Words";
  protected fades = true;
  /** Without steps when the block's words are no chart Comet can draw; nothing is written then. */
  private chart: Flowchart = { way: "down", steps: [], arrows: [] };
  /** Wide lines over the arrows, to press them by. */
  private hits: SVGElement;
  private hitPaths = new Map<string, SVGPathElement>();
  /** An arrow was pulled out of the plus, so letting go of it is no press. */
  private pulled = false;

  constructor(node: ProseMirrorNode, editor: Editor, getPos: () => number | undefined, touch = false) {
    super(editor, getPos, touch);
    this.dom.classList.add("is-flow");
    this.map.setAttribute("role", "group");
    this.hits = this.doc.createElementNS(SVG_NS, "svg") as SVGElement;
    this.hits.setAttribute("class", "comet-flow-hits");
    this.hits.setAttribute("aria-hidden", "true");
    this.svg.after(this.hits);
    this.map.addEventListener("focusin", () => this.mind());
    this.map.addEventListener("focusout", () => this.mind(""));
    this.begin(node);
  }

  protected buildHead(): void {
    const add = press(this.doc, "comet-mindmap-press comet-mindmap-add", "Add a step after the chosen one", `${PLUS}<span>Step</span>`, () => this.add(this.chosen() || this.lastId()));
    const kinds = make(this.doc, "div", "comet-mindmap-choice");
    kinds.append(...STEP_KINDS.map((kind) => {
      const button = press(this.doc, "comet-mindmap-press", KINDS[kind][0], KINDS[kind][1], () => this.turn(kind));
      button.dataset.turn = kind;
      return button;
    }));
    const ways = make(this.doc, "div", "comet-mindmap-choice");
    ways.append(...(["down", "right"] as const).map((way) => {
      const button = press(this.doc, "comet-mindmap-press", WAYS[way][0], WAYS[way][1], () => { this.chart.way = way; this.glides = true; this.save(true); });
      button.dataset.way = way;
      return button;
    }));
    const file = () => ({ text: flowchartFence(writeFlowOptions(this.look), formatFlowchart(this.chart)), name: this.name(), ending: ".flowchart" });
    this.head.append(add, kinds, ways, this.buildLooks(), ...this.buildEnd("flowchart", file));
    if (!this.touch) return;
    // A finger writes nothing by being put on a step: that, and taking it away, have buttons of their own.
    const rename = press(this.doc, "comet-mindmap-press", "Write in the chosen step or arrow", icon('<path d="M4 20l4-1 11-11-3-3L5 16z"/>'), () => { const id = this.chosen(); if (id) this.write(id, "all"); });
    const drop = press(this.doc, "comet-mindmap-press", "Remove the chosen step or arrow", icon('<path d="M5 12h14"/>'), () => { const id = this.chosen(); if (id) this.remove(id); });
    add.after(rename, drop);
  }

  /** What a copy of it is called: its first question says more than "Start". */
  private name(): string {
    const { steps } = this.chart;
    return (steps.find((step) => step.kind === "question") ?? steps.find((step) => step.kind !== "end") ?? steps[0])?.text.replace(/[?？]+$/, "") || "Flowchart";
  }
  private lastId(): string { return this.chart.steps[this.chart.steps.length - 1]?.id ?? ""; }

  protected read(node: ProseMirrorNode): void {
    this.chart = parseFlowchart(node.textContent.trim() ? node.textContent : FLOWCHART_START) ?? { way: "down", steps: [], arrows: [] };
    const { look, scale } = readFlowOptions(String(node.attrs.options ?? ""));
    this.look = look;
    this.scale = scale;
    this.draw();
  }

  protected written() {
    return this.chart.steps.length ? { words: formatFlowchart(this.chart), options: writeFlowOptions(this.look, this.scale) } : null;
  }

  protected subject(id: string) { return isArrow(id) ? arrowAt(this.chart, id) : stepAt(this.chart, id); }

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
      const grow = make(this.doc, "span", "comet-mindmap-grow");
      const more = press(this.doc, "comet-mindmap-more", "Add the next step, or pull an arrow to another one", PLUS, () => { if (!this.pulled) this.add(id); this.pulled = false; });
      more.tabIndex = -1;
      grow.append(more);
      dom.append(grow);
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
      if (this.writing?.id !== id) card.words.textContent = text;
      else if (this.writing.field.value.replace(/\s+/g, " ").trim() !== text && this.writing.field.value.trim()) {
        // Undone, or changed somewhere else, while it was being written.
        this.writing.field.value = card.words.textContent = text;
      }
      return card;
    };
    for (const { id, text, kind } of this.chart.steps) {
      const { dom } = show(id, text);
      dom.dataset.kind = kind;
      dom.setAttribute("aria-label", `${KINDS[kind][0].split(",")[0]}: ${text}`);
    }
    for (const arrow of this.chart.arrows) {
      const { dom } = show(arrowId(arrow), arrow.text);
      dom.classList.toggle("is-empty", !arrow.text);
      dom.setAttribute("aria-label", `Arrow from ${stepAt(this.chart, arrow.from)?.text} to ${stepAt(this.chart, arrow.to)?.text}${arrow.text ? `: ${arrow.text}` : ""}`);
    }
    // The page of a flowchart file looks for the first card, and Tab begins there.
    for (const [id, { dom }] of this.cards) dom.tabIndex = id === this.chart.steps[0]?.id ? 0 : -1;
    this.dom.dataset.side = this.chart.way;
    for (const button of this.head.querySelectorAll<HTMLElement>("[data-way]")) button.setAttribute("aria-pressed", String(button.dataset.way === this.chart.way));
    this.map.setAttribute("aria-label", `Flowchart: ${flowchartWords(this.chart)}`);
    this.mind();
    return shown;
  }

  /** The head tells what kind of step is chosen, and the chosen arrow is lit. */
  private mind(id = this.chosen()): void {
    const kind = stepAt(this.chart, id)?.kind;
    for (const button of this.head.querySelectorAll<HTMLButtonElement>("[data-turn]")) {
      button.setAttribute("aria-pressed", String(button.dataset.turn === kind));
      button.disabled = !kind;
    }
    for (const [arrow, path] of this.hitPaths) path.classList.toggle("is-chosen", arrow === id);
  }

  protected lay(): FlowLayout {
    // A question is as large as its words need inside a diamond.
    for (const { id, kind } of this.chart.steps) {
      const card = this.cards.get(id);
      if (!card) continue;
      const [wide, high] = kind === "question" ? [card.words.offsetWidth, card.words.offsetHeight] : [0, 0];
      if (!wide) { card.dom.style.padding = ""; continue; }
      const tall = high * 1.55 + 24;
      card.dom.style.padding = `${Math.round((tall - high) / 2)}px ${Math.round((wide / (1 - (high * 0.92) / tall) - wide) / 2 + 6)}px`;
    }
    const layout = layoutFlowchart(this.chart, (id) => {
      const dom = this.cards.get(id)?.dom;
      return { width: dom?.offsetWidth || (isArrow(id) ? 34 : 110), height: dom?.offsetHeight || (isArrow(id) ? 20 : 38) };
    });
    this.hitPaths = new Map(layout.links.map((link) => {
      const path = this.doc.createElementNS(SVG_NS, "path");
      // Without the head, which is a second line of its own.
      path.setAttribute("d", link.path.slice(0, link.path.lastIndexOf("M")));
      path.dataset.arrow = link.to;
      return [link.to, path];
    }));
    this.hits.replaceChildren(...this.hitPaths.values());
    return layout;
  }

  protected arrange(...given: Parameters<MapBlockView<FlowLayout>["arrange"]>): void {
    super.arrange(...given);
    this.hits.setAttribute("viewBox", this.svg.getAttribute("viewBox") ?? "");
    this.mind();
  }

  // --- changing the chart -------------------------------------------------------

  /** Change the chart, if it can be, as one step to undo, and go to a card. */
  private change(run: () => string | false | void): string {
    if (!this.editor.isEditable || !this.chart.steps.length) return "";
    this.finish();
    const to = run();
    if (!to) return "";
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
        const question = stepAt(this.chart, id)?.kind === "question";
        if (unnamed && event.key !== "Tab") this.remove(id, true);
        else if (event.key === "Tab") this.next(id, event.shiftKey ? -1 : 1);
        // Writing one step after another, Enter goes on to the next; from a question it goes to its first answer nobody has written.
        else if (!this.touch && event.key === "Enter" && fresh && question) {
          const answer = this.chart.arrows.find((arrow) => arrow.from === id && stepAt(this.chart, arrow.to)?.text === NEW_STEP)?.to;
          if (answer) { this.focusCard(answer); this.write(answer, "all", true); } else this.focusCard(id);
        }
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
      const lines = event.clipboardData.getData("text/plain").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      // One line, pasted while writing, is simply words.
      if (!lines.length || isArrow(id) || (this.writing && lines.length === 1)) return;
      event.preventDefault();
      this.change(() => lines.reduce((after, line) => addStep(this.chart, after, kindOf(line), line), id));
      return;
    }
    if (this.writing) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", this.subject(id)?.text ?? "");
    if (event.type === "cut") this.remove(id);
  }

  // --- the pointer ---------------------------------------------------------------

  /** The step or arrow under the pointer. */
  private under(event: PointerEvent): string {
    const on = this.doc.elementFromPoint?.(event.clientX, event.clientY);
    if (!on || !this.canvas.contains(on)) return "";
    return on.closest<SVGElement>("[data-arrow]")?.dataset.arrow ?? on.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard ?? "";
  }

  protected onPointerDown(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (event.button !== 0 || !target || target.closest("textarea")) return;
    this.pulled = false;
    const editable = this.editor.isEditable;
    const id = target.closest<SVGElement>("[data-arrow]")?.dataset.arrow ?? target.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard ?? "";
    /** From the plus an arrow is pulled; a step held anywhere else is moved. */
    const pulls = Boolean(target.closest(".comet-mindmap-more"));
    if ((target.closest("button") && !pulls) || (pulls && !editable)) return;
    const was = this.chosen();
    // A finger may only be moving the chart: a step is chosen when it lifts without having moved.
    if (!this.touch && !pulls) { if (id) this.focusCard(id); else if (was) this.editor.view.focus(); }
    this.stopDrag?.();

    const start = { x: event.clientX, y: event.clientY, left: this.map.scrollLeft };
    let ghost: Element | null = null;
    let drop = "";
    let moving = false;
    const card = this.layout.cards.find((one) => one.id === id);
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      if (!moving && Math.hypot(next.clientX - start.x, next.clientY - start.y) < 5) return;
      moving = true;
      // The empty plane, and an arrow, carry the whole chart along.
      if (!pulls && (this.touch || !id || isArrow(id) || !editable)) { this.map.scrollLeft = start.left - (next.clientX - start.x); return; }
      const dom = this.cards.get(id)?.dom;
      if (!dom || !card) return;
      if (!ghost) {
        this.finish();
        if (pulls) {
          this.pulled = true;
          ghost = this.doc.createElementNS(SVG_NS, "path");
          ghost.setAttribute("class", "comet-flow-pull");
          this.svg.append(ghost);
        } else {
          ghost = dom.cloneNode(true) as HTMLElement;
          ghost.classList.add("is-ghost");
          ghost.removeAttribute("data-mindmap-card");
          this.canvas.append(ghost);
          dom.classList.add("is-lifted");
        }
      }
      const point = this.pointAt(next);
      if (pulls) {
        const down = this.chart.way === "down";
        ghost.setAttribute("d", `M ${down ? card.x + card.width / 2 : card.x + card.width} ${down ? card.y + card.height : card.y + card.height / 2} L ${point.x - this.padX} ${point.y - this.padY}`);
      } else {
        (ghost as HTMLElement).style.left = `${point.x + 10}px`;
        (ghost as HTMLElement).style.top = `${point.y + 6}px`;
      }
      const on = this.under(next);
      drop = on === id || (pulls && (isArrow(on) || arrowAt(this.chart, `${id}>${on}`))) || (isArrow(on) && on.split(">").includes(id)) ? "" : on;
      for (const [other, { dom: one }] of this.cards) one.classList.toggle("is-drop", other === drop);
      for (const [other, path] of this.hitPaths) path.classList.toggle("is-chosen", other === drop);
    };
    const view = this.doc.defaultView!;
    const stop = () => {
      view.removeEventListener("pointermove", move);
      view.removeEventListener("pointerup", up);
      view.removeEventListener("pointercancel", stop);
      view.removeEventListener("keydown", escape, true);
      ghost?.remove();
      for (const { dom } of this.cards.values()) dom.classList.remove("is-lifted", "is-drop");
      this.mind();
      this.stopDrag = null;
    };
    const up = (last: PointerEvent) => {
      if (last.pointerId !== event.pointerId) return;
      const on = moving && pulls ? this.under(last) : "";
      stop();
      if (pulls) {
        if (!moving) return; // the button's own press
        if (drop) this.change(() => (join(this.chart, id, drop) ? id : false));
        // Let go over nothing, the arrow gets a new step to lead to.
        else if (!on) {
          const made = this.change(() => branchOff(this.chart, id));
          if (made) this.write(made, "all", true);
        }
      } else if (drop) this.change(() => (moveStep(this.chart, id, drop) ? id : false));
      else if (!moving && id) { if (this.touch) this.focusCard(id); if (!this.touch && was === id) this.write(id, "end"); }
      // Elsewhere on the chart: what was being written is done, and the keyboard goes.
      else if (!moving && this.touch) (this.doc.activeElement as HTMLElement | null)?.blur();
    };
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      stop();
    };
    this.stopDrag = stop;
    view.addEventListener("pointermove", move);
    view.addEventListener("pointerup", up);
    view.addEventListener("pointercancel", stop);
    view.addEventListener("keydown", escape, true);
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
