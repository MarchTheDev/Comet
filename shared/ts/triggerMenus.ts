/**
 * The `/` and `@` menus of a note, after the way AFFiNE (and every block
 * editor) does them:
 *
 * - Type `/` at the start of a line (or after a space) and a menu of blocks
 *   to turn the line into appears: headings, lists, a to-do list, a quote,
 *   a code block, a divider, a table, an equation block. Everything it
 *   inserts is ordinary Markdown, so the file still reads anywhere.
 * - Type `@` and a menu of things to refer to appears: what the host app
 *   offers (on the desktop, the workspace's own notes and its tags; on
 *   mobile, the workspace's notes too) plus dates, which every Comet offers
 *   itself. A note becomes a Markdown link to that note; a date becomes its
 *   written-out day. Comet has no accounts and no people directory — it is
 *   a local folder, not a service — so there is no `@person` to offer, and
 *   inventing one would be a lie the file could not keep.
 *
 * Both menus are one ProseMirror plugin with a small floating DOM list. The
 * host app only supplies the `@` items; the `/` items and the dates are the
 * same everywhere a note is edited.
 */
import { Extension } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

export interface MentionItem {
  id: string;
  label: string;
  hint?: string;
  /** Link the label to this address (a note of the workspace, as a relative Markdown address). */
  href?: string;
  /** Insert this text instead of the label. */
  text?: string;
}

export interface TriggerMenuOptions {
  /** The `@` items this editor can offer beyond dates: the host's notes, tags and the like. */
  getMentions?: () => MentionItem[];
}

interface MenuItem extends MentionItem {
  keywords?: string;
  /** A one-sign drawing of the thing, shown in a tile at the item's left. */
  glyph?: string;
  /** The heading this item sits under in the `/` menu: Text, Lists, Blocks. */
  group?: string;
  /** The Markdown shortcut that does the same thing, shown at the right. */
  keys?: string;
}

interface ActiveTrigger {
  kind: "slash" | "mention";
  from: number;
  to: number;
  query: string;
  items: MenuItem[];
  index: number;
}

interface TriggerState {
  active: ActiveTrigger | null;
  dismissedFrom: number | null;
  /** The rail category the slash menu is showing ("All" until one is picked). */
  filter: string;
}

const pluginKey = new PluginKey<TriggerState>("cometTriggerMenus");

