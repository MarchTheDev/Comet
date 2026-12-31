/**
 * Callouts in a note: as a block with a title, as a heading, and inside a
 * sentence. The types and their looks are in `callouts.ts`.
 *
 * All three draw their icon at the left. Pressing it opens the list of types;
 * the arrow of a block that can be closed opens and closes it, and is kept in
 * the file (`[!note]-`), so a callout is found the way it was left.
 */
import { Extension, InputRule, Mark, mergeAttributes, Node, type Editor, type JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, type Mark as Mark$, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { calloutIcon, calloutName, calloutOf, calloutStudio, calloutTypes, calloutWord, cssText, styleCallouts } from "./callouts";
import { isolateLines } from "./noteLines";
import { closePopMenu, popMenu } from "./popMenu";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callouts: {
      /** Put the selected lines in a callout, or take them out of the one they are in. */
      toggleCallout: (kind?: string) => ReturnType;
    };
  }
}

type Fold = "" | "+" | "-";
/** A title holds words, and the numbers of footnotes. */
const inTitle = (type?: string) => type === "text" || type === "footnoteRef";
const isBreak = (node: ProseMirrorNode | null | undefined) => node?.type.name === "hardBreak";
/** What marks a callout on the page: the rule of its type finds it by the word, and one no rule knows is called by it. */
export const calloutAttributes = (kind: string) => ({ "data-callout": calloutWord(kind), "data-callout-kind": kind, style: `--callout-word: ${cssText(calloutName(kind))}` });

// --- changing a note ---------------------------------------------------------------------------------------------------------
/** The callout around this place. */
export function calloutAt($at: ResolvedPos): { node: ProseMirrorNode; pos: number; depth: number } | null {
  for (let depth = $at.depth; depth > 0; depth -= 1) if ($at.node(depth).type.name === "callout") return { node: $at.node(depth), pos: $at.before(depth), depth };
  return null;
}

/**
 * Make a callout of the line at `at`, which has its block to itself. What is
 * written there goes under the title, or is the title. Says where to write on.
 */
export function makeCallout(tr: Transaction, at: number, kind: string, fold: Fold = "", asTitle = false): number {
  const $at = tr.doc.resolve(at), { callout, calloutTitle, paragraph } = tr.doc.type.schema.nodes, line = $at.parent;
  const words: ProseMirrorNode[] = [];
  if (asTitle) line.forEach((child) => { if (inTitle(child.type.name)) words.push(child); });
  const body = !asTitle && line.content.size ? [line] : [];
  const made = (rest: ProseMirrorNode[]) => callout.create({ kind, fold }, [calloutTitle.create(null, words), ...(body.length || rest.length ? [...body, ...rest] : [paragraph.create()])]);
  // `> ` has already made a quote of the line: that is the callout.
  const around = $at.depth > 1 ? $at.node(-1) : null;
  if (around?.type.name === "blockquote" && !$at.index(-1)) {
    const rest: ProseMirrorNode[] = [];
    around.forEach((node, _offset, index) => { if (index) rest.push(node); });
    tr.replaceWith($at.before(-1), $at.after(-1), made(rest));
    return $at.before(-1) + 2 + (body.length ? 2 : 0);
  }
  // The first line of a list item stays a line; the callout stands under it.
  if (!$at.node(-1).canReplaceWith($at.index(-1), $at.indexAfter(-1), callout)) {
    const under = $at.after();
    if (body.length) { tr.delete($at.start(), $at.end()); const now = tr.mapping.map(under); tr.insert(now, made([])); return now + 4; }
    tr.insert(under, made([]));
    return under + 2;
  }
  tr.replaceWith($at.before(), $at.after(), made([]));
  return $at.before() + 2 + (body.length ? 2 + $at.parentOffset : 0);
}

/** Take the frame away and keep the words. */
export function removeCallout(tr: Transaction, pos: number): Transaction {
  const node = tr.doc.nodeAt(pos)!, { paragraph } = tr.doc.type.schema.nodes, out: ProseMirrorNode[] = [];
  node.forEach((child, _offset, index) => {
    if (index ? child.content.size || !child.isTextblock || node.childCount > 2 : child.content.size) out.push(index ? child : paragraph.create(null, child.content));
  });
  tr.replaceWith(pos, pos + node.nodeSize, out.length ? out : [paragraph.create()]);
  return tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
}

function wrapSelection(tr: Transaction, kind: string): boolean {
  const { callout, calloutTitle } = tr.doc.type.schema.nodes;
  let { from, to } = tr.selection;
  if (!(tr.selection instanceof NodeSelection)) ({ from, to } = isolateLines(tr, from, to));
  const range = tr.doc.resolve(from).blockRange(tr.doc.resolve(to), (node) => !node.isTextblock && node.type.contentMatch.matchType(callout) !== null);
  if (!range) return false;
  const blocks: ProseMirrorNode[] = [];
  for (let index = range.startIndex; index < range.endIndex; index += 1) blocks.push(range.parent.child(index));
  if (!blocks.length) return false;
  tr.replaceWith(range.start, range.end, callout.create({ kind }, [calloutTitle.create(), ...blocks]));
  // An empty callout begins with its title.
  const empty = blocks.length === 1 && blocks[0].isTextblock && !blocks[0].content.size;
  tr.setSelection(TextSelection.near(tr.doc.resolve(empty ? range.start + 2 : Math.min(to + 3, tr.doc.content.size)), -1));
  return true;
}

