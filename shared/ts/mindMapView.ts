/**
 * The mind map block: written, moved and folded on the map itself, the way
 * AFFiNE's is (`shared/ts/mindMap.ts` holds the tree and the arrangement; this
 * file holds the block and its picture).
 *
 * Both apps show it, so it lives in shared/ts. The box round the map, and what it
 * shares with a flowchart, is in `mapBlock.ts`.
 *
 * The block's text is the map's outline, saved as a ` ```mindmap ` fence that
 * every other Markdown reader keeps as code. The editor never puts a caret in
 * it: every change made on the map writes the whole outline again, as one
 * step the editor can undo.
 */
import { Node, type Editor } from "@tiptap/core";
import type { CommandProps, MarkdownParseHelpers, MarkdownRendererHelpers, NodeViewRendererProps } from "@tiptap/core";
import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { icon, make, MapBlockView, PLUS, press, undoRedoKey, type CardElement } from "./mapBlock";
import { withoutRefs } from "./footnotes";
import { parseFlowchart } from "./flowchart";
import {
  branchAt, foldAll, formatOutline, layoutMindMap, mindMapFence, mindMapWords, moveBranch, parentId, parseOutline, pastedBranches, placeBranch, planColumns,
  readMapOptions, shownIds, takeBranch, writeMapOptions, MIND_MAP_LANGUAGE, MIND_MAP_SIDES, MIND_MAP_START, NEW_BRANCH,
  type MindMapBranch, type MindMapCard, type MindMapLayout, type MindMapPlace, type MindMapSide,
} from "./mindMap";

export { MIND_MAP_ARRANGED, SAVE_MIND_MAP } from "./mapBlock";

/** Two presses closer than this are one double press. */
const DOUBLE = 400;

/** The views to choose from, in the order of their buttons. */
const VIEWS = [...MIND_MAP_SIDES.slice(0, 3), "columns", "tree"] as const;
const SIDES: Record<MindMapSide | "columns", [string, string]> = {
  left: ["Grow to the left", icon('<rect x="15" y="9" width="6" height="6" rx="1.5"/><path d="M15 12h-3M3 6h4c3 0 2 6 5 6M3 18h4c3 0 2-6 5-6"/>')],
  both: ["Grow to both sides", icon('<rect x="9" y="9" width="6" height="6" rx="1.5"/><path d="M2 6h2c3 0 2 6 5 6M2 18h2c3 0 2-6 5-6M22 6h-2c-3 0-2 6-5 6M22 18h-2c-3 0-2-6-5-6"/>')],
  right: ["Grow to the right", icon('<rect x="3" y="9" width="6" height="6" rx="1.5"/><path d="M9 12h3M21 6h-4c-3 0-2 6-5 6M21 18h-4c-3 0-2-6-5-6"/>')],
  columns: ["Columns: long lists side by side", icon('<path d="M5 8V4.5h14V8M12 4.5V8M3 10h4M10 10h4M17 10h4M3 15h4M10 15h4M17 15h4M3 20h4M10 20h4"/>')],
  tree: ["Tree: one branch to a row", icon('<rect x="3" y="3" width="8" height="5" rx="1.5"/><path d="M6 8v10a1.5 1.5 0 0 0 1.5 1.5H11M6 12.5h5M14 12.5h7M14 19.5h7"/>')],
};

class MindMapView extends MapBlockView<MindMapLayout> {
  protected kind = "mindMap";
  protected root: MindMapBranch = { text: "", children: [] };
  protected side: MindMapSide = "right";
  /** Shown in columns, growing the way `side` says. Only when that view is chosen: a map never changes its view by itself. */
  protected packed = false;
  /** The press before this one, for the tree's double press. */
  protected pressed = { id: "", at: 0 };
  protected layout: MindMapLayout = { cards: [], links: [], width: 0, height: 0 };

