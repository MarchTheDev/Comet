/**
 * The little pictures Comet draws beside a block's name: what a line becomes,
 * and what can be done to it.
 *
 * One set, drawn once, used in three places — the `/` menu, the menu behind
 * the block's line, and the "Turn into" list in the bar that follows a
 * selection — so a block looks the same wherever it is offered. They are
 * strokes on a 24-unit grid, in the colour around them, so they read at the
 * same weight as the rest of Comet's icons rather than as tiny letters.
 *
 * Nothing here is a picture of anything but the block shape itself: three
 * lines for text, dots beside lines for a list, a page for a file.
 */

/** A whole icon, ready to put in an element's `innerHTML`. */
const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** A digit set inside an icon, for the headings. */
const digit = (value: string, x = 18): string =>
  `<text x="${x}" y="17.2" text-anchor="middle" font-family="inherit" font-size="9.5" font-weight="650" fill="currentColor" stroke="none">${value}</text>`;

/** The letter H beside a digit: a heading of that level. */
const heading = (level: string): string => svg(`<path d="M4.5 6.5v11M11.5 6.5v11M4.5 12h7"/>${digit(level)}`);

const ICONS = {
  text: svg('<path d="M5 7h14M5 12h14M5 17h8"/>'),
  h1: heading("1"),
  h2: heading("2"),
  h3: heading("3"),
  h4: heading("4"),
  h5: heading("5"),
  h6: heading("6"),
  bullets: svg('<circle cx="5.2" cy="7" r="1.15" fill="currentColor" stroke="none"/><circle cx="5.2" cy="12" r="1.15" fill="currentColor" stroke="none"/><circle cx="5.2" cy="17" r="1.15" fill="currentColor" stroke="none"/><path d="M9 7h10M9 12h10M9 17h10"/>'),
  numbered: svg(`<path d="M9 7h10M9 12h10M9 17h10"/>${digit("1", 5)}${digit("2", 5)}${digit("3", 5)}`),
  task: svg('<rect x="3.6" y="4.6" width="16.8" height="14.8" rx="3.2"/><path d="M7.6 12.2l3 3 5.6-6.4"/>'),
  quote: svg('<path d="M9.6 8.2c-2.2 0-3.3 1.5-3.3 3.6v4.2h4.4v-4.2H8.2c0-1.3.5-2 1.9-2.3zM18.2 8.2c-2.2 0-3.3 1.5-3.3 3.6v4.2h4.4v-4.2h-2.5c0-1.3.5-2 1.9-2.3z"/>'),
  callout: svg('<circle cx="12" cy="12" r="8.2"/><path d="M12 8.4v4.8"/><path d="M12 16.4h.01"/>'),
  footnote: svg(`<path d="M3.6 18L7.8 7h.6l4.2 11M5.1 14.2h6"/>${digit("1", 17.5).replace("17.2", "10.5")}`),
  code: svg('<path d="M9.2 7.6L4.6 12l4.6 4.4M14.8 7.6L19.4 12l-4.6 4.4"/>'),
  equation: svg('<path d="M17 6.5H7l5.2 5.5L7 17.5h10"/>'),
  table: svg('<rect x="4" y="5.2" width="16" height="13.6" rx="2.4"/><path d="M4 10.2h16M10.2 10.2v8.6M15.4 10.2v8.6"/>'),
  divider: svg('<path d="M4 12h16"/><path d="M6.5 7.2h11M6.5 16.8h11" opacity=".4"/>'),
  toc: svg('<path d="M9 7h11M9 12h11M9 17h11"/><path d="M4.6 6.6v1.2M4.6 11.4v1.2M4.6 16.4v1.2"/>'),
  flowchart: svg('<rect x="8" y="3.4" width="8" height="4.4" rx="2.2"/><path d="M12 7.8v2.4M12 10.2l4.4 3.7-4.4 3.7-4.4-3.7z"/><path d="M7.6 13.9H4.4v6M16.4 13.9h3.2v6"/>'),
  mindmap: svg('<circle cx="4.6" cy="12" r="1.9"/><path d="M6.6 12h2.6"/><path d="M9.2 12c2.6 0 2.4-5 5-5h4.4"/><path d="M9.2 12c2.6 0 2.4 5 5 5h4.4"/><rect x="3.2" y="9.4" width="0" height="0"/><path d="M18.6 5.2h1.8M18.6 17.2h1.8"/>'),
  link: svg('<path d="M10.6 13.4a3.8 3.8 0 005.4 0l2.2-2.2a3.8 3.8 0 00-5.4-5.4l-1.3 1.3"/><path d="M13.4 10.6a3.8 3.8 0 00-5.4 0l-2.2 2.2a3.8 3.8 0 005.4 5.4l1.3-1.3"/>'),
  image: svg('<rect x="3.8" y="5" width="16.4" height="14" rx="2.6"/><circle cx="8.8" cy="10" r="1.5"/><path d="M4.4 17.4l4.6-4.4 3 2.9 2.7-2.6 4.9 4.7"/>'),
  audio: svg('<path d="M9.4 16.6V8.2l8-1.7v8.4"/><circle cx="7.2" cy="17.2" r="2.1"/><circle cx="15.2" cy="15.4" r="2.1"/>'),
  file: svg('<path d="M13.4 4.4H7.6a2 2 0 00-2 2v11.2a2 2 0 002 2h8.8a2 2 0 002-2V9.4z"/><path d="M13.4 4.4v5h5"/>'),
  embed: svg('<rect x="3.6" y="5.4" width="16.8" height="13.2" rx="2.6"/><path d="M10.6 9.6l4.2 2.4-4.2 2.4z" fill="currentColor" stroke="none"/>'),
  board: svg('<rect x="3.6" y="3.8" width="16.8" height="16.4" rx="3.2"/><rect x="7" y="7.4" width="5.2" height="4" rx="1"/><rect x="12.4" y="13.4" width="4.6" height="3.4" rx="1"/><path d="M9.600 11.400v3.700h2.800"/>'),
  bookmark: svg('<path d="M7 4.6h10v15l-5-4.1-5 4.1z"/>'),
  notelink: svg('<path d="M13.2 4.4H7.6a2 2 0 00-2 2v11.2a2 2 0 002 2h8.8a2 2 0 002-2v-4.2"/><path d="M14 9.8l4.8-4.8M15.4 5h3.8v3.8"/>'),
  notequal: svg('<path d="M5 9.2h14M5 14.8h14M15.6 5L8.4 19"/>'),
  date: svg('<rect x="4" y="5.6" width="16" height="13.8" rx="2.6"/><path d="M4 10.4h16M8.6 3.9v3.2M15.4 3.9v3.2"/>'),
  copy: svg('<rect x="8.4" y="8.4" width="11.2" height="11.2" rx="2.2"/><path d="M15.6 5.6H6.8a2 2 0 00-2 2v8.8"/>'),
  duplicate: svg('<rect x="8.4" y="8.4" width="11.2" height="11.2" rx="2.2"/><path d="M15.6 5.6H6.8a2 2 0 00-2 2v8.8"/><path d="M14 14h4.4M16.2 11.8v4.4"/>'),
  delete: svg('<path d="M6 7h12M9.6 7V5.4h4.8V7M7.6 7l.9 12.6h7l.9-12.6"/>'),
  indent: svg('<path d="M4 5.5h16M11 10h9M11 14h9M4 18.5h16M4 9.500L7 12l-3 2.500"/>'),
  outdent: svg('<path d="M4 5.5h16M11 10h9M11 14h9M4 18.5h16M7 9.500L4 12l3 2.500"/>'),
  up: svg('<path d="M12 19V6M6.6 11.2L12 5.8l5.4 5.4"/>'),
  down: svg('<path d="M12 5v13M6.6 12.8L12 18.2l5.4-5.4"/>'),
  trash: svg('<path d="M6 7h12M9.6 7V5.4h4.8V7M7.6 7l.9 12.6h7l.9-12.6"/>'),
} as const;

