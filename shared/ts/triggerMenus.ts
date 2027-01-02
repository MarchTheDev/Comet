/**
 * The `/` and `@` menus of a note, after the way AFFiNE (and every block
 * editor) does them:
 *
 * - Type `/` at the start of a line (or after a space) and a menu of blocks
 *   to turn the line into appears: headings (5 and 6 folded into their own
 *   group, as AFFiNE folds them), lists, a to-do list, a quote, a code
 *   block, a divider, a table, an equation block, media and links.
 *   Everything it inserts is ordinary Markdown — a picture from disk
 *   travels inside the file as a data address — so the note still reads
 *   anywhere.
 * - Type `@` and a menu of things to refer to appears: what the host app
 *   offers (on the desktop, the workspace's own notes and its tags; on
 *   mobile, the workspace's notes too) plus dates, which every Comet offers
 *   itself. A note becomes a Markdown link to that note; a date becomes its
 *   written-out day. Comet has no accounts and no people directory — it is
 *   a local folder, not a service — so there is no `@person` to offer, and
 *   inventing one would be a lie the file could not keep.
 *   Two tabs on top say what a chosen file becomes: a link to it, or the file
 *   itself shown in the note (a flowchart, an edgeless, a picture, a PDF...).
 *
 * Both menus are one ProseMirror plugin with a small floating DOM list. The
 * host app only supplies the `@` items; the `/` items and the dates are the
 * same everywhere a note is edited.
 */
