/**
 * The controls at the left of a block: two quiet presses, drawn rather than
 * typed so they read at the same weight as the editor's own icons.
 *
 * - `+` starts a new block under the current one and opens the menu of what
 *   that block can be — nothing is written into the note to summon it, so a
 *   menu dismissed without a choice leaves no `/` behind.
 * - The little line selects the block the way hand-selecting it would, so
 *   the formatting bar comes up over the whole block and everything in it
 *   can be restyled at once; pressing it again (or right-pressing it) opens
 *   the block's own menu — turn it into a heading, a list, a quote or code,
 *   duplicate it, delete it — and it drags the block to another place.
 *
 * Blocks here are the editor's ordinary top-level blocks — a paragraph, a
 * heading, a whole list, a quote, a table. Enter writes a line of the same
 * paragraph, and each such line has the controls to itself: they stand beside
 * it, and what they do gives that line a block of its own first. On a canvas (whiteboard
 * text), where the editor sits inside a scaled, transformed surface, the
 * controls stay away: their place could not be found honestly.
 *
 * The widget lives on the editor's wrapper, never inside the editable
 * itself, so ProseMirror never has to reason about it; it follows the
 * block under the pointer, or the caret's block when the pointer is away.
 *
 * Setup is retried until it can honestly run: a note card animates in
 * with a transform for its first moments, and an editor created inside
 * that animation used to stay handle-less for its whole life — the `+`
 * and the line simply never appeared.
 */
import { Extension, type Editor } from "@tiptap/core";
import { blockMarkdown, copyWhole, isWhole } from "./copyBlocks";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { blockIcon, iconForLabel } from "./blockIcons";
import { makeCallout, removeCallout } from "./calloutBlocks";
import { indentLines } from "./noteIndent";
import { isolateLines } from "./noteLines";

const blockHandleKey = new PluginKey("cometBlockHandle");

interface TopBlock {
  from: number;
  to: number;
  node: ProseMirrorNode;
}

/** The line `pos` is on, when its block holds more than one (Enter writes a line break): a writer takes it for a block of its own. */
function lineAt(block: TopBlock, pos: number): { from: number; to: number } | null {
  if (block.node.type.name !== "paragraph") return null;
  const start = block.from + 1, end = block.to - 1;
  let from = start, to = end;
  block.node.forEach((child, offset) => {
    if (child.type.name !== "hardBreak") return;
    if (start + offset < pos) from = start + offset + 1;
    else if (to === end) to = start + offset;
  });
  return from === start && to === end ? null : { from, to };
}

/** The top-level block (child of the document) holding `pos`. */
function topBlock(view: EditorView, pos: number): TopBlock | null {
  try {
    const $pos = view.state.doc.resolve(Math.max(0, Math.min(pos, view.state.doc.content.size)));
    if ($pos.depth < 1) {
      // Between two blocks, which is where a divider or an image begins: it
      // has no inside to resolve to, so the block meant is the one after.
      const node = $pos.nodeAfter;
      return node ? { from: $pos.pos, to: $pos.pos + node.nodeSize, node } : null;
    }
    return { from: $pos.before(1), to: $pos.after(1), node: $pos.node(1) };
  } catch {
    return null;
  }
}

function clampPos(doc: ProseMirrorNode, pos: number): number {
  return Math.max(0, Math.min(pos, doc.content.size));
}

function caretAt(view: EditorView, pos: number): void {
  const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(clampPos(view.state.doc, pos))));
  view.dispatch(tr);
}

/**
 * `+`: a fresh block below this one, with the caret waiting in it.
 *
 * One press, one thing: the plus makes a line. It does not open a menu, and
 * nothing is written into the note to summon one — the menu has its own ways
 * in (a typed `/`, or a press on the line beside the block). The new block is
 * a paragraph even under a list, a quote or a table, where the next Enter
 * would otherwise continue whatever came before.
 */
