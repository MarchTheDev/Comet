import { safeWebUrl } from "./webAddress";
import { TODO_CONNECTION_COLOR, TODO_MAX_COORD, todoId } from "./todo";

export type WhiteboardItemType = "text" | "todo" | "image" | "shape" | "link" | "file";
export type WhiteboardShape = "rectangle" | "ellipse" | "diamond" | "triangle";

export interface WhiteboardTodoEntry {
  id: string;
  text: string;
  done: boolean;
}

export interface WhiteboardLinkEntry {
  id: string;
  url: string;
  showEmbed: boolean;
}

export interface WhiteboardItem {
  id: string;
  type: WhiteboardItemType;
  x: number;
  y: number;
  text: string;
  done: boolean;
  color: string;
  image: string;
  width: number;
  height: number;
  shape: WhiteboardShape;
  filled: boolean;
  title: string;
  todos: WhiteboardTodoEntry[];
  links: WhiteboardLinkEntry[];
  /**
   * File cards only: "icon" is the file's icon and name, opened in a quick
   * view by a click; "preview" is a box showing what is in the file. A file
   * card saved before this existed has none and is shown as an icon.
   */
  view?: WhiteboardFileView;
}

export type WhiteboardFileView = "icon" | "preview";
/** The size a file card takes in each view. Pictures get more room, to be readable. */
export const FILE_ICON_SIZE = { width: 160, height: 128 };
/** From this width on, the strip on top of a file shown as an icon has room for the word FILE, like any other box. */
export const FILE_LABEL_ROOM = 200;
export const FILE_PREVIEW_SIZE = { width: 400, height: 320 };
export const FILE_PICTURE_SIZE = { width: 420, height: 340 };

/** The height of a card's top strip, and the room left around a picture inside it. */
const CARD_HEADER = 34;
const PICTURE_PADDING = 10;
/**
 * The size of the card for a picture just added: the picture keeps its own
 * shape and is shown as large as it is, up to 560 by 420, and never so small
 * that it cannot be made out.
 */
export function pictureCardSize(naturalWidth: number, naturalHeight: number): { width: number; height: number } {
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return { width: 360, height: 280 };
  const fit = Math.min(560 / naturalWidth, 420 / naturalHeight, 1);
  // A tiny picture (an icon, a small screenshot) is brought up to a readable size.
  const grow = Math.max(fit, Math.min(260 / naturalWidth, 200 / naturalHeight));
  const scale = Math.min(grow, 560 / naturalWidth, 420 / naturalHeight);
  return {
    width: Math.max(160, Math.round(naturalWidth * scale) + PICTURE_PADDING),
    height: Math.max(110, Math.round(naturalHeight * scale) + CARD_HEADER + PICTURE_PADDING),
  };
}

export interface WhiteboardConnection {
  from: string;
  to: string;
  color: string;
}

export interface WhiteboardStroke {
  id: string;
  color: string;
  width: number;
  points: WhiteboardStrokePoint[];
}
/** `p`: how hard the pencil was pressed there, 0 to 1. A stroke of a mouse or a finger has none. */
export interface WhiteboardStrokePoint { x: number; y: number; p?: number }

export interface WhiteboardDocument {
  format: "comet-whiteboard";
  version: 2 | 3 | 4 | 5 | 6 | 7;
  items: WhiteboardItem[];
  connections: WhiteboardConnection[];
  strokes: WhiteboardStroke[];
}

export const newWhiteboard = (): WhiteboardDocument => ({
  format: "comet-whiteboard",
  version: 2,
  items: [],
  connections: [],
  strokes: [],
});

export const newWhiteboardTodo = (text = ""): WhiteboardTodoEntry => ({
  id: todoId(),
  text,
  done: false,
});

export const newWhiteboardLink = (url: string, showEmbed = true): WhiteboardLinkEntry => ({
  id: todoId(),
  url,
  showEmbed,
});

