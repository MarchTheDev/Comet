/**
 * The mind map block: written, moved and folded on the map itself, the way
 * AFFiNE's is (`shared/ts/mindMap.ts` holds the tree and the arrangement; this
 * file holds the block and its picture).
 *
 * It lives with the desktop app rather than in `shared/ts` because the
 * picture is built out of the page's own elements; the phone keeps the fence
 * as a code block, which is what the fence is.
 *
 * The block's text is the map's outline, saved as a ` ```mindmap ` fence that
 * every other Markdown reader keeps as code. The editor never puts a caret in
 * it: every change made on the map writes the whole outline again, as one
 * step the editor can undo.
 */
import { Node, type Editor } from "@tiptap/core";
import type { CommandProps, MarkdownParseHelpers, MarkdownRendererHelpers, NodeViewRendererProps } from "@tiptap/core";
import type { JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import {
  branchAt, foldAll, formatOutline, layoutMindMap, mindMapFence, mindMapWords, moveBranch, parentId, parseOutline, pastedBranches, placeBranch,
  readMapOptions, shownIds, takeBranch, writeMapOptions, MIND_MAP_LANGUAGE, MIND_MAP_LOOKS, MIND_MAP_SIDES, MIND_MAP_START, NEW_BRANCH,
  type MindMapBranch, type MindMapCard, type MindMapLayout, type MindMapLook, type MindMapPlace, type MindMapSide,
} from "../../../shared/ts/mindMap";
import { undoRedoKey } from "./undoHistory";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Room around the map for the presses that stand beside its outer cards. */
const PAD_X = 52;
const PAD_Y = 8;
/** A wide map is drawn smaller to fit, but never too small to read. */
const SMALLEST = 0.75;
const TONES = 6;

const icon = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const PLUS = icon('<path d="M12 6v12M6 12h12"/>');
const SIDES: Record<MindMapSide, [string, string]> = {
  left: ["Grow to the left", icon('<rect x="15" y="9" width="6" height="6" rx="1.5"/><path d="M15 12h-3M3 6h4c3 0 2 6 5 6M3 18h4c3 0 2-6 5-6"/>')],
  both: ["Grow to both sides", icon('<rect x="9" y="9" width="6" height="6" rx="1.5"/><path d="M2 6h2c3 0 2 6 5 6M2 18h2c3 0 2-6 5-6M22 6h-2c-3 0-2 6-5 6M22 18h-2c-3 0-2-6-5-6"/>')],
  right: ["Grow to the right", icon('<rect x="3" y="9" width="6" height="6" rx="1.5"/><path d="M9 12h3M21 6h-4c-3 0-2 6-5 6M21 18h-4c-3 0-2-6-5-6"/>')],
  spread: ["Spread out: both sides, long lists in columns", icon('<rect x="9" y="2.5" width="6" height="5" rx="1.5"/><path d="M9 5H5.5a1.5 1.5 0 0 0-1.5 1.5V21M15 5h3.5A1.5 1.5 0 0 1 20 6.5V21M4 12h5M4 17h5M20 12h-5M20 17h-5"/>')],
  tree: ["Tree: one branch to a row", icon('<rect x="3" y="3" width="8" height="5" rx="1.5"/><path d="M6 8v10a1.5 1.5 0 0 0 1.5 1.5H11M6 12.5h5M14 12.5h7M14 19.5h7"/>')],
};
const LOOKS: Record<MindMapLook, string> = { color: "Filled colours", outline: "Coloured outlines", plain: "No colours" };

function make(tag: string, className: string, html = ""): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.innerHTML = html;
  return element;
}

function press(className: string, label: string, html: string, run: () => void): HTMLButtonElement {
  const button = make("button", className, html) as HTMLButtonElement;
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  // The card that is chosen stays chosen while a button is pressed.
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", run);
  return button;
}

/** Heard by the app: the map as a file of its own, under the name of its centre. */
export const SAVE_MIND_MAP = "comet-save-mind-map";
/** Heard by the page of a mind map file: the cards have been put in their places. */
export const MIND_MAP_ARRANGED = "comet-mind-map-arranged";

