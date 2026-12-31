/**
 * Footnotes in a note: a small number behind a word, and its note in a list at
 * the end, which can be minimized. Pressing a number opens the note beside it
 * (`footnoteCard.ts`), so it is read and written where the word is.
 *
 * The list is the last thing in the document (`doc` says so itself), and it
 * always fits the text: a number without a note gets one, a note goes with its
 * last number, and the order is the order of the numbers. How they are written
 * in the file is in `footnotes.ts`.
 */
import { InputRule, Node, type Editor, type JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { closeFootnoteCard, openFootnoteCard } from "./footnoteCard";
import { FOOTNOTE_REF, freshFootnote, inOrder, splitFootnotes, writeFootnotes } from "./footnotes";

// --- what a document holds -------------------------------------------------------------------------------------------------------
const listOf = (doc: ProseMirrorNode) => (doc.lastChild?.type.name === "footnotes" ? doc.lastChild : null);
/** Where the text ends and the list begins. */
export const bodyEnd = (doc: ProseMirrorNode): number => doc.content.size - (listOf(doc)?.nodeSize ?? 0);
/** Where writing goes on when it is begun at the end: behind the text, not in the last footnote. */
export const writingEnd = (doc: ProseMirrorNode): number | "end" => (listOf(doc) ? TextSelection.near(doc.resolve(bodyEnd(doc)), -1).head : "end");

interface Found { refs: { id: string; pos: number }[]; order: string[]; notes: Map<string, { node: ProseMirrorNode; pos: number }> }
function look(doc: ProseMirrorNode): Found {
  const refs: Found["refs"] = [], notes: Found["notes"] = new Map(), list = listOf(doc);
  // A document without any is by far the most common, and looked at with every letter.
  doc.descendants((node, pos) => { if (node.type.name === "footnoteRef") refs.push({ id: String(node.attrs.id), pos }); });
  if (list) { const start = bodyEnd(doc) + 1; list.forEach((node, offset) => notes.set(String(node.attrs.id), { node, pos: start + offset })); }
  return { refs, order: [...new Set(refs.map(({ id }) => id))], notes };
}

// --- in the file --------------------------------------------------------------------------------------------------------------------
/** The notes that go with the text being read: only a number that has one is a footnote. */
let known: ReadonlySet<string> = new Set();

/** Read a file's text, notes and all. `read` reads one without them. */
export function readWithFootnotes(markdown: string, read: (markdown: string) => JSONContent): JSONContent {
  const { body, notes, folded } = splitFootnotes(markdown);
  if (!notes.length) return read(markdown);
  const before = known;
  known = new Set([...before, ...notes.map(({ id }) => id)]);
  try {
    const doc = read(body), content = doc.content?.length ? doc.content : [{ type: "paragraph" }];
    const items = notes.map(({ id, text }): JSONContent => { const inside = read(text).content; return { type: "footnote", attrs: { id }, content: inside?.length ? inside : [{ type: "paragraph" }] }; });
    const order: string[] = [], walk = (node: JSONContent) => { if (node.type === "footnoteRef") order.push(String(node.attrs?.id)); node.content?.forEach(walk); };
    [...content, ...items].forEach(walk);
    return { ...doc, content: [...content, { type: "footnotes", attrs: { folded }, content: inOrder(order, items, (item) => String(item.attrs?.id)) }] };
  } finally { known = before; }
}

/** What the list is in the file. */
export function writeFootnoteList(list: JSONContent, write: (content: JSONContent[]) => string): string {
  return writeFootnotes((list.content ?? []).map((item) => ({ id: String(item.attrs?.id), text: write(item.content ?? []) })), Boolean(list.attrs?.folded));
}

/** One note, as its card holds it; it may point at the others. */
function readNote(editor: Editor, text: string): JSONContent[] {
  known = new Set(key.getState(editor.state)!.found.notes.keys());
  try { return (editor.markdown!.parse(text).content ?? []).filter((node) => node.type !== "footnotes"); } finally { known = new Set(); }
}

// --- keeping text and list together ---------------------------------------------------------------------------------------------------
const key = new PluginKey<{ found: Found; drawn: DecorationSet }>("cometFootnotes");
/** Notes that were copied, and those waiting for the number that is just being put in. */
let carried = new Map<string, JSONContent>();
const waiting = new Map<string, JSONContent>();

function settle(before: EditorState, state: EditorState): Transaction | null {
  const was = key.getState(before)!.found, { refs, order, notes } = key.getState(state)!.found, { schema, doc } = state, list = listOf(doc);
  if (!refs.length && !list) return null;
  const { footnote, footnotes, paragraph } = schema.nodes, tr = state.tr;
  // The note itself was deleted: its numbers go too.
  const gone = new Set(order.filter((id) => !notes.has(id) && was.notes.has(id) && was.order.includes(id) && !waiting.has(id)));
  for (const { id, pos } of [...refs].reverse()) if (gone.has(id)) tr.delete(pos, pos + 1);
  const kept = order.filter((id) => !gone.has(id));
  const items = [
    ...kept.map((id) => {
      const wait = waiting.get(id); waiting.delete(id);
      return notes.get(id)?.node ?? (wait ? schema.nodeFromJSON(wait) : footnote.create({ id }, paragraph.create()));
    }),
    // One that never had a number stays: it was written so in the file.
    ...[...notes].flatMap(([id, { node }]) => (order.includes(id) || was.order.includes(id) ? [] : [node])),
  ];
  const now = listOf(tr.doc);
  if (now?.childCount !== items.length || items.some((item, index) => item !== now.child(index))) {
    const at = bodyEnd(tr.doc);
    if (items.length) tr.replaceWith(at, tr.doc.content.size, footnotes.create({ folded: now ? Boolean(now.attrs.folded) : true }, items));
    else if (now) tr.delete(at, tr.doc.content.size);
  }
  // Something to write in stands between a table, a list or a map and the footnotes.
  const end = bodyEnd(tr.doc);
  if (items.length && tr.doc.resolve(end).nodeBefore?.type !== paragraph) tr.insert(end, paragraph.create());
  return tr.docChanged ? tr : null;
}

function draw(doc: ProseMirrorNode, { refs, order, notes }: Found): DecorationSet {
  const number = new Map([...order, ...[...notes.keys()].filter((id) => !order.includes(id))].map((id, index) => [id, String(index + 1)]));
  return DecorationSet.create(doc, [
    ...refs.map(({ id, pos }) => { const said = notes.get(id)?.node.textBetween(0, notes.get(id)!.node.content.size, " ", " ").trim() ?? ""; return Decoration.node(pos, pos + 1, { "data-n": number.get(id)!, "aria-label": `Footnote ${number.get(id)}`, ...(said ? { title: said.length > 240 ? `${said.slice(0, 240)}…` : said } : {}) }); }),
    ...[...notes].map(([id, { node, pos }]) => Decoration.node(pos, pos + node.nodeSize, { style: `--footnote: "${number.get(id)}"` })),
  ]);
}

/** Notes that come with text from elsewhere: they wait for it, under a name of their own where theirs is taken. */
export function bringFootnotes(state: EditorState, slice: Slice): Slice {
  const last = slice.content.lastChild, found = key.getState(state)?.found, coming = new Map(carried), renamed = new Map<string, string>();
  if (!found) return slice;
  if (last?.type.name === "footnotes" && slice.content.childCount > 1) {
    last.forEach((node) => coming.set(String(node.attrs.id), node.toJSON()));
    slice = new Slice(slice.content.cut(0, slice.content.size - last.nodeSize), slice.openStart, 0);
  }
  const taken = new Set([...found.notes.keys(), ...found.order]);
  slice.content.descendants((node) => {
    if (node.type.name !== "footnoteRef") return;
    const id = String(node.attrs.id), json = coming.get(id), here = found.notes.get(id)?.node;
    if (!json || renamed.has(id) || (here && here.content.eq(state.schema.nodeFromJSON(json).content))) return;
    const name = here ? freshFootnote([...taken, ...coming.keys()]) : id;
    taken.add(name); renamed.set(id, name);
    waiting.set(name, { ...json, attrs: { ...json.attrs, id: name } });
  });
  if (![...renamed].some(([from, to]) => from !== to)) return slice;
  const rename = (json: JSONContent): JSONContent => ({ ...json, ...(json.type === "footnoteRef" ? { attrs: { id: renamed.get(String(json.attrs?.id)) ?? json.attrs?.id } } : {}), ...(json.content ? { content: json.content.map(rename) } : {}) });
  return Slice.fromJSON(state.schema, { content: (slice.content.toJSON() as JSONContent[]).map(rename), openStart: slice.openStart, openEnd: slice.openEnd });
}

// --- the card of a number -----------------------------------------------------------------------------------------------------------------
const refDom = (view: EditorView, id: string) => [...view.dom.querySelectorAll<HTMLElement>("sup[data-footnote]")].find((ref) => ref.dataset.footnote === id) ?? null;
const noteDom = (view: EditorView, id: string) => { const at = key.getState(view.state)?.found.notes.get(id); return at ? (view.nodeDOM(at.pos) as HTMLElement | null) : null; };

/** Show where something is that was just gone to. */
function flash(dom: Element | null): void {
  dom?.scrollIntoView?.({ block: "center" });
  dom?.animate?.([{ backgroundColor: "var(--accent-soft)" }, { backgroundColor: "transparent" }], { duration: 1200, easing: "ease-out" });
}
function setFolded(view: EditorView, folded: boolean): void {
  if (Boolean(listOf(view.state.doc)?.attrs.folded) !== folded) view.dispatch(view.state.tr.setNodeAttribute(bodyEnd(view.state.doc), "folded", folded).setMeta("addToHistory", false));
}
function removeFootnote(tr: Transaction, id: string): Transaction {
  const { refs, notes } = look(tr.doc), note = notes.get(id);
  if (note && !refs.some((ref) => ref.id === id)) return notes.size > 1 ? tr.delete(note.pos, note.pos + note.node.nodeSize) : tr.delete(bodyEnd(tr.doc), tr.doc.content.size);
  for (const ref of refs.reverse()) if (ref.id === id) tr.delete(ref.pos, ref.pos + 1);
  return tr;
}

function openCard(editor: Editor, id: string, ref: HTMLElement | null, fresh = false): void {
  const { view } = editor, note = key.getState(view.state)?.found.notes.get(id);
  if (!note) return;
  // While it is written the number may be drawn anew, so it is looked up again.
  const anchor = () => (ref?.isConnected ? ref : view.isDestroyed ? null : refDom(view, id));
  const written = () => { const at = key.getState(view.state)?.found.notes.get(id); return at ? editor.markdown!.serialize({ type: "doc", content: (at.node.toJSON() as JSONContent).content }).trim() : ""; };
  const place = () => key.getState(view.state)?.found.refs.find((one) => (anchor() ? view.posAtDOM(anchor()!, 0) === one.pos : one.id === id) && one.id === id)?.pos;
  openFootnoteCard(view.dom.ownerDocument, {
    anchor, fresh, number: (anchor()?.dataset.n) ?? "", text: written(),
    shown: () => {
      const words = view.dom.ownerDocument.createElement("div"), body = noteDom(view, id)?.querySelector<HTMLElement>(".comet-footnote-body");
      if (body) words.append(...[...body.childNodes].map((child) => child.cloneNode(true)));
      // A link is followed by the app, which knows how: the press goes to the same link in the list.
      words.addEventListener("click", (event) => {
        const link = event.target instanceof Element ? event.target.closest("a") : null;
        if (!link || !body) return;
        event.preventDefault();
        const same = body.querySelectorAll("a")[[...words.querySelectorAll("a")].indexOf(link)];
        closeFootnoteCard();
        same?.dispatchEvent(new (view.dom.ownerDocument.defaultView!.MouseEvent)("click", { bubbles: true, cancelable: true, ctrlKey: event.ctrlKey, metaKey: event.metaKey }));
      });
      return words;
    },
    list: () => {
      setFolded(view, false);
      const at = key.getState(view.state)?.found.notes.get(id);
      if (at && view.editable) { view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos + at.node.nodeSize - 1), -1))); view.focus(); }
      flash(noteDom(view, id));
    },
    ...(editor.isEditable ? {
      change: (text: string) => {
        const at = key.getState(view.state)?.found.notes.get(id);
        if (!at) return;
        const { schema } = view.state, blocks = readNote(editor, text).map((node) => schema.nodeFromJSON(node));
        view.dispatch(view.state.tr.replaceWith(at.pos + 1, at.pos + at.node.nodeSize - 1, blocks.length ? blocks : [schema.nodes.paragraph.create()]));
      },
      remove: () => { if (!view.isDestroyed) view.dispatch(removeFootnote(view.state.tr, id)); },
      back: () => { const at = place(); if (at !== undefined) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at + 1))); view.focus(); },
    } : {}),
  });
}