// Version 3 adds small shapes. Version 4 adds explicit per-shape fill.
// Version 5 adds custom card titles, multi-item whiteboard to-dos, and link cards.
// Version 6 adds file cards: a file of the workspace shown on the board. The
// card's text is the file's place in the workspace ("Notes/Plan.md").
// Version 7 adds how hard a pencil was pressed along a stroke.
// Older builds refuse versions they cannot faithfully preserve instead of losing data.
export const serializeWhiteboard = (board: WhiteboardDocument): string => {
  const needsV7 = board.version === 7 || board.strokes.some((stroke) => stroke.points.some((point) => point.p !== undefined));
  const needsV6 = needsV7 || board.version === 6 || board.items.some((item) => item.type === "file");
  const needsV5 =
    needsV6 ||
    board.version === 5 ||
    board.items.some(
      (item) =>
        item.type === "link" ||
        ((item.type === "text" || item.type === "todo") && !!item.title) ||
        (item.type === "todo" && (item.todos?.length ?? 0) > 0) ||
        (item.links?.length ?? 0) > 0,
    );
  const needsV4 =
    needsV5 ||
    board.version === 4 ||
    board.items.some((item) => item.type === "shape" && item.filled);
  const needsV3 =
    needsV4 ||
    board.version === 3 ||
    board.items.some((item) => item.type === "shape" && (item.width < 160 || item.height < 110));
  const version: WhiteboardDocument["version"] = needsV7 ? 7 : needsV6 ? 6 : needsV5 ? 5 : needsV4 ? 4 : needsV3 ? 3 : 2;
  const items = board.items.map(({ filled, title, todos, links, view, ...item }) => {
    const out: Record<string, unknown> = { ...item };
    if (item.type === "file") out.view = view === "preview" ? "preview" : "icon";
    if (version >= 4 && item.type === "shape") out.filled = !!filled;
    if (version >= 5 && item.type === "text") out.title = title ?? "";
    if (version >= 5 && item.type === "todo") {
      if (title) out.title = title;
      out.todos = (todos ?? []).map((entry) => ({
        id: entry.id,
        text: entry.text,
        done: !!entry.done,
      }));
    }
    if (version >= 5 && item.type === "link") {
      out.title = title ?? "";
      out.links = (links ?? []).map((entry) => ({
        id: entry.id,
        url: entry.url,
        showEmbed: entry.showEmbed !== false,
      }));
    }
    return out;
  });
  return `${JSON.stringify({ ...board, version, items }, null, 2)}\n`;
};

export function newWhiteboardItem(
  type: WhiteboardItemType,
  x: number,
  y: number,
  image = "",
  shape: WhiteboardShape = "rectangle",
): WhiteboardItem {
  return {
    id: todoId(),
    type,
    x,
    y,
    text: "",
    done: false,
    color: "#9c9fe1",
    image,
    width: type === "link" ? 330 : type === "file" ? FILE_ICON_SIZE.width : 240,
    // A to-do card no longer grows as items are added, so it starts with room for a few.
    height: type === "link" ? 230 : type === "file" ? FILE_ICON_SIZE.height : type === "todo" ? 200 : 150,
    ...(type === "file" ? { view: "icon" as WhiteboardFileView } : {}),
    shape,
    filled: false,
    title: "",
    todos: [],
    links: [],
  };
}

export { TODO_CONNECTION_COLOR };

/**
 * Whether text is a usable place of a file inside the workspace: forward
 * slashes, no way out of the workspace, nothing absolute.
 */
export function isWorkspaceFilePath(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.length > 1024) return false;
  if (/[\\\0]/.test(value) || value.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(value)) return false;
  return value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
const color = (value: unknown) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const id = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 100;
const position = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= TODO_MAX_COORD;
const legacyKeys = ["id", "type", "x", "y", "text", "done", "color", "image"];