  constructor(node: ProseMirrorNode, editor: Editor, getPos: () => number | undefined, private usual: MindMapSide, touch = false) {
    super(editor, getPos, touch);
    this.map.setAttribute("role", "tree");
    this.begin(node);
  }

  protected buildHead(): void {
    const add = press(this.doc, "comet-mindmap-press comet-mindmap-add", "Add a branch to the chosen card, or to the centre", `${PLUS}<span>Branch</span>`, () => this.add(this.chosen() || "0", "into"));
    const sides = make(this.doc, "div", "comet-mindmap-choice");
    sides.append(...VIEWS.map((view) => {
      const button = press(this.doc, "comet-mindmap-press", SIDES[view][0], SIDES[view][1], () => {
        this.packed = view === "columns";
        if (view !== "columns") this.side = view;
        else if (this.side === "tree") this.side = this.usual;
        this.glides = true;
        this.save(true);
      });
      button.dataset.side = view;
      return button;
    }));
    const fold = press(this.doc, "comet-mindmap-press", "Fold every branch, or open them all", icon('<path d="M7 20l5-5 5 5M7 4l5 5 5-5"/>'), () => {
      foldAll(this.root);
      this.glides = true;
      this.save(true);
    });
    const file = () => ({ text: mindMapFence(writeMapOptions(this.side, this.look, this.root, "", "both", this.packed), this.withFootnotes(formatOutline(this.root))), name: withoutRefs(this.root.text) || "Mind map", ending: ".mindmap" });
    this.head.append(add, this.buildNote(), this.buildFootnote(), sides, fold, this.buildLooks(), ...this.buildEnd("mind map", file));
    if (!this.touch) return;
    // A finger writes nothing by being put on a card: that, and taking a branch away, have buttons of their own.
    const rename = press(this.doc, "comet-mindmap-press", "Rename the chosen card", icon('<path d="M4 20l4-1 11-11-3-3L5 16z"/>'), () => this.write(this.chosen() || "0", "all"));
    const drop = press(this.doc, "comet-mindmap-press", "Remove the chosen branch", icon('<path d="M5 12h14"/>'), () => { const id = this.chosen(); if (id && id !== "0") this.remove(id); });
    add.after(rename, drop);
  }


  protected read(node: ProseMirrorNode): void {
    this.root = parseOutline(this.takeFootnotes(node.textContent));
    const { side, columns, look, scale } = readMapOptions(String(node.attrs.options ?? ""), this.root, this.usual);
    this.side = side;
    this.packed = columns;
    this.look = look;
    this.scale = scale;
    this.draw();
  }

  protected written() {
    return { words: formatOutline(this.root), options: writeMapOptions(this.side, this.look, this.root, this.scale, this.usual, this.packed) };
  }

  // The side is always written out, because a note and a file each take another one for granted.
  protected whole() { return mindMapFence([this.side === "right" ? "right" : "", writeMapOptions(this.side, this.look, this.root, "", "right", this.packed)].filter(Boolean).join(" "), this.withFootnotes(formatOutline(this.root))); }

  protected subject(id: string) { return branchAt(this.root, id); }
  protected near(id: string) { return parentId(id); }
  protected all() {
    const all: MindMapBranch[] = [], walk = (branch: MindMapBranch) => { all.push(branch); branch.children.forEach(walk); };
    walk(this.root);
    return all;
  }

  private makeCard(id: string): CardElement {
    const dom = make(this.doc, "div", "comet-mindmap-card");
    dom.dataset.mindmapCard = id;
    dom.setAttribute("role", "treeitem");
    dom.tabIndex = id === "0" ? 0 : -1;
    const words = make(this.doc, "span", "comet-mindmap-text");
    const grow = make(this.doc, "span", "comet-mindmap-grow");
    const fold = press(this.doc, "comet-mindmap-fold", "", "", () => this.fold(id));
    const more = press(this.doc, "comet-mindmap-more", "Add a branch inside", PLUS, () => this.add(id, "into"));
    fold.tabIndex = more.tabIndex = -1;
    grow.append(fold, more);
    dom.append(words, grow);
    return { dom, words, fold };
  }