/** Open or close it. It is no step of the writing, so undo passes it by. */
function foldCallout(view: EditorView, pos: number): void {
  const { state } = view, node = state.doc.nodeAt(pos);
  if (node?.type.name !== "callout") return;
  const close = node.attrs.fold !== "-", tr = state.tr.setNodeAttribute(pos, "fold", close ? "-" : "+").setMeta("addToHistory", false);
  const title = pos + 2 + node.firstChild!.content.size;
  if (close && state.selection.head > title && state.selection.head < pos + node.nodeSize) tr.setSelection(TextSelection.create(tr.doc, title));
  view.dispatch(tr);
}

// --- keys ----------------------------------------------------------------------------------------------------------------------
const HEAD = /^\[!([^\]\\\n[]+)\]([+-]?)$/;
const caret = (state: EditorState) => (state.selection instanceof TextSelection && state.selection.empty ? state.selection.$from : null);

function enter(state: EditorState): Transaction | null {
  const $from = caret(state), { tr } = state, { paragraph } = state.schema.nodes;
  if (!$from) return null;
  if ($from.parent.type.name === "calloutTitle") {
    const pos = $from.before(-1), body = $from.after(), first = $from.node(-1).child(1), words = $from.parent.content.cut($from.parentOffset);
    tr.delete($from.pos, $from.end());
    const at = tr.mapping.map(body);
    if (first.type !== paragraph || first.content.size) tr.insert(at, paragraph.create(null, words));
    else tr.insert(at + 1, words);
    if ($from.node(-1).attrs.fold === "-") tr.setNodeAttribute(pos, "fold", "+");
    return tr.setSelection(TextSelection.create(tr.doc, at + 1));
  }
  // Enter at the end of a marked word is done with it, and goes on in the sentence.
  const word = state.schema.marks.calloutWord, marked = $from.nodeBefore?.marks.find((mark) => mark.type === word);
  if (marked && !(state.storedMarks && !word.isInSet(state.storedMarks)) && !$from.nodeAfter?.marks.some((mark) => mark.eq(marked))) {
    if (!/^\s/.test($from.nodeAfter?.text ?? "")) tr.insert($from.pos, state.schema.text(" ", $from.marks().filter((mark) => mark.type !== word)));
    return tr.setSelection(TextSelection.create(tr.doc, $from.pos + 1)).removeStoredMark(word);
  }
  if ($from.parent.type !== paragraph) return null;
  const lines = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n"), start = lines.lastIndexOf("\n") + 1, head = HEAD.exec(lines.slice(start));
  // `[!note]` written out, and Enter instead of a title.
  if (head && $from.parentOffset === $from.parent.content.size) {
    const at = isolateLines(tr, $from.start() + start, $from.pos).from;
    tr.delete(at, at + head[0].length);
    const title = makeCallout(tr, at, head[1].trim(), head[2] as Fold);
    return tr.setSelection(TextSelection.create(tr.doc, title + 2));
  }
  // Enter on an empty last line leaves the callout, as it leaves a quote.
  const around = $from.depth > 1 ? $from.node(-1) : null;
  if (around?.type.name !== "callout" || $from.indexAfter(-1) !== around.childCount || $from.parentOffset !== $from.parent.content.size) return null;
  if ($from.parent.childCount && !isBreak($from.nodeBefore)) return null;
  const after = $from.after(-1);
  if ($from.parent.childCount) tr.delete($from.pos - 1, $from.pos);
  else if (around.childCount > 2) tr.delete($from.before(), $from.after());
  const at = tr.mapping.map(after);
  return tr.insert(at, paragraph.create()).setSelection(TextSelection.create(tr.doc, at + 1));
}

function backspace(state: EditorState): Transaction | null {
  const $from = caret(state), { tr } = state;
  if (!$from || $from.parentOffset) return null;
  // A heading gives up its callout first, then being a heading.
  if ($from.parent.type.name === "heading" && $from.parent.attrs.callout) return $from.parent.content.size ? tr.setNodeAttribute($from.before(), "callout", null) : tr.setBlockType($from.pos, $from.pos, state.schema.nodes.paragraph);
  if ($from.parent.type.name === "calloutTitle") return removeCallout(tr, $from.before(-1));
  if ($from.depth < 2 || $from.node(-1).type.name !== "callout" || $from.index(-1) !== 1 || $from.parent.attrs.indent || $from.parent.type.name === "heading" || $from.parent.type.spec.code) return null;
  // The title and the text under it never run together.
  const title = $from.before() - 1;
  if (!$from.parent.content.size && $from.node(-1).childCount > 2) tr.delete($from.before(), $from.after());
  return tr.setSelection(TextSelection.create(tr.doc, title));
}