/** Whether a number can stand here: behind words, and not in code or in the list itself. */
function canStand(state: EditorState, pos: number): boolean {
  const $at = state.doc.resolve(pos), { footnoteRef } = state.schema.nodes;
  return !!footnoteRef && $at.parent.isTextblock && pos <= bodyEnd(state.doc) && $at.parent.canReplaceWith($at.index(), $at.index(), footnoteRef);
}
/** Put a footnote behind what is selected, or where the caret is, and write it. */
export function addFootnote(editor: Editor): boolean {
  const { state, view } = editor, { selection } = state, { $to } = selection;
  let at = selection.to;
  if (!selection.empty && $to.parent.isTextblock) at -= /\s*$/.exec($to.parent.textBetween(selection.$from.sameParent($to) ? selection.$from.parentOffset : 0, $to.parentOffset, "", "\ufffc"))![0].length;
  if (!canStand(state, at)) return false;
  const { notes, order } = key.getState(state)!.found, id = freshFootnote([...notes.keys(), ...order]);
  const tr = closeHistory(state.tr).insert(at, state.schema.nodes.footnoteRef.create({ id }));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)));
  openCard(editor, id, refDom(view, id), true);
  return true;
}

// --- the nodes ------------------------------------------------------------------------------------------------------------------------------
/** The text, and the footnotes under it when there are any. */
const CometDocument = Node.create({ name: "doc", topNode: true, content: "block+ footnotes?", renderMarkdown: (node, h) => (node.content ? h.renderChildren(node.content, "\n\n") : "") });