/** Read legacy boards without changing the file; the new format is saved only on edit. */
export function parseWhiteboard(text: string): WhiteboardDocument | null {
  try {
    const root: unknown = JSON.parse(text);
    if (
      !object(root) ||
      root.format !== "comet-whiteboard" ||
      (root.version !== 1 &&
        root.version !== 2 &&
        root.version !== 3 &&
        root.version !== 4 &&
        root.version !== 5 &&
        root.version !== 6 &&
        root.version !== 7)
    ) {
      return null;
    }
    const ver = root.version;
    const legacy = ver === 1;
    if (
      !exact(
        root,
        legacy
          ? ["format", "version", "items", "connections"]
          : ["format", "version", "items", "connections", "strokes"],
      ) ||
      !Array.isArray(root.items) ||
      root.items.length > 1000 ||
      !Array.isArray(root.connections) ||
      root.connections.length > 5000
    ) {
      return null;
    }

    const allowedTypes = legacy
      ? ["text", "todo", "image"]
      : ver >= 6
        ? ["text", "todo", "image", "shape", "link", "file"]
        : ver >= 5
        ? ["text", "todo", "image", "shape", "link"]
        : ["text", "todo", "image", "shape"];

    const ids = new Set<string>();
    const items: WhiteboardItem[] = [];
    for (const item of root.items) {
      if (!object(item)) return null;
      const hasTodoTitle =
        ver >= 5 && item.type === "todo" && Object.prototype.hasOwnProperty.call(item, "title");
      const hasFileView = ver >= 6 && item.type === "file" && Object.prototype.hasOwnProperty.call(item, "view");
      const expectedKeys = legacy
        ? legacyKeys
        : [
            ...(hasFileView ? ["view"] : []),
            ...legacyKeys,
            "width",
            "height",
            "shape",
            ...(ver >= 4 && item.type === "shape" ? ["filled"] : []),
            ...(ver >= 5 && item.type === "text" ? ["title"] : []),
            ...(hasTodoTitle ? ["title"] : []),
            ...(ver >= 5 && item.type === "todo" ? ["todos"] : []),
            ...(ver >= 5 && item.type === "link" ? ["title", "links"] : []),
          ];
      if (
        !exact(item, expectedKeys) ||
        !id(item.id) ||
        ids.has(item.id) ||
        !allowedTypes.includes(String(item.type)) ||
        typeof item.text !== "string" ||
        item.text.length > 10000 ||
        typeof item.done !== "boolean" ||
        !color(item.color) ||
        !position(item.x) ||
        !position(item.y) ||
        typeof item.image !== "string"
      ) {
        return null;
      }
      if (ver >= 4 && item.type === "shape" && typeof item.filled !== "boolean") return null;
      if (item.type === "file" && !isWorkspaceFilePath(item.text)) return null;
      if (hasFileView && item.view !== "icon" && item.view !== "preview") return null;
      if (
        ver >= 5 &&
        (item.type === "text" || item.type === "link" || hasTodoTitle) &&
        (typeof item.title !== "string" || item.title.length > 120)
      ) {
        return null;
      }

      const parsedTodos: WhiteboardTodoEntry[] = [];
      if (ver >= 5 && item.type === "todo") {
        if (!Array.isArray(item.todos) || item.todos.length > 200) return null;
        const todoIds = new Set<string>();
        for (const entry of item.todos) {
          if (
            !object(entry) ||
            !exact(entry, ["id", "text", "done"]) ||
            !id(entry.id) ||
            todoIds.has(entry.id) ||
            typeof entry.text !== "string" ||
            entry.text.length > 2000 ||
            typeof entry.done !== "boolean"
          ) {
            return null;
          }
          todoIds.add(entry.id);
          parsedTodos.push({ id: entry.id, text: entry.text, done: entry.done });
        }
      }

      const parsedLinks: WhiteboardLinkEntry[] = [];
      if (ver >= 5 && item.type === "link") {
        if (!Array.isArray(item.links) || item.links.length > 100) return null;
        const linkIds = new Set<string>();
        for (const entry of item.links) {
          if (
            !object(entry) ||
            !exact(entry, ["id", "url", "showEmbed"]) ||
            !id(entry.id) ||
            linkIds.has(entry.id) ||
            typeof entry.url !== "string" ||
            entry.url.length > 2048 ||
            !safeWebUrl(entry.url) ||
            typeof entry.showEmbed !== "boolean"
          ) {
            return null;
          }
          linkIds.add(entry.id);
          parsedLinks.push({ id: entry.id, url: entry.url, showEmbed: entry.showEmbed });
        }
      }

      if (
        item.type === "image"
          ? item.image.length > 2_900_000 ||
            !/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(item.image)
          : item.image !== ""
      ) {
        return null;
      }
      if (
        !legacy &&
        (typeof item.width !== "number" ||
          !Number.isFinite(item.width) ||
          item.width < (ver >= 3 && item.type === "shape" ? 30 : 160) ||
          item.width > 1600 ||
          typeof item.height !== "number" ||
          !Number.isFinite(item.height) ||
          item.height < (ver >= 3 && item.type === "shape" ? 30 : 110) ||
          item.height > 1200 ||
          !["rectangle", "ellipse", "diamond", "triangle"].includes(String(item.shape)))
      ) {
        return null;
      }

      ids.add(item.id);
      items.push({
        ...(item as unknown as WhiteboardItem),
        width: legacy ? 240 : (item.width as number),
        height: legacy ? 150 : (item.height as number),
        shape: legacy ? "rectangle" : (item.shape as WhiteboardShape),
        // A file card from before the icon view becomes an icon of the usual
        // size. An icon saved as one keeps the size it was given.
        ...(item.type === "file"
          ? hasFileView
            ? { view: (item.view === "preview" ? "preview" : "icon") as WhiteboardFileView }
            : { view: "icon" as WhiteboardFileView, ...FILE_ICON_SIZE }
          : {}),
        filled: ver >= 4 && item.type === "shape" ? (item.filled as boolean) : false,
        title:
          ver >= 5 && (item.type === "text" || item.type === "link" || hasTodoTitle)
            ? (item.title as string)
            : "",
        todos: parsedTodos,
        links: parsedLinks,
      });
    }

    const links = new Set<string>();
    for (const edge of root.connections) {
      if (
        !object(edge) ||
        !exact(edge, ["from", "to", "color"]) ||
        !id(edge.from) ||
        !id(edge.to) ||
        edge.from === edge.to ||
        !ids.has(edge.from) ||
        !ids.has(edge.to) ||
        !color(edge.color)
      ) {
        return null;
      }
      const key = JSON.stringify([edge.from, edge.to]);
      if (links.has(key)) return null;
      links.add(key);
    }

    const strokes: WhiteboardStroke[] = [];
    if (!legacy) {
      if (!Array.isArray(root.strokes) || root.strokes.length > 5000) return null;
      const strokeIds = new Set<string>();
      let points = 0;
      for (const stroke of root.strokes) {
        if (
          !object(stroke) ||
          !exact(stroke, ["id", "color", "width", "points"]) ||
          !id(stroke.id) ||
          strokeIds.has(stroke.id) ||
          !color(stroke.color) ||
          typeof stroke.width !== "number" ||
          !Number.isFinite(stroke.width) ||
          stroke.width < 1 ||
          stroke.width > 30 ||
          !Array.isArray(stroke.points) ||
          stroke.points.length < 1 ||
          stroke.points.length > 5000 ||
          (points += stroke.points.length) > 100_000
        ) {
          return null;
        }
        for (const p of stroke.points) {
          if (!object(p) || !position(p.x) || !position(p.y)) return null;
          const pressed = ver >= 7 && "p" in p;
          if (!exact(p, pressed ? ["x", "y", "p"] : ["x", "y"]) || (pressed && !(typeof p.p === "number" && p.p >= 0 && p.p <= 1))) return null;
        }
        strokeIds.add(stroke.id);
        strokes.push(stroke as unknown as WhiteboardStroke);
      }
    }

    return {
      format: "comet-whiteboard",
      version: ver === 7 ? 7 : ver === 6 ? 6 : ver === 5 ? 5 : ver === 4 ? 4 : ver === 3 ? 3 : 2,
      items,
      connections: root.connections as unknown as WhiteboardConnection[],
      strokes,
    };
  } catch {
    return null;
  }
}