const SLASH_ITEMS: MenuItem[] = [
  { id: "text", label: "Text", hint: "Plain paragraph", glyph: "¶", group: "Text", keywords: "paragraph plain p" },
  { id: "heading1", label: "Heading 1", hint: "Large heading", glyph: "H1", group: "Text", keys: "#", keywords: "h1 title big" },
  { id: "heading2", label: "Heading 2", hint: "Medium heading", glyph: "H2", group: "Text", keys: "##", keywords: "h2 subtitle" },
  { id: "heading3", label: "Heading 3", hint: "Small heading", glyph: "H3", group: "Text", keys: "###", keywords: "h3" },
  { id: "heading4", label: "Heading 4", hint: "Smallest heading", glyph: "H4", group: "Text", keys: "####", keywords: "h4" },
  { id: "heading5", label: "Heading 5", hint: "Smaller heading", glyph: "H5", group: "Text", keys: "#####", keywords: "h5" },
  { id: "heading6", label: "Heading 6", hint: "Smallest of all", glyph: "H6", group: "Text", keys: "######", keywords: "h6" },
  { id: "bullets", label: "Bulleted list", hint: "A list of points", glyph: "•", group: "Lists", keys: "-", keywords: "bullet ul dots points" },
  { id: "numbered", label: "Numbered list", hint: "A list in order", glyph: "1.", group: "Lists", keys: "1.", keywords: "numbered ordered ol numbers" },
  { id: "task", label: "To-do list", hint: "Tickable tasks", glyph: "☑", group: "Lists", keys: "[]", keywords: "task todo checkbox checklist check" },
  { id: "quote", label: "Quote", hint: "A block quote", glyph: "❝", group: "Blocks", keys: ">", keywords: "quote blockquote cite" },
  { id: "callout", label: "Callout", hint: "A note set apart", glyph: "!", group: "Blocks", keywords: "callout note alert info" },
  { id: "code", label: "Code block", hint: "Lines of code", glyph: "</>", group: "Blocks", keys: "```", keywords: "code pre snippet" },
  { id: "equation", label: "Equation", hint: "A maths block, kept as a math code block", glyph: "∑", group: "Blocks", keywords: "equation math latex formula" },
  { id: "table", label: "Table", hint: "Rows and columns", glyph: "▦", group: "Blocks", keywords: "table grid rows columns spreadsheet" },
  { id: "divider", label: "Divider", hint: "A horizontal rule", glyph: "―", group: "Blocks", keys: "---", keywords: "divider rule hr separator line" },
  { id: "toc", label: "Table of contents", hint: "The note's headings, as lines", glyph: "☰", group: "Blocks", keywords: "toc contents headings index outline" },
  { id: "link", label: "Link", hint: "A link to anywhere — then choose its address", glyph: "↗", group: "Media", keywords: "link url hyperlink address anchor" },
  { id: "image", label: "Image", hint: "A picture from a web address", glyph: "▣", group: "Media", keywords: "image picture photo img" },
  { id: "embed", label: "Embed video", hint: "A video page, shown where it stands", glyph: "▷", group: "Media", keywords: "embed video youtube watch" },
  { id: "bookmark", label: "Bookmark", hint: "A web address kept as its own line", glyph: "⚑", group: "Media", keywords: "bookmark web link card save" },
  { id: "notelink", label: "Link to a note", hint: "Then pick the note, as with @", glyph: "▤", group: "Media", keywords: "note page link mention internal wikilink" },
  { id: "date", label: "Today's date", hint: "The day, written out", glyph: "◷", group: "Media", keywords: "date today day calendar" },
];

/**
 * What each block looks like, drawn small at the menu's right the way
 * AFFiNE draws it: a little of the real thing (a heading at its own size, a
 * grey rule for a divider, a three-step list) over one line explaining it.
 * Only the `/` menu has a preview; `@` items are notes and dates, which
 * already say what they are.
 */
const BLOCK_PREVIEW: Record<string, { demo: string; cls: string; about: string }> = {
  text: { demo: "Plain text, as written", cls: "demo-text", about: "A plain paragraph. The shortcut is just Enter on an empty line." },
  heading1: { demo: "Heading 1", cls: "demo-h1", about: "The largest heading, for the note's title. Shortcut: #" },
  heading2: { demo: "Heading 2", cls: "demo-h2", about: "A section heading. Shortcut: ##" },
  heading3: { demo: "Heading 3", cls: "demo-h3", about: "A smaller heading. Shortcut: ###" },
  heading4: { demo: "Heading 4", cls: "demo-h4", about: "A small heading. Shortcut: ####" },
  heading5: { demo: "Heading 5", cls: "demo-h5", about: "A smaller heading. Shortcut: #####" },
  heading6: { demo: "Heading 6", cls: "demo-h6", about: "The smallest heading. Shortcut: ######" },
  bullets: { demo: "\u2022 First point\n\u2022 Second point", cls: "demo-list", about: "A list of points. Shortcut: -" },
  numbered: { demo: "1. First step\n2. Second step", cls: "demo-list", about: "A list in order. Shortcut: 1." },
  task: { demo: "\u2610 Write it down\n\u2611 Done once", cls: "demo-list", about: "Tickable tasks. Shortcut: []" },
  quote: { demo: "Words worth keeping", cls: "demo-quote", about: "A block quote, set apart with a line. Shortcut: >" },
  callout: { demo: "Note — worth remembering", cls: "demo-callout", about: "A note set apart, with its own label." },
  code: { demo: "const answer = 42;", cls: "demo-code", about: "Lines of code, kept apart and unwrapped. Shortcut: ```" },
  equation: { demo: "E = mc\u00b2", cls: "demo-math", about: "A maths block, kept as a math code block." },
  table: { demo: "", cls: "demo-table", about: "Rows and columns, written as a Markdown table." },
  divider: { demo: "", cls: "demo-rule", about: "A horizontal rule between parts. Shortcut: ---" },
  toc: { demo: "Heading 1\nHeading 2", cls: "demo-list", about: "This note's headings, gathered as lines to jump from." },
  link: { demo: "link text", cls: "demo-link", about: "Inserts linked words; then set the address (a web address, a note, or a typed path like C:\\Users\\me)." },
  image: { demo: "\u25a3 Image", cls: "demo-image", about: "A picture from a web address (https://…). An existing file is best linked, not copied." },
  embed: { demo: "\u25b7 Video", cls: "demo-embed", about: "Inserts a video page address; videos open in it on click." },
  bookmark: { demo: "example.com", cls: "demo-link", about: "A web address on its own line, kept as a link." },
  notelink: { demo: "\u25a4 A note in this workspace", cls: "demo-text", about: "Hands over to the @ menu: pick the note to link." },
  date: { demo: "24 December 2026", cls: "demo-text", about: "Today, written out the way your locale writes it." },
};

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