function remove(state: EditorState): Transaction | null {
  const $from = caret(state), { tr } = state;
  if (!$from || $from.parent.type.name !== "calloutTitle" || $from.parentOffset !== $from.parent.content.size) return null;
  const first = $from.node(-1).child(1);
  return first.isTextblock && !first.content.size && $from.node(-1).childCount > 2 ? tr.delete($from.after(), $from.after() + first.nodeSize) : tr;
}

// --- beside a marked word ---------------------------------------------------------------------------------------------------------------
/*
 * One place in the text is both the end of a marked word and the place behind
 * it. Which of the two the caret is at is told by its marks: a caret that comes
 * from elsewhere is beside the word, one that was writing in it stays in it.
 */
const wordMark = (node: ProseMirrorNode | null | undefined) => node?.marks.find((mark) => mark.type.name === "calloutWord");
/** The word the caret touches, unless it is within one. */
function wordEdge(state: EditorState): { mark: Mark$; end: boolean } | null {
  const $at = caret(state), before = wordMark($at?.nodeBefore), after = wordMark($at?.nodeAfter);
  if (before && after?.eq(before)) return null;
  return before ? { mark: before, end: true } : after ? { mark: after, end: false } : null;
}
const inWord = (state: EditorState) => (state.storedMarks ?? state.selection.$from.marks()).some((mark) => mark.type.name === "calloutWord");
function besideWord(state: EditorState, mark: Mark$, inside: boolean): Transaction {
  const plain = mark.type.removeFromSet(state.storedMarks ?? state.selection.$from.marks());
  return state.tr.setStoredMarks(inside ? mark.addToSet(plain) : plain);
}
/** Left or right at the end of a marked word goes into it or out of it, without passing a letter. */
export function crossWordEdge(state: EditorState, way: "left" | "right"): Transaction | null {
  const edge = wordEdge(state), inside = inWord(state);
  return edge?.end && inside === (way === "right") ? besideWord(state, edge.mark, !inside) : null;
}
/** While a keyboard composes a word nothing may be set, or it starts over and its letters come twice: `on` says so, `inside` waits for the end. */
interface Composing { on: boolean; inside: boolean | null }
function settleWord(done: readonly Transaction[], before: EditorState, state: EditorState, composing: Composing): Transaction | null {
  const changed = done.some((tr) => tr.docChanged);
  if (!changed && !done.some((tr) => tr.selectionSet)) return null;
  const $at = caret(state), edge = wordEdge(state), started = composing.inside ?? inWord(before);
  composing.inside = null;
  if (!$at) return null;
  // With its last letter the word is gone, and what is typed next is plain.
  if (!edge) return state.storedMarks && inWord(state) && !wordMark($at.nodeBefore) ? besideWord(state, state.storedMarks.find((mark) => mark.type.name === "calloutWord")!, false) : null;
  if (state.storedMarks) return null;
  const was = before.selection, back = $at.pos - was.head;
  const inside = changed ? (was.empty ? started : !!wordMark(was.$from.nodeAfter)) || (was.empty && back < 0 && !!wordMark(was.$head.nodeBefore)) : edge.end && was.empty && back === 1 && inWord(before);
  if (inWord(state) === inside) return null;
  if (composing.on) { composing.inside = inside; return null; }
  return besideWord(state, edge.mark, inside);
}
/** The mark at the caret, on the page. */
const wordAt = (view: EditorView, end: boolean) => { const at = view.state.selection.from; return [...view.dom.querySelectorAll<HTMLElement>(".comet-callout-word")].find((word) => view.posAtDOM(word, end ? word.childNodes.length : 0) === at); };
/**
 * The browser draws both places as one, so the caret beside a word is drawn here.
 * It lies over the note and not in it: anything put in the line while a phone's
 * keyboard composes a word there makes the letters come twice.
 */
function wordCaret(view: EditorView): { update: () => void; destroy: () => void } {
  const line = view.dom.ownerDocument.createElement("span"), Watch = view.dom.ownerDocument.defaultView?.ResizeObserver;
  line.className = "comet-word-caret"; line.setAttribute("aria-hidden", "true");
  const update = () => {
    const edge = view.editable ? wordEdge(view.state) : null, page = view.dom.parentElement;
    const word = edge && page && !inWord(view.state) && (edge.end || !view.state.selection.$from.nodeBefore) ? wordAt(view, edge.end) : undefined;
    if (!word || !page) { if (line.parentNode) { line.remove(); view.dom.style.caretColor = ""; } return; }
    const boxes = word.getClientRects(), box = boxes[edge!.end ? boxes.length - 1 : 0];
    if (!box) return;
    if (line.parentNode !== page) page.append(line);
    line.style.cssText = "left:0;top:0;height:10px";
    const own = line.getBoundingClientRect(), scale = own.height / 10 || 1;
    line.style.cssText = `left:${((edge!.end ? box.right + 1 : box.left - 2) - own.left) / scale}px;top:${(box.top - own.top) / scale}px;height:${box.height / scale}px`;
    // It starts to blink anew where it has moved to.
    line.getAnimations?.().forEach((blink) => { blink.currentTime = 0; });
    view.dom.style.caretColor = "transparent";
  };
  const watch = Watch ? new Watch(update) : null;
  watch?.observe(view.dom); update();
  return { update, destroy: () => { watch?.disconnect(); line.remove(); } };
}
/** A press on the last letter is in the word; one to its right is beside it. */
function pressBesideWord(view: EditorView, event: MouseEvent): void {
  view.dom.ownerDocument.defaultView?.setTimeout(() => {
    const edge = view.isDestroyed || !view.editable ? null : wordEdge(view.state);
    if (!edge?.end) return;
    const box = wordAt(view, true)?.getClientRects();
    const last = box?.[box.length - 1], inside = !!last && event.clientX >= last.left && event.clientX <= last.right && event.clientY >= last.top && event.clientY <= last.bottom;
    if (inWord(view.state) !== inside) view.dispatch(besideWord(view.state, edge.mark, inside));
  });
}

