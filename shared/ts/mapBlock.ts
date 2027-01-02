/**
 * What a mind map and a flowchart have in common as blocks of a note: a head
 * with buttons over a canvas of cards joined by lines. Here are the box, its
 * size in a note and on the edgeless, choosing a card and writing in it, the
 * glide to new places, and saving the whole block as one step to undo. What
 * stands on the canvas is the block's own (`mindMapView.ts`, `flowchartView.ts`).
 *
 * Both apps show them, so this lives in shared/ts. Like the `/` menu it builds its
 * picture in the document of the editor it stands in, never one of its own.
 */
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { copyWhole } from "./copyBlocks";
import { openFootnoteCard } from "./footnoteCard";
import { FOOTNOTE_REF, freshFootnote, inOrder, joinGraphFootnotes, refsIn, splitFootnotes, splitGraphFootnotes, type Footnote } from "./footnotes";
import { parseInline } from "./markdown";
import { MIND_MAP_LOOKS, tidyNote, type MindMapLook } from "./mindMap";
import { notEqualIn } from "./notEqual";

export const undoRedoKey = (event: KeyboardEvent): "undo" | "redo" | null => {
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  return key === "z" ? (event.shiftKey ? "redo" : "undo") : key === "y" && !event.shiftKey ? "redo" : null;
};
const motionAllowed = (view: Window | null): boolean =>
  typeof view?.matchMedia === "function" && typeof view.requestAnimationFrame === "function" && !view.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const SVG_NS = "http://www.w3.org/2000/svg";
/** Room around the map for the presses that stand beside its outer cards. */
export const PAD_X = 52;
export const PAD_Y = 8;
/** In a note a map is shown whole, as small as that takes; how it is laid out aims at a size that can still be read. */
export const SMALLEST = 0.2;
const READABLE = 0.75;
/** Where a map has a surface to itself, and is as large as its branches: on the edgeless, on the page of its file, and where that file is only looked at. */
export const ALONE = ".is-mindmap:not(.comet-document), .mindmap-page-stage, .drawing-view";
export const TONES = 6;
/** Where in a card the lines of its branches come out of, while they open. */
const TREE_IN = 16;
/** How long the cards take to their new places when branches are folded or the view changes. */
const GLIDE = 240;

type Spot = { x: number; y: number; seen: number };
/** The numbers of a link's path in the order they stand, and the path without them. */
type Line = { shape: string; at: number[] };