function mentionsFor(query: string, supplied: MentionItem[]): MenuItem[] {
  const dates = mentionDates();
  const needle = query.trim().toLowerCase();
  const matches = (item: MentionItem) =>
    !needle || `${item.label} ${item.hint ?? ""} ${item.id}`.toLowerCase().includes(needle);
  const byRelevance = (a: MentionItem, b: MentionItem) => {
    const rank = (item: MentionItem) => (item.label.toLowerCase().startsWith(needle) ? 0 : 1);
    return rank(a) - rank(b);
  };
  const docs = supplied.filter(matches).sort(byRelevance);
  const when = dates.filter(matches);
  // With nothing typed yet, the dates come first: they are what `@` is usually for.
  return (needle ? [...docs, ...when] : [...when, ...docs]).slice(0, 8);
}

function slashFor(query: string, hasTable: boolean): MenuItem[] {
  const needle = query.trim().toLowerCase();
  return SLASH_ITEMS.filter((item) => item.id !== "table" || hasTable)
    .filter((item) => !needle || `${item.label} ${item.hint ?? ""} ${item.keywords ?? ""}`.toLowerCase().includes(needle));
}

const TRIGGER = /(^|[\s([{])([/@])([^\n]*)$/u;

function findTrigger(state: EditorState, getMentions?: () => MentionItem[]): ActiveTrigger | null {
  const { selection } = state;
  if (!selection.empty) return null;
  const $head = selection.$head;
  if (!$head.parent.isTextblock || $head.parent.type.spec.code) return null;
  if ($head.marks().some((mark) => mark.type.name === "code")) return null;
  const blockStart = $head.start();
  const before = $head.parent.textBetween(0, $head.parentOffset, "", "\ufffc");
  const match = TRIGGER.exec(before);
  if (!match) return null;
  const marker = match[2];
  const query = match[3];
  if (marker === "/" && !/^[\p{L}\p{N}_-]*$/u.test(query)) return null;
  if (marker === "@" && query.length > 80) return null;
  const triggerAt = match.index + match[0].indexOf(marker);
  const from = blockStart + triggerAt;
  const to = $head.pos;
  if (marker === "/") {
    const items = slashFor(query, Boolean(state.schema.nodes.table));
    if (!items.length) return null;
    return { kind: "slash", from, to, query, items, index: 0 };
  }
  const items = mentionsFor(query, getMentions?.() ?? []);
  if (!items.length) return null;
  return { kind: "mention", from, to, query, items, index: 0 };
}

// --- choosing an item -----------------------------------------------------------

function insideList(state: EditorState, pos: number, listName: string): boolean {
  const $pos = state.doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === listName) return true;
  }
  return false;
}

function chooseItem(view: EditorView, active: ActiveTrigger, item: MenuItem): boolean {
  const { state } = view;
  const schema = state.schema;
  if (active.from < 0 || active.to > state.doc.content.size || active.from >= active.to) return false;
  const $from = state.doc.resolve(active.from);
  if (!$from.parent.isTextblock) return false;
  const blockStart = $from.start();
  const length = active.to - active.from;
  const tr = state.tr;
  const done = (selectionPos: number) => {
    tr.setSelection(TextSelection.create(tr.doc, selectionPos));
    tr.setMeta(pluginKey, { dismissedFrom: null });
    view.dispatch(tr);
    view.focus();
    return true;
  };

  if (active.kind === "mention") {
    const text = item.text ?? item.label;
    if (!text) return false;
    const marks = item.href && schema.marks.link ? [schema.marks.link.create({ href: item.href })] : [];
    tr.replaceWith(active.from, active.to, schema.text(text, marks));
    if (item.href) tr.setMeta("preventAutolink", true);
    return done(active.from + text.length);
  }

  // A block item: take the typed `/word` away, then turn what is left of the line.
  tr.delete(active.from, active.to);
  const blockEnd = $from.end() - length;
  const paragraphType = schema.nodes.paragraph;
  const afterBlock = blockEnd + 1;

  const wrapIn = (listName: string, itemName: string) => {
    const listType = schema.nodes[listName];
    const itemType = schema.nodes[itemName];
    if (!listType || !itemType || insideList(state, active.from, listName)) return active.from;
    try {
      tr.wrap(tr.doc.resolve(blockStart).blockRange(tr.doc.resolve(blockEnd))!, [{ type: listType }, { type: itemType }]);
    } catch {
      return active.from;
    }
    return active.from + 2;
  };

  switch (item.id) {
    case "text":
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
      if (!quote || insideList(state, active.from, "blockquote")) return done(active.from);
      try {
        tr.wrap(tr.doc.resolve(blockStart).blockRange(tr.doc.resolve(blockEnd))!, [{ type: quote }]);
        return done(active.from + 1);
      } catch {
        return done(active.from);
      }
    }
    case "callout": {
      const quote = schema.nodes.blockquote;
      if (!quote) return done(active.from);
      if (!insideList(state, active.from, "blockquote")) {
        try {
          tr.wrap(tr.doc.resolve(blockStart).blockRange(tr.doc.resolve(blockEnd))!, [{ type: quote }]);
        } catch {
          return done(active.from);
        }
      }
      const strong = schema.marks.strong ? [schema.marks.strong.create()] : [];
      const label = "Note — ";
      tr.insert(blockStart + 1, schema.text(label, strong));
      return done(blockStart + 1 + label.length + (insideList(state, active.from, "blockquote") ? 0 : 0));
    }
    case "code":
    case "equation": {
      const codeBlock = schema.nodes.codeBlock;
      if (!codeBlock) return done(active.from);
      if (item.id === "equation" && blockEnd === blockStart) tr.insertText("E = mc^2", active.from);
      tr.setBlockType(blockStart, item.id === "equation" && blockEnd === blockStart ? active.from + "E = mc^2".length : blockEnd, codeBlock, item.id === "equation" ? { language: "math" } : { language: null });
      const end = item.id === "equation" && blockEnd === blockStart ? active.from + "E = mc^2".length : blockEnd;
      tr.setSelection(TextSelection.create(tr.doc, blockStart, end));
      tr.setMeta(pluginKey, { dismissedFrom: null });
      view.dispatch(tr);
      view.focus();
      return true;
    }
    case "divider": {
      const rule = schema.nodes.horizontalRule;
      if (!rule || !paragraphType) return done(active.from);
      tr.insert(afterBlock, Fragment.fromArray([rule.create(), paragraphType.create()]));
      return done(afterBlock + 2);
    }
    case "table": {
      const table = schema.nodes.table;
      const row = schema.nodes.tableRow;
      const header = schema.nodes.tableHeader;
      const cell = schema.nodes.tableCell;
      if (!table || !row || !header || !cell || !paragraphType) return done(active.from);
      const makeCell = (type: typeof header | typeof cell) => type.create(null, paragraphType.create());
      const makeRow = (type: typeof header | typeof cell) => row.create(null, [makeCell(type), makeCell(type), makeCell(type)]);
      const tableNode = table.create(null, [makeRow(header), makeRow(cell), makeRow(cell)]);
      if (blockEnd === blockStart) {
        tr.replaceWith(blockStart - 1, blockEnd + 1, Fragment.fromArray([tableNode, paragraphType.create()]));
        return done(blockStart + 2);
      }
      tr.insert(afterBlock, Fragment.fromArray([tableNode, paragraphType.create()]));
      return done(afterBlock + 3);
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
      tr.delete(active.from, active.to);
      tr.insert(afterBlock, Fragment.fromArray([image.create({ src: "https://example.com/image.jpg", alt: "Image" }), paragraphType.create()]));
      return done(afterBlock + 2);
    }
    case "embed": {
      const url = "https://www.youtube.com/watch?v=";
      tr.replaceWith(active.from, active.to, schema.text(url));
      return done(active.from + url.length);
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
      // Hand over to the @ menu at the same spot: the slash goes, an @
      // arrives, and the trigger recomputes as a mention menu.
      tr.insertText("@", active.from);
      return done(active.from + 1);
    }
    case "date": {
      const text = formatMentionDate(new Date());
      tr.replaceWith(active.from, active.to, schema.text(text));
      return done(active.from + text.length);
    }
    case "toc": {
      if (!paragraphType) return done(active.from);
      const titles: string[] = [];
      state.doc.descendants((node) => {
        if (node.type.name === "heading") {
          const title = node.textContent.trim();
          if (title) titles.push(title);
        }
      });
      const lines = titles.length ? titles : ["No headings in this note yet"];
      tr.replaceWith(blockStart, blockEnd + 1, Fragment.fromArray(lines.map((title) => paragraphType.create(null, schema.text(title)))));
      return done(blockStart + 1);
    }
    default:
      return done(active.from);
  }
}