// --- its three forms -----------------------------------------------------------------------------------------------------------------
export type CalloutForm = "block" | "heading" | "word";
export const CALLOUT_FORMS: Record<CalloutForm, string> = { block: "Block", heading: "Heading", word: "In the text" };

/** Make a heading of the line at `at`, with its callout. False where no heading can stand, as at the start of a list item. */
function makeHeading(tr: Transaction, at: number, kind: string): boolean {
  const $at = tr.doc.resolve(at), { heading } = tr.doc.type.schema.nodes;
  if ($at.parent.type === heading) { tr.setNodeAttribute($at.before(), "callout", kind); return true; }
  if (!$at.node(-1).canReplaceWith($at.index(-1), $at.indexAfter(-1), heading)) return false;
  tr.setBlockType($at.start(), $at.end(), heading, { level: 2, callout: kind });
  return true;
}
/** Give the words between two places the look of a type. */
function makeWords(tr: Transaction, from: number, to: number, kind: string): void {
  const { calloutWord } = tr.doc.type.schema.marks;
  tr.addMark(from, to, calloutWord.create({ kind })).removeStoredMark(calloutWord);
}

/** What is selected, or the line or word the caret is in, as a callout of this form. */
export function applyCallout(tr: Transaction, kind: string, form: CalloutForm): boolean {
  const { selection } = tr, { $from } = selection;
  if (form === "block") return wrapSelection(tr, kind);
  if (form === "heading") {
    if (!$from.parent.isTextblock) return false;
    const { from } = isolateLines(tr, selection.from, selection.empty ? selection.from : $from.end() < selection.to ? $from.end() : selection.to);
    return tr.doc.resolve(from).parent.type.name !== "calloutTitle" && makeHeading(tr, from, kind);
  }
  let { from, to } = selection;
  if (selection.empty) {
    if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false;
    const text = $from.parent.textBetween(0, $from.parent.content.size, "", "\ufffc"), before = /[\p{L}\p{N}_'’-]*$/u.exec(text.slice(0, $from.parentOffset))![0].length, after = /^[\p{L}\p{N}_'’-]*/u.exec(text.slice($from.parentOffset))![0].length;
    from -= before; to += after;
    if (from === to) { placeCallout(tr, from, kind, "word"); return true; }
  }
  makeWords(tr, from, to, kind);
  // The caret is behind them, where writing goes on as before.
  tr.setSelection(TextSelection.create(tr.doc, to)).removeStoredMark(tr.doc.type.schema.marks.calloutWord);
  return true;
}

/** Give a block or a heading at `pos` another form, with the same words. */
function reform(tr: Transaction, pos: number, form: CalloutForm): Transaction {
  const node = tr.doc.nodeAt(pos)!, { schema } = tr.doc.type, { paragraph, heading } = schema.nodes;
  const kind = String(node.type === heading ? node.attrs.callout : node.attrs.kind);
  const marked = (words: Fragment) => paragraph.create(null, words.size ? words : schema.text(calloutName(kind)));
  if (node.type === heading) {
    if (form === "block") { const to = makeCallout(tr, pos + 1, kind, "", true); tr.setSelection(TextSelection.create(tr.doc, to)); }
    else { const line = marked(node.content); tr.replaceWith(pos, pos + node.nodeSize, line); makeWords(tr, pos + 1, pos + 1 + line.content.size, kind); }
    return tr;
  }
  const body: ProseMirrorNode[] = [];
  let words = node.firstChild!.content;
  node.forEach((child, _offset, index) => { if (index && (child.content.size || !child.isTextblock)) body.push(child); });
  // Without a title its one line of text is what it says.
  let one = !words.size && body.length === 1 && body[0].type === paragraph;
  if (one) body[0].forEach((child) => { if (!child.isText) one = false; });
  if (one) words = body.pop()!.content;
  const line = form === "heading" ? heading.create({ level: 2, callout: kind }, words) : marked(words);
  tr.replaceWith(pos, pos + node.nodeSize, [line, ...body]);
  if (form === "word") makeWords(tr, pos + 1, pos + 1 + line.content.size, kind);
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1 + line.content.size));
}

// --- the list of types --------------------------------------------------------------------------------------------------------------
interface MenuActions { /** Nothing yet, when one is to be made. */ kind: string; form: CalloutForm; /** Another form was pressed; when one is to be made the list stays for the type. */ reform?: (form: CalloutForm) => void; choose: (id: string, form: CalloutForm) => void; fold?: { on: boolean; toggle: () => void }; remove?: () => void }