import { Extension, type Editor } from "@tiptap/core";
import { Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { liftListItem } from "@tiptap/pm/schema-list";
import { NodeSelection, Plugin, PluginKey, TextSelection, EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { blockIcon, iconForItemId } from "./blockIcons";
import { CALLOUT_FORMS, formAt, formTabs, placeCallout, type CalloutForm } from "./calloutBlocks";
import { calloutGuess, calloutIcon, calloutOf, calloutStudio, calloutTypes, createCallout, wordOf } from "./callouts";
import { FLOWCHART_START } from "./flowchart";
import { MIND_MAP_START } from "./mindMap";
import { convertFenceRangeToCodeBlock } from "./noteExtensions";
import { addFootnote, insertMarkdown } from "./footnoteBlocks";
import { joinLists } from "./noteIndent";
import { isolateLines } from "./noteLines";
import { shownKind } from "./noteMedia";

export interface MentionItem {
  id: string;
  label: string;
  hint?: string;
  /** Link the label to this address (a note of the workspace, as a relative Markdown address). */
  href?: string;
  /** Insert this text instead of the label. */
  text?: string;
}

/** Something the host puts in from a file: a picture, a PDF, a film, music. */
export interface MediaMenuItem { id: string; label: string; hint: string; keywords: string; group: string; run: () => void }

export interface TriggerMenuOptions {
  /** The `@` items this editor can offer beyond dates: the host's notes, tags and the like. */
  getMentions?: () => MentionItem[];
  /** The host's templates, listed at the end of the `/` menu; `load` gives the Markdown. */
  getTemplates?: () => { label: string; load: () => Promise<string> }[];
  /** What the host can put in from a file. One with the id of a built-in item takes its place. */
  getMedia?: (editor: Editor) => MediaMenuItem[];
  /** No side menus: what they hold is in the list itself. A finger has no hover to open one with. */
  flat?: boolean;
}

interface MenuItem extends MentionItem {
  keywords?: string;
  /** Items that open beside this one, the way AFFiNE folds the smaller
   * headings into one row that opens to the side. */
  submenu?: MenuItem[];
  /** A one-sign drawing of the thing, shown in a tile at the item's left. */
  glyph?: string;
  /** The heading this item sits under in the `/` menu: Text, Lists, Blocks. */
  group?: string;
  /** The Markdown shortcut that does the same thing, shown at the right. */
  keys?: string;
  /** Runs after the typed `/word` is removed, in place of a built-in block action. */
  run?: () => void;
}

interface ActiveTrigger {
  kind: "slash" | "mention";
  from: number;
  to: number;
  query: string;
  items: MenuItem[];
  index: number;
  /** Who put the highlight here last: the arrow keys, or the pointer.
   * The popup needs it so a still mouse cannot steal the highlight the
   * keys just chose (scrolling the list under a resting pointer fires
   * mouseenter on whatever slides beneath it). */
  indexSource?: "keys" | "hover";
  /** The list is of callout types, and the chosen one gets this form. */
  form?: CalloutForm;
  /** Of an `@` list: whether the chosen file is shown in the note instead of linked to. Undefined where nothing can be shown. */
  show?: boolean;
}

type Opened = { from: number; kind: ActiveTrigger["kind"] | "callout"; form?: CalloutForm };

interface TriggerState {
  active: ActiveTrigger | null;
  dismissedFrom: number | null;
  /**
   * A menu opened without a typed marker: the block handle's `+` puts the
   * caret in a fresh empty block and asks for the `/` menu there. Nothing
   * is written into the note — the `/` a trigger usually leaves behind — so
   * a menu dismissed without a choice leaves an honestly empty line. The
   * phone's `[[ ]]` button asks for the `@` menu the same way.
   */
  opened: Opened | null;
}

const pluginKey = new PluginKey<TriggerState>("cometTriggerMenus");

/**
 * A button that shows the `@` menu at the caret, and takes it away when it is
 * already there. Nothing is typed into the note either way.
 */
export function toggleMentionMenu(editor: Editor): void {
  const active = pluginKey.getState(editor.state)?.active;
  editor.view.dispatch(editor.state.tr.setMeta(pluginKey, active ? { dismissedFrom: active.from } : { openMention: editor.state.selection.from }));
}

/**
 * Ask for the `/` menu at `pos` without typing anything there.
 *
 * The block handle uses it: with `tr` it joins the same transaction that
 * puts the caret in the new block, so the menu is already there by the time
 * the note is drawn.
 */
export function openSlashMenuAt(tr: Transaction, pos: number): Transaction {
  return tr.setMeta(pluginKey, { openSlash: pos });
}

const HEADING_ITEMS: MenuItem[] = [
  { id: "heading4", label: "Heading 4", hint: "Smallest heading", group: "Text", keys: "####", keywords: "h4" },
  { id: "heading5", label: "Heading 5", hint: "Smaller heading", group: "Text", keys: "#####", keywords: "h5" },
  { id: "heading6", label: "Heading 6", hint: "Smallest of all", group: "Text", keys: "######", keywords: "h6" },
];

const SLASH_ITEMS: MenuItem[] = [
  { id: "text", label: "Text", hint: "Plain paragraph", group: "Text", keywords: "paragraph plain p" },
  { id: "heading1", label: "Heading 1", hint: "Large heading", group: "Text", keys: "#", keywords: "h1 title big" },
  { id: "heading2", label: "Heading 2", hint: "Medium heading", group: "Text", keys: "##", keywords: "h2 subtitle" },
  { id: "heading3", label: "Heading 3", hint: "Small heading", group: "Text", keys: "###", keywords: "h3" },
  // The smaller three fold into one row that opens beside it, as AFFiNE
  // does: the sizes written every day stay in reach, the rest are one step
  // away and out of the way.
  { id: "headings46", label: "Headings 4–6", hint: "Smaller headings", group: "Text", keywords: "h4 h5 h6 small headings", submenu: HEADING_ITEMS },
  { id: "bullets", label: "Bulleted list", hint: "A list of points", group: "Lists", keys: "-", keywords: "bullet ul dots points" },
  { id: "numbered", label: "Numbered list", hint: "A list in order", group: "Lists", keys: "1.", keywords: "numbered ordered ol numbers" },
  { id: "task", label: "To-do list", hint: "Tickable tasks", group: "Lists", keys: "[]", keywords: "task todo checkbox checklist check" },
  { id: "quote", label: "Quote", hint: "A block quote", group: "Blocks", keys: ">", keywords: "quote blockquote cite" },
  { id: "callout", label: "Callout", hint: "Block, heading or word", group: "Blocks", keys: "[!", keywords: "callout note alert info inline" },
  { id: "footnote", label: "Footnote", hint: "A small number with a note", group: "Blocks", keys: "[^1]", keywords: "footnote note reference number source citation" },
  { id: "code", label: "Code block", hint: "Lines of code", group: "Blocks", keys: "```", keywords: "code pre snippet" },
  { id: "equation", label: "Equation", hint: "A maths block, kept as a math code block", group: "Blocks", keywords: "equation math latex formula" },
  { id: "table", label: "Table", hint: "Rows and columns", group: "Blocks", keywords: "table grid rows columns spreadsheet" },
  // AFFiNE's mind map, written on the map and kept as an outline.
  { id: "mindmap", label: "Mind map", hint: "Ideas that branch from a centre", group: "Blocks", keywords: "mindmap mind map tree outline diagram brainstorm" },
  { id: "flowchart", label: "Flowchart", hint: "Steps, questions and yes or no", group: "Blocks", keywords: "flowchart flow chart diagram steps decision question process yes no mermaid" },
  { id: "divider", label: "Divider", hint: "A horizontal rule", group: "Blocks", keys: "---", keywords: "divider rule hr separator line" },
  { id: "toc", label: "Table of contents", hint: "The note's headings, as a list", group: "Blocks", keywords: "toc contents headings index outline" },
  // The media list is gone; these two are the ones a note is written with.
  { id: "image", label: "Image", hint: "A picture from a web address", group: "Blocks", keywords: "image picture photo img media" },
  { id: "notelink", label: "Link to a note", hint: "Then pick the note, as with @", group: "Blocks", keys: "@", keywords: "note page link mention internal wikilink backlink" },
  { id: "date", label: "Today's date", hint: "The day, written out", group: "Blocks", keywords: "date today day calendar media" },
  { id: "notequal", label: "Not equal", hint: "The sign ≠", group: "Blocks", keys: "!=", keywords: "notequal unequal different is not != =/= ≠ sign symbol maths" },
];

/** A day written out the way the reader's own locale writes it. */
export function formatMentionDate(date: Date): string {
  return date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

/** The dates every Comet offers at `@`: today, tomorrow, yesterday. */
export function mentionDates(now = new Date()): MentionItem[] {
  const day = (offset: number) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const text = formatMentionDate(date);
    return text;
  };
  return [
    { id: "date:today", label: "Today", hint: day(0), text: day(0) },
    { id: "date:tomorrow", label: "Tomorrow", hint: day(1), text: day(1) },
    { id: "date:yesterday", label: "Yesterday", hint: day(-1), text: day(-1) },
  ];
}

const canShow = (item: MentionItem) => Boolean(item.href && shownKind(item.href));

function mentionsFor(query: string, supplied: MentionItem[], most = 8, show = false, days = true): MenuItem[] {
  // Only what can be shown, and the notes after what is usually wanted in one.
  if (show) supplied = supplied.filter(canShow).sort((a, b) => Number(shownKind(a.href!) === "note") - Number(shownKind(b.href!) === "note"));
  const dates = show || !days ? [] : mentionDates();
  // Accents, the two ways a Mac and a phone spell them, and curly apostrophes don't hide a file.
  const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[‘’]/g, "'").toLowerCase();
  const needle = plain(query.trim()), words = needle.split(/\s+/);
  // Every word typed, in any order.
  const matches = (item: MentionItem) => { const all = plain(`${item.label} ${item.hint ?? ""} ${item.id}`); return words.every((word) => all.includes(word)); };
  const byRelevance = (a: MentionItem, b: MentionItem) => {
    const rank = (item: MentionItem) => (plain(item.label).startsWith(needle) ? 0 : plain(item.label).includes(needle) ? 1 : 2);
    return rank(a) - rank(b);
  };
  const docs = supplied.filter(matches).sort(byRelevance);
  const when = dates.filter(matches);
  // With nothing typed yet, the dates come first: they are what `@` is usually for.
  return (needle ? [...docs, ...when] : [...when, ...docs]).slice(0, most);
}

/** The `@` list for what is typed. While it is to show files it stays open without a match, so that the choice is not lost to a typing slip. */
function mentionList(state: EditorState, query: string, supplied: MentionItem[], most: number | undefined, wanted: boolean, days = true): Pick<ActiveTrigger, "items" | "show"> | null {
  const show = state.schema.nodes.image && supplied.some(canShow) ? wanted : undefined;
  const items = mentionsFor(query, supplied, most, show, days);
  return items.length || show ? { items, show } : null;
}

/** The callout types, as rows: for `[!`, and in the `/` menu once something is typed. */
const calloutItems = (): MenuItem[] => calloutTypes().map((type) => ({ id: `callout:${type.id}`, label: type.name, hint: "Callout", group: "Callouts", keywords: `${type.id} ${type.also.join(" ")}` }));
/** The types a typed word finds, and at the end the way to a new one. */
function calloutsFor(query: string): MenuItem[] {
  const word = query.trim().toLowerCase(), id = wordOf(word);
  const items: MenuItem[] = calloutItems().filter((item) => `${item.label} ${item.keywords}`.toLowerCase().includes(word)).map((item) => ({ ...item, group: undefined, hint: undefined }));
  if (id && !calloutOf(id)) items.push({ id: `callout-new:${id}`, label: `Create “${id}”`, hint: "New type" });
  else if (!word && calloutStudio()) items.push({ id: "callout-new:", label: "New type…" });
  return items;
}
/** Drawn in the colour of the type; the colour comes from the store, where only a hex one can be. */
const itemIcon = (id: string): string => {
  const type = id.startsWith("callout:") ? calloutOf(id.slice(8)) : undefined;
  if (id.length > 12 && id.startsWith("callout-new:")) { const { icon, color } = calloutGuess(id.slice(12)); return `<span style="display:contents;color:${color}">${calloutIcon(icon)}</span>`; }
  return type ? `<span style="display:contents;color:${type.color}">${calloutIcon(type.icon)}</span>` : blockIcon(iconForItemId(id));
};

function slashFor(query: string, hasTable: boolean, extra: MenuItem[], hasNotes: boolean): MenuItem[] {
  const needle = query.trim().toLowerCase();
  return [...SLASH_ITEMS.filter((item) => !extra.some((other) => other.id === item.id)), ...extra, ...(needle.length > 1 ? calloutItems() : [])].filter((item) => (item.id !== "table" || hasTable) && (item.id !== "notelink" || hasNotes))
    .filter((item) => !needle || `${item.label} ${item.hint ?? ""} ${item.keywords ?? ""}`.toLowerCase().includes(needle));
}

/** A marker opens its menu at the start of a line, or after a space or a sign
 * — not inside a word, a date or an address (`and/or`, `12/25`, `https://`).
 * `\ufffc` stands for whatever is not text, a line break among them. */
const SLASH = /(?:^|[\s\ufffc([{}\])"'“”‘’«»,;!?–—-])(\/)([\p{L}\p{N}_-]*(?: \d)?)$/u;
/** `[!` asks for a callout type, as it is written in the file. */
const CALLOUT = /(?:^|[\s\ufffc([{"'“‘«–—-])(\[!)([\p{L}\p{N}_-]*)$/u;
/** `[[` asks for a file, as in Obsidian. */
const NAME = /\[\[([^[\]|#\n\ufffc]{0,80})$/u;
const MENTION = /(?:^|[\s\ufffc([{])(@)([^\n\ufffc@]{0,80})$/u;

/** For a host without side menus, the rows of one stand in the list itself. */
const flattened = (active: ActiveTrigger | null, flat?: boolean): ActiveTrigger | null =>
  (active && flat ? { ...active, items: active.items.flatMap((item) => item.submenu ?? [item]) } : active);

function findTrigger(state: EditorState, getMentions?: () => MentionItem[], getTemplates?: () => MenuItem[], most?: number, show = false): ActiveTrigger | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const $head = selection.$head;
  if (!$head.parent.isTextblock || $head.parent.type.spec.code) return null;
  if ($head.marks().some((mark) => mark.type.name === "code")) return null;
  const blockStart = $head.start();
  const before = $head.parent.textBetween(0, $head.parentOffset, "", "\ufffc");
  const callout = CALLOUT.exec(before);
  if (callout) {
    const query = callout[2], items = calloutsFor(query), from = $head.pos - query.length - 2;
    return items.length ? { kind: "slash", from, to: $head.pos, query, items, index: 0, form: formAt(state.doc.resolve(from)) } : null;
  }
  const name = NAME.exec(before);
  if (name) {
    const files = (getMentions?.() ?? []).filter((item) => item.href);
    const after = $head.parent.textBetween($head.parentOffset, $head.parent.content.size, "", "\ufffc");
    const closed = /^[^[\]\n\ufffc]*\]\]/.exec(after);
    // Between brackets that are closed already, a whole name is a link: nothing is asked, and nothing is cut in two.
    if (closed && (closed[0] !== "]]" || files.some((item) => item.label.toLowerCase() === name[1].trim().toLowerCase()))) return null;
    const list = mentionList(state, name[1], files, most, show, false);
    return list && { kind: "mention", from: $head.pos - name[0].length, to: $head.pos + (closed ? 2 : 0), query: name[1], ...list, index: 0 };
  }
  const match = SLASH.exec(before) ?? MENTION.exec(before);
  if (!match) return null;
  const [, marker, query] = match;
  const triggerAt = before.length - query.length - 1;
  const from = blockStart + triggerAt;
  const to = $head.pos;
  if (marker === "/") {
    const items = slashFor(query, Boolean(state.schema.nodes.table), getTemplates?.() ?? [], Boolean(getMentions));
    if (!items.length) return null;
    return { kind: "slash", from, to, query, items, index: 0 };
  }
  const list = mentionList(state, query, getMentions?.() ?? [], most, show);
  return list && { kind: "mention", from, to, query, ...list, index: 0 };
}

/**
 * The `/` menu opened by a button rather than by a typed `/`.
 *
 * It lives as long as the caret stays in the block it was opened in, and it
 * filters on whatever is typed after that place — so the menu behaves the
 * same as one summoned by typing, without leaving a `/` in the note. Moving
 * away, writing a line break, or choosing closes it.
 */
function openedTrigger(state: EditorState, opened: Opened, getTemplates?: () => MenuItem[], getMentions?: () => MentionItem[], most?: number, show = false): ActiveTrigger | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const $head = selection.$head;
  if (!$head.parent.isTextblock || $head.parent.type.spec.code) return null;
  if ($head.marks().some((mark) => mark.type.name === "code")) return null;
  const blockStart = $head.start();
  const { from } = opened;
  if (from < blockStart || from > $head.pos) return null;
  const typed = state.doc.textBetween(from, $head.pos, "\n", "\ufffc");
  // A line break ends the invitation: the writer has moved on.
  if (/\n/.test(typed) || typed.length > 60) return null;
  const query = typed.trim();
  if (opened.kind === "mention") {
    const list = mentionList(state, query, getMentions?.() ?? [], most, show);
    return list && { kind: "mention", from, to: $head.pos, query, ...list, index: 0 };
  }
  const items = opened.kind === "callout" ? calloutsFor(query) : slashFor(query, Boolean(state.schema.nodes.table), getTemplates?.() ?? [], Boolean(getMentions));
  if (!items.length) return null;
  return { kind: "slash", form: opened.form, from, to: $head.pos, query, items, index: 0 };
}

/** The templates of the host, as rows of the `/` menu. */
function templateItems(editor: Editor, list: TriggerMenuOptions["getTemplates"]): MenuItem[] {
  return (list?.() ?? []).map((template) => ({
    id: `template:${template.label}`,
    label: template.label,
    hint: "Insert this template",
    keywords: "template",
    glyph: "▤",
    group: "Templates",
    run: () => void template.load().then((markdown) => {
      if (!editor.isDestroyed) insertMarkdown(editor, markdown);
    }),
  }));
}

/**
 * The `/` menu for a host that draws it itself (the phone app, where it takes
 * the keyboard's place): the same rows, each doing what it does there, on the
 * line the caret is in.
 */
export function slashCommands(editor: Editor): { id: string; label: string; group: string; icon: string; run: () => void }[] {
  const options = editor.extensionManager.extensions.find((extension) => extension.name === "cometTriggerMenus")?.options as TriggerMenuOptions | undefined;
  return slashFor("", Boolean(editor.state.schema.nodes.table), [...(options?.getMedia?.(editor) ?? []), ...templateItems(editor, options?.getTemplates)], Boolean(options?.getMentions))
    .flatMap((item) => item.submenu ?? [item])
    .map((item) => ({
      id: item.id, label: item.label, group: item.group ?? "Blocks", icon: itemIcon(item.id),
      run: () => {
        const at = editor.state.selection.from;
        chooseItem(editor.view, { kind: "slash", from: at, to: at, query: "", items: [item], index: 0 }, item);
      },
    }));
}

// --- choosing an item -----------------------------------------------------------

function insideList({ doc }: { doc: EditorState["doc"] }, pos: number, listName: string): boolean {
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === listName) return true;
  }
  return false;
}

/** Items that write into the line instead of changing what it is. */
const IN_THE_LINE = new Set(["headings46", "link", "image", "embed", "audio", "file", "notelink", "date", "footnote", "notequal"]);

/** The line at `at` out of the list it is an item of, so that it can be something else. Says where the place is then. */
function outOfList(tr: Transaction, at: number): number {
  for (;;) {
    const $at = tr.doc.resolve(at), item = $at.depth > 1 ? $at.node(-1) : null;
    if ((item?.type.name !== "listItem" && item?.type.name !== "taskItem") || $at.index(-1)) return at;
    // The command counts on a transaction with nothing in it yet, so it gets one of its own.
    let lifted: Transaction | null = null;
    liftListItem(item.type)(EditorState.create({ doc: tr.doc, selection: TextSelection.create(tr.doc, at) }), (made) => { lifted = made; });
    const { steps, mapping } = (lifted ?? { steps: [], mapping: null }) as Pick<Transaction, "steps"> & { mapping: Transaction["mapping"] | null };
    if (!steps.length || !mapping) return at;
    for (const step of steps) tr.step(step);
    at = mapping.map(at);
  }
}

/**
 * Put a block where the line at `at` is: in its place when the line is empty,
 * under it when it has words. Something to write in always stands below: the
 * text that is there already, or a new line. Says where the block starts.
 */
function putBlock(tr: Transaction, at: number, block: ProseMirrorNode): number {
  if (!tr.doc.resolve(at).parent.content.size) at = outOfList(tr, at);
  const $at = tr.doc.resolve(at), around = $at.node(-1);
  const instead = !$at.parent.content.size && around.canReplaceWith($at.index(-1), $at.indexAfter(-1), block.type);
  const from = instead ? $at.before() : $at.after(), next = around.maybeChild($at.indexAfter(-1));
  const below = next?.isTextblock && !next.type.spec.code ? [] : [tr.doc.type.schema.nodes.paragraph.create()];
  tr.replaceWith(from, $at.after(), [block, ...below]);
  return from;
}

function chooseItem(view: EditorView, active: ActiveTrigger, item: MenuItem): boolean {
  const { state } = view;
  const schema = state.schema;
  // A menu opened by a button has nothing typed in front of it: `from` and
  // `to` are the same place, and choosing simply acts on the empty block.
  if (active.from < 0 || active.to > state.doc.content.size || active.from > active.to) return false;
  if (!state.doc.resolve(active.from).parent.isTextblock) return false;
  const tr = state.tr;
  const done = (selectionPos: number | null) => {
    if (selectionPos !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(selectionPos)));
    tr.setMeta(pluginKey, { dismissedFrom: null });
    view.dispatch(tr);
    view.focus();
    return true;
  };

  if (active.kind === "mention") {
    let text = item.text ?? item.label;
    if (!text) return false;
    if (active.show && item.href) {
      tr.delete(active.from, active.to);
      const { parent } = tr.doc.resolve(active.from), start = tr.doc.resolve(active.from).start();
      // Only spaces left: the line is an empty one, and gives up its place.
      if (parent.childCount && !parent.textBetween(0, parent.content.size, "", "\ufffc").trim()) { tr.delete(start, start + parent.content.size); active = { ...active, from: start, to: start }; }
      const alt = text.replace(/[\s[\]\\|]+/g, " ").trim(), src = item.href.replace(/\(/g, "%28").replace(/\)/g, "%29");
      const placed = putBlock(tr, isolateLines(tr, active.from, active.from).from, schema.nodes.image.create({ src, alt }));
      tr.scrollIntoView();
      return done(placed + 2);
    }
    // A menu opened by a button can stand right after a word: the link doesn't run into it.
    if (/[^\s([{]$/.test(state.doc.textBetween(state.doc.resolve(active.from).start(), active.from, "", " "))) {
      tr.insertText(" ", active.from);
      active = { ...active, from: active.from + 1, to: active.to + 1 };
    }
    const marks = item.href && schema.marks.link ? [schema.marks.link.create({ href: item.href })] : [];
    tr.replaceWith(active.from, active.to, schema.text(text, marks));
    if (item.href) tr.setMeta("preventAutolink", true);
    return done(active.from + text.length);
  }

  const typed = active;
  // A block item: take the typed `/word` away, then turn what is left of the line.
  tr.delete(active.from, active.to);
  if (item.run) {
    done(active.from);
    item.run();
    return true;
  }
  if (item.id === "footnote") {
    done(active.from);
    const editor = (view.dom as HTMLElement & { editor?: Editor }).editor;
    if (editor) addFootnote(editor);
    return true;
  }
  if (item.id.startsWith("callout:")) {
    placeCallout(tr, active.from, item.id.slice(8), active.form);
    return done(null);
  }
  if (item.id.startsWith("callout-new:")) {
    const id = item.id.slice(12);
    if (!id) { done(active.from); calloutStudio()?.(""); return true; }
    createCallout(id);
    placeCallout(tr, active.from, id, active.form);
    return done(null);
  }
  // `/callout` asks which one, in the same list as `[!`. A line with words becomes one, unless another form is chosen.
  if (item.id === "callout") {
    const line = tr.doc.resolve(active.from).parent.type.name;
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, active.from)).setMeta(pluginKey, { openCallout: active.from, form: line === "heading" ? "heading" : line === "calloutTitle" ? "word" : "block" }));
    view.focus();
    return true;
  }
  // Only the line the menu was opened on changes, not the lines above and below it.
  let at = IN_THE_LINE.has(item.id) ? active.from : isolateLines(tr, active.from, active.from).from;
  if (/^(?:text|quote|code|equation|heading\d)$/.test(item.id)) at = outOfList(tr, at);
  active = { ...active, from: at, to: at };
  const $at = tr.doc.resolve(at);
  const blockStart = $at.start();
  const blockEnd = $at.end();
  const paragraphType = schema.nodes.paragraph;
  const afterBlock = blockEnd + 1;

  /** Lists of a kind that now stand side by side are one. */
  const joined = (caret: number) => {
    const steps = tr.steps.length, $in = tr.doc.resolve(caret);
    joinLists(tr, $in.after(-2));
    joinLists(tr, $in.before(-2));
    return tr.mapping.slice(steps).map(caret);
  };
  const wrapIn = (listName: string, itemName: string) => {
    const listType = schema.nodes[listName];
    const itemType = schema.nodes[itemName];
    if (!listType || !itemType) return at;
    if ($at.depth > 2 && !$at.index(-1) && /^(?:list|task)Item$/.test($at.node(-1).type.name)) {
      // A line of another kind of list: only this item changes, and the list goes on around it.
      const list = $at.node(-2), index = $at.index(-2);
      if (list.type === listType) return at;
      const some = (from: number, to: number, attrs = list.attrs) => (from < to ? [list.type.create(attrs, Array.from({ length: to - from }, (_, item) => list.child(from + item)))] : []);
      const above = some(0, index), item = listType.create(null, itemType.create(null, $at.node(-1).content));
      const below = some(index + 1, list.childCount, "start" in list.attrs ? { ...list.attrs, start: (Number(list.attrs.start) || 1) + index } : list.attrs);
      const start = $at.before(-2) + (above[0]?.nodeSize ?? 0);
      tr.replaceWith($at.before(-2), $at.after(-2), [...above, item, ...below]);
      return joined(start + 3 + $at.parentOffset);
    }
    const from = at;
    try {
      // An item holds text, so a heading becomes that first.
      if (tr.doc.resolve(from).parent.type !== paragraphType) tr.setBlockType(from, from, paragraphType);
      tr.wrap(tr.doc.resolve(from).blockRange()!, [{ type: listType }, { type: itemType }]);
    } catch {
      return from;
    }
    return joined(from + 2);
  };

  switch (item.id) {
    case "text":
      if (paragraphType && !$at.parent.type.spec.code) tr.setBlockType(blockStart, blockEnd, paragraphType);
      return done(active.from);
    // A row that only opens the smaller headings: nothing to apply.
    case "headings46":
      return done(active.from);
    case "heading1":
    case "heading2":
    case "heading3":
    case "heading4":
    case "heading5":
    case "heading6": {
      const heading = schema.nodes.heading;
      if (!heading) return done(active.from);
      tr.setBlockType(blockStart, blockEnd, heading, { level: Number(item.id.slice(-1)) });
      return done(active.from);
    }
    case "bullets":
      return done(wrapIn("bulletList", "listItem"));
    case "numbered":
      return done(wrapIn("orderedList", "listItem"));
    case "task":
      return done(wrapIn("taskList", "taskItem"));
    case "quote": {
      const quote = schema.nodes.blockquote;
      if (!quote || insideList(tr, active.from, "blockquote")) return done(active.from);
      try {
        tr.wrap(tr.doc.resolve(blockStart).blockRange(tr.doc.resolve(blockEnd))!, [{ type: quote }]);
        return done(active.from + 1);
      } catch {
        return done(active.from);
      }
    }
    case "code":
    case "equation": {
      const codeBlock = schema.nodes.codeBlock;
      if (!codeBlock) return done(active.from);
      // On an empty line it is what three backticks make of it, in a list too.
      if (item.id === "code" && blockEnd === blockStart) {
        const fresh = state.tr;
        if (convertFenceRangeToCodeBlock(state, fresh, typed.from, typed.to, null, codeBlock)) {
          view.dispatch(fresh.setMeta(pluginKey, { dismissedFrom: null }).scrollIntoView());
          view.focus();
          return true;
        }
      }
      const sample = item.id === "equation" && blockEnd === blockStart ? "E = mc^2" : "";
      if (sample) tr.insertText(sample, blockStart);
      const end = blockEnd + sample.length;
      tr.setBlockType(blockStart, end, codeBlock, { language: item.id === "equation" ? "math" : null });
      // The sample is there to be typed over; words of one's own are not.
      tr.setSelection(TextSelection.create(tr.doc, sample ? blockStart : end, end));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      view.focus();
      return true;
    }
    case "divider": {
      const rule = schema.nodes.horizontalRule;
      if (!rule || !paragraphType) return done(active.from);
      return done(putBlock(tr, at, rule.create()) + 2);
    }
    case "mindmap":
    case "flowchart": {
      const map = item.id === "mindmap" ? schema.nodes.mindMap : schema.nodes.flowchart;
      if (!map || !paragraphType) return done(active.from);
      const placed = putBlock(tr, at, map.create(null, schema.text(item.id === "mindmap" ? MIND_MAP_START : FLOWCHART_START)));
      tr.setSelection(NodeSelection.create(tr.doc, placed));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      // The new one is ready to be written: its centre, or its first step, is the first thing typed.
      (view.nodeDOM(placed) as HTMLElement | null)?.querySelector<HTMLElement>("[data-mindmap-card]")?.focus();
      return true;
    }
    case "table": {
      const table = schema.nodes.table;
      const row = schema.nodes.tableRow;
      const header = schema.nodes.tableHeader;
      const cell = schema.nodes.tableCell;
      if (!table || !row || !header || !cell || !paragraphType) return done(active.from);
      const makeCell = (type: typeof header | typeof cell) => type.create(null, paragraphType.create());
      const makeRow = (type: typeof header | typeof cell) => row.create(null, [makeCell(type), makeCell(type), makeCell(type)]);
      return done(putBlock(tr, at, table.create(null, [makeRow(header), makeRow(cell), makeRow(cell)])) + 3);
    }
    case "link": {
      const label = "link text";
      const linkMark = schema.marks.link;
      const textNode = linkMark ? schema.text(label, [linkMark.create({ href: "https://example.com" })]) : schema.text(label);
      tr.replaceWith(active.from, active.to, textNode);
      tr.setSelection(TextSelection.create(tr.doc, active.from, active.from + label.length));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      view.focus();
      return true;
    }
    case "image": {
      const image = schema.nodes.image;
      if (!image || !paragraphType) return done(active.from);
      // AFFiNE puts a picture of your own in the note first and asks for an
      // address second, so this opens the file picker: the picture travels
      // inside the note file itself, as a data address. Cancelling simply
      // leaves the block empty, its `/image` taken away.
      const doc = view.dom.ownerDocument;
      const win = doc.defaultView;
      const picker = doc.createElement("input");
      picker.type = "file";
      picker.accept = "image/png,image/jpeg,image/gif,image/webp";
      picker.hidden = true;
      picker.addEventListener("change", () => {
        const file = picker.files?.[0];
        picker.remove();
        if (!file || !win) return;
        const reader = new win.FileReader();
        reader.onload = () => {
          const src = typeof reader.result === "string" ? reader.result : "";
          if (!src || view.isDestroyed) return;
          const insert = view.state.tr, caret = insert.selection.from;
          if (!insert.doc.resolve(caret).parent.isTextblock) return;
          const placed = putBlock(insert, isolateLines(insert, caret, caret).from, image.create({ src, alt: file.name.replace(/\.[^.]+$/, "") }));
          insert.setSelection(TextSelection.near(insert.doc.resolve(placed + 2)));
          view.dispatch(insert);
          view.focus();
        };
        reader.readAsDataURL(file);
      });
      doc.body.appendChild(picker);
      picker.click();
      return done(active.from);
    }
    case "embed": {
      const url = "https://www.youtube.com/watch?v=";
      tr.replaceWith(active.from, active.to, schema.text(url));
      // The address arrives selected: typing the real one replaces it, the
      // way the bookmark item behaves.
      tr.setSelection(TextSelection.create(tr.doc, active.from, active.from + url.length));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      view.focus();
      return true;
    }
    case "audio": {
      const url = "https://example.com/audio.mp3";
      tr.replaceWith(active.from, active.to, schema.text(url));
      tr.setSelection(TextSelection.create(tr.doc, active.from, active.from + url.length));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      view.focus();
      return true;
    }
    case "file": {
      // A file of this computer, kept honest as what the note can hold: a
      // link whose address is the file's `file:` place. It arrives as a
      // placeholder to overwrite — type or paste the real path over the
      // selected words, then it opens in the file manager like any typed
      // path. (A file picker would only give the name, never the place.)
      const label = "the file";
      const href = "file:///path/to/the-file";
      const linkMark = schema.marks.link;
      const textNode = linkMark ? schema.text(label, [linkMark.create({ href })]) : schema.text(label);
      tr.replaceWith(active.from, active.to, textNode);
      tr.setSelection(TextSelection.create(tr.doc, active.from, active.from + label.length));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      view.focus();
      return true;
    }
    case "bookmark": {
      if (!paragraphType) return done(active.from);
      const url = "https://example.com";
      const linkMark = schema.marks.link;
      const linked = linkMark ? schema.text(url, [linkMark.create({ href: url })]) : schema.text(url);
      tr.insert(afterBlock, Fragment.fromArray([paragraphType.create(null, linked)]));
      tr.setSelection(TextSelection.create(tr.doc, afterBlock + 1, afterBlock + 1 + url.length));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      view.focus();
      return true;
    }
    case "notelink": {
      // Hand over to the @ menu at the same spot, with nothing typed.
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, active.from)).setMeta(pluginKey, { openMention: active.from }));
      view.focus();
      return true;
    }
    case "date": {
      const text = formatMentionDate(new Date());
      tr.replaceWith(active.from, active.to, schema.text(text));
      return done(active.from + text.length);
    }
    case "notequal":
      tr.replaceWith(active.from, active.to, schema.text("≠"));
      return done(active.from + 1);
    case "toc": {
      if (!paragraphType) return done(active.from);
      const titles: string[] = [];
      state.doc.descendants((node) => {
        if (node.type.name === "heading") {
          const title = node.textContent.trim();
          if (title) titles.push(title);
        }
      });
      // A contents list, not three loose lines: one bullet per heading, so it
      // reads as a list and stays a list when the file is opened elsewhere.
      // The levels are kept as indentation in the words themselves, which is
      // what a Markdown list can carry without a block of its own.
      const bullet = schema.nodes.bulletList, item = schema.nodes.listItem;
      if (titles.length && bullet && item) {
        const entries = titles.map((title) => item.create(null, paragraphType.create(null, schema.text(title))));
        tr.replaceWith(blockStart, blockEnd + 1, bullet.create(null, Fragment.fromArray(entries)));
        return done(blockStart + 1);
      }
      const lines = titles.length ? titles : ["No headings in this note yet"];
      tr.replaceWith(blockStart, blockEnd + 1, Fragment.fromArray(lines.map((title) => paragraphType.create(null, schema.text(title)))));
      return done(blockStart + 1);
    }
    default:
      return done(active.from);
  }
}

// --- the floating list ------------------------------------------------------------

/** The picture of an `@` item: a day, or the kind of file it is. A tag has its sign instead. */
const mentionIcon = (item: MenuItem): string | null => (item.id.startsWith("date:") ? blockIcon("date") : item.href ? blockIcon(iconForItemId(shownKind(item.href) ?? "file")) : null);

/** What a chosen file becomes. */
function showTabs(page: Document, on: boolean, pick: (show: boolean) => void): HTMLElement {
  const tabs = page.createElement("div");
  tabs.className = "comet-callout-forms is-two"; tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "What the file becomes"); tabs.title = "Tab goes to the other one";
  for (const [words, show] of [["Link", false], ["Show in note", true]] as const) {
    const button = page.createElement("button");
    button.type = "button"; button.textContent = words; button.setAttribute("aria-pressed", String(show === on));
    button.addEventListener("click", (event) => { event.stopPropagation(); pick(show); });
    tabs.append(button);
  }
  return tabs;
}

/** The menu on screen, so a key press can open the side menu of a row. There
 * is one at a time: a menu belongs to the editor being written in. */
let activePopup: TriggerPopup | null = null;

class TriggerPopup {
  private dom: HTMLDivElement | null = null;
  private signature = "";
  /** The side menu of a row that has one, and which row it belongs to. */
  private flyout: HTMLDivElement | null = null;
  private flyoutIndex = -1;
  private flyoutTimer = 0;
  private view: EditorView;
  /** Where the pointer rested when the arrow keys last moved the
   * highlight, and whether it has truly travelled since. Hovering syncs
   * the highlight only after real travel: without this, pressing ↓
   * scrolled the list under a resting mouse, the newly-entered row stole
   * the highlight back, and the menu appeared to follow the mouse
   * instead of the keys. */
  private lastMouse: { x: number; y: number } | null = null;
  private keysPoint: { x: number; y: number } | null = null;
  private mouseTravelled = false;

  constructor(view: EditorView) {
    this.view = view;
  }

  update(active: ActiveTrigger | null) {
    if (!active || (!active.items.length && !active.show)) {
      this.destroy();
      return;
    }
    if (!this.dom) {
      const dom = this.ownerDocument().createElement("div");
      dom.className = "comet-trigger-menu";
      dom.setAttribute("role", "listbox");
      dom.setAttribute("aria-label", active.kind === "slash" ? "Insert a block" : "Insert a link, mention or date");
      dom.addEventListener("mousedown", (event) => {
        // The words keep the focus whatever is pressed here: losing it closes the menu.
        event.preventDefault();
        const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-index]") : null;
        if (!button) return;
        const state = triggerState(this.view.state);
        const current = state?.active;
        const index = Number(button.dataset.index);
        const item = current?.items[index];
        if (current && item) chooseItem(this.view, current, item);
      });
      dom.addEventListener("mousemove", (event) => {
        this.lastMouse = { x: event.clientX, y: event.clientY };
        if (this.keysPoint) {
          const dx = event.clientX - this.keysPoint.x;
          const dy = event.clientY - this.keysPoint.y;
          if (dx * dx + dy * dy > 36) this.mouseTravelled = true;
        }
      });
      // Leaving the whole menu takes the side menu with it — but only after a
      // moment, so the pointer has time to cross the gap between the row and
      // the panel beside it.
      dom.addEventListener("mouseleave", () => this.closeFlyoutSoon());
      this.ownerDocument().body.appendChild(dom);
      this.dom = dom;
      this.signature = "";
    }
    if (active.indexSource === "keys" && this.lastMouse) {
      this.keysPoint = { ...this.lastMouse };
      this.mouseTravelled = false;
    }
    const signature = `${active.kind}:${active.from}:${active.query}:${active.form}:${active.show}:${active.items.map((i) => i.id).join(",")}`;
    this.dom.classList.toggle("is-slash", active.kind === "slash");
    if (signature !== this.signature) {
      this.signature = signature;
      this.render(active);
    } else this.highlight(active);
    this.place(active);
  }

  private ownerDocument(): Document {
    return this.view.dom.ownerDocument;
  }

  private render(active: ActiveTrigger) {
    const dom = this.dom;
    if (!dom) return;
    this.closeFlyout();
    dom.replaceChildren();
    // One clean list, after the way AFFiNE draws it: a small sign at the
    // left, the name, and the shortcut or a hint of what it does at the
    // right, under quiet group headings (Lists, Media, More headings…).
    // Typing filters; the arrows move; Enter (or Tab, or a click)
    // chooses. Nothing else competes with the words being written.
    let lastGroup = "";
    if (active.form) {
      dom.append(formTabs(this.ownerDocument(), active.form, (form) => { this.view.dispatch(this.view.state.tr.setMeta(pluginKey, { form })); }));
      dom.lastElementChild!.setAttribute("title", "Tab goes to the next one");
    }
    if (active.show !== undefined) dom.append(showTabs(this.ownerDocument(), active.show, (show) => { this.view.dispatch(this.view.state.tr.setMeta(pluginKey, { show })); }));
    if (!active.items.length) dom.append(Object.assign(this.ownerDocument().createElement("p"), { className: "comet-trigger-none", textContent: "No file that can be shown has this name" }));
    active.items.forEach((item, index) => {
      if (active.kind === "slash" && item.group && item.group !== lastGroup) {
        const group = this.ownerDocument().createElement("div");
        group.className = "comet-trigger-group";
        group.textContent = item.group;
        dom.appendChild(group);
      }
      if (item.group) lastGroup = item.group;
      const button = this.ownerDocument().createElement("button");
      button.type = "button";
      button.className = index === active.index ? "comet-trigger-item is-active" : "comet-trigger-item";
      button.dataset.index = String(index);
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === active.index));
      button.addEventListener("mouseenter", () => {
        // The keys chose last and the mouse has not really moved since:
        // this enter is the list scrolling under a resting pointer, not
        // the writer reaching for this row. Leave the highlight alone.
        if (this.keysPoint && !this.mouseTravelled) return;
        const current = triggerState(this.view.state)?.active;
        if (current && current.from === active.from && current.index !== index) {
          this.view.dispatch(this.view.state.tr.setMeta(pluginKey, { index }));
        }
      });
      const icon = this.ownerDocument().createElement("span");
      const drawn = active.kind === "slash" ? itemIcon(item.id) : mentionIcon(item);
      icon.className = drawn ? "comet-trigger-icon is-drawn" : "comet-trigger-icon";
      // The `/` menu's blocks are drawn (shared/ts/blockIcons.ts): the same
      // pictures as the menu behind a block's line and the Turn into list in
      // the selection bar.
      if (drawn) icon.innerHTML = drawn;
      else icon.textContent = "#";
      button.appendChild(icon);
      const label = this.ownerDocument().createElement("span");
      label.className = "comet-trigger-label";
      label.textContent = item.label;
      button.appendChild(label);
      const side = item.keys ?? item.hint;
      if (side) {
        const note = this.ownerDocument().createElement("span");
        note.className = item.keys ? "comet-trigger-hint is-keys" : "comet-trigger-hint";
        note.textContent = side;
        button.appendChild(note);
      }
      if (item.submenu?.length) {
        button.classList.add("has-submenu");
        const chevron = this.ownerDocument().createElement("span");
        chevron.className = "comet-trigger-chevron";
        chevron.setAttribute("aria-hidden", "true");
        chevron.textContent = "›";
        button.appendChild(chevron);
        // The pointer opens it where it stands; a click opens it too, and
        // nothing is chosen until one of its own rows is pressed.
        button.addEventListener("mouseenter", () => this.showFlyout(active, index));
        button.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); this.showFlyout(active, index); });
      } else {
        button.addEventListener("mouseenter", () => this.closeFlyout());
      }
      dom.appendChild(button);
    });
    this.highlight(active);
  }

  /** Only the highlight moves: drawing the rows again would take them from under the pointer. */
  private highlight(active: ActiveTrigger) {
    if (this.flyout && this.flyoutIndex !== active.index) this.closeFlyout();
    this.dom?.querySelectorAll<HTMLElement>("[data-index]").forEach((row) => {
      const on = Number(row.dataset.index) === active.index;
      row.classList.toggle("is-active", on);
      row.setAttribute("aria-selected", String(on));
      // Guarded: a list that is not laid out (a document without a screen) has nothing to scroll.
      if (on && active.indexSource !== "hover") row.scrollIntoView?.({ block: "nearest" });
    });
  }

  /**
   * The side menu of a row, opened beside the menu itself.
   *
   * It is a panel of its own on the page, not a child of the menu: a menu
   * that scrolls would clip it, and a menu drawn a moment ago is not always
   * the thing on top, so a child could sit under the rows that summoned it
   * and take no presses at all. Beside it, above everything, it is pressable.
   */
  showFlyout(active: ActiveTrigger, index: number): void {
    const item = active.items[index];
    const dom = this.dom;
    if (!item?.submenu?.length || !dom) return;
    if (this.flyout && this.flyoutIndex === index) return;
    this.closeFlyout();
    const current = triggerState(this.view.state)?.active;
    if (!current) return;
    const doc = this.ownerDocument();
    const row = dom.querySelector<HTMLElement>(`[data-index="${index}"]`);
    const menuBox = dom.getBoundingClientRect();
    const rowBox = row?.getBoundingClientRect() ?? menuBox;
    const scale = Number(doc.documentElement.style.zoom) || 1;
    const view = doc.defaultView;
    const flyout = doc.createElement("div");
    flyout.className = "comet-trigger-submenu";
    flyout.setAttribute("role", "menu");
    flyout.setAttribute("aria-label", item.label);
    for (const child of item.submenu) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "comet-trigger-item";
      button.setAttribute("role", "menuitem");
      const icon = doc.createElement("span");
      icon.className = "comet-trigger-icon is-drawn";
      icon.innerHTML = blockIcon(iconForItemId(child.id));
      const label = doc.createElement("span");
      label.className = "comet-trigger-label";
      label.textContent = child.label;
      button.append(icon, label);
      if (child.keys) {
        const keys = doc.createElement("span");
        keys.className = "comet-trigger-hint is-keys";
        keys.textContent = child.keys;
        button.appendChild(keys);
      }
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.closeFlyout();
        chooseItem(this.view, current, child);
      });
      flyout.appendChild(button);
    }
    flyout.addEventListener("mouseenter", () => this.holdFlyout());
    flyout.addEventListener("mouseleave", () => this.closeFlyoutSoon());
    doc.body.appendChild(flyout);
    const width = flyout.getBoundingClientRect().width || 200;
    const room = (view?.innerWidth ?? 1024) / scale - menuBox.right / scale;
    const toLeft = room < width + 16;
    flyout.style.top = `${Math.max(8, rowBox.top / scale - 6)}px`;
    flyout.style.left = toLeft
      ? `${Math.max(8, menuBox.left / scale - width - 4)}px`
      : `${menuBox.right / scale - 4}px`;
    this.flyout = flyout;
    this.flyoutIndex = index;
  }

  /** Keep the side menu while the pointer is on it. */
  private holdFlyout(): void {
    if (this.flyoutTimer) {
      this.ownerDocument().defaultView?.clearTimeout(this.flyoutTimer);
      this.flyoutTimer = 0;
    }
  }

  /** Take the side menu away once the pointer has had time to reach it. */
  private closeFlyoutSoon(): void {
    if (!this.flyout) return;
    this.holdFlyout();
    const win = this.ownerDocument().defaultView;
    if (!win) { this.closeFlyout(); return; }
    this.flyoutTimer = win.setTimeout(() => {
      this.flyoutTimer = 0;
      this.closeFlyout();
    }, 140);
  }

  /** Whether a side menu is open for this row. */
  hasFlyout(index: number): boolean {
    return Boolean(this.flyout) && this.flyoutIndex === index;
  }

  closeFlyout(): void {
    this.holdFlyout();
    this.flyout?.remove();
    this.flyout = null;
    this.flyoutIndex = -1;
  }

  private place(active: ActiveTrigger) {
    const dom = this.dom;
    if (!dom) return;
    let coords: { left: number; top: number; bottom: number } | null = null;
    try {
      coords = this.view.coordsAtPos(active.from);
    } catch {
      coords = null;
    }
    if (!coords) return;
    const scale = Number(this.ownerDocument().documentElement.style.zoom) || 1;
    const width = dom.offsetWidth || 320;
    const height = dom.offsetHeight || 260;
    // The window this editor lives in, asked of the document rather than named,
    // so the shared code never reaches for a page of its own.
    const view = this.ownerDocument().defaultView;
    const innerWidth = view?.innerWidth ?? 1024;
    // Over an iPhone's keyboard the window reaches further than can be seen.
    const innerHeight = view?.visualViewport?.height ?? view?.innerHeight ?? 768;
    const left = Math.max(8, Math.min(coords.left, innerWidth - width * scale - 8)) / scale;
    let top = (coords.bottom + 6) / scale;
    if ((coords.bottom + 6 + height * scale) > innerHeight - 8) top = Math.max(8 / scale, (coords.top - height * scale - 6) / scale);
    dom.style.left = `${left}px`;
    dom.style.top = `${top}px`;
  }

  destroy() {
    this.closeFlyout();
    this.dom?.remove();
    this.dom = null;
    this.signature = "";
    this.keysPoint = null;
    this.mouseTravelled = false;
  }
}