const lineOf = (path: string): Line => ({ shape: path.replace(/-?[\d.]+(?:e-?\d+)?/g, "#"), at: (path.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number) });
/** Every number of a line, changed by whether it is across or down. */
function bend({ shape, at }: Line, change: (value: number, across: boolean, index: number) => number): number[] {
  let command = "", nth = 0, index = 0;
  const bent: number[] = [];
  for (const mark of shape.match(/[A-Z]|#/g) ?? []) {
    if (mark !== "#") { command = mark; nth = 0; continue; }
    bent.push(change(at[index], command === "H" || (command !== "V" && nth % 2 === 0), index));
    nth += 1;
    index += 1;
  }
  return bent;
}
const drawn = ({ shape }: Line, at: number[]): string => { let index = 0; return shape.replace(/#/g, () => String(at[index++])); };

export const icon = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const PLUS = icon('<path d="M12 6v12M6 12h12"/>');
const LOOKS: Record<MindMapLook, string> = { color: "Filled colours", outline: "Coloured outlines", plain: "No colours" };

/** Draw the lines of a chart. One that runs as it did is left alone, so that a change costs what it changes and not the whole chart. */
export function drawLines(svg: SVGElement, were: Map<string, SVGPathElement>, lines: { id: string; d: string }[]): Map<string, SVGPathElement> {
  const now = new Map<string, SVGPathElement>();
  for (const { id, d } of lines) {
    const was = were.get(id);
    if (was?.parentNode === svg && was.getAttribute("d") === d) { now.set(id, was); continue; }
    const path = svg.ownerDocument.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
    now.set(id, path);
  }
  for (const [id, path] of were) if (now.get(id) !== path) path.remove();
  return now;
}

export function make(page: Document, tag: string, className: string, html = ""): HTMLElement {
  const element = page.createElement(tag);
  element.className = className;
  element.innerHTML = html;
  return element;
}

export function press(page: Document, className: string, label: string, html: string, run: () => void): HTMLButtonElement {
  const button = make(page, "button", className, html) as HTMLButtonElement;
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  // The card that is chosen stays chosen while a button is pressed.
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", run);
  return button;
}

/** A graph that was copied whole. */
const GRAPH = /^\s*```(mindmap|mermaid)\b[^\n]*\n([\s\S]*?)\n?```\s*$/;
const FOOTNOTE_SPLIT = new RegExp(FOOTNOTE_REF, "g");
/** The sign of a note. */
const FOOTNOTE = icon('<path d="M4 19L13 7M4 7l9 12M17 6.5L19.500 5v7"/>');
const COPY = icon('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5.5 15H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v.5"/>');
const COPIED = icon('<path d="M5 12.5l4.500 4.500L19 7.500"/>');
const NOTE = icon('<path d="M4 6h16M4 12h16M4 18h9"/>');
interface Size { width: number; height: number }

/** Heard by the app: the map as a file of its own, under the name of its centre. */
export const SAVE_MIND_MAP = "comet-save-mind-map";
/** Heard by the page of a mind map file: the cards have been put in their places. */
export const MIND_MAP_ARRANGED = "comet-mind-map-arranged";

/** The place in a map that stays where it is while the map changes round it: its first card, or the one a flowchart names. */
export function stillPoint(card: HTMLElement): { x: number; y: number; side?: string } {
  const { origin, side } = card.closest<HTMLElement>(".comet-mindmap")?.dataset ?? {};
  const [x, y] = origin ? origin.split(" ").map(Number) : [card.offsetLeft, card.offsetTop];
  return { x, y, side };
}

/** One card on the page. It is kept while the map changes around it, so the
 * card that has the keyboard still has it after every change. */
export interface CardElement {
  dom: HTMLElement;
  words: HTMLElement;
  /** Of a mind map's card: its fold. */
  fold?: HTMLButtonElement;
  /** Its note, under the words. Made when there is one. */
  note?: { dom: HTMLElement; sign: HTMLButtonElement; text: HTMLElement };
}
/** What a card can carry beside its words. */
export interface Noted { text: string; note?: string; shut?: true }

/** Where the cards and the lines between them stand, whatever the block draws. */
export interface MapLayout<Card extends MapCard = MapCard> {
  cards: Card[];
  links: { from: string; to: string; tone: number; path: string }[];
  width: number;
  height: number;
}
export interface MapCard { id: string; tone: number; x: number; y: number; width: number; height: number; side?: "left" | "right" }

export abstract class MapBlockView<Layout extends MapLayout> {
  dom: HTMLElement;
  /** The document the editor stands in. */
  protected doc: Document;
  protected head: HTMLElement;
  protected map: HTMLElement;
  /** The map and what floats on it; its footnotes stand under this. */
  protected frame: HTMLElement;
  protected foot: HTMLElement;
  /** As large as the map is on screen; the canvas inside it may be scaled. */
  protected sizer: HTMLElement;
  protected canvas: HTMLElement;
  protected svg: SVGElement;
  protected mark: HTMLElement;
  protected cards = new Map<string, CardElement>();
  protected look: MindMapLook = "color";
  /** Kept for the edgeless, which sets `--map-scale` from it. */
  protected scale = "";
  /** The next drawing is glided to instead of jumped to. */
  protected glides = false;
  protected stopGlide: (() => void) | null = null;
  /** Where every card and link is drawn right now, also on its way. */
  protected canvasWas = { width: 0, padX: PAD_X, padY: PAD_Y };
  protected spots = new Map<string, Spot>();
  protected lines = new Map<string, Line>();
  protected paths = new Map<string, SVGPathElement>();
  /** The card being written: its field, and the words it had before. */
  protected writing: { id: string; field: HTMLTextAreaElement; before: string; fresh: boolean; /** Its note is written, not its words. `size` is what the card last took up. */ note?: { size: Size } } | null = null;
  protected stopDrag: (() => void) | null = null;
  protected resize: ResizeObserver | null = null;
  protected width = -1;
  protected padX = PAD_X;
  protected padY = PAD_Y;
  /** How far a map in a note was zoomed, over the size that shows it whole. */
  protected zoom = 1;
  protected fitted = 1;
  protected percent!: HTMLButtonElement;
  /** The name of its block in the editor. */
  protected abstract kind: string;
  protected abstract layout: Layout;
  protected fieldLabel = "Branch";
  /** A line that bends another way than before fades in at its place, rather than growing out of a card. */
  protected fades = false;

  constructor(protected editor: Editor, protected getPos: () => number | undefined, protected touch = false) {
    this.doc = globalThis.document; // not editor.view: it is not there while the first views are made
    this.dom = make(this.doc, "div", "comet-mindmap");
    this.head = make(this.doc, "div", "comet-mindmap-head");
    this.map = make(this.doc, "div", "comet-mindmap-map");
    this.sizer = make(this.doc, "div", "comet-mindmap-sizer");
    this.canvas = make(this.doc, "div", "comet-mindmap-canvas");
    this.svg = this.doc.createElementNS(SVG_NS, "svg") as SVGElement;
    this.mark = make(this.doc, "div", "comet-mindmap-drop");
    this.dom.setAttribute("data-mindmap", "");
    this.svg.setAttribute("class", "comet-mindmap-links");
    this.svg.setAttribute("aria-hidden", "true");
    this.mark.hidden = true;
    this.map.setAttribute("role", "tree");
    this.canvas.append(this.svg, this.mark);
    this.sizer.append(this.canvas);
    this.map.append(this.sizer);
    this.frame = make(this.doc, "div", "comet-mindmap-frame");
    this.foot = make(this.doc, "section", "comet-footnotes comet-mindmap-footnotes");
    this.foot.setAttribute("aria-label", "Footnotes");
    this.frame.append(this.map);
    this.dom.append(this.head, this.frame);
    this.dom.addEventListener("click", (event) => this.onNumber(event));
    this.map.addEventListener("keydown", (event) => { if (!this.onFootnoteKey(event) && !this.onNoteKey(event)) this.onKey(event); });
    this.map.addEventListener("pointerdown", (event) => { if (this.numberAt(event)) return; this.signed = this.onSign(event); this.onPointerDown(event); });
    this.map.addEventListener("mousedown", (event) => { if (!(event.target instanceof HTMLTextAreaElement)) event.preventDefault(); });
    this.map.addEventListener("focusin", () => this.onFocus());
    for (const type of ["copy", "cut", "paste"] as const) this.map.addEventListener(type, (event) => { if (this.writing?.note) event.stopPropagation(); else this.onClipboard(event); });
  }

  /** The rest of the making, once the block has everything of its own. */
  protected begin(node: ProseMirrorNode): void {
    this.buildHead();
    this.buildZoom();
    this.read(node);
    if (typeof ResizeObserver === "function") {
      this.resize = new ResizeObserver(() => {
        if (this.dom.clientWidth === this.width) return;
        this.width = this.dom.clientWidth;
        this.draw();
      });
      this.resize.observe(this.dom);
    }
    this.editor.on("update", this.allowed);
    // The cards are as wide as their words, which the real font decides.
    void this.doc.fonts?.ready.then(() => { if (this.dom.isConnected) this.draw(); });
  }

  /** A note that was only read can be written in now, or the other way round. */
  private allowed = () => { if (this.dom.classList.contains("is-read-only") === this.editor.isEditable) this.draw(); };

  protected abstract buildHead(): void;
  protected abstract read(node: ProseMirrorNode): void;
  /** What the block holds now, as it is saved. */
  protected abstract written(): { words: string; options: string } | null;
  /** All of it as the fence a note holds, to be pasted into another document. */
  protected abstract whole(): string;
  /** The thing whose words a card shows. */
  protected abstract subject(id: string): Noted | undefined;
  /** Make and fill the cards that belong on the canvas, and say which those are. */
  protected abstract show(): Set<string>;
  protected abstract lay(room: number): Layout;
  /** Where the keyboard, and a card that comes or goes, belongs when the card itself is not there. */
  protected abstract near(id: string): string;
  protected abstract onKey(event: KeyboardEvent): void;
  protected abstract onPointerDown(event: PointerEvent): void;
  protected abstract onClipboard(event: ClipboardEvent): void;

  // --- the notes of cards ----------------------------------------------------------

  /** The last press was on the sign of a note. A browser takes a finger beside a small button for one on it. */
  protected signed = true;
  private onSign(event: PointerEvent): boolean {
    const box = event.target instanceof Element && event.target.closest(".comet-mindmap-note-sign")?.getBoundingClientRect();
    return Boolean(box) && (event.pointerType !== "touch" || Math.hypot(event.clientX - (box as DOMRect).left - (box as DOMRect).width / 2, event.clientY - (box as DOMRect).top - (box as DOMRect).height / 2) < 16);
  }

  /** Whether a card can have a note. */
  protected takesNote(id: string): boolean { return Boolean(this.subject(id)); }
  /** How large a card is now. */
  protected measure(id: string): Size {
    const dom = this.cards.get(id)?.dom;
    return { width: dom?.offsetWidth ?? 0, height: dom?.offsetHeight ?? 0 };
  }
  /** A card became another size because of its note, before that is saved. */
  protected resized(_id: string, _before: Size, _after: Size): void {}

  /** For the head: a note for the chosen card, or for the first. */
  protected buildNote(): HTMLButtonElement {
    return press(this.doc, "comet-mindmap-press comet-mindmap-noted", "Write a note in the chosen box (Ctrl+Enter)", NOTE, () => {
      const id = this.chosen() || this.layout.cards[0]?.id;
      if (id) this.writeNote(id);
    });
  }

  /** Put the note of a card on the page, or take it off. */
  protected showNote(id: string, card: CardElement): void {
    const { note, shut } = this.subject(id) ?? {};
    const writing = this.writing?.id === id && this.writing.note ? this.writing : null;
    if (!note && !writing) {
      card.note?.dom.remove();
      card.note = undefined;
    } else if (!card.note) {
      const dom = make(this.doc, "div", "comet-mindmap-note");
      const sign = press(this.doc, "comet-mindmap-note-sign", "", NOTE, () => { if (this.signed) this.shutNote(id); });
      const text = make(this.doc, "span", "comet-mindmap-note-text");
      sign.tabIndex = -1;
      dom.append(sign, text);
      card.words.after(dom);
      card.note = { dom, sign, text };
    }
    card.dom.classList.toggle("has-note", Boolean(card.note));
    card.dom.classList.toggle("is-noting", Boolean(writing));
    card.dom.classList.toggle("is-shut", Boolean(card.note && shut && !writing));
    if (!card.note) return;
    // Undone, or changed somewhere else, while it was being written.
    if (writing && tidyNote(writing.field.value) !== (note ?? "")) writing.field.value = note ?? "";
    // Its last line has to be as high as the others, also while there is nothing in it.
    if (writing) {
      for (const child of [...card.note.text.childNodes]) if (child !== writing.field) child.remove();
      card.note.text.prepend(writing.field.value.replace(/(^|\n)$/, "$1\u200b"));
    } else this.fill(card.note.text, note ?? "");
    card.note.sign.title = shut ? "Show the note" : "Minimize the note";
    card.note.sign.setAttribute("aria-label", card.note.sign.title);
    card.note.sign.setAttribute("aria-expanded", String(!shut));
  }

  /** Let the rest of the map make room for a card that became another size, smoothly. */
  private makeWay(id: string, before: Size, after: Size): void {
    if (before.width === after.width && before.height === after.height) return;
    this.resized(id, before, after);
    this.glides = true;
  }
  /** Change a note, and let the rest of the map make room for it, as one thing. */
  private changeNote(id: string, step: boolean, run: (of: Noted) => void): void {
    const of = this.subject(id), card = this.cards.get(id);
    if (!of || !card) return;
    const writing = this.writing?.note;
    const before = writing?.size ?? this.measure(id);
    run(of);
    this.showNote(id, card);
    const after = this.measure(id);
    if (writing) writing.size = after;
    this.makeWay(id, before, after);
    this.save(step);
  }

  protected shutNote(id: string): void {
    this.finish();
    this.glides = true;
    this.changeNote(id, true, (of) => { if (of.shut) delete of.shut; else of.shut = true; });
  }

  /** Write the note of a card, where it stands. One that is put away opens for it. */
  protected writeNote(id: string): void {
    if (!this.editor.isEditable || !this.takesNote(id) || (this.writing?.id === id && this.writing.note)) return;
    this.finish();
    if (this.subject(id)?.shut) this.shutNote(id);
    const of = this.subject(id), card = this.cards.get(id);
    if (!of || !card) return;
    const field = make(this.doc, "textarea", "comet-mindmap-field") as HTMLTextAreaElement;
    field.rows = 1;
    field.setAttribute("aria-label", `Note of ${of.text}`);
    field.placeholder = "Note";
    field.value = of.note ?? "";
    const before = this.measure(id);
    this.writing = { id, field, before: of.note ?? "", fresh: false, note: { size: before } };
    this.showNote(id, card);
    card.note!.text.append(field);
    const size = (this.writing.note!.size = this.measure(id));
    this.makeWay(id, before, size);
    this.draw();
    notEqualIn(field);
    field.addEventListener("input", () => this.changeNote(id, false, (now) => {
      const note = tidyNote(field.value);
      if (note) now.note = note; else delete now.note;
    }));
    field.addEventListener("input", () => { this.typedFootnote(); });
    this.watchSelection(field);
    field.addEventListener("blur", () => { if (this.writing?.field === field) this.finish(); });
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    // A surface of its own is not moved by scrolling it.
    if (!this.dom.closest(ALONE)) card.dom.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  /** Ctrl+Enter goes into the note of a card and out again; in it, Enter is a new line. */
  private onNoteKey(event: KeyboardEvent): boolean {
    const id = this.chosen();
    if (!id || event.isComposing) return false;
    const go = event.key === "Enter" && (event.ctrlKey || event.metaKey);
    if (!this.writing?.note) {
      if (!go || !this.takesNote(id)) return false;
      event.preventDefault();
      event.stopPropagation();
      this.writeNote(id);
      return true;
    }
    if (undoRedoKey(event)) return false;
    if (go || event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      this.finish();
      this.focusCard(id);
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();
    return true;
  }

  // --- footnotes ---------------------------------------------------------------------

  /** What the numbers in the words and the notes of the cards stand for, kept at the end of the block's text. */
  private footnotes: Footnote[] = [];
  private footnotesShut = true;
  /** The number each is shown with. */
  private numbers = new Map<string, number>();
  /** Everything on the map that has words, in the order it is read. */
  protected abstract all(): Noted[];

  protected takeFootnotes(source: string): string {
    const { body, notes, folded } = splitGraphFootnotes(source, this.kind === "flowchart");
    this.footnotes = notes;
    this.footnotesShut = folded;
    return body;
  }
  protected withFootnotes(words: string, mermaid = this.kind === "flowchart"): string { return joinGraphFootnotes(words, this.footnotes, this.footnotesShut, mermaid); }

  /** The words that are pasted. Footnotes they come with are kept, under names that are free here. Null when it is done already. */
  protected bringFootnotes(event: ClipboardEvent): string | null {
    const text = event.clipboardData!.getData("text/plain"), fence = GRAPH.exec(text);
    const { body, notes } = fence ? splitGraphFootnotes(fence[2], fence[1] === "mermaid") : splitFootnotes(text);
    if (!notes.length || !this.editor.isEditable) return body;
    const names = new Map<string, string>();
    for (const { id, text } of notes) {
      const here = this.footnotes.find((one) => one.id === id);
      const name = !here || here.text === text ? id : freshFootnote([...this.footnotes, ...notes].map((one) => one.id));
      names.set(id, name);
      if (!here || name !== id) this.footnotes.push({ id: name, text });
    }
    const words = body.replace(new RegExp(FOOTNOTE_REF, "g"), (all, id: string) => (names.has(id) ? `[^${names.get(id)}]` : all));
    if (!this.writing || words.trim().includes("\n")) return words;
    event.preventDefault();
    const { field } = this.writing;
    field.setRangeText(words.trim(), field.selectionStart, field.selectionEnd, "end");
    field.dispatchEvent(new this.doc.defaultView!.Event("input"));
    return null;
  }

  /** Words as they are read: with a small number where a footnote is. */
  protected fill(place: HTMLElement, text: string): void {
    // The same words are not put there again: every key that is pressed would have the whole chart measured.
    if (!text.includes("[^")) { if (place.textContent !== text || place.firstElementChild) place.textContent = text; return; }
    // Split by a pattern with one group: every second part is the name of a footnote.
    place.replaceChildren(...text.split(FOOTNOTE_SPLIT).map((part, index) => {
      if (index % 2 === 0) return this.doc.createTextNode(part);
      const number = this.numbers.get(part);
      if (!number) return this.doc.createTextNode(`[^${part}]`);
      // What it is in the text stays in it, unseen, so that places in the words can still be counted.
      const ref = make(this.doc, "sup", "comet-footnote-ref");
      ref.append(make(this.doc, "i", ""));
      ref.firstElementChild!.textContent = `[^${part}]`;
      ref.dataset.n = String(number);
      ref.dataset.footnote = part;
      return ref;
    }));
  }

  private countFootnotes(): void {
    const words = this.all().map(({ text, note }) => `${text}\n${note ?? ""}`).join("\n");
    this.numbers = new Map(refsIn(words, (id) => this.footnotes.some((one) => one.id === id)).map((id, index) => [id, index + 1]));
  }

  /** The list under the map. */
  private listFootnotes(): void {
    const notes = inOrder([...this.numbers.keys()], this.footnotes.filter(({ id }) => this.numbers.has(id)), ({ id }) => id);
    if (!notes.length) { this.foot.remove(); return; }
    if (this.foot.parentNode !== this.dom) this.dom.append(this.foot);
    const shut = this.footnotesShut;
    const head = press(this.doc, "comet-footnotes-head", shut ? "Show" : "Minimize", `${icon('<path d="m6 9 6 6 6-6"/>')}<span>Footnotes</span><small>${notes.length}</small>`, () => {
      this.finish();
      this.footnotesShut = !this.footnotesShut;
      this.save(false);
    });
    head.setAttribute("aria-label", "Footnotes");
    head.setAttribute("aria-expanded", String(!shut));
    const list = make(this.doc, "div", "comet-footnotes-list");
    list.setAttribute("role", "list");
    list.append(...notes.map(({ id, text }) => {
      const item = make(this.doc, "div", "comet-footnote"), body = make(this.doc, "div", "comet-footnote-body");
      item.setAttribute("role", "listitem");
      item.dataset.footnote = id;
      item.style.setProperty("--footnote", `"${this.numbers.get(id)}"`);
      body.append(this.said(text));
      item.append(press(this.doc, "comet-footnote-number", "Go to its number", "", () => this.refOf(id)?.closest<HTMLElement>("[data-mindmap-card]")?.focus()), body);
      return item;
    }));
    this.foot.classList.toggle("is-folded", shut);
    const pressed = this.foot.contains(this.doc.activeElement);
    this.foot.replaceChildren(head, list);
    if (pressed) head.focus({ preventScroll: true });
  }

  /** The text of a footnote with its links and emphasis. */
  private said(text: string): DocumentFragment {
    const all = this.doc.createDocumentFragment();
    text.split("\n").forEach((line, index) => {
      if (index) all.append(make(this.doc, "br", ""));
      for (const part of parseInline(line)) {
        if (part.kind === "br" || part.kind === "footnote") continue;
        const tag = ({ strong: "strong", strongEm: "strong", em: "em", strike: "s", underline: "u", code: "code", link: "a" } as Record<string, string>)[part.kind];
        const piece = tag ? this.doc.createElement(tag) : null;
        if (part.kind === "link" && piece) Object.assign(piece, { href: part.href, target: "_blank", rel: "noreferrer noopener" });
        if (piece) piece.textContent = part.text;
        all.append(piece ?? part.text);
      }
    });
    return all;
  }

  private refOf(id: string): HTMLElement | undefined { return [...this.canvas.querySelectorAll<HTMLElement>(".comet-footnote-ref")].find((ref) => ref.dataset.footnote === id && ref.getClientRects().length); }
  private itemOf(id: string): HTMLElement | undefined { return [...this.foot.querySelectorAll<HTMLElement>(".comet-footnote")].find((item) => item.dataset.footnote === id); }
  private numberAt(event: Event): HTMLElement | null { return event.target instanceof Element ? event.target.closest<HTMLElement>(".comet-footnote-ref") : null; }

  /** A press on a number, or on a note in the list, opens the note. */
  private onNumber(event: Event): void {
    const ref = this.numberAt(event), on = event.target as Element;
    if (ref) { event.stopPropagation(); event.preventDefault(); this.openFootnote(ref.dataset.footnote!); return; }
    if (!this.foot.contains(on)) return;
    if (!on.closest("a")) event.stopPropagation();
    const item = on.closest("button, a") ? null : on.closest<HTMLElement>(".comet-footnote");
    if (item && this.editor.isEditable) this.openFootnote(item.dataset.footnote!, { inList: true });
  }

  private openFootnote(id: string, { fresh = false, inList = false, back = () => {} } = {}): void {
    const at = () => this.footnotes.find((one) => one.id === id);
    if (!at()) return;
    this.finish();
    openFootnoteCard(this.doc, {
      anchor: () => (inList ? this.itemOf(id)?.lastElementChild : this.refOf(id)) ?? null,
      number: String(this.numbers.get(id) ?? ""), text: at()!.text, fresh,
      shown: () => {
        const words = make(this.doc, "div", "comet-mindmap-said");
        words.append(this.said(at()?.text ?? ""));
        // A link is followed by the app, which knows how: the press goes to the same link in the list.
        words.addEventListener("click", (event) => {
          const link = event.target instanceof Element ? event.target.closest("a") : null;
          if (!link) return;
          event.preventDefault();
          this.itemOf(id)?.querySelectorAll("a")[[...words.querySelectorAll("a")].indexOf(link)]?.click();
        });
        return words;
      },
      ...(inList ? {} : { list: () => { this.footnotesShut = false; this.save(false); this.itemOf(id)?.scrollIntoView?.({ block: "nearest" }); } }),
      ...(this.editor.isEditable ? {
        change: (text: string) => { const note = at(); if (note) { note.text = text; this.save(false); } },
        remove: () => {
          for (const one of this.all()) {
            one.text = one.text.split(`[^${id}]`).join("");
            if (one.note) { one.note = one.note.split(`[^${id}]`).join(""); if (!one.note.trim()) delete one.note; }
          }
          this.save(!fresh);
        },
        back,
      } : {}),
    });
  }

  private numbered?: HTMLElement;
  /** For the head: a footnote behind the selected words of a card. Without any it does nothing. */
  protected buildFootnote(): HTMLButtonElement {
    const button = press(this.doc, "comet-mindmap-press comet-mindmap-numbered", "Add a footnote to the selected words (Ctrl+Alt+F)", FOOTNOTE, () => { if (this.selects()) this.addFootnote(); });
    button.setAttribute("aria-disabled", "true");
    this.numbered = button;
    return button;
  }
  private selects(): boolean { return Boolean(this.writing && this.writing.field.selectionStart !== this.writing.field.selectionEnd); }
  /** The button is dimmed while no words of the field are selected. */
  private watchSelection(field: HTMLTextAreaElement): void {
    const look = () => { if (this.writing?.field === field) this.numbered?.setAttribute("aria-disabled", String(!this.selects())); };
    for (const on of ["select", "selectionchange", "keyup", "pointerup", "input"]) field.addEventListener(on, look);
  }

  private addFootnote(): void {
    const id = this.chosen() || this.layout.cards[0]?.id, writing = this.writing, key = writing?.note ? "note" : "text";
    // The point where arrows meet has no words.
    if (!id || !this.editor.isEditable || !(this.takesNote(id) || id.includes(">"))) return;
    const caret = writing?.id === id ? writing.field.selectionEnd : Infinity;
    this.finish();
    const of = this.subject(id);
    if (!of) return;
    const words = of[key] ?? "", name = freshFootnote([...this.footnotes.map((one) => one.id), ...refsIn(this.all().map(({ text, note }) => `${text} ${note ?? ""}`).join(" "), () => true)]);
    // Behind the word the caret is in.
    const at = Math.min(caret, words.length), to = at + /^[\p{L}\p{N}]*/u.exec(words.slice(at))![0].length;
    of[key] = `${words.slice(0, to)}[^${name}]${words.slice(to)}`;
    this.footnotes.push({ id: name, text: "" });
    this.save(true);
    this.openFootnote(name, { fresh: true, back: this.backTo(id, writing && writing.id === id ? key : "", to + name.length + 3) });
  }

  /** After its footnote was written: on in the words it stands in, where these were being written, or to the card. */
  private backTo(id: string, writing: "text" | "note" | "", caret: number): () => void {
    return () => {
      if (!writing) { this.focusCard(id); return; }
      if (writing === "note") this.writeNote(id); else this.write(id, "end");
      this.writing?.field.setSelectionRange(caret, caret);
    };
  }

  /** `[^1]` typed in a card, as it is in a file, is a footnote too. */
  private typedFootnote(): boolean {
    const writing = this.writing, caret = writing?.field.selectionEnd ?? 0;
    const name = /\[\^(\d{1,4})\]$/.exec(writing?.field.value.slice(0, caret) ?? "")?.[1];
    if (!writing || !name || this.footnotes.some((one) => one.id === name)) return false;
    this.footnotes.push({ id: name, text: "" });
    this.finish();
    this.openFootnote(name, { fresh: true, back: this.backTo(writing.id, writing.note ? "note" : "text", caret) });
    return true;
  }

  private onFootnoteKey(event: KeyboardEvent): boolean {
    if (!(event.ctrlKey || event.metaKey) || !event.altKey || (event.code !== "KeyF" && event.key.toLowerCase() !== "f") || !this.chosen()) return false;
    event.preventDefault();
    event.stopPropagation();
    this.addFootnote();
    return true;
  }

  /** A second press on a card writes what was pressed: its words, or its note. */
  protected writeAt(id: string, target: EventTarget | null): void {
    if (target instanceof Element && target.closest(".comet-mindmap-note")) this.writeNote(id); else this.write(id, "end");
  }

  /** The three looks, for the head. */
  protected buildLooks(): HTMLElement {
    const looks = make(this.doc, "div", "comet-mindmap-choice");
    looks.append(...MIND_MAP_LOOKS.map((look) => {
      const button = press(this.doc, "comet-mindmap-press", LOOKS[look], `<i class="comet-mindmap-swatch is-${look}"></i>`, () => { this.look = look; this.save(true); });
      button.dataset.look = look;
      return button;
    }));
    return looks;
  }

  /** The three at the end of the head: copy it, keep it as a file, and take the block away. */
  protected buildEnd(name: string, file: () => { text: string; name: string; ending: string }): HTMLElement[] {
    let done: ReturnType<typeof setTimeout> | undefined;
    const copy = press(this.doc, "comet-mindmap-press comet-mindmap-copy", `Copy the ${name}`, COPY, () => {
      this.finish();
      void copyWhole(this.whole()).then((copied) => {
        if (!copied) return;
        copy.innerHTML = COPIED;
        clearTimeout(done);
        done = setTimeout(() => { copy.innerHTML = COPY; }, 1400);
      });
    });
    const remove = press(this.doc, "comet-mindmap-press", `Delete the ${name}`, icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'), () => {
      const { pos, node } = this.place() ?? {};
      if (pos === undefined || !node || !this.editor.isEditable) return;
      this.editor.view.dispatch(closeHistory(this.editor.state.tr).delete(pos, pos + node.nodeSize));
      this.editor.view.focus();
    });
    const keep = press(this.doc, "comet-mindmap-press comet-mindmap-keep", `Save a copy as a ${name} file`, icon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 12v5M9.5 14.5h5"/>'), () => {
      this.finish();
      this.dom.dispatchEvent(new this.doc.defaultView!.CustomEvent(SAVE_MIND_MAP, { bubbles: true, detail: file() }));
    });
    return [copy, keep, remove];
  }

  /** A map in a note is made larger or smaller with the buttons on it, or with two fingers. */
  protected buildZoom(): void {
    const bar = make(this.doc, "div", "comet-mindmap-zoom");
    bar.append(press(this.doc, "comet-mindmap-press", "Zoom out", icon('<path d="M5 12h14"/>'), () => this.zoomTo(this.zoom / 1.3)),
      this.percent = press(this.doc, "comet-mindmap-press comet-mindmap-percent", "Show all of it", "", () => this.zoomTo(1)),
      press(this.doc, "comet-mindmap-press", "Zoom in", PLUS, () => this.zoomTo(this.zoom * 1.3)));
    this.frame.append(bar);
    let from: { apart: number; zoom: number } | null = null;
    const apart = (event: TouchEvent) => Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY);
    this.map.addEventListener("touchstart", (event) => { from = event.touches.length === 2 ? { apart: apart(event), zoom: this.zoom } : null; }, { passive: true });
    this.map.addEventListener("touchmove", (event) => {
      if (!from?.apart || event.touches.length !== 2) return;
      event.preventDefault();
      this.zoomTo(from.zoom * apart(event) / from.apart);
    }, { passive: false });
    this.map.addEventListener("touchend", () => { from = null; });
  }

  /** What is in the middle of the box stays there. */
  protected zoomTo(zoom: number): void {
    if (this.dom.closest(ALONE)) return;
    // One that had to be drawn small can be brought well past its real size.
    const next = Math.max(0.5, Math.min(Math.max(3, 2 / this.fitted), zoom));
    const by = next / this.zoom, across = this.map.clientWidth / 2, down = this.map.clientHeight / 2;
    const x = this.map.scrollLeft + across, y = this.map.scrollTop + down;
    this.zoom = next;
    this.size(this.layout.width + this.padX * 2, this.layout.height + this.padY * 2);
    this.map.scrollLeft = x * by - this.map.clientWidth / 2;
    this.map.scrollTop = y * by - this.map.clientHeight / 2;
  }

  protected size(width: number, height: number): void {
    const scale = this.fitted * this.zoom;
    this.sizer.style.width = `${width * scale}px`;
    this.sizer.style.height = `${height * scale}px`;
    this.canvas.style.transform = scale === 1 ? "" : `scale(${scale})`;
    // Whole, it takes all the height it needs. Made larger, it is moved about in a box no higher than the window.
    this.map.classList.toggle("is-zoomed", this.zoom > 1);
    this.map.style.setProperty("--map-whole", `${height * this.fitted}px`);
    this.percent.textContent = `${Math.round(scale * 100)}%`;
  }

  protected place(): { pos: number; node: ProseMirrorNode } | null {
    const pos = this.getPos();
    const node = pos === undefined ? null : this.editor.state.doc.nodeAt(pos);
    return pos !== undefined && node?.type.name === this.kind ? { pos, node } : null;
  }

  /** Write the map back into the note. `step` starts a new undo step; words
   * being typed run together into one, as they do everywhere else. */
  protected save(step: boolean): void {
    const at = this.place();
    // A map that is only being read can still be folded; that is not kept.
    if (!this.editor.isEditable || !at) { this.draw(); return; }
    const now = this.written();
    if (!now) return;
    const { options } = now, words = this.withFootnotes(now.words);
    if (words === at.node.textContent && options === at.node.attrs.options) { this.draw(); return; }
    const { state, view } = this.editor;
    const tr = step ? closeHistory(state.tr) : state.tr;
    tr.replaceWith(at.pos, at.pos + at.node.nodeSize, at.node.type.create({ options }, state.schema.text(words)));
    tr.setSelection(NodeSelection.create(tr.doc, at.pos));
    view.dispatch(tr);
  }

  // --- drawing ----------------------------------------------------------------

  protected draw(): void {
    const from = this.glides && this.spots.size && motionAllowed(this.doc.defaultView) ? this.canvas.getBoundingClientRect() : null;
    this.glides = false;
    this.stopGlide?.();
    const leaving = new Map<string, HTMLElement>();
    const chosen = this.chosen();
    this.countFootnotes();
    const shown = this.show();
    this.listFootnotes();
    // The keyboard goes to the nearest card that is still there.
    if (chosen && !shown.has(chosen)) {
      let next = chosen;
      // A flowchart may lead round in a ring, and one that can't be read has no card at all.
      for (let hops = 0; next && !shown.has(next) && hops < 100; hops += 1) next = this.near(next);
      this.focusCard(next);
    }
    for (const [id, card] of this.cards) {
      if (shown.has(id)) continue;
      if (this.writing?.id === id) this.writing = null;
      if (from) leaving.set(id, card.dom);
      else card.dom.remove();
      this.cards.delete(id);
    }
    this.dom.dataset.look = this.look;
    this.dom.classList.toggle("is-read-only", !this.editor.isEditable);
    for (const button of this.head.querySelectorAll<HTMLElement>("[data-look]")) button.setAttribute("aria-pressed", String(button.dataset.look === this.look));
    this.arrange(from ? { from, leaving } : undefined);
  }

  /** Measure the cards and put each one, and each curve, in its place. */
  protected arrange(glide?: { from: DOMRect; leaving: Map<string, HTMLElement> }): void {
    this.stopGlide?.();
    // On the edgeless a map lies on the surface itself: as large as its branches, with nothing to be cut off at its sides.
    const free = Boolean(this.dom.closest(ALONE));
    this.layout = this.lay(free || !this.map.clientWidth ? Infinity : this.map.clientWidth / READABLE - PAD_X * 2);
    const padX = (this.padX = free ? 12 : PAD_X);
    const padY = (this.padY = free ? 12 : PAD_Y);
    const width = this.layout.width + padX * 2;
    const height = this.layout.height + padY * 2;
    const room = free ? width : this.map.clientWidth || width;
    this.fitted = Math.min(1, Math.max(SMALLEST, room / width));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    if (free) {
      this.sizer.style.width = `calc(${width}px * var(--map-scale, 1))`;
      this.sizer.style.height = `calc(${height}px * var(--map-scale, 1))`;
      this.canvas.style.transform = "scale(var(--map-scale, 1))";
    } else this.size(width, height);
    for (const card of this.layout.cards) {
      const dom = this.cards.get(card.id)?.dom;
      if (!dom) continue;
      dom.style.left = `${card.x + padX}px`;
      dom.style.top = `${card.y + padY}px`;
      if (card.side) dom.dataset.side = card.side;
      dom.dataset.tone = String(card.tone % TONES);
    }
    this.svg.setAttribute("viewBox", `${-padX} ${-padY} ${width} ${height}`);
    const oldPaths = this.paths;
    const paths = (this.paths = drawLines(this.svg, oldPaths, this.layout.links.map(({ to, path }) => ({ id: to, d: path }))));
    for (const { to, tone } of this.layout.links) paths.get(to)!.dataset.tone = String(tone % TONES);
    this.dom.dispatchEvent(new this.doc.defaultView!.CustomEvent(MIND_MAP_ARRANGED, { bubbles: true }));

    const spots = new Map(this.layout.cards.map((card): [string, Spot] => [card.id, { x: card.x, y: card.y, seen: 1 }]));
    const lines = new Map(this.layout.links.map((link) => [link.to, lineOf(link.path)]));
    if (glide) this.glide(glide.from, glide.leaving, spots, lines, paths, oldPaths, padX, padY);
    this.canvasWas = { width, padX, padY };
    this.spots = this.stopGlide ? this.spots : spots;
    this.lines = this.stopGlide ? this.lines : lines;
  }

  /**
   * Take every card and link from where it was seen to where it now belongs.
   * Branches that open come out of the card they hang from, and those put away
   * go back into it.
   */
  protected glide(from: DOMRect, leaving: Map<string, HTMLElement>, spots: Map<string, Spot>, lines: Map<string, Line>, paths: Map<string, SVGPathElement>, oldPaths: Map<string, SVGPathElement>, padX: number, padY: number): void {
    const now = this.canvas.getBoundingClientRect();
    const scale = now.width / (this.canvas.offsetWidth || 1) || 1;
    const before = from.width / (this.canvasWas.width || 1) || scale;
    // The page may have moved or zoomed the map with this drawing, so places are compared as they were seen.
    const x = (value: number) => (from.left + (value + this.canvasWas.padX) * before - now.left) / scale - padX;
    const y = (value: number) => (from.top + (value + this.canvasWas.padY) * before - now.top) / scale - padY;
    const seen = new Map([...this.spots].map(([id, spot]): [string, Spot] => [id, { x: x(spot.x), y: y(spot.y), seen: spot.seen }]));
    const nearest = (places: Map<string, Spot>, id: string): Spot => {
      let at = id;
      for (let hops = 0; at && !places.has(at) && hops < 100; hops += 1) at = this.near(at); // a flowchart may lead round in a ring
      return { ...(places.get(at) ?? spots.values().next().value!), seen: 0 };
    };

    const cards = [
      ...[...spots].map(([id, to]) => ({ id, dom: this.cards.get(id)!.dom, rest: to, from: seen.get(id) ?? nearest(seen, id), to })),
      // One that goes stays where its place on the page was, and is only carried from there.
      ...[...leaving].map(([id, dom]) => ({ id, dom, rest: { x: parseFloat(dom.style.left) - padX, y: parseFloat(dom.style.top) - padY }, from: seen.get(id) ?? nearest(seen, id), to: nearest(spots, id) })),
    ];
    for (const dom of leaving.values()) {
      dom.removeAttribute("data-mindmap-card");
      dom.inert = true;
    }
    const into = (line: Line, spot: Spot) => bend(line, (_value, across) => (across ? spot.x + TREE_IN : spot.y + TREE_IN));
    const links = [...lines].map(([id, line]) => {
      const old = this.lines.get(id);
      if (this.fades && old?.shape !== line.shape) {
        paths.get(id)!.classList.add("is-new");
        return { id, path: paths.get(id)!, line, from: line.at, to: line.at };
      }
      return { id, path: paths.get(id)!, line, from: old?.shape === line.shape ? bend(old, (value, across) => (across ? x(value) : y(value))) : into(line, nearest(seen, this.near(id))), to: line.at };
    });
    for (const id of this.fades ? [] : leaving.keys()) {
      const old = this.lines.get(id), path = oldPaths.get(id);
      if (!old || !path) continue;
      this.svg.append(path);
      links.push({ id, path, line: old, from: bend(old, (value, across) => (across ? x(value) : y(value))), to: into(old, nearest(spots, id)) });
    }

    const start = performance.now();
    let frame = 0;
    const show = (part: number) => {
      const between = (a: number, b: number) => a + (b - a) * part;
      this.spots = new Map(cards.map(({ id, dom, rest, from: a, to: b }) => {
        const spot = { x: between(a.x, b.x), y: between(a.y, b.y), seen: between(a.seen, b.seen) };
        if (a.seen === 1 && b.seen === 1 && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 0.01) return [id, spot];
        dom.style.transform = `translate(${spot.x - rest.x}px, ${spot.y - rest.y}px)`;
        dom.style.opacity = spot.seen === 1 ? "" : String(spot.seen);
        // What comes and goes does so behind the cards that stay.
        dom.style.zIndex = spot.seen === 1 ? "" : "-1";
        return [id, spot];
      }));
      this.lines = new Map(links.map(({ id, path, line, from: a, to: b }) => {
        const at = a.map((value, index) => between(value, b[index]));
        if (a.some((value, index) => Math.abs(value - b[index]) > 0.01)) path.setAttribute("d", drawn(line, at));
        return [id, { shape: line.shape, at }];
      }));
    };
    const step = (time: number) => {
      const part = Math.min(1, Math.max(0, (time - start) / GLIDE));
      if (part === 1) { show(1); this.stopGlide?.(); this.spots = spots; this.lines = lines; return; }
      show(1 - (1 - part) ** 3);
      frame = requestAnimationFrame(step);
    };
    this.stopGlide = () => {
      this.stopGlide = null;
      cancelAnimationFrame(frame);
      for (const { dom } of cards) dom.style.transform = dom.style.opacity = dom.style.zIndex = "";
      for (const [id, dom] of leaving) { dom.remove(); oldPaths.get(id)?.remove(); }
    };
    show(0);
    frame = requestAnimationFrame(step);
  }

  // --- choosing and writing -----------------------------------------------------

  /** The card that has the keyboard, or "" when none has. */
  protected chosen(): string {
    const active = this.doc.activeElement;
    return active && this.canvas.contains(active) ? active.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard ?? "" : "";
  }

  protected focusCard(id: string): void {
    const dom = this.cards.get(id)?.dom;
    if (!dom) return;
    dom.focus({ preventScroll: true });
    dom.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  /** Choosing a card chooses the block, so an undo does not scroll the note
   * back to wherever the caret was before. */
  protected onFocus(): void {
    const at = this.place();
    const { state, view } = this.editor;
    if (!at || !this.editor.isEditable || (state.selection instanceof NodeSelection && state.selection.from === at.pos)) return;
    view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, at.pos)));
  }

  /** Write a card in place. The field lies over the card's own words, which
   * stay underneath to give the card its size. */
  protected write(id: string, how: "all" | "end" | "replace", fresh = false): void {
    const branch = this.subject(id);
    const card = this.cards.get(id);
    if (!branch || !card || !this.editor.isEditable || (this.writing?.id === id && !this.writing.note)) return;
    this.finish();
    const field = make(this.doc, "textarea", "comet-mindmap-field") as HTMLTextAreaElement;
    field.rows = 1;
    field.setAttribute("aria-label", this.fieldLabel);
    field.value = how === "replace" ? "" : branch.text;
    this.writing = { id, field, before: branch.text, fresh };
    // A number is written as it is in the text, which takes more room.
    if (branch.text.includes("[^")) { card.words.textContent = branch.text; this.arrange(); }
    card.dom.classList.add("is-writing");
    card.dom.append(field);
    notEqualIn(field);
    field.addEventListener("input", () => {
      // A pasted line break or a stray one is a space: a branch is one line.
      if (/[\r\n]/.test(field.value)) field.value = field.value.replace(/[\r\n]+/g, " ");
      card.words.textContent = field.value || " ";
      const now = this.subject(id);
      // A card with nothing in it is not written into the note: an outline has
      // no such line, and its branches would lose their parent.
      if (now && field.value.trim()) { now.text = field.value.replace(/\s+/g, " ").trim(); if (!this.typedFootnote()) this.save(false); }
      else this.arrange();
    });
    field.addEventListener("blur", () => { if (this.writing?.field === field) this.finish(); });
    this.watchSelection(field);
    field.focus({ preventScroll: true });
    if (how === "all") field.select();
    else field.setSelectionRange(field.value.length, field.value.length);
  }

  /** Stop writing. A card left empty keeps the words it had. */
  protected finish(): void {
    const writing = this.writing;
    if (!writing) return;
    this.writing = null;
    this.numbered?.setAttribute("aria-disabled", "true");
    const card = this.cards.get(writing.id);
    const branch = this.subject(writing.id);
    if (writing.note) {
      const before = writing.note.size;
      writing.field.remove();
      if (card) this.showNote(writing.id, card);
      this.makeWay(writing.id, before, this.measure(writing.id));
      this.save(false);
      return;
    }
    if (branch && !writing.field.value.trim()) branch.text = writing.before;
    writing.field.remove();
    card?.dom.classList.remove("is-writing");
    this.save(false);
  }

  /** The nearest card one way: those straight ahead before those aside. */
  protected ahead(id: string, way: string): string {
    const from = this.layout.cards.find((card) => card.id === id);
    if (!from) return "";
    const across = way === "left" || way === "right", back = way === "left" || way === "up";
    const [at, size, side, breadth] = across ? (["x", "width", "y", "height"] as const) : (["y", "height", "x", "width"] as const);
    const gap = (a: number, aSize: number, b: number, bSize: number) => Math.max(b - a - aSize, a - b - bSize);
    const far = (card: MapCard) => gap(from[at], from[size], card[at], card[size]) + 2 * Math.max(0, gap(from[side], from[breadth], card[side], card[breadth]));
    return this.layout.cards.filter((card) => (back ? card[at] + card[size] <= from[at] : card[at] >= from[at] + from[size])).sort((a, b) => far(a) - far(b))[0]?.id ?? "";
  }

  /** Where the pointer is on the map, whatever the page, the edgeless surface
   * and the map itself are scaled to. */
  protected pointAt(event: PointerEvent): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    const scale = box.width / (this.canvas.offsetWidth || 1) || 1;
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  }

  // --- what the editor asks of a block's view ------------------------------------

  private shown: ProseMirrorNode | null = null;
  update(node: ProseMirrorNode): boolean {
    if (node.type.name !== this.kind) return false;
    // Only marked anew by the editor: the places made for a note that has no words yet are not in it.
    if (node === this.shown && this.writing?.note) return true;
    this.shown = node;
    this.read(node);
    return true;
  }

  /** Everything that happens on the map is the map's; only a press beside its
   * buttons is the editor's, and chooses the block. */
  stopEvent(event: Event): boolean {
    return event.target !== this.dom && event.target !== this.head;
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.editor.off("update", this.allowed);
    this.stopDrag?.();
    this.stopGlide?.();
    this.writing = null;
    this.resize?.disconnect();
  }
}