function addBlockBelow(view: EditorView, block: TopBlock): void {
  const { state } = view;
  const paragraph = state.schema.nodes.paragraph;
  if (!paragraph) return;
  const tr = state.tr;
  let caret: number;
  if (block.node.isTextblock && block.node.content.size === 0 && !block.node.type.spec.code) {
    // Already an empty line: the new block is this one.
    caret = block.from + 1;
  } else {
    // Below the whole block, which for a list or a quote is below its last
    // line, not inside it.
    tr.insert(block.to, paragraph.create());
    caret = block.to + 1;
  }
  tr.setSelection(TextSelection.create(tr.doc, clampPos(tr.doc, caret)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

/**
 * The little line beside a block: select the block itself, so the formatting
 * bar appears over it and everything in it can be restyled at once. This is
 * what "select the whole block" means here — the words of the block are
 * selected, so the same bar that follows a hand-made selection follows this.
 */
function selectWholeBlock(view: EditorView, block: TopBlock, line: { from: number; to: number } | null): void {
  const { state } = view;
  const tr = state.tr;
  if (line) tr.setSelection(TextSelection.create(tr.doc, line.from, line.to));
  else if (block.node.isTextblock && block.node.content.size > 0) {
    tr.setSelection(TextSelection.create(tr.doc, block.from + 1, block.to - 1));
  } else {
    tr.setSelection(NodeSelection.create(tr.doc, block.from));
  }
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

/** Whether the block is already selected — a second press on the line then
 * means the block's own menu, where "Turn into" and "Delete" live. */
function blockIsSelected(view: EditorView, block: TopBlock, line: { from: number; to: number } | null): boolean {
  const { selection } = view.state;
  // An empty line has nothing to select: the caret in it is all there is.
  if (line) return selection.from <= line.from && selection.to >= line.to;
  if (selection instanceof NodeSelection) return selection.from === block.from;
  if (selection.empty) return false;
  return selection.from <= block.from + 1 && selection.to >= block.to - 1;
}

/** Let the block go without leaving it: the words are no longer selected, so
 * the formatting bar closes, and the caret waits at the start of the block. */
function letGoOfBlock(view: EditorView, block: TopBlock): void {
  caretAt(view, block.from + 1);
  view.focus();
}

type BlockAction = (view: EditorView, block: TopBlock) => void;

const turnIntoText: BlockAction = (view, block) => {
  const { state } = view;
  const paragraph = state.schema.nodes.paragraph;
  if (!paragraph) return;
  const tr = state.tr;
  const name = block.node.type.name;
  if (block.node.isTextblock && name !== "codeBlock") {
    tr.setBlockType(block.from + 1, block.to - 1, paragraph);
  } else if (name === "codeBlock") {
    tr.setBlockType(block.from + 1, block.to - 1, paragraph);
  } else if (name === "blockquote") {
    tr.replaceWith(block.from, block.to, block.node.content);
  } else if (name === "callout") {
    removeCallout(tr, block.from);
  } else if (name === "bulletList" || name === "orderedList" || name === "taskList") {
    const pieces: ProseMirrorNode[] = [];
    block.node.forEach((item) => {
      let content: ProseMirrorNode["content"] | null = null;
      item.forEach((child) => {
        if (content === null && child.isTextblock) content = child.content;
      });
      pieces.push(content ? paragraph.create(null, content) : paragraph.create(null, state.schema.text(item.textContent)));
    });
    if (pieces.length) tr.replaceWith(block.from, block.to, pieces);
  } else {
    return;
  }
  view.dispatch(tr);
  caretAt(view, block.from + 1);
  view.focus();
};

const turnIntoHeading = (level: number): BlockAction => (view, block) => {
  const heading = view.state.schema.nodes.heading;
  if (!heading || !block.node.isTextblock) return;
  const tr = view.state.tr.setBlockType(block.from + 1, block.to - 1, heading, { level });
  tr.setSelection(TextSelection.create(tr.doc, clampPos(tr.doc, block.from + 1)));
  view.dispatch(tr);
  view.focus();
};

const turnIntoList = (listName: string, itemName: string): BlockAction => (view, block) => {
  const { state } = view;
  if (!block.node.isTextblock || block.node.type.spec.code) return;
  const listType = state.schema.nodes[listName];
  const itemType = state.schema.nodes[itemName];
  const paragraph = state.schema.nodes.paragraph;
  if (!listType || !itemType) return;
  const tr = state.tr;
  if (block.node.type.name !== "paragraph" && paragraph) tr.setBlockType(block.from + 1, block.to - 1, paragraph);
  try {
    const $start = tr.doc.resolve(block.from + 1);
    const range = $start.blockRange(tr.doc.resolve(block.to - 1));
    if (!range) return;
    tr.wrap(range, [{ type: listType }, { type: itemType }]);
  } catch {
    return;
  }
  tr.setSelection(TextSelection.create(tr.doc, clampPos(tr.doc, block.from + 3)));
  view.dispatch(tr);
  view.focus();
};

const turnIntoQuote: BlockAction = (view, block) => {
  const quote = view.state.schema.nodes.blockquote;
  const paragraph = view.state.schema.nodes.paragraph;
  if (!quote || !block.node.isTextblock || block.node.type.spec.code) return;
  const tr = view.state.tr;
  if (block.node.type.name !== "paragraph" && paragraph) tr.setBlockType(block.from + 1, block.to - 1, paragraph);
  try {
    const $start = tr.doc.resolve(block.from + 1);
    const range = $start.blockRange(tr.doc.resolve(block.to - 1));
    if (!range) return;
    tr.wrap(range, [{ type: quote }]);
  } catch {
    return;
  }
  tr.setSelection(TextSelection.create(tr.doc, clampPos(tr.doc, block.from + 2)));
  view.dispatch(tr);
  view.focus();
};

const turnIntoCallout: BlockAction = (view, block) => {
  const { callout, calloutTitle } = view.state.schema.nodes, tr = view.state.tr;
  // A quote becomes one as it is, with all its blocks.
  if (block.node.type.name === "blockquote") tr.replaceWith(block.from, block.to, callout.create(null, [calloutTitle.create(), ...block.node.children]));
  else makeCallout(tr, block.from + 1, "note");
  tr.setSelection(TextSelection.create(tr.doc, block.from + 2));
  view.dispatch(tr);
  view.focus();
};

const turnIntoCode: BlockAction = (view, block) => {
  const codeBlock = view.state.schema.nodes.codeBlock;
  if (!codeBlock || !block.node.isTextblock || block.node.type.name === "codeBlock") return;
  const tr = view.state.tr.setBlockType(block.from + 1, block.to - 1, codeBlock, { language: null });
  tr.setSelection(TextSelection.create(tr.doc, clampPos(tr.doc, block.from + 1)));
  view.dispatch(tr);
  view.focus();
};

const duplicateBlock: BlockAction = (view, block) => {
  const tr = view.state.tr.insert(block.to, block.node.copy(block.node.content));
  tr.setSelection(TextSelection.near(tr.doc.resolve(clampPos(tr.doc, block.from + 1))));
  view.dispatch(tr);
  view.focus();
};

/** Swap a block with its neighbour above (-1) or below (1). */
const moveBlock = (dir: 1 | -1): BlockAction => (view, block) => {
  const { doc } = view.state;
  const neighbour = dir < 0 ? doc.resolve(block.from).nodeBefore : doc.resolve(block.to).nodeAfter;
  if (!neighbour) return;
  const at = dir < 0 ? block.from - neighbour.nodeSize : block.from + neighbour.nodeSize;
  const tr = view.state.tr.delete(block.from, block.to).insert(at, block.node);
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
};

const copyBlock: BlockAction = (view, block) => {
  const { editor } = view.dom as HTMLElement & { editor?: Editor };
  if (editor && isWhole(block.node.type.name)) { void copyWhole(blockMarkdown(editor, block.node)); return; }
  void navigator.clipboard?.writeText(block.node.textBetween(0, block.node.content.size, "\n"));
};

const deleteBlock: BlockAction = (view, block) => {
  const { state } = view;
  const paragraph = state.schema.nodes.paragraph;
  const tr = state.tr;
  if (state.doc.childCount <= 1 && paragraph) {
    tr.replaceWith(block.from, block.to, paragraph.create());
  } else {
    tr.delete(block.from, block.to);
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(clampPos(tr.doc, block.from + 1))));
  view.dispatch(tr);
  view.focus();
};

interface MenuEntry {
  label: string;
  heading?: boolean;
  danger?: boolean;
  run?: BlockAction;
}

/** The step for the whole block, or null when it can't be taken. */
function indentBlock(view: EditorView, block: TopBlock, way: 1 | -1): Transaction | null {
  const { state } = view;
  return indentLines(state.apply(state.tr.setSelection(NodeSelection.create(state.doc, block.from))), way);
}

function menuFor(view: EditorView, block: TopBlock): MenuEntry[] {
  const name = block.node.type.name;
  const isText = block.node.isTextblock && name !== "codeBlock";
  const isPlain = name === "paragraph";
  const entries: MenuEntry[] = [];
  const convertible = isText || name === "codeBlock" || name === "blockquote" || name === "callout" || name === "bulletList" || name === "orderedList" || name === "taskList";
  if (convertible) entries.push({ label: "Turn into", heading: true });
  if ((isText && !isPlain) || name === "codeBlock" || name === "blockquote" || name === "callout" || name === "bulletList" || name === "orderedList" || name === "taskList") {
    entries.push({ label: "Text", run: turnIntoText });
  }
  if (isText) {
    for (let level = 1; level <= 4; level += 1) {
      if (name === "heading" && block.node.attrs.level === level) continue;
      entries.push({ label: `Heading ${level}`, run: turnIntoHeading(level) });
    }
    entries.push({ label: "Bulleted list", run: turnIntoList("bulletList", "listItem") });
    entries.push({ label: "Numbered list", run: turnIntoList("orderedList", "listItem") });
    entries.push({ label: "To-do list", run: turnIntoList("taskList", "taskItem") });
    entries.push({ label: "Quote", run: turnIntoQuote });
    entries.push({ label: "Callout", run: turnIntoCallout });
    entries.push({ label: "Code block", run: turnIntoCode });
  }
  if (name === "blockquote") entries.push({ label: "Callout", run: turnIntoCallout });
  entries.push({ label: "Actions", heading: true });
  entries.push({ label: "Move up", run: moveBlock(-1) });
  entries.push({ label: "Move down", run: moveBlock(1) });
  // The same step as Tab and Shift+Tab, for the block as a whole.
  for (const [label, way] of [["Indent", 1], ["Outdent", -1]] as const) {
    if (indentBlock(view, block, way)) entries.push({ label, run: (on, fresh) => { const tr = indentBlock(on, fresh, way); if (tr) on.dispatch(tr); on.focus(); } });
  }
  entries.push({ label: isWhole(name) ? "Copy" : "Copy text", run: copyBlock });
  entries.push({ label: "Duplicate block", run: duplicateBlock });
  entries.push({ label: "Delete block", danger: true, run: deleteBlock });
  return entries;
}

/** A drawn sign for a block menu row: the block it turns the line into, or the
 * action it takes (`shared/ts/blockIcons.ts`, the same pictures the `/` menu
 * and the selection bar use). */
function blockGlyph(label: string): string {
  return blockIcon(iconForLabel(label));
}

class BlockHandleView {
  private widget: HTMLDivElement | null = null;
  private menu: HTMLDivElement | null = null;
  private hostEl: HTMLElement | null = null;
  private hoverPos: number | null = null;
  private pressing = false;
  /** Whether the pointer is somewhere in the editor: the controls are for
   * the place being written in, so they keep away from a note merely on
   * screen. */
  private pointerInside = false;
  private ready = false;
  private frame = 0;
  /** Where the pointer is: over the note (re-aim the controls), over the
   * controls themselves (hold them still), or away from both (hide). One
   * listener on the note's box answers all three: the controls are inside
   * that box, so reaching for them is not leaving it. */
  private onMove = (event: MouseEvent) => {
    if (!this.view.editable) return;
    this.pointerInside = true;
    const target = event.target instanceof Node ? event.target : null;
    if (this.widget && target && this.widget.contains(target)) { this.queuePlace(); return; }
    this.hoverPos = this.blockAtHeight(event.clientY);
    this.queuePlace();
  };
  private onDown = (event: MouseEvent) => {
    if (event.button === 0) { this.pressing = true; this.place(); }
  };
  private onUp = () => {
    if (this.pressing) { this.pressing = false; this.place(); }
  };
  private onResize = () => this.queuePlace();
  private onEnter = () => {
    this.pointerInside = true;
    this.queuePlace();
  };
  private onLeave = () => {
    this.pointerInside = false;
    this.queuePlace();
  };
  private onFocus = () => this.queuePlace();
  private onBlur = () => this.queuePlace();
  private onDocMouseDown = (event: MouseEvent) => {
    if (!this.menu) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target && !this.menu.contains(target) && !this.widget?.contains(target)) this.closeMenu();
  };
  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") this.closeMenu();
  };
  private onScrollOrResize = () => {
    this.closeMenu();
    // The controls are placed on the page, not in the note: when the note
    // (or the window) moves under them, they follow the block they belong to.
    this.queuePlace();
  };

  constructor(private view: EditorView) {
    this.ready = this.tryStart();
  }

  private tryStart(): boolean {
    const view = this.view;
    const doc = view.dom.ownerDocument;
    // The controls are a child of the note's own box — the same box the words
    // are in — and they are placed with the block's own offsets inside it.
    // Nothing is measured on screen, so no zoom, no scroll and no transform
    // can put them anywhere but beside the block, and a press on them is a
    // press on an element that is simply there, in the flow of the page.
    const host = view.dom.parentElement;
    if (!host) return false;
    const hostStyle = doc.defaultView?.getComputedStyle(host);
    if (hostStyle && hostStyle.position === "static") host.style.position = "relative";

    const widget = doc.createElement("div");
    widget.className = "comet-block-handle";
    widget.style.left = "0";
    widget.style.top = "0";
    // Invisible but present: it takes the pointer the moment it is aimed at a
    // block, and it never takes a press while it is away.
    widget.style.opacity = "0";
    widget.style.pointerEvents = "none";
    widget.setAttribute("aria-hidden", "false");
    const plus = doc.createElement("button");
    plus.type = "button";
    plus.className = "comet-block-handle-btn comet-block-plus";
    // Drawn, not typed: a text "+" or a rule renders at whatever size
    // the platform fancies, and too small and faint is how these controls
    // became invisible. The plus is two crossed strokes; the handle beside it
    // is one short line with rounded ends — the quietest mark that still says
    // "this is the block", and the one asked for.
    plus.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13"/></svg>';
    plus.title = "Insert a block below";
    plus.setAttribute("aria-label", "Insert a block below");
    plus.addEventListener("mousedown", (event) => event.preventDefault());
    plus.addEventListener("click", () => {
      const block = this.ownBlock();
      if (!block) return;
      this.closeMenu();
      addBlockBelow(this.view, block);
      // The new block is the one being written in now, so the pair moves to
      // it at once: left aiming at the block above, it sat between the two.
      this.hoverPos = null;
      this.queuePlace();
    });
    const grip = doc.createElement("button");
    grip.type = "button";
    grip.className = "comet-block-handle-btn comet-block-grip";
    grip.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/></svg>';
    grip.title = "Select this block · drag to move · press again for options";
    grip.draggable = true;
    let dragged = false;
    grip.addEventListener("dragstart", (event) => {
      const block = event.dataTransfer && this.ownBlock("all");
      if (!block || !event.dataTransfer) return;
      dragged = true;
      this.closeMenu();
      const selection = NodeSelection.create(this.view.state.doc, block.from);
      this.view.dispatch(this.view.state.tr.setSelection(selection));
      // The editor's own drop handling moves the block; its drop cursor shows where.
      this.view.dragging = { slice: selection.content(), move: true };
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", block.node.textContent);
      const dom = this.view.nodeDOM(block.from);
      if (dom instanceof HTMLElement) event.dataTransfer.setDragImage(dom, 0, 0);
    });
    grip.addEventListener("dragend", () => { this.pressing = false; this.view.dragging = null; this.place(); });
    grip.setAttribute("aria-label", "Select the block, or drag it");
    grip.addEventListener("click", () => {
      // A drag that ended where it began is a drag, not a press.
      if (dragged) { dragged = false; return; }
      const block = this.currentBlock();
      if (!block) return;
      // An open menu closes, and the block is let go with it: pressing the
      // line twice used to open the same menu again, over and over.
      if (this.menu) { this.closeMenu(); letGoOfBlock(this.view, block); return; }
      const line = lineAt(block, this.currentPos());
      if (blockIsSelected(this.view, block, line)) this.openMenu(grip);
      else { this.closeMenu(); selectWholeBlock(this.view, block, line); }
      this.hoverPos = null;
      this.queuePlace();
    });
    // The block's own menu is the right-hand answer everywhere else, so it
    // is here too: turn into, move, duplicate, delete.
    grip.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      this.openMenu(grip);
    });
    widget.append(plus, grip);
    host.appendChild(widget);
    this.widget = widget;

    this.syncGutter();
    this.hostEl = host;
    // The note's own box hears where the pointer is; the controls are inside
    // it, so reaching for them is not leaving it.
    host.addEventListener("mousemove", this.onMove);
    host.addEventListener("mouseenter", this.onEnter);
    host.addEventListener("mousemove", this.onEnter);
    host.addEventListener("mouseleave", this.onLeave);
    host.addEventListener("mousedown", this.onDown);
    view.dom.addEventListener("focus", this.onFocus);
    view.dom.addEventListener("blur", this.onBlur);
    doc.addEventListener("mouseup", this.onUp, true);
    doc.defaultView?.addEventListener("resize", this.onResize);
    doc.addEventListener("mousedown", this.onDocMouseDown, true);
    doc.addEventListener("keydown", this.onKeyDown, true);
    doc.addEventListener("scroll", this.onScrollOrResize, true);
    this.place();
    return true;
  }

  /** The editor keeps a left gutter while it is editable, so the controls have somewhere honest to sit. */
  private syncGutter(): void {
    this.view.dom.classList.toggle("comet-block-gutter", this.view.editable);
  }

  /** Where the block nearest the pointer's height starts. Only the height is
   * asked about: the gutter beside a block belongs to it too, and the editor's
   * own `posAtCoords` finds no block there, which is what made the pair vanish
   * on the way to it. Nearest, because a divider is one pixel tall. */
  private blockAtHeight(y: number): number | null {
    let found: number | null = null;
    let nearest = Infinity;
    // Measures every block of the note; worth bisecting if very long ones lag.
    this.view.state.doc.forEach((_node, offset) => {
      const element = this.view.nodeDOM(offset);
      if (!(element instanceof HTMLElement)) return;
      const box = element.getBoundingClientRect();
      const away = Math.max(box.top - y, y - box.bottom, 0);
      if (away < nearest) { nearest = away; found = offset; }
    });
    const block = found === null ? null : topBlock(this.view, found);
    if (!block || !lineAt(block, block.from + 1)) return found;
    // Of a paragraph with more lines, the line at that height.
    let line = block.from + 1;
    block.node.forEach((child, offset) => {
      const start = block.from + 2 + offset;
      if (child.type.name === "hardBreak" && this.heightOf(start) <= y) line = start;
    });
    return line;
  }

  /** Where the line starting at `pos` begins on screen. */
  private heightOf(pos: number): number {
    try { return this.view.coordsAtPos(pos, 1).top; } catch { return 0; }
  }

  private currentPos(): number {
    const { selection } = this.view.state;
    return this.hoverPos ?? (selection instanceof NodeSelection ? selection.from : selection.head);
  }

  private currentBlock(): TopBlock | null {
    return topBlock(this.view, this.currentPos());
  }

  /** The current block, or its line made into one; the lines `beside` it too, which it can then change places with, or `all` of them, to be dropped between. */
  private ownBlock(others?: "beside" | "all"): TopBlock | null {
    const pos = this.currentPos(), block = topBlock(this.view, pos), line = block && lineAt(block, pos);
    if (!block || !line) return block;
    const { tr } = this.view.state;
    const start = block.from + 1, end = block.to - 1;
    const above = others === "all" ? start : others && line.from > start ? lineAt(block, line.from - 1)!.from : line.from;
    const below = others === "all" ? end : others && line.to < end ? lineAt(block, line.to + 1)!.to : line.to;
    isolateLines(tr, above, below, true);
    this.view.dispatch(tr);
    return topBlock(this.view, tr.mapping.map(line.from, 1));
  }

  private queuePlace(): void {
    if (this.frame) return;
    const win = this.view.dom.ownerDocument.defaultView;
    if (!win) return;
    this.frame = win.requestAnimationFrame(() => {
      this.frame = 0;
      this.place();
    });
  }

  private place(): void {
    const widget = this.widget;
    const host = this.hostEl;
    if (!widget || !host) return;
    const hide = () => {
      widget.style.opacity = "0";
      widget.style.pointerEvents = "none";
    };
    if (!this.view.editable) { hide(); return; }
    // The controls belong to the block being written in: they come with the
    // pointer and stay while the note has the caret, and they are not drawn
    // over a note that is only being looked at.
    if (!this.pointerInside && !this.view.hasFocus()) { hide(); return; }
    if (this.pressing) return;
    const block = this.currentBlock();
    if (!block) { hide(); return; }
    const element = this.view.nodeDOM(block.from);
    if (!(element instanceof HTMLElement)) { hide(); return; }
    // How far the block is inside the note's box, summed over the boxes
    // between the two: the page's own pixels, whatever the zoom and the
    // scroll happen to be.
    let top = 0;
    let left = 0;
    let node: HTMLElement | null = element;
    while (node && node !== host) {
      top += node.offsetTop;
      left += node.offsetLeft;
      const parent = node.offsetParent as HTMLElement | null;
      node = parent && parent !== node ? parent : node.parentElement;
    }
    // A heading's line is its size, as AFFiNE writes it: H1, H2, H3.
    const level = block.node.type.name === "heading" ? `H${block.node.attrs.level}` : "";
    const grip = widget.querySelector<HTMLElement>(".comet-block-grip");
    if (grip && grip.dataset.level !== level) grip.dataset.level = level;
    widget.style.opacity = "1";
    widget.style.pointerEvents = "auto";
    // Right-aligned to the words of the block, on its first line, with a
    // finger's width of air between the two: measured, so the pair never
    // creeps over the first letter however wide the presses are drawn.
    const width = widget.offsetWidth || 52;
    // Down to the line meant, in the page's own pixels: a zoomed page is measured larger than it is.
    const line = lineAt(block, this.currentPos());
    if (line) top += (this.heightOf(line.from) - this.heightOf(block.from + 1)) / (element.getBoundingClientRect().height / element.offsetHeight || 1);
    widget.style.transform = `translate(${Math.max(2, left - width - 6)}px, ${top + 2}px)`;
  }

  private openMenu(anchor: HTMLElement): void {
    const block = this.currentBlock(), pos = this.currentPos();
    if (!block) return;
    this.closeMenu();
    const doc = this.view.dom.ownerDocument;
    const menu = doc.createElement("div");
    menu.className = "comet-block-menu";
    menu.setAttribute("role", "menu");
    for (const entry of menuFor(this.view, block)) {
      if (entry.heading) {
        const head = doc.createElement("div");
        head.className = "comet-block-menu-heading";
        head.textContent = entry.label;
        menu.appendChild(head);
        continue;
      }
      const button = doc.createElement("button");
      button.type = "button";
      button.className = entry.danger ? "comet-block-menu-item is-danger" : "comet-block-menu-item";
      const glyph = doc.createElement("span");
      glyph.className = "comet-block-menu-glyph";
      glyph.innerHTML = blockGlyph(entry.label);
      glyph.setAttribute("aria-hidden", "true");
      const words = doc.createElement("span");
      words.className = "comet-block-menu-label";
      words.textContent = entry.label;
      button.append(glyph, words);
      button.setAttribute("role", "menuitem");
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => {
        this.closeMenu();
        this.hoverPos = pos;
        // Copying leaves the note as it is.
        const line = entry.run === copyBlock ? lineAt(block, pos) : null;
        const fresh = line ? { ...block, node: block.node.cut(line.from - block.from - 1, line.to - block.from - 1) } : this.ownBlock(/^Move /.test(entry.label) ? "beside" : undefined) ?? block;
        this.hoverPos = null;
        entry.run?.(this.view, fresh);
        this.place();
      });
      menu.appendChild(button);
    }
    doc.body.appendChild(menu);
    const rect = anchor.getBoundingClientRect();
    const win = doc.defaultView;
    const width = menu.offsetWidth || 210;
    const height = menu.offsetHeight || 240;
    const left = Math.max(8, Math.min(rect.left, (win?.innerWidth ?? 1024) - width - 8));
    let top = rect.bottom + 6;
    if (win && top + height > win.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    this.menu = menu;
  }

  private closeMenu(): void {
    this.menu?.remove();
    this.menu = null;
  }

  update(view: EditorView, before: EditorState): void {
    // Writing, or moving the caret, brings the controls to the caret: a pointer left lying over the note no longer holds them.
    if (view.state.doc !== before.doc || !view.state.selection.eq(before.selection)) this.hoverPos = null;
    if (!this.ready) {
      this.ready = this.tryStart();
      if (!this.ready) return;
    }
    this.syncGutter();
    this.place();
  }

  destroy(): void {
    const doc = this.view.dom.ownerDocument;
    const win = doc.defaultView;
    if (this.frame && win) win.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.hostEl?.removeEventListener("mousemove", this.onMove);
    this.hostEl?.removeEventListener("mouseenter", this.onEnter);
    this.hostEl?.removeEventListener("mouseleave", this.onLeave);
    this.hostEl?.removeEventListener("mousedown", this.onDown);
    this.widget?.remove();
    this.widget = null;
    this.view.dom.removeEventListener("focus", this.onFocus);
    this.view.dom.removeEventListener("blur", this.onBlur);
    doc.removeEventListener("mouseup", this.onUp, true);
    win?.removeEventListener("resize", this.onResize);
    doc.removeEventListener("mousedown", this.onDocMouseDown, true);
    doc.removeEventListener("keydown", this.onKeyDown, true);
    doc.removeEventListener("scroll", this.onScrollOrResize, true);
    this.closeMenu();
    this.view.dom.classList.remove("comet-block-gutter");
  }
}

export const CometBlockHandle = Extension.create({
  name: "cometBlockHandle",
  priority: 940,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockHandleKey,
        view(view) {
          return new BlockHandleView(view);
        },
      }),
    ];
  },
});