const FootnoteRef = Node.create({
  name: "footnoteRef",
  group: "inline", inline: true, atom: true, selectable: false,
  addAttributes: () => ({ id: { default: "1", parseHTML: (element) => element.getAttribute("data-footnote"), renderHTML: ({ id }) => ({ "data-footnote": id }) } }),
  parseHTML: () => [{ tag: "sup[data-footnote]" }],
  renderHTML: ({ HTMLAttributes }) => ["sup", { ...HTMLAttributes, class: "comet-footnote-ref" }],
  markdownTokenizer: {
    name: "footnoteRef", level: "inline",
    start: (src: string) => src.indexOf("[^"),
    tokenize(src) {
      const hit = FOOTNOTE_REF.exec(src);
      return hit && !hit.index && known.has(hit[1]) ? { type: "footnoteRef", raw: hit[0], id: hit[1] } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("footnoteRef", { id: token.id }),
  renderMarkdown: (node) => `[^${node.attrs?.id}]`,
  addKeyboardShortcuts() {
    const drop = (way: -1 | 1) => () => {
      const { state, view } = this.editor, { $from, empty } = state.selection;
      if (!empty) return false;
      // An emptied note goes, with its number, and writing goes on where that was.
      const item = $from.depth > 1 ? $from.node(-1) : null;
      if (way < 0 && item?.type.name === "footnote" && !item.textContent && item.childCount === 1) {
        const id = String(item.attrs.id), ref = look(state.doc).refs.find((one) => one.id === id), tr = removeFootnote(closeHistory(state.tr), id);
        view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(ref ? ref.pos : bodyEnd(tr.doc)), -1)).scrollIntoView());
        return true;
      }
      if ((way < 0 ? $from.nodeBefore : $from.nodeAfter)?.type !== this.type) return false;
      view.dispatch(state.tr.delete(Math.min($from.pos, $from.pos + way), Math.max($from.pos, $from.pos + way)).scrollIntoView());
      return true;
    };
    return { Backspace: drop(-1), Delete: drop(1), "Mod-Alt-f": () => addFootnote(this.editor) };
  },
  addInputRules() {
    return [new InputRule({
      // `[^1]` as it is in a file. Other words between the brackets are left alone: `[^a-z]` is something else.
      find: /\[\^(\d{1,4})\]$/,
      handler: ({ state, range, match }) => {
        const { tr } = state, id = match[1], old = key.getState(state)?.found.notes.has(id);
        if (!canStand(state, range.from)) return null;
        tr.replaceWith(range.from, range.to, this.type.create({ id }));
        if (!old) setTimeout(() => { if (!this.editor.isDestroyed) openCard(this.editor, id, refDom(this.editor.view, id), true); });
      },
    })];
  },
  addProseMirrorPlugins() {
    const { editor } = this;
    const state = (doc: ProseMirrorNode) => { const found = look(doc); return { found, drawn: found.refs.length || found.notes.size ? draw(doc, found) : DecorationSet.empty }; };
    return [new Plugin({
      key,
      state: { init: (_config, { doc }) => state(doc), apply: (tr, old) => (tr.docChanged ? state(tr.doc) : old) },
      view: () => ({ destroy: closeFootnoteCard }),
      appendTransaction: (done, before, now) => {
        const tr = done.some((one) => one.docChanged) ? settle(before, now) : null;
        if (tr) return tr;
        // The caret is never somewhere that can't be seen. Gone to, the list opens; pressed beside, writing goes on in the text.
        const { doc, selection } = now, end = bodyEnd(doc);
        if (!listOf(doc)?.attrs.folded || !(selection instanceof TextSelection) || !selection.empty || selection.head <= end) return null;
        // A text that was only just loaded nobody has gone to.
        return done.some((one) => one.getMeta("pointer") || one.getMeta("preventUpdate") !== undefined) ? now.tr.setSelection(TextSelection.near(doc.resolve(end), -1)) : now.tr.setNodeAttribute(end, "folded", false).setMeta("addToHistory", false);
      },
      props: {
        decorations: (now) => key.getState(now)?.drawn,
        transformCopied: (slice, view) => {
          const notes = key.getState(view.state)?.found.notes;
          carried = new Map();
          slice.content.descendants((node) => { const id = String(node.attrs.id), note = node.type.name === "footnoteRef" && notes?.get(id); if (note) carried.set(id, note.node.toJSON()); });
          return slice;
        },
        transformPasted: (slice, view) => bringFootnotes(view.state, slice),
        // Below the list there is only empty page, and a press there writes on in the text.
        handleClick: (view, _pos, event) => {
          const list = listOf(view.state.doc) && (view.nodeDOM(bodyEnd(view.state.doc)) as HTMLElement | null);
          if (!list || !view.editable || event.target !== view.dom || event.clientY < list.getBoundingClientRect().bottom) return false;
          view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(bodyEnd(view.state.doc)), -1)).scrollIntoView());
          return true;
        },
        handleDOMEvents: {
          mousedown: (_view, event) => { if (!(event.target instanceof Element) || !event.target.closest(".comet-footnote-ref")) return false; event.preventDefault(); return true; },
          click: (_view, event) => {
            const ref = event.target instanceof Element ? event.target.closest<HTMLElement>(".comet-footnote-ref") : null;
            if (!ref) return false;
            event.preventDefault(); event.stopPropagation();
            openCard(editor, ref.dataset.footnote ?? "", ref);
            return true;
          },
        },
      },
    })];
  },
});