function triggerState(state: EditorState): TriggerState | undefined {
  return pluginKey.getState(state);
}

export const CometTriggerMenus = Extension.create<TriggerMenuOptions>({
  name: "cometTriggerMenus",
  // After the typing guards, before anything else reads the same keys.
  priority: 950,
  addOptions() {
    return { getMentions: undefined, getTemplates: undefined, getMedia: undefined, flat: false };
  },
  addProseMirrorPlugins() {
    const getMentions = this.options.getMentions;
    const editor = this.editor;
    const listTemplates = this.options.getTemplates, listMedia = this.options.getMedia;
    const getTemplates = (): MenuItem[] => [...(listMedia?.(editor) ?? []), ...templateItems(editor, listTemplates)];
    const flat = this.options.flat;
    // A list that a finger scrolls holds far more than one that is stepped through with the arrow keys.
    const most = flat ? 100 : 8;
    const find = (state: EditorState, show?: boolean) => flattened(findTrigger(state, getMentions, getTemplates, most, show), flat);
    const openedAt = (state: EditorState, opened: Opened, show?: boolean) => flattened(openedTrigger(state, opened, getTemplates, getMentions, most, show), flat);
    return [
      new Plugin<TriggerState>({
        key: pluginKey,
        state: {
          init: (): TriggerState => ({ active: null, dismissedFrom: null, opened: null }),
          apply(tr: Transaction, prev: TriggerState, _oldState: EditorState, newState: EditorState) {
            const meta = tr.getMeta(pluginKey) as { index?: number; source?: "keys" | "hover"; dismissedFrom?: number | null; openSlash?: number; openMention?: number; openCallout?: number; form?: CalloutForm; show?: boolean } | undefined;
            if (meta && typeof meta === "object" && "dismissedFrom" in meta) {
              if (meta.dismissedFrom === null) return { active: find(newState), dismissedFrom: null, opened: null };
              return { active: null, dismissedFrom: meta.dismissedFrom ?? null, opened: null };
            }
            const asked = meta?.openSlash ?? meta?.openMention ?? meta?.openCallout;
            if (typeof asked === "number") {
              const opened: Opened = { from: asked, form: meta?.form, kind: meta?.openCallout !== undefined ? "callout" : meta?.openSlash === undefined ? "mention" : "slash" };
              return { active: openedAt(newState, opened), dismissedFrom: null, opened };
            }
            // A menu opened by a button stays while the caret stays with it.
            const show = meta?.show ?? prev.active?.show;
            const kept = prev.opened ? openedAt(newState, prev.opened, show) : null;
            const opened = kept ? prev.opened : null;
            let active = kept ?? find(newState, show);
            // Only writing opens a menu. Text that arrives from another device, or a caret put beside a sign, doesn't.
            if (active && !kept && active.from !== prev.active?.from && active.from !== prev.dismissedFrom && (!tr.docChanged || tr.getMeta("preventUpdate"))) active = null;
            // The form that was chosen stays while the word is typed.
            if (active?.form && prev.active?.form && prev.active.from === active.from) active.form = meta?.form ?? prev.active.form;
            if (prev.dismissedFrom !== null) {
              if (!active) return { active: null, dismissedFrom: null, opened: null };
              if (active.from === prev.dismissedFrom) return { active: null, dismissedFrom: prev.dismissedFrom, opened };
              return { active, dismissedFrom: null, opened };
            }
            if (meta && typeof meta.index === "number" && prev.active && active && prev.active.from === active.from) {
              return { active: { ...active, index: Math.max(0, Math.min(meta.index, active.items.length - 1)), indexSource: meta.source ?? "hover" }, dismissedFrom: null, opened };
            }
            if (active && prev.active && prev.active.from === active.from && prev.active.kind === active.kind) {
              return { active: { ...active, index: Math.max(0, Math.min(prev.active.index, active.items.length - 1)) }, dismissedFrom: null, opened };
            }
            return { active, dismissedFrom: null, opened };
          },
        },
        props: {
          handleKeyDown(view, event) {
            const current = triggerState(view.state)?.active;
            if (!current) return false;
            // Nothing found to show: the tabs can still be changed, and every other key is the note's.
            if (!current.items.length && event.key !== "Tab" && event.key !== "Escape") return false;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = event.key === "ArrowDown"
                ? (current.index + 1) % current.items.length
                : (current.index - 1 + current.items.length) % current.items.length;
              view.dispatch(view.state.tr.setMeta(pluginKey, { index: next, source: "keys" as const }));
              return true;
            }
            if (current.form && event.key === "Tab") {
              event.preventDefault();
              const forms = Object.keys(CALLOUT_FORMS) as CalloutForm[], step = event.shiftKey ? forms.length - 1 : 1;
              view.dispatch(view.state.tr.setMeta(pluginKey, { form: forms[(forms.indexOf(current.form) + step) % forms.length] }));
              return true;
            }
            if (current.show !== undefined && event.key === "Tab") {
              event.preventDefault();
              view.dispatch(view.state.tr.setMeta(pluginKey, { show: !current.show }));
              return true;
            }
            if (event.key === "ArrowRight" || event.key === "Enter" || event.key === "Tab") {
              const item = current.items[current.index];
              if (!item) return false;
              event.preventDefault();
              // A row with a side menu opens it; nothing is chosen until one
              // of its own rows is pressed.
              if (item.submenu?.length && event.key !== "Tab") {
                activePopup?.showFlyout(current, current.index);
                return true;
              }
              return chooseItem(view, current, item);
            }
            if (event.key === "Escape") {
              event.preventDefault();
              view.dispatch(view.state.tr.setMeta(pluginKey, { dismissedFrom: current.from }));
              return true;
            }
            return false;
          },
        },
        view(view) {
          const popup = new TriggerPopup(view);
          activePopup = popup;
          // Leaving the editor (clicking into the sidebar, another card) takes
          // the menu away: an open menu over a note nobody is typing in is
          // only in the way. Choosing an item keeps the focus, since the
          // menu's own presses are prevented.
          const onBlur = () => {
            const current = triggerState(view.state)?.active;
            if (current) view.dispatch(view.state.tr.setMeta(pluginKey, { dismissedFrom: current.from }));
          };
          view.dom.addEventListener("blur", onBlur);
          return {
            update: () => popup.update(triggerState(view.state)?.active ?? null),
            destroy: () => {
              view.dom.removeEventListener("blur", onBlur);
              if (activePopup === popup) activePopup = null;
              popup.destroy();
            },
          };
        },
      }),
    ];
  },
});