/** The three forms side by side. `pick` says which one is on after a press. */
export function formTabs(page: Document, on: CalloutForm, pick: (form: CalloutForm) => CalloutForm | void): HTMLElement {
  const tabs = page.createElement("div");
  tabs.className = "comet-callout-forms"; tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Form");
  for (const form of Object.keys(CALLOUT_FORMS) as CalloutForm[]) {
    const button = page.createElement("button");
    button.type = "button"; button.textContent = CALLOUT_FORMS[form]; button.dataset.form = form; button.setAttribute("aria-pressed", String(form === on));
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const now = pick(form);
      if (now) for (const other of tabs.querySelectorAll<HTMLElement>("button")) other.setAttribute("aria-pressed", String(other.dataset.form === now));
    });
    tabs.append(button);
  }
  return tabs;
}

function openMenu(view: EditorView, x: number, top: number, bottom: number, { kind, form, reform, choose, fold, remove }: MenuActions): void {
  const page = view.dom.ownerDocument, menu = page.createElement("div"), now = kind ? calloutOf(kind) : undefined, open = calloutStudio();
  menu.className = "comet-callout-menu"; menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", "Callout");
  const row = (parent: HTMLElement, label: string, run: () => void, role = "menuitem") => {
    const button = page.createElement("button"), words = page.createElement("span");
    button.type = "button"; button.setAttribute("role", role); words.textContent = label; button.append(words);
    button.addEventListener("click", (event) => { event.stopPropagation(); closePopMenu(); run(); });
    parent.append(button);
    return button;
  };
  menu.append(formTabs(page, form, (next) => {
    if (reform) { closePopMenu(); reform(next); return; }
    form = next;
    return next;
  }));
  const list = page.createElement("div"); list.className = "comet-callout-types";
  for (const item of calloutTypes()) {
    const button = row(list, item.name, () => choose(item.id, form), "menuitemradio"), icon = page.createElement("i");
    icon.innerHTML = calloutIcon(item.icon); icon.style.color = item.color;
    button.prepend(icon); button.setAttribute("aria-checked", String(item === now));
  }
  const more = page.createElement("div"); more.className = "comet-callout-more";
  if (fold) { const button = row(more, "Can be closed", fold.toggle, "menuitemcheckbox"); button.setAttribute("aria-checked", String(fold.on)); }
  if (remove) row(more, "Turn into text", remove);
  if (open) row(more, now ? `Edit “${now.name}”` : kind ? `Add “${calloutWord(kind)}” to your types` : "New type…", () => open(now?.id ?? calloutWord(kind)));
  menu.append(list, more);
  popMenu(view, menu, { x, top, bottom });
}

function blockMenu(view: EditorView, icon: HTMLElement, getPos: () => number | undefined): void {
  const pos = getPos(), node = pos === undefined ? null : view.state.doc.nodeAt(pos);
  if (!node) return;
  const change = (make: (tr: Transaction, at: number) => Transaction) => { const at = getPos(); if (at !== undefined) view.dispatch(closeHistory(make(view.state.tr, at))); view.focus(); };
  const box = icon.getBoundingClientRect(), fold = String(node.attrs.fold);
  openMenu(view, box.left, box.top, box.bottom, {
    kind: String(node.attrs.kind), form: "block",
    reform: (form) => { if (form !== "block") change((tr, at) => reform(tr, at, form)); },
    choose: (kind) => change((tr, at) => tr.setNodeAttribute(at, "kind", kind)),
    fold: { on: !!fold, toggle: () => change((tr, at) => tr.setNodeAttribute(at, "fold", fold ? "" : "+")) },
    remove: () => change(removeCallout),
  });
}

/** The icon of a heading or of a word in a sentence is drawn by the style sheet, so a press on it is told by where it falls. */
function pressIcon(view: EditorView, event: MouseEvent): boolean {
  const on = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-callout-kind]:not(.comet-callout)") : null;
  const box = on?.getClientRects()[0], size = on ? parseFloat(view.dom.ownerDocument.defaultView?.getComputedStyle(on).fontSize ?? "") || 16 : 0;
  if (!on || !box || !view.editable || event.button || event.clientX - box.left > size * 1.6) return false;
  const inside = view.posAtDOM(on, 0), $at = view.state.doc.resolve(inside), kind = on.dataset.calloutKind ?? "", word = view.state.schema.marks.calloutWord;
  const heading = $at.parent.type.name === "heading" && !on.matches("span");
  event.preventDefault();
  const change = (to: string | null) => {
    const tr = view.state.tr;
    if (heading) tr.setNodeAttribute($at.before(), "callout", to);
    else $at.parent.nodesBetween($at.parentOffset, Math.min($at.parent.content.size, $at.parentOffset + (on.textContent?.length ?? 0)), (node, offset) => {
      const from = $at.start() + offset;
      if (!node.marks.some((mark) => mark.type === word)) return;
      if (to) tr.addMark(from, from + node.nodeSize, word.create({ kind: to })); else tr.removeMark(from, from + node.nodeSize, word);
    });
    view.dispatch(closeHistory(tr)); view.focus();
  };
  const to = (form: CalloutForm) => {
    if (form === (heading ? "heading" : "word") || $at.parent.type.name === "calloutTitle") return;
    let tr = view.state.tr;
    if (heading) tr = reform(tr, $at.before(), form);
    else {
      const end = inside + (on.textContent?.length ?? 0);
      const { from } = isolateLines(tr.removeMark(inside, end, word), inside, end);
      if (form === "heading") makeHeading(tr, from, kind);
      else { const at = makeCallout(tr, from, kind, "", true); tr.setSelection(TextSelection.create(tr.doc, at)); }
    }
    view.dispatch(closeHistory(tr)); view.focus();
  };
  openMenu(view, box.left, box.top, box.bottom, { kind, form: heading ? "heading" : "word", reform: to, choose: change, remove: () => change(null) });
  return true;
}