const FootnoteItem = Node.create({
  name: "footnote",
  content: "block+",
  isolating: true, defining: true, selectable: false,
  addAttributes: () => ({ id: { default: "1", parseHTML: (element) => element.getAttribute("data-id"), renderHTML: ({ id }) => ({ "data-id": id }) } }),
  parseHTML: () => [{ tag: "div.comet-footnote", contentElement: ".comet-footnote-body" }],
  renderHTML: ({ HTMLAttributes }) => ["div", { ...HTMLAttributes, class: "comet-footnote" }, ["div", { class: "comet-footnote-body" }, 0]],
  addNodeView() {
    return ({ node, view }) => {
      const page = view.dom.ownerDocument, dom = page.createElement("div"), number = page.createElement("button"), contentDOM = page.createElement("div");
      let id = String(node.attrs.id);
      dom.className = "comet-footnote"; contentDOM.className = "comet-footnote-body"; number.className = "comet-footnote-number";
      dom.setAttribute("role", "listitem");
      number.type = "button"; number.contentEditable = "false"; number.title = "Back to the text"; number.setAttribute("aria-label", "Back to the text");
      number.addEventListener("mousedown", (event) => event.preventDefault());
      number.addEventListener("click", (event) => {
        event.stopPropagation();
        const at = key.getState(view.state)?.found.refs.find((ref) => ref.id === id);
        if (!at) return;
        if (view.editable) { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at.pos + 1))); view.focus(); }
        flash(refDom(view, id));
      });
      dom.append(number, contentDOM);
      return {
        dom, contentDOM,
        update: (next) => { if (next.type !== node.type) return false; id = String(next.attrs.id); return true; },
        stopEvent: (event) => event.target instanceof Element && number.contains(event.target),
        ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
      };
    };
  },
});