// --- the floating list ------------------------------------------------------------

/** The tile sign for an `@` item: a clock for a date, `#` for a tag, a page for everything else. */
function mentionGlyph(item: MenuItem): string {
  if (item.id.startsWith("date:")) return "◷";
  if (item.label.startsWith("#")) return "#";
  return "▤";
}

class TriggerPopup {
  private dom: HTMLDivElement | null = null;
  private signature = "";
  private view: EditorView;

  constructor(view: EditorView) {
    this.view = view;
  }

  update(active: ActiveTrigger | null) {
    if (!active || !active.items.length) {
      this.destroy();
      return;
    }
    if (!this.dom) {
      const dom = this.ownerDocument().createElement("div");
      dom.className = "comet-trigger-menu";
      dom.setAttribute("role", "listbox");
      dom.setAttribute("aria-label", active.kind === "slash" ? "Insert a block" : "Insert a link, mention or date");
      dom.addEventListener("mousedown", (event) => {
        const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-index]") : null;
        if (!button) return;
        event.preventDefault();
        const state = triggerState(this.view.state);
        const current = state?.active;
        const index = Number(button.dataset.index);
        const item = current?.items[index];
        if (current && item) chooseItem(this.view, current, item);
      });
      this.ownerDocument().body.appendChild(dom);
      this.dom = dom;
      this.signature = "";
    }
    this.dom?.classList.toggle("has-preview", active.kind === "slash");
    const signature = `${active.kind}:${active.from}:${active.query}:${active.index}:${active.items.map((i) => i.id).join(",")}`;
    if (signature !== this.signature) {
      this.signature = signature;
      this.render(active);
    }
    this.place(active);
  }

  private ownerDocument(): Document {
    return this.view.dom.ownerDocument;
  }

  private render(active: ActiveTrigger) {
    const dom = this.dom;
    if (!dom) return;
    dom.replaceChildren();
    const cols = this.ownerDocument().createElement("div");
    cols.className = "comet-trigger-cols";
    const listSide = this.ownerDocument().createElement("div");
    listSide.className = "comet-trigger-list";
    if (active.kind === "slash") {
      const rail = this.ownerDocument().createElement("div");
      rail.className = "comet-trigger-rail";
      rail.setAttribute("role", "tablist");
      rail.setAttribute("aria-label", "Block categories");
      const currentFilter = triggerState(this.view.state)?.filter ?? "All";
      const groups = ["All", ...Array.from(new Set(SLASH_ITEMS.map((item) => item.group ?? ""))).filter(Boolean)];
      for (const group of groups) {
        const tab = this.ownerDocument().createElement("button");
        tab.type = "button";
        tab.className = group === currentFilter ? "comet-trigger-rail-item is-active" : "comet-trigger-rail-item";
        tab.dataset.filter = group;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(group === currentFilter));
        tab.textContent = group;
        tab.addEventListener("mousedown", (event) => {
          event.preventDefault();
          if (group !== currentFilter) this.view.dispatch(this.view.state.tr.setMeta(pluginKey, { filter: group }));
        });
        rail.appendChild(tab);
      }
      cols.appendChild(rail);
    }
    cols.appendChild(listSide);
    dom.appendChild(cols);
    const heading = this.ownerDocument().createElement("div");
    heading.className = "comet-trigger-heading";
    heading.textContent = active.kind === "slash" ? "Insert a block" : "Notes, tags and dates";
    listSide.appendChild(heading);
    let lastGroup = "";
    active.items.forEach((item, index) => {
      const group = item.group ?? "";
      if (active.kind === "slash" && group && group !== lastGroup) {
        const groupHeading = this.ownerDocument().createElement("div");
        groupHeading.className = "comet-trigger-group";
        groupHeading.textContent = group;
        listSide.appendChild(groupHeading);
        lastGroup = group;
      }
      const button = this.ownerDocument().createElement("button");
      button.type = "button";
      button.className = index === active.index ? "comet-trigger-item is-active" : "comet-trigger-item";
      button.dataset.index = String(index);
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === active.index));
      button.addEventListener("mouseenter", () => {
        const current = triggerState(this.view.state)?.active;
        if (current && current.from === active.from && current.index !== index) {
          this.view.dispatch(this.view.state.tr.setMeta(pluginKey, { index }));
        }
      });
      const icon = this.ownerDocument().createElement("span");
      icon.className = "comet-trigger-icon";
      icon.textContent = item.glyph ?? mentionGlyph(item);
      button.appendChild(icon);
      const label = this.ownerDocument().createElement("span");
      label.className = "comet-trigger-label";
      label.textContent = item.label;
      button.appendChild(label);
      if (item.hint) {
        const hint = this.ownerDocument().createElement("span");
        hint.className = "comet-trigger-hint";
        hint.textContent = item.hint;
        button.appendChild(hint);
      }
      if (item.keys) {
        const keys = this.ownerDocument().createElement("span");
        keys.className = "comet-trigger-keys";
        keys.textContent = item.keys;
        button.appendChild(keys);
      }
      listSide.appendChild(button);
    });
    if (active.kind === "slash") {
      const selected = active.items[active.index];
      const kind = selected ? BLOCK_PREVIEW[selected.id] : undefined;
      if (kind) {
        const preview = this.ownerDocument().createElement("div");
        preview.className = "comet-trigger-preview";
        const demo = this.ownerDocument().createElement("div");
        demo.className = `comet-trigger-demo ${kind.cls}`;
        if (selected.id === "table") {
          const mini = this.ownerDocument().createElement("table");
          const headRow = this.ownerDocument().createElement("tr");
          for (const word of ["Name", "Value"]) {
            const th = this.ownerDocument().createElement("th");
            th.textContent = word;
            headRow.appendChild(th);
          }
          const bodyRow = this.ownerDocument().createElement("tr");
          for (const word of ["Alice", "42"]) {
            const td = this.ownerDocument().createElement("td");
            td.textContent = word;
            bodyRow.appendChild(td);
          }
          mini.append(headRow, bodyRow);
          demo.appendChild(mini);
        } else {
          demo.textContent = kind.demo;
        }
        const about = this.ownerDocument().createElement("div");
        about.className = "comet-trigger-about";
        about.textContent = kind.about;
        preview.append(demo, about);
        cols.appendChild(preview);
      }
    }
    const foot = this.ownerDocument().createElement("div");
    foot.className = "comet-trigger-foot";
    foot.textContent = active.kind === "slash" ? "↑↓ Navigate · ↵ Select · Esc Dismiss" : "↑↓ Navigate · ↵ Insert · Esc Dismiss";
    dom.appendChild(foot);
    dom.querySelector(".comet-trigger-item.is-active")?.scrollIntoView({ block: "nearest" });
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
    const innerHeight = view?.innerHeight ?? 768;
    const left = Math.max(8, Math.min(coords.left, innerWidth - width * scale - 8)) / scale;
    let top = (coords.bottom + 6) / scale;
    if ((coords.bottom + 6 + height * scale) > innerHeight - 8) top = Math.max(8 / scale, (coords.top - height * scale - 6) / scale);
    dom.style.left = `${left}px`;
    dom.style.top = `${top}px`;
  }

  destroy() {
    this.dom?.remove();
    this.dom = null;
    this.signature = "";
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
    return { getMentions: undefined };
  },
  addProseMirrorPlugins() {
    const getMentions = this.options.getMentions;
    return [
      new Plugin<TriggerState>({
        key: pluginKey,
        state: {
          init: (): TriggerState => ({ active: null, dismissedFrom: null, filter: "All" }),
          apply(tr: Transaction, prev: TriggerState, _oldState: EditorState, newState: EditorState) {
            const meta = tr.getMeta(pluginKey) as { index?: number; dismissedFrom?: number | null; filter?: string } | undefined;
            const filter = typeof meta?.filter === "string" ? meta.filter : prev.filter;
            // The rail's choice narrows the slash list (falling back to the
            // whole list if a typed query leaves the category empty), and
            // the shown list is capped so the menu stays a menu.
            const withFilter = (candidate: ActiveTrigger | null): ActiveTrigger | null => {
              if (!candidate) return null;
              if (candidate.kind !== "slash") return candidate;
              let items = filter === "All" ? candidate.items : candidate.items.filter((item) => (item.group ?? "") === filter);
              if (!items.length) items = candidate.items;
              items = items.slice(0, 24);
              if (!items.length) return null;
              const index = typeof meta?.filter === "string" ? 0 : Math.min(candidate.index, items.length - 1);
              return { ...candidate, items, index: Math.max(0, index) };
            };
            if (meta && typeof meta === "object" && "dismissedFrom" in meta) {
              if (meta.dismissedFrom === null) return { active: withFilter(findTrigger(newState, getMentions)), dismissedFrom: null, filter };
              return { active: null, dismissedFrom: meta.dismissedFrom ?? null, filter };
            }
            const active = withFilter(findTrigger(newState, getMentions));
            if (prev.dismissedFrom !== null) {
              if (!active) return { active: null, dismissedFrom: null, filter: "All" };
              if (active.from === prev.dismissedFrom) return { active: null, dismissedFrom: prev.dismissedFrom, filter };
              return { active, dismissedFrom: null, filter };
            }
            if (meta && typeof meta.index === "number" && prev.active && active && prev.active.from === active.from) {
              return { active: { ...active, index: Math.max(0, Math.min(meta.index, active.items.length - 1)) }, dismissedFrom: null, filter };
            }
            if (active && prev.active && prev.active.from === active.from && prev.active.kind === active.kind && prev.filter === filter) {
              return { active: { ...active, index: Math.min(prev.active.index, active.items.length - 1) }, dismissedFrom: null, filter };
            }
            return { active, dismissedFrom: null, filter: active ? filter : "All" };
          },
        },
        props: {
          handleKeyDown(view, event) {
            const current = triggerState(view.state)?.active;
            if (!current || !current.items.length) return false;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = event.key === "ArrowDown"
                ? (current.index + 1) % current.items.length
                : (current.index - 1 + current.items.length) % current.items.length;
              view.dispatch(view.state.tr.setMeta(pluginKey, { index: next }));
              return true;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              const item = current.items[current.index];
              if (!item) return false;
              event.preventDefault();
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
          return {
            update: () => popup.update(triggerState(view.state)?.active ?? null),
            destroy: () => popup.destroy(),
          };
        },
      }),
    ];
  },
});