export type BlockIconName = keyof typeof ICONS;

/** The picture for a block, by the name Comet uses for it. */
export function blockIcon(name: BlockIconName): string {
  return ICONS[name];
}

const BY_LABEL: Record<string, BlockIconName> = {
  Text: "text",
  "Turn into text": "text",
  "Heading 1": "h1",
  "Heading 2": "h2",
  "Heading 3": "h3",
  "Heading 4": "h4",
  "Heading 5": "h5",
  "Heading 6": "h6",
  "Bulleted list": "bullets",
  "Numbered list": "numbered",
  "To-do list": "task",
  Quote: "quote",
  Callout: "callout",
  "Code block": "code",
  Equation: "equation",
  Table: "table",
  Divider: "divider",
  "Table of contents": "toc",
  "Mind map": "mindmap",
  Flowchart: "flowchart",
  Link: "link",
  Image: "image",
  Audio: "audio",
  File: "file",
  "Embed video": "embed",
  Bookmark: "bookmark",
  "Link to a note": "notelink",
  "Today's date": "date",
  "Move up": "up",
  "Move down": "down",
  Indent: "indent",
  Outdent: "outdent",
  Copy: "copy",
  "Copy text": "copy",
  "Duplicate block": "duplicate",
  "Delete block": "delete",
};

/** The picture for something a menu calls by name, falling back to a line of text. */
export function iconForLabel(label: string): BlockIconName {
  return BY_LABEL[label] ?? "text";
}

const BY_ID: Record<string, BlockIconName> = {
  text: "text",
  heading1: "h1",
  heading2: "h2",
  heading3: "h3",
  heading4: "h4",
  heading5: "h5",
  heading6: "h6",
  bullets: "bullets",
  numbered: "numbered",
  task: "task",
  quote: "quote",
  callout: "callout",
  footnote: "footnote",
  code: "code",
  equation: "equation",
  table: "table",
  divider: "divider",
  toc: "toc",
  mindmap: "mindmap",
  flowchart: "flowchart",
  link: "link",
  image: "image",
  audio: "audio",
  file: "file",
  embed: "embed",
  video: "embed",
  pdf: "file",
  board: "board",
  todo: "task",
  sheet: "table",
  bookmark: "bookmark",
  notelink: "notelink",
  date: "date",
  notequal: "notequal",
};

/** The picture for an item of the `/` menu, by its id. Unknown items get a
 * template's page, which is what the rest of that menu is. */
export function iconForItemId(id: string): BlockIconName {
  return BY_ID[id] ?? "file";
}