const FootnoteList = Node.create({
  name: "footnotes",
  content: "footnote+",
  isolating: true, defining: true, selectable: false,
  // Required, or the editor takes the list for the plain kind of block after the first one: clearing a line's format would fail.
  addAttributes: () => ({ folded: { isRequired: true, parseHTML: (element) => element.hasAttribute("data-folded"), renderHTML: ({ folded }) => (folded ? { "data-folded": "" } : {}) } }),
  parseHTML: () => [{ tag: "section.comet-footnotes" }],
  renderHTML: ({ HTMLAttributes }) => ["section", { ...HTMLAttributes, class: "comet-footnotes" }, 0],
  addNodeView() {
    return ({ node, view }) => {
      const page = view.dom.ownerDocument, dom = page.createElement("section"), head = page.createElement("button"), contentDOM = page.createElement("div");
      dom.className = "comet-footnotes"; head.className = "comet-footnotes-head"; contentDOM.className = "comet-footnotes-list";
      dom.setAttribute("aria-label", "Footnotes"); contentDOM.setAttribute("role", "list");
      head.type = "button"; head.contentEditable = "false";
      head.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg><span>Footnotes</span><small></small>';
      head.addEventListener("mousedown", (event) => event.preventDefault());
      head.addEventListener("click", (event) => { event.stopPropagation(); setFolded(view, !dom.classList.contains("is-folded")); });
      dom.append(head, contentDOM);
      const show = ({ attrs, childCount }: ProseMirrorNode) => {
        dom.classList.toggle("is-folded", Boolean(attrs.folded));
        head.title = attrs.folded ? "Show" : "Minimize"; head.setAttribute("aria-expanded", String(!attrs.folded));
        head.lastElementChild!.textContent = String(childCount);
      };
      show(node);
      return {
        dom, contentDOM,
        update: (next) => { if (next.type !== node.type) return false; show(next); return true; },
        stopEvent: (event) => event.target instanceof Element && head.contains(event.target),
        ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target),
      };
    };
  },
});

export const footnoteExtensions = [CometDocument, FootnoteRef, FootnoteItem, FootnoteList];

/** Put a file's text in where the caret is; its footnotes join those of the note. */
export function insertMarkdown(editor: Editor, markdown: string): void {
  const { content = [] } = editor.markdown!.parse(markdown), slice = Slice.fromJSON(editor.schema, { content });
  editor.commands.insertContent(content.some((node) => node.type === "footnotes") ? bringFootnotes(editor.state, slice).content.toJSON() : { type: "doc", content });
}