  private fold(id: string): void {
    const branch = branchAt(this.root, id);
    if (!branch) return;
    branch.folded = !branch.folded;
    // The keyboard must not be left on a card that is being put away.
    if (this.chosen().startsWith(`${id}.`)) this.focusCard(id);
    this.glides = true;
    this.save(true);
  }

  protected show(): Set<string> {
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
      const leaf = !count || id === "0", sign = branch.folded ? String(count) : "–";
      if (fold!.hidden !== leaf) fold!.hidden = leaf;
      fold!.classList.toggle("is-folded", Boolean(branch.folded));
      if (fold!.textContent !== sign) fold!.textContent = sign;
      fold!.title = branch.folded ? `Show ${count === 1 ? "its branch" : `its ${count} branches`}` : "Fold its branches away";
      fold!.setAttribute("aria-label", fold!.title);
      if (this.writing?.id !== id || this.writing.note) this.fill(words, branch.text || "Central idea");
      else if (this.writing.field.value.replace(/\s+/g, " ").trim() !== branch.text.replace(/\s+/g, " ") && this.writing.field.value.trim()) {
        // Undone, or changed somewhere else, while it was being written.
        this.writing.field.value = words.textContent = branch.text;
      }
      this.showNote(id, card);
      if (!branch.folded) branch.children.forEach((child, index) => show(child, `${id}.${index}`));
    };
    show(this.root, "0");
    const view = this.packed ? "columns" : this.side;
    this.dom.dataset.side = view;
    for (const button of this.head.querySelectorAll<HTMLElement>("[data-side]")) button.setAttribute("aria-pressed", String(button.dataset.side === view));
    this.map.setAttribute("aria-label", `Mind map: ${withoutRefs(mindMapWords(this.root))}`);
    return shown;
  }

  protected lay(room: number): MindMapLayout {
    const columns = this.packed ? planColumns(this.root, this.side, room) : null;
    // Before measuring: cards in columns are lower.
    this.dom.toggleAttribute("data-packed", this.packed);
    return layoutMindMap(this.root, this.side, (_branch, id) => {
      const dom = this.cards.get(id)?.dom;
      return { width: dom?.offsetWidth || 96, height: dom?.offsetHeight || 34 };
    }, columns);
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

  protected onKey(event: KeyboardEvent): void {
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
        else if (!this.touch && event.key === "Enter" && (fresh || event.shiftKey)) this.add(id, event.shiftKey ? "into" : "after");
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
    if (this.packed) {
      // Cards stand in columns here.
      const next = this.ahead(id, way);
      if (next) this.focusCard(next);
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

  /** A card is copied as the outline of everything under it, the centre as
   * the whole map, and an outline is pasted as branches. */
  protected onClipboard(event: ClipboardEvent): void {
    const id = this.chosen();
    if (!id || !event.clipboardData) return;
    event.stopPropagation();
    if (event.type === "paste") {
      const brought = this.bringFootnotes(event);
      if (brought === null) return;
      const chart = parseFlowchart(brought);
      const branches = chart ? chart.steps.filter((step) => step.text).map(({ text, note }) => ({ text, ...(note ? { note } : {}), children: [] })) : pastedBranches(brought);
      // One line, pasted while writing, is simply words.
      if (!branches.length || (this.writing && branches.length === 1 && !branches[0].children.length)) return;
      event.preventDefault();
      this.add(id, "into", branches);
      return;
    }
    const branch = branchAt(this.root, id);
    if (this.writing || !branch) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", id === "0" ? this.whole() : this.withFootnotes(formatOutline(branch)));
    if (event.type === "cut") this.remove(id);
  }

  // --- the pointer ---------------------------------------------------------------

  protected onPointerDown(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (event.button !== 0 || !target || this.signed || target.closest("button:not(.comet-mindmap-note-sign), textarea")) return;
    const id = target.closest<HTMLElement>("[data-mindmap-card]")?.dataset.mindmapCard ?? "";
    const was = this.chosen();
    // A finger may only be moving the map: a card is chosen when it lifts without having moved.
    if (!this.touch) { if (id) this.focusCard(id); else if (was) this.editor.view.focus(); }
    this.stopDrag?.();

    const start = { x: event.clientX, y: event.clientY, left: this.map.scrollLeft, top: this.map.scrollTop };
    const editable = this.editor.isEditable;
    let ghost: HTMLElement | null = null;
    let drop: { id: string; place: MindMapPlace } | null = null;
    let moving = false;
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      if (!moving && Math.hypot(next.clientX - start.x, next.clientY - start.y) < 5) return;
      moving = true;
      // The empty plane, and the centre, carry the whole map along.
      if (this.touch || !id || id === "0" || !editable) { this.map.scrollLeft = start.left - (next.clientX - start.x); this.map.scrollTop = start.top - (next.clientY - start.y); return; }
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
      this.doc.defaultView!.removeEventListener("pointermove", move);
      this.doc.defaultView!.removeEventListener("pointerup", up);
      this.doc.defaultView!.removeEventListener("pointercancel", stop);
      this.doc.defaultView!.removeEventListener("keydown", escape, true);
      ghost?.remove();
      for (const { dom } of this.cards.values()) dom.classList.remove("is-lifted");
      this.showDrop(null);
      this.stopDrag = null;
    };
    const up = (last: PointerEvent) => {
      if (last.pointerId !== event.pointerId) return;
      stop();
      if (drop) this.move(id, drop.id, drop.place);
      else if (!moving && id) { if (this.touch) this.focusCard(id); this.press(id, !this.touch && was === id, target); }
      // Elsewhere on the map: what was being written is done, and the keyboard goes.
      else if (!moving && this.touch) (this.doc.activeElement as HTMLElement | null)?.blur();
    };
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      stop();
    };
    this.stopDrag = stop;
    this.doc.defaultView!.addEventListener("pointermove", move);
    this.doc.defaultView!.addEventListener("pointerup", up);
    this.doc.defaultView!.addEventListener("pointercancel", stop);
    this.doc.defaultView!.addEventListener("keydown", escape, true);
  }

  /** A press on the card that is already chosen writes in it. In the tree a
   * branch with others in it opens and closes instead, and a double press writes. */
  private press(id: string, again: boolean, target: Element): void {
    if (target.closest(".comet-mindmap-note")) { if (again) this.writeNote(id); return; }
    const now = performance.now();
    const twice = this.pressed.id === id && now - this.pressed.at < DOUBLE;
    this.pressed = { id: twice ? "" : id, at: now };
    if (this.side !== "tree" || id === "0" || !branchAt(this.root, id)?.children.length) { if (again) this.write(id, "end"); return; }
    // The first of the two presses has folded or opened it; that is put back.
    if (twice && this.editor.isEditable) { this.glides = true; this.editor.commands.undo(); }
    else this.fold(id);
    if (twice && !this.touch) this.write(id, "end");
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
    this.mark.style.top = `${card.y + this.padY + (this.side === "tree" || this.packed ? (drop?.place === "before" ? -4 : card.height + 1) : drop?.place === "before" ? -8 : card.height + 5)}px`;
  }
}

/**
 * The block itself: one piece to the editor (`atom`), with the outline as its
 * text so the words never leave the note's plain text.
 */
export const CometMindMap = Node.create<{ usual: MindMapSide; touch: boolean }>({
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
    return { usual: "right" as MindMapSide, touch: false };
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
    const { usual, touch } = this.options;
    return (props: NodeViewRendererProps) =>
      new MindMapView(props.node, props.editor, () => (typeof props.getPos === "function" ? props.getPos() : undefined), usual, touch);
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
