/**
 * A document of the workspace inside a note, for looking only: a flowchart, a
 * mind map, an edgeless, a to-do board, a spreadsheet or another note. Plain
 * elements, so that both apps show the same; the app says how a file is read
 * and how the text of a note is drawn. The look is in ../documents.css.
 */
import { unzipSync } from "fflate";
import { showDrawing } from "./drawingView";
import { columnLetter, parseSpreadsheet } from "./spreadsheet";
import { parseTodo } from "./todo";
import { connectionGeometry } from "./todoGeometry";
import type { DocumentKind } from "./noteMedia";
import { parseWhiteboard, strokeOutline, type WhiteboardDocument, type WhiteboardItem } from "./whiteboard";

export interface DocumentHost {
  text: () => Promise<string>;
  bytes: () => Promise<Uint8Array>;
  /** Draw the text of a note in `place`. Gives what takes it away again. */
  note: (place: HTMLElement, markdown: string) => () => void;
}

/** More of a file than this is not drawn in a note: its name opens all of it. */
const MOST = { note: 60_000, tasks: 200, rows: 50, columns: 20, sheetBytes: 8 * 1024 * 1024, richCards: 60, boardHeight: 560 };
const SVG = "http://www.w3.org/2000/svg";

/** Elements and what is to be done when they are taken away. */
class Page {
  gone: (() => void)[] = [];
  constructor(readonly place: HTMLElement, readonly host: DocumentHost) {}
  add<Tag extends keyof HTMLElementTagNameMap>(into: Element, tag: Tag, className = "", text = ""): HTMLElementTagNameMap[Tag] {
    const made = this.place.ownerDocument.createElement(tag);
    if (className) made.className = className;
    if (text) made.textContent = text;
    into.append(made);
    return made;
  }
  draw(into: Element, tag: string, attributes: Record<string, string | number>): SVGElement {
    const made = this.place.ownerDocument.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, String(value));
    into.append(made);
    return made;
  }
}

function boardBox(board: WhiteboardDocument) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const take = (x: number, y: number, width = 0, height = 0) => { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + width); bottom = Math.max(bottom, y + height); };
  for (const item of board.items) take(item.x, item.y, item.width, item.height);
  for (const stroke of board.strokes) for (const point of stroke.points) take(point.x, point.y);
  return right < left ? null : { left: left - 24, top: top - 24, width: right - left + 48, height: bottom - top + 48 };
}

const SHAPES = { rectangle: "M2 2H98V98H2Z", ellipse: "M2 50a48 48 0 1 0 96 0a48 48 0 1 0-96 0Z", diamond: "M50 2 98 50 50 98 2 50Z", triangle: "M50 3 98 96H2Z" };
const fileTitle = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.(?:md|markdown|edgeless|canva|comet-whiteboard|comet-todo|mindmap|flowchart)$/i, "");

function tasks(page: Page, into: Element, list: readonly { text: string; done: boolean; subtasks?: readonly { text: string; done: boolean }[] }[]): void {
  const rows = page.add(into, "ul", "comet-document-tasks");
  for (const task of list.slice(0, MOST.tasks)) {
    const row = page.add(rows, "li", task.done ? "is-done" : "");
    page.add(row, "i").setAttribute("aria-label", task.done ? "Done" : "Not done");
    page.add(row, "span", "", task.text || "Untitled");
    if (task.subtasks?.length) tasks(page, row, task.subtasks);
  }
}

function card(page: Page, into: Element, item: WhiteboardItem, rich: boolean): void {
  if (item.type === "image") { const picture = page.add(into, "img"); picture.src = item.image; picture.alt = item.text; picture.draggable = false; return; }
  if (item.type === "shape") {
    const shape = page.draw(into, "svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" });
    page.draw(shape, "path", { d: SHAPES[item.shape], ...(item.filled ? { class: "is-filled" } : {}) });
    page.add(into, "span", "", item.text);
    return;
  }
  if (item.type === "file") { page.add(into, "strong", "is-file", fileTitle(item.text)); return; }
  if (item.title) page.add(into, "strong", "", item.title);
  if (item.type === "todo") {
    // A card from before to-dos were a list has one, in its text.
    tasks(page, into, [...(item.text ? [{ text: item.text, done: item.done }] : []), ...item.todos]);
    return;
  }
  const text = page.add(into, "div", "comet-document-words");
  if (item.type === "link") text.textContent = item.links.map((link) => link.url.replace(/^https?:\/\/(?:www\.)?/, "")).join("\n");
  else if (rich) page.gone.push(page.host.note(text, item.text));
  else text.textContent = item.text;
}