/** The room kept left of and above the first thing on a board, for what hangs off its edge. */
const EDGE = 40;

/**
 * A board whose places all fit in the file. Something moved left of or above
 * 0,0 moves everything over by as much instead, so nothing on the board changes
 * place against the rest. `dx` and `dy` say how far over it went.
 */
export function roomAtTheEdges(board: WhiteboardDocument): { board: WhiteboardDocument; dx: number; dy: number } {
  let left = 0;
  let top = 0;
  for (const p of [...board.items, ...board.strokes.flatMap((stroke) => stroke.points)]) {
    left = Math.min(left, p.x);
    top = Math.min(top, p.y);
  }
  const dx = left < 0 ? EDGE - left : 0;
  const dy = top < 0 ? EDGE - top : 0;
  if (!dx && !dy) return { board, dx, dy };
  const over = <T extends { x: number; y: number }>(p: T): T => ({ ...p, x: p.x + dx, y: p.y + dy });
  return { board: { ...board, items: board.items.map(over), strokes: board.strokes.map((stroke) => ({ ...stroke, points: stroke.points.map(over) })) }, dx, dy };
}

/** The same cards, strokes and connections again, under new ids and moved by `shift`. */
export function copyOfItems(from: Pick<WhiteboardDocument, "items" | "connections" | "strokes">, shift: { x: number; y: number }): Pick<WhiteboardDocument, "items" | "connections" | "strokes"> {
  const ids = new Map(from.items.map((item) => [item.id, todoId()]));
  return {
    items: from.items.map((item) => ({ ...item, id: ids.get(item.id)!, x: item.x + shift.x, y: item.y + shift.y })),
    connections: from.connections.map((edge) => ({ ...edge, from: ids.get(edge.from)!, to: ids.get(edge.to)! })),
    strokes: from.strokes.map((stroke) => ({ ...stroke, id: todoId(), points: stroke.points.map((p) => ({ ...p, x: p.x + shift.x, y: p.y + shift.y })) })),
  };
}