/** One card on the page. It is kept while the map changes around it, so the
 * card that has the keyboard still has it after every change. */
interface CardElement {
  dom: HTMLElement;
  words: HTMLElement;
  fold: HTMLButtonElement;
}

class MindMapView {
  dom: HTMLElement;
  private head = make("div", "comet-mindmap-head");
  private map = make("div", "comet-mindmap-map");
  /** As large as the map is on screen; the canvas inside it may be scaled. */
  private sizer = make("div", "comet-mindmap-sizer");
  private canvas = make("div", "comet-mindmap-canvas");
  private svg = document.createElementNS(SVG_NS, "svg");
  private mark = make("div", "comet-mindmap-drop");
  private cards = new Map<string, CardElement>();
  private root: MindMapBranch = { text: "", children: [] };
  private side: MindMapSide = "right";
  private look: MindMapLook = "color";
  /** Kept for the edgeless, which sets `--map-scale` from it. */
  private scale = "";
  private layout: MindMapLayout = { cards: [], links: [], width: 0, height: 0 };
  /** The card being written: its field, and the words it had before. */
  private writing: { id: string; field: HTMLTextAreaElement; before: string; fresh: boolean } | null = null;
  private stopDrag: (() => void) | null = null;
  private resize: ResizeObserver | null = null;
  private width = -1;
  private padX = PAD_X;
  private padY = PAD_Y;

  constructor(node: ProseMirrorNode, private editor: Editor, private getPos: () => number | undefined, private usual: MindMapSide) {
    this.dom = make("div", "comet-mindmap");
    this.dom.setAttribute("data-mindmap", "");
    this.svg.setAttribute("class", "comet-mindmap-links");
    this.svg.setAttribute("aria-hidden", "true");
    this.mark.hidden = true;
    this.map.setAttribute("role", "tree");
    this.canvas.append(this.svg, this.mark);
    this.sizer.append(this.canvas);
    this.map.append(this.sizer);
    this.buildHead();
    this.dom.append(this.head, this.map);

    this.map.addEventListener("keydown", (event) => this.onKey(event));
    this.map.addEventListener("pointerdown", (event) => this.onPointerDown(event));
    this.map.addEventListener("mousedown", (event) => { if (!(event.target instanceof HTMLTextAreaElement)) event.preventDefault(); });
    this.map.addEventListener("focusin", () => this.onFocus());
    for (const type of ["copy", "cut", "paste"] as const) this.map.addEventListener(type, (event) => this.onClipboard(event));

    this.read(node);
    if (typeof ResizeObserver === "function") {
      this.resize = new ResizeObserver(() => {
        if (this.dom.clientWidth === this.width) return;
        this.width = this.dom.clientWidth;
        this.draw();
      });
      this.resize.observe(this.dom);
    }
    // The cards are as wide as their words, which the real font decides.
    void document.fonts?.ready.then(() => { if (this.dom.isConnected) this.draw(); });
  }