function showBoard(page: Page, text: string): string | void {
  const board = parseWhiteboard(text), box = board && boardBox(board);
  if (!board) return "This edgeless can't be read.";
  if (!box) return "Nothing on this edgeless yet.";
  const frame = page.add(page.place, "div", "comet-document-board"), layer = page.add(frame, "div");
  Object.assign(layer.style, { width: `${box.width}px`, height: `${box.height}px` });
  const lines = page.draw(layer, "svg", { viewBox: `${box.left} ${box.top} ${box.width} ${box.height}`, "aria-hidden": "true" });
  for (const stroke of board.strokes) {
    const outline = strokeOutline(stroke), [first] = stroke.points;
    if (outline) page.draw(lines, "path", { d: outline, fill: stroke.color, stroke: "none" });
    else if (first) page.draw(lines, "path", { d: `M${stroke.points.map((point) => `${point.x} ${point.y}`).join("L")}${stroke.points.length === 1 ? `L${first.x + 0.01} ${first.y}` : ""}`, stroke: stroke.color, "stroke-width": stroke.width });
  }
  const byId = new Map(board.items.map((item) => [item.id, item]));
  for (const edge of board.connections) {
    const from = byId.get(edge.from), to = byId.get(edge.to);
    if (from && to) page.draw(lines, "path", { d: connectionGeometry(from, to).path, stroke: edge.color, "stroke-width": 2.5 });
  }
  board.items.forEach((item, index) => {
    const own = page.add(layer, "div", `comet-document-card is-${item.type}`);
    Object.assign(own.style, { left: `${item.x - box.left}px`, top: `${item.y - box.top}px`, width: `${item.width}px`, height: `${item.height}px` });
    own.style.setProperty("--card", item.color);
    card(page, own, item, index < MOST.richCards);
  });
  // All of it, as large as the width of the note and a sensible height let it be.
  let width = -1;
  const fit = () => {
    if (!frame.clientWidth || frame.clientWidth === width) return;
    width = frame.clientWidth;
    const scale = Math.min(1, width / box.width, MOST.boardHeight / box.height);
    frame.style.height = `${box.height * scale}px`;
    layer.style.transform = `translateX(${(width - box.width * scale) / 2}px) scale(${scale})`;
  };
  fit();
  if (typeof ResizeObserver !== "undefined") { const watch = new ResizeObserver(fit); watch.observe(frame); page.gone.push(() => watch.disconnect()); }
}

function showSheet(page: Page, bytes: Uint8Array): string | void {
  if (bytes.byteLength > MOST.sheetBytes) return "This spreadsheet is too large to show in a note. Its name opens it.";
  const sheet = parseSpreadsheet(new Map(Object.entries(unzipSync(bytes)))).sheets[0];
  if (!sheet?.width || !sheet.height) return "This spreadsheet is empty.";
  const columns = Math.min(sheet.width, MOST.columns), table = page.add(page.add(page.place, "div", "comet-document-sheet"), "table");
  const head = page.add(page.add(table, "thead"), "tr"), body = page.add(table, "tbody");
  page.add(head, "th");
  for (let col = 0; col < columns; col++) page.add(head, "th", "", columnLetter(col));
  sheet.rows.slice(0, MOST.rows).forEach((cells, index) => {
    const row = page.add(body, "tr");
    page.add(row, "th", "", String(index + 1));
    for (let col = 0; col < columns; col++) page.add(row, "td", cells[col] ? `is-${cells[col]!.kind}` : "", cells[col]?.text ?? "");
  });
  if (sheet.height > MOST.rows || sheet.width > columns) page.add(page.place, "p", "comet-document-more", `The first ${Math.min(sheet.height, MOST.rows)} of ${sheet.height} rows${sheet.width > columns ? `, ${columns} of ${sheet.width} columns` : ""}`);
}

/** Draw what a file of this kind holds. What it gives back is said instead when there is nothing to draw. */
async function draw(page: Page, kind: DocumentKind, alive: () => boolean, before: string | null): Promise<{ text: string | null; words?: string | void } | null> {
  if (kind === "sheet") {
    const bytes = await page.host.bytes();
    return alive() ? (page.place.replaceChildren(), { text: null, words: showSheet(page, bytes) }) : null;
  }
  const text = await page.host.text();
  if (!alive() || text === before) return null;
  page.gone.splice(0).forEach((run) => run());
  page.place.replaceChildren();
  let words: string | void = undefined;
  if (kind === "board") words = showBoard(page, text);
  else if (kind === "todo") {
    const board = parseTodo(text);
    if (!board) words = "This to-do board can't be read.";
    else if (!board.tasks.length) words = "No to-dos yet.";
    else { page.add(page.place, "p", "comet-document-more", `${board.tasks.filter((task) => task.done).length} of ${board.tasks.length} done`); tasks(page, page.place, board.tasks); }
  } else if (kind === "note") {
    if (text.trim()) page.gone.push(page.host.note(page.add(page.place, "div", "comet-document-words"), text.slice(0, MOST.note)));
    else words = "This note is empty.";
    if (text.length > MOST.note) page.add(page.place, "p", "comet-document-more", "Only the beginning is shown. The name opens all of it.");
  } else {
    // As wide as the note lets it be and as high as that makes it; a very tall one is scrolled.
    const place = page.add(page.place, "div", "comet-document-drawing");
    page.gone.push(showDrawing(place, kind, text, { sized: ({ width, height }) => { place.style.height = `${Math.ceil(height * Math.min(1, place.clientWidth / width))}px`; } }));
  }
  return { text, words };
}

/**
 * Show a document in `place`, and again whenever `again` is called. A document
 * inside a document that is shown stays a name: two notes that hold each other
 * would never end.
 */
export function showDocument(place: HTMLElement, kind: DocumentKind, host: DocumentHost): { again: () => void; destroy: () => void } {
  const page = new Page(place, host);
  let turn = 0, shown: string | null = null;
  place.classList.add("comet-document", `is-${kind}`);
  const again = () => {
    const mine = ++turn;
    draw(page, kind, () => mine === turn, shown).then((made) => {
      if (!made) return;
      shown = made.text;
      if (made.words) page.add(place, "p", "comet-document-more", made.words);
    }, (reason: unknown) => {
      if (mine !== turn) return;
      shown = null;
      page.gone.splice(0).forEach((run) => run());
      place.replaceChildren();
      page.add(place, "p", "comet-document-more", kind === "sheet" && reason instanceof Error ? reason.message : "This file can't be read. It may have been moved or deleted.").setAttribute("role", "alert");
    });
  };
  again();
  return { again, destroy: () => { turn++; page.gone.splice(0).forEach((run) => run()); } };
}

/** Whether this place is itself inside a document shown in a note. */
export const insideDocument = (place: Element) => Boolean(place.parentElement?.closest(".comet-document"));