/**
 * How far a board should reach to the right and down for what is on screen:
 * one more screen past the view on each side, so moving across the board never
 * runs into an edge until the far limit of the file format.
 */
export function boardRoom(view: { left: number; top: number; width: number; height: number }, zoom: number): { width: number; height: number } {
  const scale = zoom > 0 ? zoom : 1;
  const reach = (start: number, length: number) => Math.min(TODO_MAX_COORD, Math.ceil((start + Math.max(length, 400) * 2) / scale));
  return { width: reach(view.left, view.width), height: reach(view.top, view.height) };
}

/**
 * The outline of a stroke a pencil was pressed on, to be filled with its
 * colour: thin where it was pressed lightly, thick where it was pressed hard.
 * It is a dot for each point and a band between two, one after the other, so
 * the outline of a stroke that grows only grows at its end. Null for a stroke
 * without pressure, which is one line of its width.
 */
export function strokeOutline(stroke: Pick<WhiteboardStroke, "width" | "points">): string | null {
  if (!stroke.points.some((point) => point.p !== undefined)) return null;
  const n = (value: number) => Math.round(value * 100) / 100;
  const radius = (point: WhiteboardStrokePoint) => (stroke.width * (0.3 + 1.2 * (point.p ?? 0.5))) / 2;
  return stroke.points.map((point, index) => {
    const r = radius(point), dot = `M${n(point.x - r)} ${n(point.y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;
    const last = stroke.points[index - 1], length = last ? Math.hypot(point.x - last.x, point.y - last.y) : 0;
    if (!length) return dot;
    // Every piece is drawn the same way round, so where two lie over each other nothing is cut out.
    const across = { x: (point.y - last.y) / length, y: (last.x - point.x) / length }, before = radius(last);
    const corner = (at: WhiteboardStrokePoint, by: number) => `${n(at.x + across.x * by)} ${n(at.y + across.y * by)}`;
    return `${dot}M${corner(last, before)}L${corner(last, -before)}L${corner(point, -r)}L${corner(point, r)}z`;
  }).join("");
}