  private buildHead(): void {
    const add = press("comet-mindmap-press comet-mindmap-add", "Add a branch to the chosen card, or to the centre", `${PLUS}<span>Branch</span>`, () => this.add(this.chosen() || "0", "into"));
    const hint = make("span", "comet-mindmap-hint", "<kbd>Enter</kbd> new below <kbd>Shift Enter</kbd> new inside <kbd>Tab</kbd> next · type to rename, drag to move");
    const sides = make("div", "comet-mindmap-choice");
    sides.append(...MIND_MAP_SIDES.map((side) => {
      const button = press("comet-mindmap-press", SIDES[side][0], SIDES[side][1], () => { this.side = side; this.save(true); });
      button.dataset.side = side;
      return button;
    }));
    const fold = press("comet-mindmap-press", "Fold every branch, or open them all", icon('<path d="M7 20l5-5 5 5M7 4l5 5 5-5"/>'), () => {
      foldAll(this.root);
      this.save(true);
    });
    const looks = make("div", "comet-mindmap-choice");
    looks.append(...MIND_MAP_LOOKS.map((look) => {
      const button = press("comet-mindmap-press", LOOKS[look], `<i class="comet-mindmap-swatch is-${look}"></i>`, () => { this.look = look; this.save(true); });
      button.dataset.look = look;
      return button;
    }));
    const remove = press("comet-mindmap-press", "Delete the mind map", icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'), () => {
      const { pos, node } = this.place() ?? {};
      if (pos === undefined || !node || !this.editor.isEditable) return;
      this.editor.view.dispatch(closeHistory(this.editor.state.tr).delete(pos, pos + node.nodeSize));
      this.editor.view.focus();
    });
    const keep = press("comet-mindmap-press comet-mindmap-keep", "Save a copy as a mind map file", icon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 12v5M9.5 14.5h5"/>'), () => {
      this.finish();
      const text = mindMapFence(writeMapOptions(this.side, this.look, this.root), formatOutline(this.root));
      this.dom.dispatchEvent(new CustomEvent(SAVE_MIND_MAP, { bubbles: true, detail: { text, name: this.root.text } }));
    });
    this.head.append(add, hint, sides, fold, looks, keep, remove);
  }

  private place(): { pos: number; node: ProseMirrorNode } | null {
    const pos = this.getPos();
    const node = pos === undefined ? null : this.editor.state.doc.nodeAt(pos);
    return pos !== undefined && node?.type.name === "mindMap" ? { pos, node } : null;
  }

  private read(node: ProseMirrorNode): void {
    this.root = parseOutline(node.textContent);
    const { side, look, scale } = readMapOptions(String(node.attrs.options ?? ""), this.root, this.usual);
    this.side = side;
    this.look = look;
    this.scale = scale;
    this.draw();
  }

  /** Write the map back into the note. `step` starts a new undo step; words
   * being typed run together into one, as they do everywhere else. */
  private save(step: boolean): void {
    const at = this.place();
    // A map that is only being read can still be folded; that is not kept.
    if (!this.editor.isEditable || !at) { this.draw(); return; }
    const words = formatOutline(this.root);
    const options = writeMapOptions(this.side, this.look, this.root, this.scale, this.usual);
    if (words === at.node.textContent && options === at.node.attrs.options) { this.draw(); return; }
    const { state, view } = this.editor;
    const tr = step ? closeHistory(state.tr) : state.tr;
    tr.replaceWith(at.pos, at.pos + at.node.nodeSize, at.node.type.create({ options }, state.schema.text(words)));
    tr.setSelection(NodeSelection.create(tr.doc, at.pos));
    view.dispatch(tr);
  }

  // --- drawing ----------------------------------------------------------------

  private makeCard(id: string): CardElement {
    const dom = make("div", "comet-mindmap-card");
    dom.dataset.mindmapCard = id;
    dom.setAttribute("role", "treeitem");
    dom.tabIndex = id === "0" ? 0 : -1;
    const words = make("span", "comet-mindmap-text");
    const grow = make("span", "comet-mindmap-grow");
    const fold = press("comet-mindmap-fold", "", "", () => {
      const branch = branchAt(this.root, id);
      if (!branch) return;
      branch.folded = !branch.folded;
      // The keyboard must not be left on a card that is being put away.
      if (this.chosen().startsWith(`${id}.`)) this.focusCard(id);
      this.save(true);
    });
    const more = press("comet-mindmap-more", "Add a branch inside (Shift+Enter)", PLUS, () => this.add(id, "into"));
    fold.tabIndex = more.tabIndex = -1;
    grow.append(fold, more);
    dom.append(words, grow);
    return { dom, words, fold };
  }

  private draw(): void {
    const chosen = this.chosen();
    const shown = new Set<string>();
    const show = (branch: MindMapBranch, id: string) => {
      shown.add(id);
      let card = this.cards.get(id);
      if (!card) {
        card = this.makeCard(id);
        this.cards.set(id, card);
        this.canvas.append(card.dom);
      }
      const { dom, words, fold } = card;
      dom.classList.toggle("is-root", id === "0");
      dom.classList.toggle("is-empty", !branch.text);
      const count = branch.children.length;
      if (count && id !== "0") dom.setAttribute("aria-expanded", String(!branch.folded));
      else dom.removeAttribute("aria-expanded");
      dom.setAttribute("aria-level", String(id.split(".").length));
      fold.hidden = !count || id === "0";
      fold.classList.toggle("is-folded", Boolean(branch.folded));
      fold.textContent = branch.folded ? String(count) : "–";
      fold.title = branch.folded ? `Show ${count === 1 ? "its branch" : `its ${count} branches`}` : "Fold its branches away";
      fold.setAttribute("aria-label", fold.title);
      if (this.writing?.id !== id) words.textContent = branch.text || "Central idea";
      else if (this.writing.field.value.replace(/\s+/g, " ").trim() !== branch.text.replace(/\s+/g, " ") && this.writing.field.value.trim()) {
        // Undone, or changed somewhere else, while it was being written.
        this.writing.field.value = words.textContent = branch.text;
      }
      if (!branch.folded) branch.children.forEach((child, index) => show(child, `${id}.${index}`));
    };
    show(this.root, "0");
    // The keyboard goes to the nearest card that is still there.
    if (chosen && !shown.has(chosen)) {
      let next = chosen;
      while (!shown.has(next)) next = parentId(next);
      this.focusCard(next);
    }
    for (const [id, card] of this.cards) {
      if (shown.has(id)) continue;
      if (this.writing?.id === id) this.writing = null;
      card.dom.remove();
      this.cards.delete(id);
    }
    this.dom.dataset.look = this.look;
    this.dom.dataset.side = this.side;
    this.dom.classList.toggle("is-read-only", !this.editor.isEditable);
    for (const button of this.head.querySelectorAll<HTMLElement>("[data-side], [data-look]")) {
      button.setAttribute("aria-pressed", String((button.dataset.side ?? button.dataset.look) === (button.dataset.side ? this.side : this.look)));
    }
    this.map.setAttribute("aria-label", `Mind map: ${mindMapWords(this.root)}`);
    this.arrange();
  }

  /** Measure the cards and put each one, and each curve, in its place. */
  private arrange(): void {
    this.layout = layoutMindMap(this.root, this.side, (_branch, id) => {
      const dom = this.cards.get(id)?.dom;
      return { width: dom?.offsetWidth || 96, height: dom?.offsetHeight || 34 };
    });
    // On the edgeless a map lies on the surface itself: as large as its branches, with nothing to be cut off at its sides.
    const free = Boolean(this.dom.closest(".is-mindmap"));
    const padX = (this.padX = free ? 12 : PAD_X);
    const padY = (this.padY = free ? 12 : PAD_Y);
    const width = this.layout.width + padX * 2;
    const height = this.layout.height + padY * 2;
    const room = free ? width : this.map.clientWidth || width;
    const scale = Math.min(1, Math.max(SMALLEST, room / width));
    this.sizer.style.width = free ? `calc(${width}px * var(--map-scale, 1))` : `${width * scale}px`;
    this.sizer.style.height = free ? `calc(${height}px * var(--map-scale, 1))` : `${height * scale}px`;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.canvas.style.transform = free ? "scale(var(--map-scale, 1))" : scale === 1 ? "" : `scale(${scale})`;
    for (const card of this.layout.cards) {
      const dom = this.cards.get(card.id)?.dom;
      if (!dom) continue;
      dom.style.left = `${card.x + padX}px`;
      dom.style.top = `${card.y + padY}px`;
      dom.dataset.side = card.side;
      dom.dataset.tone = String(card.tone % TONES);
    }
    this.svg.setAttribute("viewBox", `${-padX} ${-padY} ${width} ${height}`);
    this.svg.replaceChildren(...this.layout.links.map((link) => {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", link.path);
      path.dataset.tone = String(link.tone % TONES);
      return path;
    }));
    this.dom.dispatchEvent(new CustomEvent(MIND_MAP_ARRANGED, { bubbles: true }));
  }

  // --- choosing and writing -----------------------------------------------------

  /** The card that has the keyboard, or "" when none has. */
  private chosen(): string {
    const active = document.activeElement;
    return active && this.canvas.contains(active) ? active.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard ?? "" : "";
  }

  private focusCard(id: string): void {
    const dom = this.cards.get(id)?.dom;
    if (!dom) return;
    dom.focus({ preventScroll: true });
    dom.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  /** Choosing a card chooses the block, so an undo does not scroll the note
   * back to wherever the caret was before. */
  private onFocus(): void {
    const at = this.place();
    const { state, view } = this.editor;
    if (!at || !this.editor.isEditable || (state.selection instanceof NodeSelection && state.selection.from === at.pos)) return;
    view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, at.pos)));
  }

  /** Write a card in place. The field lies over the card's own words, which
   * stay underneath to give the card its size. */
  private write(id: string, how: "all" | "end" | "replace", fresh = false): void {
    const branch = branchAt(this.root, id);
    const card = this.cards.get(id);
    if (!branch || !card || !this.editor.isEditable || this.writing?.id === id) return;
    this.finish();
    const field = make("textarea", "comet-mindmap-field") as HTMLTextAreaElement;
    field.rows = 1;
    field.setAttribute("aria-label", "Branch");
    field.value = how === "replace" ? "" : branch.text;
    this.writing = { id, field, before: branch.text, fresh };
    card.dom.classList.add("is-writing");
    card.dom.append(field);
    field.addEventListener("input", () => {
      // A pasted line break or a stray one is a space: a branch is one line.
      if (/[\r\n]/.test(field.value)) field.value = field.value.replace(/[\r\n]+/g, " ");
      card.words.textContent = field.value || " ";
      const now = branchAt(this.root, id);
      // A card with nothing in it is not written into the note: an outline has
      // no such line, and its branches would lose their parent.
      if (now && field.value.trim()) { now.text = field.value.replace(/\s+/g, " ").trim(); this.save(false); }
      else this.arrange();
    });
    field.addEventListener("blur", () => { if (this.writing?.field === field) this.finish(); });
    field.focus({ preventScroll: true });
    if (how === "all") field.select();
    else field.setSelectionRange(field.value.length, field.value.length);
  }

  /** Stop writing. A card left empty keeps the words it had. */
  private finish(): void {
    const writing = this.writing;
    if (!writing) return;
    this.writing = null;
    const card = this.cards.get(writing.id);
    const branch = branchAt(this.root, writing.id);
    if (branch && !writing.field.value.trim()) branch.text = writing.before;
    writing.field.remove();
    card?.dom.classList.remove("is-writing");
    this.save(false);
  }

  // --- changing the tree ----------------------------------------------------------

  private add(target: string, place: MindMapPlace, branches: MindMapBranch[] = [{ text: NEW_BRANCH, children: [] }]): void {
    if (!this.editor.isEditable || !branches.length) return;
    this.finish();
    const ids = branches.map((branch) => placeBranch(this.root, branch, target, place));
    this.save(true);
    const last = ids[ids.length - 1];
    this.focusCard(last);
    if (branches.length === 1 && branches[0].text === NEW_BRANCH) this.write(last, "all", true);
  }

  /** `back`: to the card it was added from, rather than on to what follows it. */
  private remove(id: string, back = false): void {
    if (!this.editor.isEditable || !takeBranch(this.root, id)) return;
    // The next one down takes its place; without one, the one above, then the parent.
    const above = `${parentId(id)}.${Number(id.slice(id.lastIndexOf(".") + 1)) - 1}`;
    const next = [...(back ? [] : [id]), above, parentId(id)].find((other) => branchAt(this.root, other)) ?? "0";
    this.focusCard(next);
    this.save(true);
    this.focusCard(next);
  }

  private move(id: string, target: string, place: MindMapPlace): void {
    if (!this.editor.isEditable) return;
    const landed = moveBranch(this.root, id, target, place);
    if (!landed) return;
    this.save(true);
    this.focusCard(landed);
  }

  // --- the keyboard ------------------------------------------------------------

  private onKey(event: KeyboardEvent): void {
    const id = this.chosen();
    if (!id || event.isComposing) return;
    const done = () => { event.preventDefault(); event.stopPropagation(); };

    const undo = undoRedoKey(event);
    if (undo) {
      done();
      if (undo === "undo") this.editor.commands.undo(); else this.editor.commands.redo();
      if (!this.dom.isConnected) this.editor.view.focus();
      return;
    }

    if (this.writing) {
      if (event.key === "Enter" || event.key === "Escape" || event.key === "Tab") {
        done();
        const { fresh, field } = this.writing;
        const unnamed = fresh && (!field.value.trim() || field.value === NEW_BRANCH);
        this.finish();
        // Writing one branch after another, Enter goes on to the next; on one
        // that was given no name it ends the list, as it does in a note.
        if (unnamed && event.key !== "Tab") this.remove(id, true);
        else if (event.key === "Enter" && (fresh || event.shiftKey)) this.add(id, event.shiftKey ? "into" : "after");
        else if (event.key === "Tab") this.next(id, event.shiftKey ? -1 : 1);
        else this.focusCard(id);
      }
      else if (!event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();
      return;
    }
    if (event.ctrlKey || event.metaKey) return;

    const siblings = branchAt(this.root, parentId(id))?.children ?? [];
    const index = Number(id.slice(id.lastIndexOf(".") + 1));
    if (event.altKey) {
      const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      if (!step || id === "0") return;
      done();
      if (siblings[index + step]) this.move(id, `${parentId(id)}.${index + step}`, step < 0 ? "before" : "after");
      return;
    }
    if (event.key === "Enter") { done(); this.add(id, event.shiftKey ? "into" : "after"); }
    else if (event.key === "Tab") { done(); this.next(id, event.shiftKey ? -1 : 1); }
    else if (event.key === "Delete" || event.key === "Backspace") { done(); this.remove(id); }
    else if (event.key === "F2" || event.key === " ") { done(); this.write(id, "end"); }
    else if (event.key === "Escape") { done(); this.editor.view.focus(); }
    else if (event.key.startsWith("Arrow")) { done(); this.step(id, event.key.slice(5).toLowerCase()); }
    // The letter itself lands in the field that has just opened.
    else if (event.key.length === 1) { event.stopPropagation(); this.write(id, "replace"); }
  }

  /** Tab: the next card as the map is read, and round to the centre after the last. */
  private next(id: string, step: 1 | -1): void {
    const ids = shownIds(this.root);
    this.focusCard(ids[(ids.indexOf(id) + step + ids.length) % ids.length]);
  }

  private step(id: string, way: string): void {
    const from = this.layout.cards.find((card) => card.id === id);
    if (!from) return;
    if (this.side === "tree") {
      const ids = shownIds(this.root);
      const to = way === "up" ? ids[ids.indexOf(id) - 1] : way === "down" ? ids[ids.indexOf(id) + 1] : way === "left" ? parentId(id) : ids.find((other) => parentId(other) === id);
      if (to) this.focusCard(to);
      return;
    }
    let to: MindMapCard | undefined;
    if (this.side === "spread") {
      // Cards stand in columns here: the nearest one that way, those straight ahead before those aside.
      const across = way === "left" || way === "right", back = way === "left" || way === "up";
      const [at, size, side, breadth] = across ? (["x", "width", "y", "height"] as const) : (["y", "height", "x", "width"] as const);
      const gap = (a: number, aSize: number, b: number, bSize: number) => Math.max(b - a - aSize, a - b - bSize);
      const far = (card: MindMapCard) => gap(from[at], from[size], card[at], card[size]) + 2 * Math.max(0, gap(from[side], from[breadth], card[side], card[breadth]));
      to = this.layout.cards.filter((card) => (back ? card[at] + card[size] <= from[at] : card[at] >= from[at] + from[size])).sort((a, b) => far(a) - far(b))[0];
      if (to) this.focusCard(to.id);
      return;
    }
    if (way === "up" || way === "down") {
      const column = this.layout.cards.filter((card) => card.depth === from.depth && card.side === from.side).sort((a, b) => a.y - b.y);
      to = column[column.indexOf(from) + (way === "up" ? -1 : 1)];
    } else if (from.depth && way !== from.side) {
      to = this.layout.cards.find((card) => card.id === parentId(id));
    } else {
      // Of its branches on that side, the one that stands nearest its middle.
      const middle = from.y + from.height / 2;
      const far = (card: MindMapCard) => Math.abs(card.y + card.height / 2 - middle);
      to = this.layout.cards.filter((card) => parentId(card.id) === id && card.side === way).sort((a, b) => far(a) - far(b))[0];
    }
    if (to) this.focusCard(to.id);
  }

  /** A card is copied as the outline of everything under it, and an outline
   * is pasted as branches. */
  private onClipboard(event: ClipboardEvent): void {
    const id = this.chosen();
    if (!id || !event.clipboardData) return;
    event.stopPropagation();
    if (event.type === "paste") {
      const branches = pastedBranches(event.clipboardData.getData("text/plain"));
      // One line, pasted while writing, is simply words.
      if (!branches.length || (this.writing && branches.length === 1 && !branches[0].children.length)) return;
      event.preventDefault();
      this.add(id, "into", branches);
      return;
    }
    const branch = branchAt(this.root, id);
    if (this.writing || !branch) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", formatOutline(branch));
    if (event.type === "cut") this.remove(id);
  }

  // --- the pointer ---------------------------------------------------------------

  private onPointerDown(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (event.button !== 0 || !target || target.closest("button, textarea")) return;
    const id = target.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard ?? "";
    const was = this.chosen();
    if (id) this.focusCard(id);
    else if (was) this.editor.view.focus();
    this.stopDrag?.();

    const start = { x: event.clientX, y: event.clientY, left: this.map.scrollLeft };
    const editable = this.editor.isEditable;
    let ghost: HTMLElement | null = null;
    let drop: { id: string; place: MindMapPlace } | null = null;
    let moving = false;
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      if (!moving && Math.hypot(next.clientX - start.x, next.clientY - start.y) < 5) return;
      moving = true;
      // The empty plane, and the centre, carry the whole map along.
      if (!id || id === "0" || !editable) { this.map.scrollLeft = start.left - (next.clientX - start.x); return; }
      const card = this.cards.get(id);
      if (!card) return;
      const point = this.pointAt(next);
      if (!ghost) {
        this.finish();
        ghost = card.dom.cloneNode(true) as HTMLElement;
        ghost.classList.add("is-ghost");
        ghost.removeAttribute("data-mindmap-card");
        this.canvas.append(ghost);
        for (const [other, { dom }] of this.cards) dom.classList.toggle("is-lifted", other === id || other.startsWith(`${id}.`));
      }
      ghost.style.left = `${point.x + 10}px`;
      ghost.style.top = `${point.y + 6}px`;
      drop = this.dropAt(point, id);
      this.showDrop(drop);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", escape, true);
      ghost?.remove();
      for (const { dom } of this.cards.values()) dom.classList.remove("is-lifted");
      this.showDrop(null);
      this.stopDrag = null;
    };
    const up = (last: PointerEvent) => {
      if (last.pointerId !== event.pointerId) return;
      stop();
      if (drop) this.move(id, drop.id, drop.place);
      // A press on the card that is already chosen writes in it.
      else if (!moving && id && was === id) this.write(id, "end");
    };
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      stop();
    };
    this.stopDrag = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", escape, true);
  }

  /** Where the pointer is on the map, whatever the page, the edgeless surface
   * and the map itself are scaled to. */
  private pointAt(event: PointerEvent): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    const scale = box.width / (this.canvas.offsetWidth || 1) || 1;
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  }

  /** The nearest card, and which side of it: its upper and lower edges put a
   * branch beside it, its middle and the space it grows into put one under it. */
  private dropAt(point: { x: number; y: number }, lifted: string): { id: string; place: MindMapPlace } | null {
    const x = point.x - this.padX;
    const y = point.y - this.padY;
    let nearest = 48;
    let found: MindMapCard | null = null;
    for (const card of this.layout.cards) {
      if (card.id === lifted || card.id.startsWith(`${lifted}.`)) continue;
      const away = Math.hypot(Math.max(card.x - x, 0, x - card.x - card.width), Math.max(card.y - y, 0, y - card.y - card.height));
      if (away < nearest) { nearest = away; found = card; }
    }
    if (!found) return null;
    const beyond = found.side === "right" ? x > found.x + found.width : x < found.x;
    const down = (y - found.y) / found.height;
    const place = found.depth === 0 || beyond ? "into" : down < 0.3 ? "before" : down > 0.7 ? "after" : "into";
    return { id: found.id, place };
  }

  private showDrop(drop: { id: string; place: MindMapPlace } | null): void {
    const card = drop && this.layout.cards.find((other) => other.id === drop.id);
    for (const [id, { dom }] of this.cards) dom.classList.toggle("is-drop", drop?.place === "into" && drop.id === id);
    this.mark.hidden = !card || drop?.place === "into";
    if (!card || this.mark.hidden) return;
    this.mark.style.left = `${card.x + this.padX}px`;
    this.mark.style.width = `${card.width}px`;
    this.mark.style.top = `${card.y + this.padY + (this.side === "tree" || this.side === "spread" ? (drop?.place === "before" ? -4 : card.height + 1) : drop?.place === "before" ? -8 : card.height + 5)}px`;
  }

  // --- what the editor asks of a block's view ------------------------------------

  update(node: ProseMirrorNode): boolean {
    if (node.type.name !== "mindMap") return false;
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
    this.stopDrag?.();
    this.writing = null;
    this.resize?.disconnect();
  }
}