/** The list for what is selected: a form and a type make a callout of it. */
export function openCalloutMenu(editor: Editor): void {
  const { view } = editor, { selection } = view.state, inside = calloutAt(selection.$from);
  // Words within one line are most likely to stay in it.
  const form: CalloutForm = inside || !selection.$from.sameParent(selection.$to) || selection.$from.parent.type.name === "calloutTitle" || (selection.empty && !selection.$from.parent.content.size) ? "block" : "word";
  const start = view.coordsAtPos(selection.from), end = view.coordsAtPos(selection.to);
  openMenu(view, start.left, start.top, end.bottom, {
    kind: "", form: inside ? "word" : form,
    choose: (kind, chosen) => { const { tr } = view.state; if (applyCallout(tr, kind, chosen)) view.dispatch(closeHistory(tr)); view.focus(); },
  });
}

// --- the block --------------------------------------------------------------------------------------------------------------------------
/** The start of a callout in a file. Comet used to save `[!note]` in a quote as `\[!note\]`; those are callouts too. */
const FILE_HEAD = /^ {0,3}> ?\\?\[!([^\]\\\n[]+)\\?\]([+-]?)(?:[ \t]+([^\n]*))?$/;
/** A line that begins something of its own, so it doesn't carry on the quote above it. */
const OWN_LINE = /^\s*$|^ {0,3}(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|```|~~~|\||<|-{3,}|\*{3,}|_{3,})/;

const CalloutTitle = Node.create({
  name: "calloutTitle",
  content: "(text | footnoteRef)*",
  defining: true,
  parseHTML: () => [{ tag: "p.comet-callout-title", priority: 60 }],
  renderHTML: () => ["p", { class: "comet-callout-title" }, 0],
});

const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "calloutTitle block+",
  defining: true,
  // The first kind of block is what an empty place is filled with, so this comes after the paragraph (900).
  addAttributes() {
    return {
      kind: { default: "note", parseHTML: (element) => element.getAttribute("data-callout-kind") || "note", renderHTML: ({ kind }) => calloutAttributes(String(kind)) },
      fold: { default: "", parseHTML: (element) => (/^[+-]$/.test(element.getAttribute("data-fold") ?? "") ? element.getAttribute("data-fold") : ""), renderHTML: ({ fold }) => (fold ? { "data-fold": fold } : {}) },
    };
  },
  parseHTML: () => [{ tag: "div.comet-callout" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { class: "comet-callout" }), 0],

  markdownTokenizer: {
    name: "callout", level: "block",
    start: (src: string) => /^ {0,3}> ?\\?\[!/m.exec(src)?.index ?? -1,
    tokenize(src, _tokens, lexer) {
      const all = src.slice(0, src.search(/\n[ \t]*(?:\n|$)/) >>> 0).split("\n"), head = FILE_HEAD.exec(all[0]);
      if (!head) return undefined;
      let count = 1;
      while (count < all.length && (/^ {0,3}>/.test(all[count]) || (!/^ {0,3}> *$/.test(all[count - 1]) && count > 1 && !OWN_LINE.test(all[count])))) count += 1;
      const body = all.slice(1, count).map((line) => line.replace(/^ {0,3}> ?/, "")).join("\n");
      return { type: "callout", raw: all.slice(0, count).join("\n"), kind: head[1].trim(), fold: head[2], title: head[3]?.trim() ?? "", tokens: body.trim() ? lexer.blockTokens(body) : [] };
    },
  },
  parseMarkdown: (token, helpers) => {
    const title = token.title ? helpers.parseInline(helpers.tokenizeInline!(String(token.title))) : [];
    // A picture in the title stands under it: a title holds words.
    const rest = title.filter((part) => !inTitle(part.type) && part.type !== "hardBreak");
    const body = [...(rest.length ? [helpers.createNode("paragraph", undefined, rest)] : []), ...(helpers.parseBlockChildren ?? helpers.parseChildren)(token.tokens ?? [])];
    return helpers.createNode("callout", { kind: token.kind, fold: token.fold }, [
      helpers.createNode("calloutTitle", undefined, title.filter((part) => inTitle(part.type))),
      ...(body.length ? body : [helpers.createNode("paragraph", undefined, [])]),
    ]);
  },
  renderMarkdown: (node, h) => {
    const [title, ...body] = (node.content ?? []) as JSONContent[];
    const words = title?.content?.length ? ` ${h.renderChildren(title.content)}` : "";
    const written = body.map((child, index) => h.renderChild?.(child, index + 1) ?? h.renderChildren([child])).filter((text) => text.trim());
    return [`> [!${node.attrs?.kind ?? "note"}]${node.attrs?.fold ?? ""}${words}`, ...(written.length ? written.join("\n\n").split("\n").map((line) => (line.trim() ? `> ${line}` : ">")) : [])].join("\n");
  },

  addNodeView() {
    return ({ node, view, getPos }) => {
      const page = view.dom.ownerDocument, dom = page.createElement("div"), icon = page.createElement("button"), arrow = page.createElement("button"), contentDOM = page.createElement("div");
      dom.className = "comet-callout"; contentDOM.className = "comet-callout-content";
      for (const button of [icon, arrow]) { button.type = "button"; button.contentEditable = "false"; button.addEventListener("mousedown", (event) => event.preventDefault()); }
      icon.className = "comet-callout-icon"; arrow.className = "comet-callout-arrow";
      arrow.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
      icon.addEventListener("click", (event) => { if (!view.editable) return; event.stopPropagation(); blockMenu(view, icon, getPos); });
      arrow.addEventListener("click", (event) => { event.stopPropagation(); const pos = getPos(); if (pos !== undefined) foldCallout(view, pos); });
      dom.append(icon, contentDOM, arrow);
      const show = ({ attrs, firstChild }: ProseMirrorNode) => {
        for (const [name, value] of Object.entries(calloutAttributes(String(attrs.kind)))) dom.setAttribute(name, value);
        if (attrs.fold) dom.dataset.fold = attrs.fold; else delete dom.dataset.fold;
        dom.classList.toggle("is-untitled", !firstChild?.content.size);
        icon.title = "Change this callout"; icon.setAttribute("aria-label", `${calloutName(String(attrs.kind))} callout, change`);
        arrow.hidden = !attrs.fold; arrow.title = attrs.fold === "-" ? "Open" : "Close";
        arrow.setAttribute("aria-label", `${arrow.title} this callout`); arrow.setAttribute("aria-expanded", String(attrs.fold !== "-"));
      };
      show(node);
      return {
        dom, contentDOM,
        update: (next) => { if (next.type !== node.type) return false; show(next); return true; },
        stopEvent: (event) => event.target instanceof Element && (icon.contains(event.target) || arrow.contains(event.target)),
        ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
      };
    };
  },

  addCommands() {
    return {
      toggleCallout: (kind = "note") => ({ tr, dispatch }) => {
        const inside = calloutAt(tr.selection.$from);
        if (!dispatch) return true;
        if (!inside) return wrapSelection(tr, kind);
        removeCallout(tr, inside.pos);
        return true;
      },
    };
  },
});

const CalloutKeys = Extension.create({
  name: "calloutKeys",
  // After the menus (950), before Tab, Backspace and Enter of the lines (920 and 900).
  priority: 930,
  addKeyboardShortcuts() {
    const run = (make: (state: EditorState) => Transaction | null, typed = false) => ({ editor }: { editor: Editor }) => {
      const tr = make(editor.state);
      if (!tr) return false;
      // What a typed sign was just turned into is given back first.
      if (typed && editor.commands.undoInputRule()) return true;
      editor.view.dispatch(tr.scrollIntoView());
      return true;
    };
    return { Enter: run(enter), Backspace: run(backspace, true), "Mod-Backspace": run(backspace, true), "Shift-Backspace": run(backspace, true), Delete: run(remove),
      ArrowRight: run((state) => crossWordEdge(state, "right")), ArrowLeft: run((state) => crossWordEdge(state, "left")) };
  },
  addInputRules() {
    return [new InputRule({
      // `[!note] ` at the start of a line, as it is in the file.
      find: (text) => {
        const index = text.lastIndexOf("\n", text.length - 2) + 1, hit = /^\[!([^\]\\\n[]+)\]([+-]?)\s$/.exec(text.slice(index));
        return hit ? { index, text: hit[0], data: { kind: hit[1].trim(), fold: hit[2] } } : null;
      },
      handler: ({ state: { tr }, range, match }) => {
        const { kind, fold } = match.data as { kind: string; fold: Fold }, $at = tr.doc.resolve(range.from);
        if ($at.parent.type.name === "heading") { tr.delete(range.from, range.to).setNodeAttribute($at.before(), "callout", kind); return; }
        if ($at.parent.type.name !== "paragraph") return null;
        const { from } = isolateLines(tr.delete(range.from, range.to), range.from, range.from);
        const title = makeCallout(tr, from, kind, fold, true);
        tr.setSelection(TextSelection.create(tr.doc, title));
      },
    })];
  },
  addProseMirrorPlugins() {
    const composing: Composing = { on: false, inside: null };
    return [new Plugin({
      key: new PluginKey("cometCallouts"),
      view: (view) => { styleCallouts(view.dom.ownerDocument); const beside = wordCaret(view); return { update: beside.update, destroy: () => { beside.destroy(); closePopMenu(); } }; },
      // The caret is never somewhere that can't be seen: a closed callout opens when it gets in.
      appendTransaction: (done, before, state) => {
        const $head = state.selection.empty ? state.selection.$head : null;
        let tr: Transaction | null = null;
        for (let depth = $head?.depth ?? 0; depth > 0; depth -= 1) {
          const node = $head!.node(depth);
          if (node.type.name === "callout" && node.attrs.fold === "-" && $head!.index(depth)) tr = (tr ?? state.tr).setNodeAttribute($head!.before(depth), "fold", "+").setMeta("addToHistory", false);
        }
        return tr ?? settleWord(done, before, state, composing);
      },
      props: {
        handleDOMEvents: { mousedown: (view, event) => pressIcon(view, event), click: (view, event) => { pressBesideWord(view, event); return false; },
          compositionstart: () => { composing.on = true; return false; },
          compositionend: (view) => {
            composing.on = false;
            // ProseMirror takes the last letters in a moment later.
            view.dom.ownerDocument.defaultView?.setTimeout(() => {
              const { inside } = composing, edge = view.isDestroyed || composing.on ? null : wordEdge(view.state);
              if (inside !== null && edge && inWord(view.state) !== inside) view.dispatch(besideWord(view.state, edge.mark, inside));
              if (!composing.on) composing.inside = null;
            }, 40);
            return false;
          } },
        decorations: (state) => {
          const { doc, selection: { head } } = state, found: Decoration[] = [];
          // The line under a title takes no room until something is written there: Enter goes to it.
          doc.descendants((node, pos) => {
            if (node.type.name === "callout" && node.childCount === 2 && node.child(1).type.name === "paragraph" && !node.child(1).content.size) {
              const under = pos + 1 + node.child(0).nodeSize;
              if (head <= under || head >= pos + node.nodeSize) found.push(Decoration.node(under, under + 2, { class: "comet-callout-unwritten" }));
            }
            return !node.isTextblock;
          });
          return found.length ? DecorationSet.create(doc, found) : null;
        },
      },
    })];
  },
});

// --- in a sentence ----------------------------------------------------------------------------------------------------------------------------
const CalloutWord = Mark.create({
  name: "calloutWord",
  exitable: true,
  addAttributes: () => ({ kind: { default: "note", parseHTML: (element) => element.getAttribute("data-callout-kind") || "note", renderHTML: ({ kind }) => calloutAttributes(String(kind)) } }),
  parseHTML: () => [{ tag: "span.comet-callout-word" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "comet-callout-word" }), 0],
  markdownTokenizer: {
    name: "calloutWord", level: "inline",
    start: (src: string) => src.indexOf("[!"),
    tokenize(src, _tokens, lexer) {
      const hit = /^\[!([^\]\\\n[]+)\](?:\{((?:\\.|[^\\{}\n]|\{[^{}\n]*\})+)\}|(?![([:{]))/.exec(src);
      // Without words of its own it says the name of its type, if there is such a type.
      if (!hit || (hit[2] === undefined && !calloutOf(hit[1]))) return undefined;
      return { type: "calloutWord", raw: hit[0], kind: hit[1].trim(), tokens: lexer.inlineTokens(hit[2] ?? calloutName(hit[1])) };
    },
  },
  parseMarkdown: (token, helpers) => helpers.applyMark("calloutWord", helpers.parseInline(token.tokens ?? []), { kind: token.kind }),
  renderMarkdown: (node, h) => `[!${node.attrs?.kind ?? "note"}]{${h.renderChildren(node)}}`,
  addInputRules() {
    return [new InputRule({
      find: /\[!([^\]\\\n[]+)\]\{([^{}\n]+)\}$/,
      handler: ({ state: { tr, schema }, range, match }) => {
        const [, kind, words] = match;
        tr.replaceWith(range.from, range.to, schema.text(words, [this.type.create({ kind: kind.trim() })])).removeStoredMark(this.type);
      },
    })];
  },
});

/** The form a callout has where `[!` is typed: at the start of a line a block, in a heading its callout, in a sentence a word. */
export function formAt($at: ResolvedPos): CalloutForm {
  if ($at.parent.type.name === "heading" && !$at.parentOffset) return "heading";
  return $at.parent.type.name === "paragraph" && (!$at.parentOffset || isBreak($at.nodeBefore)) ? "block" : "word";
}
/** Put a type at `from`; a word is there to write over. */
export function placeCallout(tr: Transaction, from: number, kind: string, form: CalloutForm = formAt(tr.doc.resolve(from))): void {
  const { calloutWord } = tr.doc.type.schema.marks, line = tr.doc.resolve(from).parent.type.name;
  if (form !== "word" && line !== "calloutTitle") {
    const at = isolateLines(tr, from, from).from;
    if (form === "heading" ? makeHeading(tr, at, kind) : true) {
      const to = form === "heading" ? at : makeCallout(tr, at, kind, "", line === "heading");
      tr.setSelection(TextSelection.create(tr.doc, to));
      return;
    }
    from = at;
  }
  const name = calloutName(kind);
  tr.insert(from, Fragment.from(tr.doc.type.schema.text(name, [calloutWord.create({ kind })])));
  tr.setSelection(TextSelection.create(tr.doc, from, from + name.length));
}

export const calloutExtensions = [CalloutTitle, Callout, CalloutKeys, CalloutWord];
