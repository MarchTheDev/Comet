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
}

const pluginKey = new PluginKey<TriggerState>("cometTriggerMenus");

const SLASH_ITEMS: MenuItem[] = [
  { id: "text", label: "Text", hint: "Plain paragraph", keywords: "paragraph plain p" },
  { id: "heading1", label: "Heading 1", hint: "Large heading", keywords: "h1 title big" },
  { id: "heading2", label: "Heading 2", hint: "Medium heading", keywords: "h2 subtitle" },
  { id: "heading3", label: "Heading 3", hint: "Small heading", keywords: "h3" },
  { id: "bullets", label: "Bulleted list", hint: "A list of points", keywords: "bullet ul dots points" },
  { id: "numbered", label: "Numbered list", hint: "A list in order", keywords: "numbered ordered ol numbers" },
  { id: "task", label: "To-do list", hint: "Tickable tasks", keywords: "task todo checkbox checklist check" },
  { id: "quote", label: "Quote", hint: "A block quote", keywords: "quote blockquote cite" },
  { id: "callout", label: "Callout", hint: "A note set apart", keywords: "callout note alert info" },
  { id: "code", label: "Code block", hint: "Lines of code", keywords: "code pre snippet" },
  { id: "table", label: "Table", hint: "Rows and columns", keywords: "table grid rows columns spreadsheet" },
  { id: "equation", label: "Equation", hint: "A maths block, kept as a math code block", keywords: "equation math latex formula" },
  { id: "divider", label: "Divider", hint: "A horizontal rule", keywords: "divider rule hr separator line" },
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
    .filter((item) => !needle || `${item.label} ${item.hint ?? ""} ${item.keywords ?? ""}`.toLowerCase().includes(needle))
    .slice(0, 9);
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
    case "heading3": {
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
    default:
      return done(active.from);
  }
}

// --- the floating list ------------------------------------------------------------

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
    const heading = this.ownerDocument().createElement("div");
    heading.className = "comet-trigger-heading";
    heading.textContent = active.kind === "slash" ? "Insert a block" : "Notes, tags and dates";
    dom.appendChild(heading);
    active.items.forEach((item, index) => {
      const button = this.ownerDocument().createElement("button");
      button.type = "button";
      button.className = index === active.index ? "comet-trigger-item is-active" : "comet-trigger-item";
      button.dataset.index = String(index);
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === active.index));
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
      dom.appendChild(button);
    });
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
    const width = 288;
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
          init: () => ({ active: null, dismissedFrom: null }),
          apply(tr: Transaction, prev: TriggerState, _oldState: EditorState, newState: EditorState) {
            const meta = tr.getMeta(pluginKey) as { index?: number; dismissedFrom?: number | null } | undefined;
            if (meta && typeof meta === "object" && "dismissedFrom" in meta) {
              if (meta.dismissedFrom === null) return { active: findTrigger(newState, getMentions), dismissedFrom: null };
              return { active: null, dismissedFrom: meta.dismissedFrom ?? null };
            }
            const active = findTrigger(newState, getMentions);
            if (prev.dismissedFrom !== null) {
              if (!active) return { active: null, dismissedFrom: null };
              if (active.from === prev.dismissedFrom) return { active: null, dismissedFrom: prev.dismissedFrom };
              return { active, dismissedFrom: null };
            }
            if (meta && typeof meta.index === "number" && prev.active && active && prev.active.from === active.from) {
              return { active: { ...active, index: Math.max(0, Math.min(meta.index, active.items.length - 1)) }, dismissedFrom: null };
            }
            if (active && prev.active && prev.active.from === active.from && prev.active.kind === active.kind) {
              return { active: { ...active, index: Math.min(prev.active.index, active.items.length - 1) }, dismissedFrom: null };
            }
            return { active, dismissedFrom: null };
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