/**
 * The block itself: one piece to the editor (`atom`), with the outline as its
 * text so the words never leave the note's plain text.
 */
export const CometMindMap = Node.create<{ usual: MindMapSide }>({
  name: "mindMap",
  group: "block",
  content: "text*",
  code: true,
  defining: true,
  atom: true,
  marks: "",
  // Above the code block (100), so a ` ```mindmap ` fence is read by this
  // node and every other fence is left to the code block — but below the
  // paragraph (900), because the first block kind in the schema is the one an
  // empty note is filled with, and an empty note is a paragraph, not a map.
  priority: 890,
  addOptions() {
    // How a map is laid out when its fence does not say: a file of its own has the room to spread.
    return { usual: "right" as MindMapSide };
  },
  addAttributes() {
    // What stands after the fence's name: `both outline folded=2,5`.
    return {
      options: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-mindmap") ?? "",
        renderHTML: (attributes) => ({ "data-mindmap": String(attributes.options ?? "") }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "pre[data-mindmap]", preserveWhitespace: "full" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["pre", { ...HTMLAttributes, class: "comet-mindmap-outline-only" }, ["code", 0]];
  },
  markdownTokenName: "code",
  parseMarkdown: (token: { lang?: string; text?: string }, helpers: MarkdownParseHelpers) => {
    const [language, ...options] = (token.lang ?? "").trim().split(/\s+/);
    if (language !== MIND_MAP_LANGUAGE) return [];
    return [helpers.createNode("mindMap", { options: options.join(" ") }, token.text ? [helpers.createTextNode(token.text)] : [])];
  },
  renderMarkdown: (node: JSONContent, helpers: MarkdownRendererHelpers) => {
    const body = node.content ? helpers.renderChildren(node.content) : "";
    return mindMapFence(String(node.attrs?.options ?? ""), body);
  },
  addCommands() {
    return {
      // The block goes in as the block it is — the same words the fence would
      // hold — with a paragraph after it so the caret has somewhere to go.
      insertMindMap: () => ({ chain }: CommandProps) =>
        chain()
          .insertContent([
            { type: "mindMap", content: [{ type: "text", text: MIND_MAP_START }] },
            { type: "paragraph" },
          ])
          .run(),
    };
  },
  addKeyboardShortcuts() {
    return {
      // Reached with the arrow keys, a map is chosen as one block; Enter goes in.
      Enter: () => {
        const { selection } = this.editor.state;
        if (!(selection instanceof NodeSelection) || selection.node.type !== this.type) return false;
        const dom = this.editor.view.nodeDOM(selection.from);
        const centre = dom instanceof HTMLElement ? dom.querySelector<HTMLElement>("[data-mindmap-card]") : null;
        centre?.focus();
        return Boolean(centre);
      },
    };
  },
  addNodeView() {
    const { usual } = this.options;
    return (props: NodeViewRendererProps) =>
      new MindMapView(props.node, props.editor, () => (typeof props.getPos === "function" ? props.getPos() : undefined), usual);
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mindMap: {
      /** Put a mind map where the caret is, with its first branches written. */
      insertMindMap: () => ReturnType;
    };
  }
}
