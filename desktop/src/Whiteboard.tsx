import { Editor } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Diamond,
  ExternalLink,
  GripVertical,
  ImagePlus,
  Link2,
  ListChecks,
  ArrowUpRight,
  Copy,
  FileText,
  Hand,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Network,
  Minus,
  MousePointer2,
  PaintBucket,
  PanelTop,
  Pencil,
  Plus,
  RotateCcw,
  Scan,
  Spline,
  Square,
  Trash2,
  Triangle,
  Type,
  Workflow,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { ClearBoardDialog } from "./ClearBoardDialog";
import { ColorMenu } from "./ColorMenu";
import { LinkDialog } from "./LinkDialog";
import {
  extractLinksFromText,
  LinkEmbedCard,
  LinkEmbeds,
  normalizeEmbedUrl,
  openExternalWebUrl,
  showSystemPath,
  SystemPaths,
} from "./utils/linkEmbeds";
import { useFullScreen } from "./utils/useFullScreen";
import { inlineLinkAt, insertInlineLink, removeInlineLink } from "./utils/inlineLinks";
import { droppedBrowserLink } from "./utils/links";
import { noteTypingEvent } from "./utils/typingLog";
import { keepPlace, readPlace, remembersPlaces } from "../../shared/ts/lastPlace";
import { writingEnd } from "../../shared/ts/footnoteBlocks";
import { cleanNoteMarkdown } from "../../shared/ts/markdown";
import { FLOWCHART_START } from "../../shared/ts/flowchart";
import { MIND_MAP_ARRANGED } from "../../shared/ts/mapBlock";
import { MIND_MAP_START } from "../../shared/ts/mindMap";
import {
  cometLinkExtension,
  NOTE_KIT,
  noteBlockExtensions,
  CometFlowchart,
  CometMindMap,
} from "./utils/noteExtensions";
import { CometTriggerMenus } from "../../shared/ts/triggerMenus";
import { templateItems } from "./utils/templates";
import { noteMedia } from "./utils/noteMedia";
import { readNote } from "./utils/vaultBridge";
import { richTextExtensions } from "./utils/richText";
import type { SaveState } from "./utils/saveQueue";
import { TODO_MAX_COORD, todoId } from "./utils/todo";
import { connectionGeometry, snapBox, snapResize, type CardRect, type Point, type SnapGuide } from "./utils/todoGeometry";
import { routeConnection } from "./utils/connectionRoute";
import { beginListReorder, movedInList } from "./utils/arrange";
import { tableColumns } from "../../shared/ts/copyBlocks";
import { drawingSize } from "../../shared/ts/drawingView";
import { drawingIn, mapScale, withMapScale } from "../../shared/ts/drawingFile";
import { WhiteboardFileBody, WhiteboardFilePicker, drawingFileSize, findWorkspaceFile } from "./WhiteboardFileCard";
import { WhiteboardQuickView } from "./WhiteboardQuickView";
import { fileKind } from "./utils/fileTypes";
import { isMarkdown, parentPath, relativePath, resolveVaultAsset, type Entry } from "./utils/vault";
import { systemPath } from "./utils/systemPaths";
import { boardRoom, copyOfItems, isWorkspaceFilePath, parseWhiteboard, roomAtTheEdges, serializeWhiteboard, strokeOutline } from "./utils/whiteboard";

const NO_ENTRIES: readonly Entry[] = [];
import { isStandaloneTextInput, UndoHistory, undoRedoKey } from "./utils/undoHistory";
import { VideoEmbeds } from "./utils/videoEmbeds";
import {
  newWhiteboard,
  newWhiteboardItem,
  pictureCardSize,
  FILE_ICON_SIZE,
  FILE_LABEL_ROOM,
  FILE_PICTURE_SIZE,
  FILE_PREVIEW_SIZE,
  newWhiteboardLink,
  newWhiteboardTodo,
  TODO_CONNECTION_COLOR,
  type WhiteboardDocument,
  type WhiteboardItem,
  type WhiteboardItemType,
  type WhiteboardLinkEntry,
  type WhiteboardShape,
  type WhiteboardStroke,
} from "./utils/whiteboard";
import { WhiteboardTodoText } from "./WhiteboardTodoText";

// Left of and above the first card there is still surface: a place may be
// negative until it is saved, when `roomAtTheEdges` moves everything over.
const clamp = (value: number) => Math.max(-TODO_MAX_COORD, Math.min(TODO_MAX_COORD, Math.round(value)));
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
const clampRange = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(value)));
/** How hard a pencil is pressed; a mouse and a finger say nothing about it. */
const pressure = (event: { pointerType: string; pressure: number }) => (event.pointerType === "pen" ? { p: Math.round(event.pressure * 100) / 100 } : {});
const strokePath = (points: Point[]) =>
  points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ") +
  (points.length === 1 ? " l0.01 0" : "");
const shapeBounds = (start: Point, end: Point) => ({
  x: clamp(Math.min(start.x, end.x)),
  y: clamp(Math.min(start.y, end.y)),
  width: Math.max(30, Math.min(1600, Math.abs(end.x - start.x))),
  height: Math.max(30, Math.min(1200, Math.abs(end.y - start.y))),
});

const escapeAttr = (value: string) =>
  typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(value)
    : value.replace(/["\\]/g, "\\$&");

export type ResizeCorner = "nw" | "ne" | "sw" | "se";

const RESIZE_CORNERS: { corner: ResizeCorner; labelSuffix: string }[] = [
  { corner: "nw", labelSuffix: " top-left" },
  { corner: "ne", labelSuffix: " top-right" },
  { corner: "sw", labelSuffix: " bottom-left" },
  { corner: "se", labelSuffix: "" },
];

export function resizeWhiteboardItem(
  item: Pick<WhiteboardItem, "type" | "x" | "y" | "width" | "height">,
  corner: ResizeCorner,
  dx: number,
  dy: number,
): { x: number; y: number; width: number; height: number } {
  const minW = item.type === "shape" ? 30 : 160;
  const maxW = 1600;
  const minH = item.type === "shape" ? 30 : 110;
  const maxH = 1200;
  const right = item.x + item.width;
  const bottom = item.y + item.height;

  let x = item.x;
  let width = item.width;
  if (corner === "nw" || corner === "sw") {
    const minX = right - maxW;
    const maxX = right - minW;
    x = clampRange(item.x + dx, minX, maxX);
    width = clampRange(right - x, minW, maxW);
  } else {
    width = clampRange(item.width + dx, minW, maxW);
  }

  let y = item.y;
  let height = item.height;
  if (corner === "nw" || corner === "ne") {
    const minY = bottom - maxH;
    const maxY = bottom - minH;
    y = clampRange(item.y + dy, minY, maxY);
    height = clampRange(bottom - y, minH, maxH);
  } else {
    height = clampRange(item.height + dy, minH, maxH);
  }

  return { x, y, width, height };
}

/**
 * How far one turn of the wheel should move the canvas sideways, in pixels.
 * A mouse reports the turn on the vertical axis; a trackpad may already report
 * it sideways. Wheels that count in lines or pages are converted.
 */
export function sidewaysWheelDistance(
  event: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode">,
  pageWidth: number,
): number {
  const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  if (!Number.isFinite(raw)) return 0;
  return raw * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? Math.max(1, pageWidth * 0.9) : 1);
}

export interface WhiteboardViewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a new box goes: an open spot in the part of the board that is on
 * screen, so it does not land on top of what is already there. When the part
 * on screen has no room for it (a picture is large), it goes to the nearest
 * open spot elsewhere on the board instead of over other boxes; the board is
 * then moved to show it.
 */
export function findOpenWhiteboardSpot(
  items: Pick<WhiteboardItem, "type" | "x" | "y" | "width" | "height">[],
  itemSize: { width: number; height: number },
  viewport: WhiteboardViewport,
  margin = 16,
): Point {
  const padX = 48;
  const padY = 48;
  const startX = clamp(viewport.x + padX);
  const startY = clamp(viewport.y + padY);
  const maxX = Math.max(startX, clamp(viewport.x + viewport.width - itemSize.width - padX));
  const maxY = Math.max(startY, clamp(viewport.y + viewport.height - itemSize.height - padY));
  const stepX = 42;
  const stepY = 42;

  const overlaps = (
    x: number,
    y: number,
    obstacles: Pick<WhiteboardItem, "x" | "y" | "width" | "height">[],
  ) =>
    obstacles.some(
      (other) =>
        x - margin < other.x + other.width &&
        x + itemSize.width + margin > other.x &&
        y - margin < other.y + other.height &&
        y + itemSize.height + margin > other.y,
    );

  // Pass 1: avoid every existing item (including shapes).
  for (let y = startY; y <= maxY; y += stepY) {
    for (let x = startX; x <= maxX; x += stepX) {
      if (!overlaps(x, y, items)) return { x: clamp(x), y: clamp(y) };
    }
  }

  // Pass 2: if a large background shape covers the viewport, avoid non-shape windows.
  const windowsOnly = items.filter((item) => item.type !== "shape");
  if (windowsOnly.length < items.length) {
    for (let y = startY; y <= maxY; y += stepY) {
      for (let x = startX; x <= maxX; x += stepX) {
        if (!overlaps(x, y, windowsOnly)) return { x: clamp(x), y: clamp(y) };
      }
    }
  }

  // Pass 3: no room on screen. Take the open spot nearest to what is on
  // screen, wherever it is on the board. Past the last box there is always room.
  for (const obstacles of windowsOnly.length < items.length ? [items, windowsOnly] : [items]) {
    const nearX = Math.min(0, viewport.x);
    const nearY = Math.min(0, viewport.y);
    const farX = Math.min(TODO_MAX_COORD - itemSize.width, Math.max(viewport.x + viewport.width, ...obstacles.map((other) => other.x + other.width + margin + 1)));
    const farY = Math.min(TODO_MAX_COORD - itemSize.height, Math.max(viewport.y + viewport.height, ...obstacles.map((other) => other.y + other.height + margin + 1)));
    const step = Math.max(stepX, Math.ceil(Math.sqrt(((farX - nearX + 1) * (farY - nearY + 1)) / 40000)));
    const centerX = viewport.x + viewport.width / 2;
    const centerY = viewport.y + viewport.height / 2;
    let best: Point | null = null;
    let bestScore = Infinity;
    const consider = (x: number, y: number) => {
      if (x < nearX || y < nearY || x > farX || y > farY || overlaps(x, y, obstacles)) return;
      // How far the box would be outside the screen comes first, then how far from its middle.
      const outside = Math.max(0, viewport.x - x, x + itemSize.width - (viewport.x + viewport.width)) + Math.max(0, viewport.y - y, y + itemSize.height - (viewport.y + viewport.height));
      const score = outside * 4 + Math.hypot(x + itemSize.width / 2 - centerX, y + itemSize.height / 2 - centerY);
      if (score < bestScore) { bestScore = score; best = { x: clamp(x), y: clamp(y) }; }
    };
    for (let y = nearY; y <= farY; y += step) for (let x = nearX; x <= farX; x += step) consider(x, y);
    // Right beside and right below each box, where the grid may not land exactly.
    for (const other of obstacles) {
      consider(other.x + other.width + margin + 1, other.y);
      consider(other.x, other.y + other.height + margin + 1);
    }
    consider(farX, clamp(viewport.y + padY));
    consider(clamp(viewport.x + padX), farY);
    if (best) return best;
  }

  // Nowhere at all (a board filled to its edge): stagger inside the viewport.
  const count = items.length;
  const spanX = Math.max(1, maxX - startX);
  const spanY = Math.max(1, maxY - startY);
  return {
    x: clamp(startX + ((count * 36) % (spanX + 1))),
    y: clamp(startY + ((count * 28) % (spanY + 1))),
  };
}

/** A shape as large as the box it is in: the line runs along the box's own edge. */
function ShapeOutline({ shape, ...svg }: { shape: WhiteboardShape; className: string; style?: CSSProperties }) {
  return (
    <svg {...svg} viewBox={shape === "rectangle" ? undefined : "0 0 100 100"} preserveAspectRatio="none" aria-hidden="true">
      {shape === "ellipse" ? (
        <ellipse cx="50" cy="50" rx="50" ry="50" />
      ) : shape === "diamond" ? (
        <polygon points="50,0 100,50 50,100 0,50" />
      ) : shape === "triangle" ? (
        <polygon points="50,0 100,100 0,100" />
      ) : (
        // Without a view box, so its corners stay round however long it is made.
        <rect width="100%" height="100%" rx="14" />
      )}
    </svg>
  );
}

/** The workspace a canvas text box (or to-do) can resolve typed places
 * against: `folder/note.md` as written, from the canvas's folder or the
 * workspace root, to the file it names there. */
function boardWorkspace(vault: string, entries: readonly Entry[], board: string, openFile: ((path: string) => void) | undefined) {
  if (!vault || !openFile) return null;
  const inside = (value: string): string | null => {
    const parts: string[] = [];
    for (const part of value.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") { if (!parts.length) return null; parts.pop(); continue; }
      parts.push(part);
    }
    return parts.length ? parts.join("/") : null;
  };
  const files = new Map<string, string>();
  for (const entry of entries) {
    const rel = relativePath(entry.path, vault);
    if (rel && rel !== ".") files.set(rel, entry.path);
  }
  const boardDir = board ? relativePath(parentPath(board), vault) : "";
  return {
    resolve: (place: string) => {
      const fromRoot = inside(place);
      if (fromRoot && files.has(fromRoot)) return files.get(fromRoot) ?? null;
      const joined = inside(`${boardDir === "." ? "" : boardDir}/${place}`);
      return joined && files.has(joined) ? files.get(joined) ?? null : null;
    },
    open: openFile,
  };
}

function WhiteboardRichText({
  boardPath,
  itemId,
  text,
  autoFocus,
  focusAt,
  onAutoFocused,
  onChange,
  vault = "",
  entries = NO_ENTRIES,
  onOpenFile,
  note = false,
}: {
  /** The note itself, in the middle of its own edgeless: `boardPath` is the note, and it is written whole. */
  note?: boolean;
  boardPath: string;
  itemId: string;
  text: string;
  autoFocus: boolean;
  /** Where the box was pressed, for the caret; without it the caret goes to the end. */
  focusAt: { current: Point | null };
  onAutoFocused: () => void;
  onChange: (next: string) => void;
  /** The board's workspace: typed places inside it (`folder/note.md`) become links to its files. */
  vault?: string;
  entries?: readonly Entry[];
  onOpenFile?: (path: string) => void;
}) {
  const scope = note ? boardPath : `wb:${boardPath || "memory"}:${itemId}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const workspaceRef = useRef({ vault, entries, onOpenFile, boardPath });
  workspaceRef.current = { vault, entries, onOpenFile, boardPath };
  const sentRef = useRef<{ values: string[]; at: number }>({ values: [], at: -Infinity });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const initialTextRef = useRef(cleanNoteMarkdown(text));
  const lastSerializedRef = useRef(initialTextRef.current);
  useEffect(() => {
    const mount = hostRef.current;
    if (!mount) return;
    const instance = new Editor({
      element: mount,
      content: initialTextRef.current,
      contentType: "markdown",
      extensions: [
        StarterKit.configure(NOTE_KIT),
        cometLinkExtension,
        ...noteBlockExtensions, CometMindMap, CometFlowchart,
        // The same `/` blocks (and `@` dates) as a note, inside a canvas text box.
        CometTriggerMenus.configure({
          getTemplates: () => templateItems(workspaceRef.current.vault, workspaceRef.current.entries),
        }),
        ...richTextExtensions,
        noteMedia(() => ({ vault: workspaceRef.current.vault, note: workspaceRef.current.boardPath })),
        VideoEmbeds.configure({ getScope: () => scopeRef.current }),
        LinkEmbeds.configure({
          getScope: () => scopeRef.current,
          onOpenUrl: openExternalWebUrl,
        }),
        SystemPaths.configure({
          // The press is routed by the wrapper's click handler below: a
          // canvas sits inside a scaled surface, where the editor's own
          // press handling cannot be trusted with it.
          openOnClick: false,
          getWorkspace: () => { const { vault: wsVault, entries: wsEntries, onOpenFile: openFile, boardPath: board } = workspaceRef.current; return boardWorkspace(wsVault, wsEntries, board, openFile); },
        }),
        Markdown,
      ],
      editorProps: {
        attributes: {
          class: note ? "comet-editor-prose" : "comet-editor-prose whiteboard-prose",
          role: "textbox",
          "aria-label": note ? "Note text" : "Text box text",
          "aria-multiline": "true",
          "data-placeholder": "Start writing…",
        },
      },
      onUpdate: ({ editor: current }) => {
        const whole = cleanNoteMarkdown(current.getMarkdown());
        const next = note ? whole : whole.slice(0, 10000);
        // The editor tidies its copy as soon as it is clicked into. A note that
        // was only looked at must not be written again because of that.
        if (note && !touched && next === opened) return;
        touched = true;
        lastSerializedRef.current = next;
        // Remember what was sent up lately, to know an echo of it when it comes back.
        const sent = sentRef.current;
        sent.values.push(next);
        if (sent.values.length > 24) sent.values.shift();
        sent.at = performance.now();
        onChangeRef.current(next);
      },
    });
    const opened = cleanNoteMarkdown(instance.getMarkdown());
    let touched = false;
    editorRef.current = instance;
    return () => {
      editorRef.current = null;
      instance.destroy();
    };
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    const cleaned = cleanNoteMarkdown(text);
    if (cleaned === lastSerializedRef.current) return;
    if (cleanNoteMarkdown(editor.getMarkdown()) === cleaned) {
      lastSerializedRef.current = cleaned;
      return;
    }
    // Text that this box itself sent a moment ago, arriving late while the
    // person is still typing, is an echo of an older keystroke, not a change
    // made somewhere else. Putting it back would undo what was typed since
    // (a new list item, say), so it is left alone.
    const sent = sentRef.current;
    // A card of a mind map being written has the keyboard inside the box too.
    const stale = editor.view.dom.contains(document.activeElement) && performance.now() - sent.at < 1200 && sent.values.slice(0, -1).some((value) => cleanNoteMarkdown(value) === cleaned);
    noteTypingEvent(`board-text ${stale ? "kept" : "reset"}: shown=${editor.state.doc.childCount} blocks, incoming=${cleaned.length} chars, focused=${editor.isFocused}`);
    if (stale) return;
    lastSerializedRef.current = cleaned;
    editor.commands.setContent(cleaned, { contentType: "markdown", emitUpdate: false });
  }, [text]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!autoFocus || !editor || editor.isDestroyed) return;
    try {
      // A new mind map is written from its centre.
      const centre = editor.view.dom.querySelector<HTMLElement>("[data-mindmap-card]");
      if (centre) centre.focus({ preventScroll: true });
      else {
        const at = focusAt.current;
        focusAt.current = null;
        const pressed = at && editor.view.posAtCoords({ left: at.x, top: at.y });
        editor.commands.focus(pressed ? pressed.pos : writingEnd(editor.state.doc), { scrollIntoView: false });
      }
    } catch {
      editor.view.dom.focus();
    }
    onAutoFocused();
  }, [autoFocus, onAutoFocused]);

  return (
    <div
      className="whiteboard-rich-wrap"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (event.button !== 0 || event.nativeEvent.defaultPrevented) return;
        const target = event.target instanceof Element ? event.target : null;
        if (!target || target.closest(".comet-link-embed, .inline-video")) return;
        const selection = window.getSelection?.();
        if (selection && !selection.isCollapsed) return;
        // A safety net under the editor's own path-link handling (which may
        // never get its click on a canvas): a path dressed as a link, and a
        // plain link mark to a workspace note or a place on this computer,
        // open the way they do in a note. When the editor's handler already
        // acted, the click arrives marked prevented and this stays out.
        const workspacePath = target.closest("[data-workspace-path]")?.getAttribute("data-workspace-path") ?? "";
        const { vault: wsVault, entries: wsEntries, onOpenFile: openFile, boardPath: board } = workspaceRef.current;
        const workspace = boardWorkspace(wsVault, wsEntries, board, openFile);
        if (workspacePath && workspace) { event.preventDefault(); workspace.open(workspacePath); return; }
        const systemTarget = target.closest("[data-system-path]");
        if (systemTarget) { event.preventDefault(); showSystemPath(systemTarget.getAttribute("data-system-path") ?? ""); return; }
        const link = target.closest("a");
        if (!link) return;
        const href = link.getAttribute("href") || "";
        const notePath = resolveVaultAsset(wsVault, board, href);
        if (notePath && isMarkdown(notePath) && workspace) { event.preventDefault(); workspace.open(notePath); return; }
        const typedPath = systemPath(href);
        if (typedPath) { event.preventDefault(); showSystemPath(typedPath); return; }
        if (/^(?:https?|mailto):/i.test(href)) { event.preventDefault(); openExternalWebUrl(href); }
      }}
    >
      <div
        ref={hostRef}
        className="whiteboard-rich-editor"
        onClick={(event) => {
          const targetEl = event.target instanceof Element ? event.target : null;
          if (targetEl?.closest(".comet-link-embed, .inline-video")) return;
          const anchor = targetEl?.closest("a");
          if (anchor) {
            const selection = window.getSelection?.();
            if (selection && !selection.isCollapsed) return;
            event.preventDefault();
            event.stopPropagation();
            const { vault: wsVault, entries: wsEntries, onOpenFile: openFile, boardPath: board } = workspaceRef.current;
            const workspace = boardWorkspace(wsVault, wsEntries, board, openFile);
            const workspacePath = anchor.getAttribute("data-workspace-path") ?? "";
            if (workspacePath && workspace) { workspace.open(workspacePath); return; }
            const systemTarget = anchor.getAttribute("data-system-path") ?? "";
            if (systemTarget) { showSystemPath(systemTarget); return; }
            const href = anchor.getAttribute("href") ?? "";
            const notePath = resolveVaultAsset(wsVault, board, href);
            if (notePath && isMarkdown(notePath) && workspace) { workspace.open(notePath); return; }
            const typedPath = systemPath(href);
            if (typedPath) { showSystemPath(typedPath); return; }
            if (/^(?:https?|mailto):/i.test(href)) openExternalWebUrl(href);
            return;
          }
          const editor = editorRef.current;
          if (editor && !editor.isDestroyed && event.target === event.currentTarget) {
            try {
              editor.commands.focus(writingEnd(editor.state.doc), { scrollIntoView: false });
            } catch {
              editor.view.dom.focus();
            }
          }
        }}
      />
    </div>
  );
}

function WhiteboardLinkBody({
  item,
  autoFocus,
  onAutoFocused,
  onUpdateLinks,
}: {
  item: WhiteboardItem;
  autoFocus: boolean;
  onAutoFocused: () => void;
  onUpdateLinks: (links: WhiteboardLinkEntry[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [inputError, setInputError] = useState("");
  const [pagedMode, setPagedMode] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const links = item.links ?? [];
  const linksRef = useRef(links);
  linksRef.current = links;
  const onUpdateLinksRef = useRef(onUpdateLinks);
  onUpdateLinksRef.current = onUpdateLinks;

  useEffect(() => {
    if (!autoFocus) return;
    inputRef.current?.focus();
    onAutoFocused();
  }, [autoFocus, onAutoFocused]);

  useEffect(() => {
    if (pageIndex >= links.length && links.length > 0) {
      setPageIndex(links.length - 1);
    }
  }, [links.length, pageIndex]);

  const moveLinkByOffset = (entryId: string, delta: -1 | 1) => {
    const current = linksRef.current;
    const idx = current.findIndex((l) => l.id === entryId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= current.length) return;
    const next = [...current];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    onUpdateLinksRef.current(next);
  };

  // The same drag as every other list: the link follows the pointer and the
  // others slide aside to show where it will land.
  const startLinkReorder = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (linksRef.current.length < 2) return;
    const shownIds = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-wb-link-id]") ?? [])].map((row) => row.dataset.wbLinkId ?? "");
    beginListReorder(event, ".whiteboard-link-entry", (from, to, after) => {
      const current = linksRef.current;
      const fromIndex = current.findIndex((link) => link.id === shownIds[from]);
      const toIndex = current.findIndex((link) => link.id === shownIds[to]);
      if (fromIndex < 0 || toIndex < 0) return;
      onUpdateLinksRef.current(movedInList(current, fromIndex, toIndex, after));
    });
  };

  const appendUrls = (rawInput: string): boolean => {
    const extracted = extractLinksFromText(rawInput);
    if (!extracted.length) {
      const withProto = /^https?:\/\//i.test(rawInput.trim())
        ? rawInput.trim()
        : rawInput.trim().includes(".") && !/\s/.test(rawInput.trim())
          ? `https://${rawInput.trim()}`
          : "";
      const single = withProto ? normalizeEmbedUrl(withProto) : null;
      if (single) extracted.push(single);
    }
    if (!extracted.length) {
      setInputError("Paste one or more valid http/https links.");
      return false;
    }
    const existingUrls = new Set(links.map((entry) => entry.url));
    const additions = extracted
      .filter((url) => !existingUrls.has(url))
      .map((url) => newWhiteboardLink(url, true));
    const merged = [...links, ...additions].slice(0, 100);
    onUpdateLinks(merged);
    setDraft("");
    setInputError("");
    return true;
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    appendUrls(draft);
  };

  const handlePaste = (event: ReactClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData?.getData("text/plain") ?? "";
    const candidate = draft.trim() ? `${draft.trim()} ${text}` : text;
    const extracted = extractLinksFromText(candidate);
    if (!extracted.length && !draft.trim()) {
      const trimmed = text.trim();
      const withProto = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : trimmed.includes(".") && !/\s/.test(trimmed)
          ? `https://${trimmed}`
          : "";
      const single = withProto ? normalizeEmbedUrl(withProto) : null;
      if (single) extracted.push(single);
    }
    if (extracted.length >= 1) {
      event.preventDefault();
      appendUrls(candidate);
    }
  };

  const visibleEntries =
    pagedMode && links.length > 1
      ? [links[Math.min(pageIndex, links.length - 1)]]
      : links;

  return (
    <div
      className="whiteboard-item-content whiteboard-link-body"
      onDragStart={(event) => event.preventDefault()}
    >
      <form className="whiteboard-link-form" onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          className="whiteboard-link-input"
          aria-label="Paste one or more links"
          placeholder="Paste link or press Enter…"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (inputError) setInputError("");
          }}
          onPaste={handlePaste}
        />
      </form>
      {inputError && <small className="whiteboard-link-error">{inputError}</small>}

      {links.length > 1 && (
        <div className="whiteboard-link-bar">
          <button
            type="button"
            className={!pagedMode ? "is-active" : ""}
            onClick={() => setPagedMode(false)}
          >
            All ({links.length})
          </button>
          <button
            type="button"
            className={pagedMode ? "is-active" : ""}
            onClick={() => setPagedMode(true)}
          >
            Pages
          </button>
          {pagedMode && (
            <div className="whiteboard-link-pager">
              <button
                type="button"
                aria-label="Previous link"
                disabled={pageIndex <= 0}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft size={13} />
              </button>
              <span>
                {Math.min(pageIndex + 1, links.length)} / {links.length}
              </span>
              <button
                type="button"
                aria-label="Next link"
                disabled={pageIndex >= links.length - 1}
                onClick={() => setPageIndex((p) => Math.min(links.length - 1, p + 1))}
              >
                <ChevronRight size={13} />
              </button>
            </div>
          )}
        </div>
      )}

      <div ref={listRef} className="whiteboard-link-list">
        {visibleEntries.length === 0 ? (
          <p className="whiteboard-link-empty">
            Paste one or multiple URLs above to keep links and their previews together.
          </p>
        ) : (
          visibleEntries.map((entry, idx) => (
            <div
              key={entry.id}
              data-wb-link-id={entry.id}
              className="whiteboard-link-entry"
            >
              <div className="whiteboard-link-row">
                {!pagedMode && links.length > 1 && (
                  <button
                    type="button"
                    className="whiteboard-link-grip"
                    aria-label={`Reorder link ${idx + 1}`}
                    title="Drag to reorder (or press Up / Down arrows)"
                    onPointerDown={startLinkReorder}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        moveLinkByOffset(entry.id, -1);
                      } else if (event.key === "ArrowDown") {
                        event.preventDefault();
                        moveLinkByOffset(entry.id, 1);
                      }
                    }}
                  >
                    <GripVertical size={13} aria-hidden="true" />
                  </button>
                )}
                <a
                  href={entry.url}
                  rel="noreferrer noopener"
                  className="whiteboard-link-anchor"
                  title={`Open ${entry.url}`}
                  onClick={(event) => {
                    event.preventDefault();
                    openExternalWebUrl(entry.url);
                  }}
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  <span>{entry.url}</span>
                </a>
                {!entry.showEmbed && (
                  <button
                    type="button"
                    className="whiteboard-link-restore"
                    title="Show link preview"
                    onClick={() =>
                      onUpdateLinks(
                        links.map((l) => (l.id === entry.id ? { ...l, showEmbed: true } : l)),
                      )
                    }
                  >
                    Preview
                  </button>
                )}
                <button
                  type="button"
                  className="whiteboard-todo-remove whiteboard-link-delete"
                  aria-label="Remove link"
                  title="Remove link"
                  onClick={() => onUpdateLinks(links.filter((l) => l.id !== entry.id))}
                >
                  <X size={13} />
                </button>
              </div>
              {entry.showEmbed && (
                <LinkEmbedCard
                  url={entry.url}
                  compact
                  onOpen={openExternalWebUrl}
                  onDismiss={() =>
                    onUpdateLinks(
                      links.map((l) => (l.id === entry.id ? { ...l, showEmbed: false } : l)),
                    )
                  }
                />
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const SHAPES: { value: WhiteboardShape; label: string; icon: typeof Square }[] = [
  { value: "rectangle", label: "Rectangle", icon: Square },
  { value: "ellipse", label: "Ellipse", icon: Circle },
  { value: "diamond", label: "Diamond", icon: Diamond },
  { value: "triangle", label: "Triangle", icon: Triangle },
];
/** Room between a card and its bar, for the point an arrow is drawn from. Matches edgeless.css. */
const BAR_GAP = 28;
const WRITING = ".is-editing, input, textarea";
/** Zoomed out, every other dot goes, again and again, so they never crowd what is on the surface. */
const dotGap = (zoom: number) => {
  let gap = 24 * zoom;
  while (gap < 20) gap *= 2;
  return gap;
};
type PlacedType = WhiteboardItemType | "mindmap" | "flowchart";
/** A mind map or a flowchart: a text card that holds nothing but its fence. */
const isDrawing = (type: PlacedType): type is "mindmap" | "flowchart" => type === "mindmap" || type === "flowchart";
interface AddOptions {
  image?: string;
  links?: WhiteboardLinkEntry[];
  size?: { width: number; height: number };
  /** Where it goes (its top left corner), when a place was pointed at. */
  at?: Point;
  text?: string;
  /** How large a mind map is drawn. */
  scale?: number;
  view?: WhiteboardItem["view"];
}
/** The size a new card has when it is only put down. */
const placedSize = (type: PlacedType) => {
  if (type === "mindmap") return { width: 553, height: 180 };
  if (type === "flowchart") return { width: 676, height: 330 };
  const { width, height } = newWhiteboardItem(type, 0, 0);
  return { width, height };
};
const LEAST_SIZE: Partial<Record<PlacedType, { width: number; height: number }>> = {
  text: { width: 160, height: 110 },
  todo: { width: 200, height: 130 },
  link: { width: 220, height: 130 },
};
const PLACED_NAMES: Record<PlacedType, string> = { text: "note", mindmap: "mind map", flowchart: "flowchart", todo: "to-do list", link: "link box", file: "file", image: "picture", shape: "shape" };
const JOIN_SIDES = ["top", "right", "bottom", "left"] as const;
/** A text card that is one mind map or flowchart and nothing else: the map lies on the surface itself. */
const drawingOf = (item: WhiteboardItem) => (item.type === "text" ? drawingIn(item.text) : null);
const isMapCard = (item: WhiteboardItem) => drawingOf(item) !== null;
/** After a card was dragged by a link, letting go is not a press on the link. */
const swallowClick = () => {
  const swallow = (event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
};
const layerKey = (path: string) => `comet:whiteboard-layers:v1:${encodeURIComponent(path)}`;
function readLayers(path: string): string[] {
  if (!path) return [];
  try {
    const value: unknown = JSON.parse(localStorage.getItem(layerKey(path)) || "[]");
    return Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === "string" && id.length <= 100))].slice(-1000)
      : [];
  } catch {
    return [];
  }
}

const viewKey = (path: string) => `comet:edgeless-view:v1:${encodeURIComponent(path)}`;
function readView(path: string): { x: number; y: number; zoom: number } | null {
  if (!remembersPlaces()) return null;
  try {
    // A board last seen in an earlier Comet has its view under a key of its own.
    const value = readPlace(path) ?? JSON.parse(localStorage.getItem(viewKey(path)) || "null");
    return value && [value.x, value.y, value.zoom].every(Number.isFinite) ? { ...value, zoom: clampZoom(value.zoom) } : null;
  } catch {
    return null;
  }
}
const overlapping = (a: CardRect, b: CardRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const strokeBox = (stroke: WhiteboardStroke): CardRect => boxAround(stroke.points.map((p) => ({ ...p, width: 1, height: 1 })));
function boxAround(boxes: readonly CardRect[]): CardRect {
  if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 };
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const box of boxes) {
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
/** Whether a key press belongs to something being typed in, not to the surface. */
const isTyping = (target: EventTarget | null) => {
  const element = target as (Element & { isContentEditable?: boolean }) | null;
  return !!element && (!!element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName ?? ""));
};
const menuOpen = () => !!document.querySelector(".modal-backdrop, [role='dialog'], [role='alertdialog'], [role='menu'], .app-select-panel, .context-menu, .color-popover, .comet-trigger-menu");

export function Whiteboard({
  board,
  name,
  path = "",
  saveState,
  onChange,
  onRename,
  onRetry,
  vault = "",
  entries = NO_ENTRIES,
  onOpenFile,
  note = "",
  onSaveNote,
  lead,
  actions,
}: {
  /** The note this surface belongs to, when it is a note's own edgeless: it sits in the middle and is written there. */
  note?: string;
  onSaveNote?: (path: string, text: string) => void;
  /** What stands before the name (the way back to the page) and at the far end (the menu). */
  lead?: ReactNode;
  actions?: ReactNode;
  /** The workspace the board is in, its files, and how to open one: for file cards. */
  vault?: string;
  entries?: readonly Entry[];
  onOpenFile?: (path: string) => void;
  board: WhiteboardDocument;
  name: string;
  path?: string;
  saveState: SaveState;
  onChange: (board: WhiteboardDocument) => boolean;
  onRename: () => void;
  onRetry: () => void;
}) {
  // Layer order is local display metadata, not a board edit. Opening or focusing
  // an old board must not rewrite it or upgrade its on-disk format.
  const [layers, setLayers] = useState<string[]>(() => readLayers(path));
  const prevPathRef = useRef(path);
  useEffect(() => {
    if (prevPathRef.current !== path) {
      prevPathRef.current = path;
      setLayers(readLayers(path));
      return;
    }
    if (path) {
      try {
        localStorage.setItem(layerKey(path), JSON.stringify(layers));
      } catch {
        /* arrangement still works for this session */
      }
    }
  }, [path, layers]);

  const stage = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(board);
  const awaitedRef = useRef<{ text: string; at: number } | null>(null);
  const cleanupDrag = useRef<(() => void) | null>(null);
  // The board handed down lags one step behind a change just made here: the
  // change goes up, and comes back on a later render. If something else
  // redraws this view in between, the board in hand is the old one; taking it
  // as the latest would make the next change start from it and drop the one
  // before (a line just typed, a card just moved). So for a short while after
  // a change, an older board is not taken.
  const awaited = awaitedRef.current;
  if (awaited && performance.now() - awaited.at < 600 && serializeWhiteboard(board) !== awaited.text) {
    // Still the board from before the change: keep what was committed.
  } else {
    awaitedRef.current = null;
    latest.current = board;
  }

  const bringToFront = (id: string, itemsSnapshot: WhiteboardItem[] = latest.current.items) =>
    setLayers((previous) => {
      if (previous.at(-1) === id) return previous;
      const existing = new Set(itemsSnapshot.map((item) => item.id));
      existing.add(id);
      return [...previous.filter((item) => item !== id && existing.has(item)), id].slice(-1000);
    });

  const historyRef = useRef(new UndoHistory<WhiteboardDocument>(100, 500));
  /**
   * What is laid out: the zoom, how much surface there is before 0,0 (`left`,
   * `top`) and how far it reaches after it. It grows ahead of the view, so
   * there is no edge to run into on any side.
   */
  const [frame, setFrame] = useState({ zoom: 1, left: 0, top: 0, width: 0, height: 0 });
  const frameRef = useRef(frame);
  const zoom = frame.zoom;
  /** Everything selected, by id: cards and pen strokes alike. */
  const [picked, setPicked] = useState<readonly string[]>([]);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  /** The one card being written in. A press on any other part of a card moves it. */
  const [editing, setEditing] = useState("");
  const [hand, setHand] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const panning = hand || spaceHeld;
  const [marquee, setMarquee] = useState<{ start: Point; end: Point; keep: readonly string[] } | null>(null);
  const marqueeRef = useRef(marquee);
  /** How far the pen strokes being dragged have come. */
  const [strokeShift, setStrokeShift] = useState<Point>({ x: 0, y: 0 });
  /** Cards that hold text are as tall as their words, whatever height was saved. */
  const [laidOut, setLaidOut] = useState<Record<string, { width: number; height: number }>>({});
  const [positions, setPositions] = useState<Record<string, Point>>({});
  /** The lines the box being dragged has lined itself up with. */
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const [mapDrag, setMapDrag] = useState<{ id: string; scale: number } | null>(null);
  const [drawing, setDrawing] = useState<{ from: string; end: Point; over?: string } | null>(null);
  const [selected, setSelected] = useState("");
  const [deleting, setDeleting] = useState("");
  const [error, setError] = useState("");
  const [pendingCardFocusId, setPendingCardFocusId] = useState<string | null>(null);
  const [pendingTodoFocus, setPendingTodoFocus] = useState<{
    itemId: string;
    entryId: string | null;
    caret?: number;
  } | null>(null);
  const [todoLink, setTodoLink] = useState<{
    itemId: string;
    /** "" is the card's first to-do; null puts the link in a new to-do. */
    entryId: string | null;
    start: number;
    end: number;
    text: string;
    url: string;
    editing: boolean;
    removable: boolean;
  } | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [shapeOpen, setShapeOpen] = useState(false);
  const [shapeTool, setShapeTool] = useState<WhiteboardShape | null>(null);
  const [pen, setPen] = useState(false);
  /** The arrow tool: the next two cards pressed are joined. */
  const [arrowTool, setArrowTool] = useState(false);
  /** A card that was chosen and waits for its place, and where the pointer shows it. */
  const [placing, setPlacing] = useState<{ type: PlacedType; options: AddOptions } | null>(null);
  const [ghost, setGhost] = useState<Point | null>(null);
  const drawsBox = !!(shapeTool || placing);
  const [penColor, setPenColor] = useState("#9c9fe1");
  const [penWidth, setPenWidth] = useState(4);
  const [draftShape, setDraftShape] = useState<{ shape: WhiteboardShape; start: Point; end: Point } | null>(null);
  const shapeRef = useRef<{ shape: WhiteboardShape; start: Point; end: Point } | null>(null);
  const [draftStroke, setDraftStroke] = useState<WhiteboardStroke | null>(null);
  const strokeRef = useRef<WhiteboardStroke | null>(null);
  const canvasPointer = useRef<number | null>(null);
  /** Where a sideways glide is going; moved along when the surface grows on the left. */
  const glideTo = useRef<number | null>(null);
  const zoomTo = useRef<(zoom: number, at?: Point) => void>(() => {});
  const pan = useRef<{ x: number; y: number; left: number; top: number; zoom: number } | null>(null);

  useEffect(() => () => cleanupDrag.current?.(), []);
  useEffect(() => {
    historyRef.current.clear();
    setPendingCardFocusId(null);
    setPicked([]);
    setEditing("");
  }, [path]);
  useEffect(() => {
    if (!pendingTodoFocus) return;
    const card = stage.current?.querySelector<HTMLElement>(
      `[data-whiteboard-id="${escapeAttr(pendingTodoFocus.itemId)}"]`,
    );
    const input = card?.querySelector<HTMLTextAreaElement>(
      `.whiteboard-todo-input[data-todo-entry="${escapeAttr(pendingTodoFocus.entryId ?? "")}"]`,
    );
    input?.focus();
    if (input && pendingTodoFocus.caret !== undefined) {
      input.setSelectionRange(pendingTodoFocus.caret, pendingTodoFocus.caret);
    }
    setPendingTodoFocus(null);
  }, [board.items, pendingTodoFocus]);
  useEffect(() => {
    if (!shapeTool && !placing) return;
    const cancel = (event: KeyboardEvent) => {
      // Without a pointer: Enter puts the card where there is room.
      if (event.key === "Enter" && placing && !event.defaultPrevented && !(event.target as Element | null)?.closest?.("button, a, input, [role='dialog']")) {
        event.preventDefault();
        add(placing.type, placing.options);
      } else if (event.key === "Escape") {
        setShapeTool(null);
        setPlacing(null);
        setGhost(null);
        setShapeOpen(false);
        if (shapeRef.current) {
          shapeRef.current = null;
          setDraftShape(null);
          canvasPointer.current = null;
        }
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeTool, placing]);
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    // Alt + wheel slides the canvas sideways. A wheel moves in coarse steps, so
    // each one is eased over a few frames the way ordinary scrolling is.
    let glideFrame = 0;
    // On Windows, letting go of Alt on its own hands the keyboard to the window
    // menu. After Alt was only held to scroll, that release should do nothing.
    let altPanned = false;
    const altReleased = (event: KeyboardEvent) => {
      if (event.key !== "Alt") return;
      if (altPanned) event.preventDefault();
      altPanned = false;
    };
    const stopGlide = () => {
      if (glideFrame) window.cancelAnimationFrame(glideFrame);
      glideFrame = 0;
      glideTo.current = null;
    };
    const glide = () => {
      glideFrame = 0;
      if (glideTo.current === null) return;
      const before = element.scrollLeft;
      const remaining = glideTo.current - before;
      if (Math.abs(remaining) <= 1) {
        element.scrollLeft = glideTo.current;
        glideTo.current = null;
        return;
      }
      element.scrollLeft = before + Math.sign(remaining) * Math.max(1, Math.abs(remaining) * 0.3);
      // Nothing moved: the canvas is already against its edge.
      if (element.scrollLeft === before) {
        glideTo.current = null;
        return;
      }
      glideFrame = window.requestAnimationFrame(glide);
    };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        // A pinch on a trackpad arrives as many small turns, a wheel as few large ones.
        const turn = Math.max(-0.16, Math.min(0.16, -event.deltaY * (event.deltaMode === 1 ? 0.04 : 0.01)));
        zoomTo.current(frameRef.current.zoom * Math.exp(turn), { x: event.clientX, y: event.clientY });
        return;
      }
      if (!event.altKey) return;
      const distance = sidewaysWheelDistance(event, element.clientWidth);
      if (!distance) return;
      // Also keeps a text box or list under the pointer from scrolling instead.
      event.preventDefault();
      altPanned = true;
      const furthest = Math.max(0, element.scrollWidth - element.clientWidth);
      const target = Math.max(0, Math.min(furthest, (glideTo.current ?? element.scrollLeft) + distance));
      // A trackpad already sends a stream of small steps; easing those only adds lag.
      const instant =
        Math.abs(distance) < 40 ||
        typeof window.requestAnimationFrame !== "function" ||
        !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (instant) {
        stopGlide();
        element.scrollLeft = target;
        return;
      }
      glideTo.current = target;
      if (!glideFrame) glideFrame = window.requestAnimationFrame(glide);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    // Grabbing the canvas takes over from a glide that is still settling.
    element.addEventListener("pointerdown", stopGlide);
    window.addEventListener("keyup", altReleased);
    return () => {
      stopGlide();
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("pointerdown", stopGlide);
      window.removeEventListener("keyup", altReleased);
    };
  }, []);

  // Saved places start at 0,0, so a card put left of or above that moves the
  // whole document over, and the layout back by as much: on screen nothing
  // moves. Each step of the history remembers how far over it was.
  const moved = useRef<Point>({ x: 0, y: 0 });
  const movedAt = useRef(new WeakMap<WhiteboardDocument, Point>());
  const settle = (next: Point) => {
    const x = next.x - moved.current.x;
    const y = next.y - moved.current.y;
    if (!x && !y) return;
    moved.current = next;
    const now = frameRef.current;
    frameRef.current = { ...now, left: now.left - x, top: now.top - y, width: now.width + x, height: now.height + y };
    setFrame(frameRef.current);
  };
  const commit = (wanted: WhiteboardDocument, coalesceKey = "", skipHistory = false) => {
    const previous = latest.current;
    const { board: next, dx, dy } = roomAtTheEdges(wanted);
    if (!onChange(next)) {
      setError("This change exceeds the surface's save limit. Your previous content is intact.");
      return false;
    }
    movedAt.current.set(previous, moved.current);
    if (!skipHistory && previous !== next) historyRef.current.record(previous, coalesceKey);
    settle({ x: moved.current.x + dx, y: moved.current.y + dy });
    latest.current = next;
    awaitedRef.current = { text: serializeWhiteboard(next), at: performance.now() };
    setError("");
    return true;
  };

  const [fullScreen, toggleFullScreen] = useFullScreen("panel");
  /** A view that waits for the surface to be laid out before it can be scrolled to. */
  const pendingView = useRef<{ x: number; y: number } | null>(null);
  const currentView = () => {
    const el = stage.current;
    const { zoom: scale, left, top } = frameRef.current;
    return pendingView.current ?? { x: (el?.scrollLeft ?? 0) / scale - left, y: (el?.scrollTop ?? 0) / scale - top };
  };
  /** Put a place of the surface in the top left corner of the view, at a zoom. */
  const showView = useCallback((x: number, y: number, scale = frameRef.current.zoom) => {
    const el = stage.current;
    if (!el) return;
    const now = frameRef.current;
    const width = el.clientWidth / scale;
    const height = el.clientHeight / scale;
    const reach = boardRoom({ left: x * scale, top: y * scale, width: el.clientWidth, height: el.clientHeight }, scale);
    // One more screen is kept on every side, added when half of it is used up.
    const next = {
      zoom: scale,
      left: x + now.left < width / 2 ? Math.ceil(width - x) : now.left,
      top: y + now.top < height / 2 ? Math.ceil(height - y) : now.top,
      width: Math.max(now.width, reach.width),
      height: Math.max(now.height, reach.height),
    };
    const same = next.zoom === now.zoom && next.left === now.left && next.top === now.top && next.width === now.width && next.height === now.height;
    if (same && !pendingView.current) {
      el.scrollLeft = (x + now.left) * scale;
      el.scrollTop = (y + now.top) * scale;
      return;
    }
    pendingView.current = { x, y };
    if (same) return;
    frameRef.current = next;
    setFrame(next);
  }, []);
  useLayoutEffect(() => {
    const el = stage.current;
    const view = pendingView.current;
    // The view waits for the layout it was worked out for, not for one drawn on the way there.
    if (!el || !view || frame !== frameRef.current) return;
    pendingView.current = null;
    const left = (view.x + frame.left) * frame.zoom;
    if (glideTo.current !== null) glideTo.current += left - el.scrollLeft;
    el.scrollLeft = left;
    el.scrollTop = (view.y + frame.top) * frame.zoom;
  }, [frame]);
  zoomTo.current = (wanted, at) => {
    const el = stage.current;
    if (!el) return;
    const before = frameRef.current.zoom;
    const next = clampZoom(wanted);
    const view = currentView();
    const bounds = el.getBoundingClientRect();
    const scale = el.offsetWidth ? bounds.width / el.offsetWidth || 1 : 1;
    // What is under the pointer (or in the middle) stays where it is.
    const px = at ? (at.x - bounds.left) / scale : el.clientWidth / 2;
    const py = at ? (at.y - bounds.top) / scale : el.clientHeight / 2;
    showView(view.x + px / before - px / next, view.y + py / before - py / next, next);
  };
  const fit = (box: CardRect, most = 1) => {
    const el = stage.current;
    if (!el?.clientWidth || !el.clientHeight) return;
    const scale = clampZoom(Math.min(most, (el.clientWidth - 120) / Math.max(1, box.width), (el.clientHeight - 190) / Math.max(1, box.height)));
    showView(box.x + box.width / 2 - el.clientWidth / 2 / scale, box.y + box.height / 2 - (el.clientHeight - 30) / 2 / scale, scale);
  };
  const fitAll = () => {
    const boxes = [...latest.current.items.map(rect), ...latest.current.strokes.map(strokeBox)];
    if (boxes.length) fit(boxAround(boxes));
    else showView(0, 0, 1);
  };
  const saveView = useRef(0);
  const placeBarRef = useRef(() => {});
  const onScroll = useCallback(() => {
    placeBarRef.current();
    if (pendingView.current || !stage.current?.clientWidth) return;
    const view = currentView();
    const { left, top, width, height, zoom: scale } = frameRef.current;
    const el = stage.current;
    if (view.x + left < el.clientWidth / scale / 2 || view.y + top < el.clientHeight / scale / 2 || view.x + (el.clientWidth / scale) * 1.5 > width || view.y + (el.clientHeight / scale) * 1.5 > height) showView(view.x, view.y);
    window.clearTimeout(saveView.current);
    saveView.current = window.setTimeout(() => {
      const now = currentView();
      // As the file has it: how far everything was moved over in this sitting is already in the places.
      keepPlace(path, { ...now, zoom: frameRef.current.zoom });
    }, 250);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, showView]);
  useEffect(() => () => window.clearTimeout(saveView.current), []);
  // Where the surface opens: as it was left, or else on what is on it. A
  // note's own surface opens on the top of the note.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el?.clientWidth) return;
    const last = readView(path);
    const subject = latest.current.items.find(isSubject);
    if (last) showView(last.x, last.y, last.zoom);
    else if (subject) {
      const scale = Math.min(1, (el.clientWidth - 80) / subject.width);
      showView(subject.x + subject.width / 2 - el.clientWidth / 2 / scale, subject.y - 90 / scale, scale);
    } else fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  useEffect(() => {
    const again = () => { if (stage.current?.clientWidth) { const view = currentView(); showView(view.x, view.y); } };
    again();
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showView, fullScreen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (clearOpen) return;
      const action = undoRedoKey(event);
      if (!action) return;
      // Let ProseMirror handle undo/redo while actively typing inside a rich-text whiteboard box.
      if (event.target instanceof Element && event.target.closest(".ProseMirror")) {
        return;
      }
      if (
        isStandaloneTextInput(event.target) &&
        !(event.target instanceof Element && event.target.closest(".whiteboard-stage"))
      ) {
        return;
      }
      if (action === "undo") {
        movedAt.current.set(latest.current, moved.current);
        const previous = historyRef.current.undo(latest.current);
        if (!previous) return;
        if (!onChange(previous)) {
          historyRef.current.redo(previous);
          return;
        }
        settle(movedAt.current.get(previous) ?? moved.current);
        latest.current = previous;
        awaitedRef.current = { text: serializeWhiteboard(previous), at: performance.now() };
        setError("");
        event.preventDefault();
        event.stopPropagation();
      } else {
        movedAt.current.set(latest.current, moved.current);
        const next = historyRef.current.redo(latest.current);
        if (!next) return;
        if (!onChange(next)) {
          historyRef.current.undo(next);
          return;
        }
        settle(movedAt.current.get(next) ?? moved.current);
        latest.current = next;
        awaitedRef.current = { text: serializeWhiteboard(next), at: performance.now() };
        setError("");
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearOpen, onChange]);

  const point = (item: WhiteboardItem) => positions[item.id] ?? { x: item.x, y: item.y };
  const notePlace = note ? relativePath(note, vault) : "";
  /** The card that is the note this surface belongs to. */
  function isSubject(item: WhiteboardItem): boolean { return !!notePlace && item.type === "file" && item.text === notePlace; }
  const growsWithText = (item: WhiteboardItem) => item.type === "text" || isSubject(item);
  const size = (item: WhiteboardItem) => {
    const given = sizes[item.id] ?? { width: item.width, height: item.height };
    const shown = growsWithText(item) ? laidOut[item.id] : undefined;
    if (!shown) return given;
    // A mind map is as large as its branches; every other card has the width it was given.
    return isMapCard(item) ? shown : { width: given.width, height: Math.max(shown.height, isSubject(item) ? 0 : given.height) };
  };
  const rect = (item: WhiteboardItem) => ({ ...point(item), ...size(item) });
  const dimensions = board.items.reduce(
    (space, item) => ({
      width: Math.max(space.width, point(item).x + size(item).width + 180),
      height: Math.max(space.height, point(item).y + size(item).height + 170),
    }),
    { width: Math.max(1800, frame.width), height: Math.max(1100, frame.height) },
  );
  for (const stroke of board.strokes) {
    for (const p of stroke.points) {
      dimensions.width = Math.max(dimensions.width, p.x + 100);
      dimensions.height = Math.max(dimensions.height, p.y + 100);
    }
  }

  const currentViewport = (): WhiteboardViewport => {
    const el = stage.current;
    const scale = frameRef.current.zoom;
    const viewW = (el?.clientWidth && el.clientWidth > 0 ? el.clientWidth : 860) / scale;
    const viewH = (el?.clientHeight && el.clientHeight > 0 ? el.clientHeight : 540) / scale;
    return { ...currentView(), width: viewW, height: viewH };
  };

  /** Move the board so a box just added somewhere off screen can be seen. */
  const reveal = (item: Pick<WhiteboardItem, "x" | "y" | "width" | "height">) => {
    const view = currentViewport();
    if (item.x >= view.x && item.y >= view.y && item.x + item.width <= view.x + view.width && item.y + item.height <= view.y + view.height) return;
    // No further than it takes, so what was being looked at stays in sight.
    const near = (start: number, length: number, from: number, span: number, before: number, after: number) => Math.min(from - before, Math.max(start, from + span + after - length));
    const { zoom: scale } = frameRef.current;
    showView(near(view.x, view.width, item.x, item.width, 40 / scale, 40 / scale), near(view.y, view.height, item.y, item.height, 110 / scale, 100 / scale));
  };

  /** Put the tool in hand down: back to selecting and moving. */
  const selectTool = () => {
    setPen(false);
    setHand(false);
    setArrowTool(false);
    setShapeOpen(false);
    setShapeTool(null);
    setPlacing(null);
    setGhost(null);
  };

  /**
   * `mindmap` and `flowchart` are not kinds of card of their own: they are text cards whose first
   * block is one (see `isMapCard`), so a map on the surface is written
   * and moved like every other card.
   */
  const add = (type: PlacedType, { image = "", links = [], size: wanted, at, text = "", scale = 1, view }: AddOptions = {}) => {
    selectTool();
    const drawing = isDrawing(type);
    const prototype = { ...newWhiteboardItem(isDrawing(type) ? "text" : type, 0, 0, image), ...placedSize(type), ...wanted, text, links, ...(view ? { view } : {}) };
    if (drawing) prototype.text = withMapScale(type === "flowchart" ? `\`\`\`mermaid\n${FLOWCHART_START}\n\`\`\`` : `\`\`\`mindmap\n${MIND_MAP_START}\n\`\`\``, scale);
    const spot = at ?? findOpenWhiteboardSpot(
      latest.current.items.map((item) => ({ ...item, ...size(item) })),
      { width: prototype.width, height: prototype.height },
      currentViewport(),
    );
    const created: WhiteboardItem = { ...prototype, x: spot.x, y: spot.y };
    const nextItems = [...latest.current.items, created];
    if (commit({ ...latest.current, items: nextItems })) {
      bringToFront(created.id, nextItems);
      if (!at) reveal(latest.current.items.find((item) => item.id === created.id) ?? created);
      setPicked([created.id]);
      setEditing(type === "text" || drawing ? created.id : "");
      if (type === "text" || type === "link" || drawing) {
        writeAt.current = null;
        setPendingCardFocusId(created.id);
      } else if (type === "todo") setPendingTodoFocus({ itemId: created.id, entryId: null });
      return created.id;
    }
    return "";
  };

  /** Take a new card in hand; it is put on the surface where, and as large as, the person says. */
  const hold = (type: PlacedType, options: AddOptions = {}) => {
    const again = placing?.type === type && !options.image && !options.text;
    selectTool();
    if (!again) setPlacing({ type, options });
  };
  /** Where a card in the hand goes when it is only pressed down: with its middle under the pointer. */
  const centred = (at: Point): Point => {
    if (!placing) return at;
    const box = placing.options.size ?? placedSize(placing.type);
    return { x: Math.round(at.x - box.width / 2), y: Math.round(at.y - box.height / 2) };
  };
  const putDown = (start: Point, end: Point) => {
    if (!placing) return;
    const { type, options } = placing;
    const box = shapeBounds(start, end);
    // A press puts it down at its usual size; a drag draws the size.
    if (Math.hypot(end.x - start.x, end.y - start.y) * frameRef.current.zoom < 14) { add(type, { ...options, at: centred(start) }); return; }
    const at = { x: box.x, y: box.y };
    if (isDrawing(type)) {
      const usual = placedSize(type);
      add(type, { ...options, at, scale: Math.max(0.5, Math.min(3, Math.min(box.width / usual.width, box.height / usual.height))) });
    } else if (type === "image" && options.size) {
      // As wide as it was drawn, in the picture's own proportions and within what a card can be.
      const { width, height } = options.size;
      const by = clampRange(box.width / width, Math.max(160 / width, 110 / height), Math.min(1600 / width, 1200 / height));
      add(type, { ...options, at, size: { width: Math.round(width * by), height: Math.round(height * by) } });
    } else {
      const least = LEAST_SIZE[type] ?? { width: 160, height: 110 };
      const drawn = { width: Math.max(least.width, box.width), height: Math.max(least.height, box.height) };
      add(type, { ...options, at, size: drawn, ...(type === "file" && drawn.width >= FILE_LABEL_ROOM ? { view: "preview" as const } : {}) });
    }
  };

  // File cards: a file of the workspace shown on the board, opened from there.
  const [pickingFile, setPickingFile] = useState(false);
  // The file being looked at in the quick view, and a counter that makes the
  // cards read their files again after one was changed there.
  const [quickView, setQuickView] = useState("");
  /** The size each file box had when it was last turned into an icon, to give it back. */
  const boxSizes = useRef(new Map<string, { width: number; height: number }>());
  const iconSizes = useRef(new Map<string, { width: number; height: number }>());
  const [fileStamp, setFileStamp] = useState(0);
  const addFiles = async (files: readonly Entry[]) => {
    // A flowchart or a mind map comes in full, any other file as an icon.
    const sizes = await Promise.all(files.map((entry) => drawingFileSize(vault, entry)));
    let items = latest.current.items;
    let lastId = "";
    for (const [index, entry] of files.entries()) {
      const place = relativePath(entry.path, vault), full = sizes[index];
      if (entry.kind !== "file" || !isWorkspaceFilePath(place) || entry.path === path) continue;
      const prototype: WhiteboardItem = { ...newWhiteboardItem("file", 0, 0), ...(full ? { ...full, view: "preview" as const } : {}) };
      const spot = findOpenWhiteboardSpot(items, { width: prototype.width, height: prototype.height }, currentViewport());
      items = [...items, { ...prototype, x: spot.x, y: spot.y, text: place }];
      lastId = prototype.id;
    }
    if (!lastId) return;
    selectTool();
    if (commit({ ...latest.current, items })) {
      setPicked([lastId]);
      bringToFront(lastId, items);
      const last = latest.current.items.find((item) => item.id === lastId);
      if (last) reveal(last);
    }
  };
  const draggedWorkspaceFiles = (data: DataTransfer): Entry[] => {
    try {
      const dragged = JSON.parse(data.getData("application/x-comet-entry"));
      const paths: unknown[] = Array.isArray(dragged.paths) && dragged.paths.length ? dragged.paths : [dragged.path];
      return paths.map((item) => entries.find((entry) => entry.path === item)).filter((entry): entry is Entry => !!entry && entry.kind === "file");
    } catch {
      return [];
    }
  };

  const removePicked = (ids: readonly string[]) => {
    // The note a surface belongs to is not one of the things on it: it stays.
    const gone = new Set(ids.filter((id) => !latest.current.items.some((item) => item.id === id && isSubject(item))));
    if (!gone.size) return;
    commit({
      ...latest.current,
      items: latest.current.items.filter((item) => !gone.has(item.id)),
      connections: latest.current.connections.filter((edge) => !gone.has(edge.from) && !gone.has(edge.to)),
      strokes: latest.current.strokes.filter((stroke) => !gone.has(stroke.id)),
    });
    setPicked([]);
    setEditing("");
    setDeleting("");
  };
  /** Only these cards and strokes, with the connections between them. */
  const only = (ids: readonly string[]): WhiteboardDocument => {
    const wanted = new Set(ids);
    const items = latest.current.items.filter((item) => wanted.has(item.id) && !isSubject(item));
    const kept = new Set(items.map((item) => item.id));
    return {
      ...latest.current,
      items,
      connections: latest.current.connections.filter((edge) => kept.has(edge.from) && kept.has(edge.to)),
      strokes: latest.current.strokes.filter((stroke) => wanted.has(stroke.id)),
    };
  };
  const addCopies = (from: WhiteboardDocument, shift: Point) => {
    const copy = copyOfItems(from, shift);
    if (!copy.items.length && !copy.strokes.length) return;
    if (commit({ ...latest.current, items: [...latest.current.items, ...copy.items], connections: [...latest.current.connections, ...copy.connections], strokes: [...latest.current.strokes, ...copy.strokes] })) {
      setPicked([...copy.items, ...copy.strokes].map((one) => one.id));
      setEditing("");
    }
  };
  const duplicate = (ids: readonly string[]) => addCopies(only(ids), { x: 28, y: 28 });
  const pasteRef = useRef({ items: (_: WhiteboardDocument) => {}, picture: (_: File) => {}, text: (_: string) => {}, block: (_: string) => {} });
  pasteRef.current = {
    items: (from) => {
      const box = boxAround([...from.items, ...from.strokes.map(strokeBox)]);
      const view = currentViewport();
      addCopies(from, { x: Math.round(view.x + (view.width - box.width) / 2 - box.x), y: Math.round(view.y + (view.height - box.height) / 2 - box.y) });
    },
    picture: (chosen) => upload(chosen),
    text: (text) => { add("text", { text }); },
    // A mind map, a flowchart or a table that was copied lies there as large as it is, and is not written in yet.
    block: (text) => {
      if (text.length > 10000) { window.dispatchEvent(new CustomEvent("comet:notice", { detail: "This is too large for an edgeless. Save it as a file and add that." })); return; }
      const kind = drawingIn(text);
      const put = (given: { width: number; height: number } | null) => {
        const card = { ...newWhiteboardItem("text", 0, 0), text };
        if (given) Object.assign(card, { width: Math.round(clampRange(given.width, 160, 1600)), height: Math.round(clampRange(given.height, 110, 1200)) });
        const spot = findOpenWhiteboardSpot(latest.current.items.map((item) => ({ ...item, ...size(item) })), card, currentViewport());
        addCopies({ ...newWhiteboard(), items: [card] }, spot);
        reveal({ ...card, ...spot });
      };
      if (kind) void drawingSize(document.body, kind, text).then(put);
      else put({ width: Math.min(760, tableColumns(text) * 150 + 40), height: 160 });
    },
  };
  useEffect(() => {
    const onCopy = (event: ClipboardEvent) => {
      if (isTyping(event.target) || clearOpen || !pickedRef.current.length || !window.getSelection()?.isCollapsed) return;
      const copied = only(pickedRef.current);
      if (!copied.items.length && !copied.strokes.length) return;
      event.preventDefault();
      event.clipboardData?.setData("text/plain", serializeWhiteboard(copied));
      if (event.type === "cut") removePicked(pickedRef.current);
    };
    window.addEventListener("copy", onCopy);
    window.addEventListener("cut", onCopy);
    return () => { window.removeEventListener("copy", onCopy); window.removeEventListener("cut", onCopy); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearOpen, notePlace]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (clearOpen) return;
      const target = event.target;
      if (
        target instanceof Element &&
        (target.closest("input, textarea, select, [contenteditable='true'], .ProseMirror"))
      ) {
        return;
      }
      const picture = [...(event.clipboardData?.files ?? [])].find((item) => item.type.startsWith("image/"));
      if (picture) {
        event.preventDefault();
        pasteRef.current.picture(picture);
        return;
      }
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      const copied = parseWhiteboard(text);
      if (copied) {
        event.preventDefault();
        pasteRef.current.items(copied);
        return;
      }
      if (drawingIn(text) || tableColumns(text)) {
        event.preventDefault();
        pasteRef.current.block(text.trim());
        return;
      }
      const urls = extractLinksFromText(text);
      const path = urls.length ? null : systemPath(text);
      event.preventDefault();
      if (path || !urls.length) {
        // Words copied anywhere become a note that holds them.
        pasteRef.current.text(path ? (/\s/.test(path) ? `"${path}"` : path) : text.slice(0, 10000));
        return;
      }
      add("link", { links: urls.map((url) => newWhiteboardLink(url, true)) });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [clearOpen]);

  const update = (id: string, patch: Partial<WhiteboardItem>, coalesceKey = "") =>
    commit(
      {
        ...latest.current,
        items: latest.current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      },
      coalesceKey,
    );

  const insertTodoEntry = (item: WhiteboardItem, afterIndex: number) => {
    const entry = newWhiteboardTodo("");
    const currentTodos = item.todos ?? [];
    const nextTodos = [...currentTodos];
    const insertAt = clampRange(afterIndex, 0, nextTodos.length);
    nextTodos.splice(insertAt, 0, entry);
    // The card keeps the size it was given; a list that outgrows it scrolls,
    // the same way a Links card does.
    if (update(item.id, { todos: nextTodos })) {
      setPendingTodoFocus({ itemId: item.id, entryId: entry.id });
    }
  };
  const updateTodoEntry = (
    item: WhiteboardItem,
    entryId: string,
    patch: { text?: string; done?: boolean },
    coalesceKey = "",
  ) => {
    const nextTodos = (item.todos ?? []).map((entry) =>
      entry.id === entryId ? { ...entry, ...patch } : entry,
    );
    update(item.id, { todos: nextTodos }, coalesceKey);
  };
  const removeTodoEntry = (item: WhiteboardItem, entryId: string | null, focusPreviousIndex?: number) => {
    const currentTodos = item.todos ?? [];
    if (entryId === null) {
      if (currentTodos.length === 0) return;
      const [first, ...rest] = currentTodos;
      update(item.id, { text: first.text, done: first.done, todos: rest });
      return;
    }
    const nextTodos = currentTodos.filter((entry) => entry.id !== entryId);
    if (update(item.id, { todos: nextTodos }) && focusPreviousIndex !== undefined) {
      const prevEntry = focusPreviousIndex > 0 ? currentTodos[focusPreviousIndex - 1] : null;
      setPendingTodoFocus({ itemId: item.id, entryId: prevEntry ? prevEntry.id : null });
    }
  };

  // Any to-do of a card can be dragged to any place in it. The first one is
  // kept on the card itself and the rest in its list, so a move rewrites both.
  const moveTodoEntry = (itemId: string, from: number, to: number, after: boolean) => {
    const item = latest.current.items.find((other) => other.id === itemId);
    if (!item) return;
    const all = [{ id: "", text: item.text, done: item.done }, ...(item.todos ?? [])];
    const next = movedInList(all, from, to, after);
    if (next.every((entry, index) => entry === all[index])) return;
    const [first, ...rest] = next;
    update(item.id, {
      text: first.text,
      done: first.done,
      todos: rest.map((entry) => ({ id: entry.id || todoId(), text: entry.text, done: entry.done })),
    });
  };
  const todoGrip = (item: WhiteboardItem, label: string) => (
    <button
      type="button"
      className="todo-reorder-grip"
      aria-label={`Drag to reorder ${label}`}
      title="Drag to reorder"
      onPointerDown={(event) =>
        beginListReorder(event, ".whiteboard-todo-row", (from, to, after) => moveTodoEntry(item.id, from, to, after))
      }
    >
      <GripVertical size={12} />
    </button>
  );

  const todoText = (item: WhiteboardItem, entryId: string) =>
    entryId ? item.todos?.find((entry) => entry.id === entryId)?.text : item.text;

  // The button keeps focus where it was, so the to-do being edited (and what is
  // selected in it) is still known here.
  const openTodoLink = (itemId: string) => {
    const item = latest.current.items.find((other) => other.id === itemId);
    if (!item) return;
    const focused = document.activeElement;
    if (
      focused instanceof HTMLTextAreaElement &&
      focused.classList.contains("whiteboard-todo-input") &&
      focused.closest<HTMLElement>("[data-whiteboard-id]")?.dataset.whiteboardId === itemId
    ) {
      const entryId = focused.dataset.todoEntry ?? "";
      const value = todoText(item, entryId);
      if (value !== undefined) {
        const start = Math.min(focused.selectionStart, value.length);
        const end = Math.min(focused.selectionEnd, value.length);
        const existing = inlineLinkAt(value, start, end);
        setTodoLink(
          existing
            ? {
                itemId,
                entryId,
                start: existing.start,
                end: existing.end,
                text: existing.markdown ? existing.text : "",
                url: existing.href,
                editing: true,
                removable: existing.markdown,
              }
            : { itemId, entryId, start, end, text: value.slice(start, end), url: "", editing: false, removable: false },
        );
        return;
      }
    }
    setTodoLink({ itemId, entryId: null, start: 0, end: 0, text: "", url: "", editing: false, removable: false });
  };
  const writeTodoText = (item: WhiteboardItem, entryId: string, text: string) =>
    entryId
      ? update(item.id, {
          todos: (item.todos ?? []).map((entry) => (entry.id === entryId ? { ...entry, text } : entry)),
        })
      : update(item.id, { text });
  const applyTodoLink = (link: { text: string; href: string } | null): string | void => {
    const request = todoLink;
    const item = request && latest.current.items.find((other) => other.id === request.itemId);
    if (!request || !item) return setTodoLink(null);
    const tooLong = "That link doesn't fit: a to-do holds up to 2,000 characters.";

    if (request.entryId === null) {
      if (!link) return setTodoLink(null);
      const fresh = insertInlineLink("", 0, 0, link.text, link.href);
      if (fresh.text.length > 2000) return tooLong;
      // An untouched card has one empty to-do waiting; use it before adding another.
      if (!item.text && !(item.todos ?? []).length) {
        if (!update(item.id, { text: fresh.text })) return tooLong;
        setPendingTodoFocus({ itemId: item.id, entryId: null, caret: fresh.caret });
      } else {
        const entry = newWhiteboardTodo(fresh.text);
        if (!update(item.id, { todos: [...(item.todos ?? []), entry] })) return "This card can't hold another to-do.";
        setPendingTodoFocus({ itemId: item.id, entryId: entry.id, caret: fresh.caret });
      }
      return setTodoLink(null);
    }

    const value = todoText(item, request.entryId);
    if (value === undefined) return setTodoLink(null);
    let next: { text: string; caret: number };
    if (link) {
      next = insertInlineLink(value, request.start, request.end, link.text, link.href);
    } else {
      const existing = inlineLinkAt(value, request.start, request.end);
      if (!existing) return setTodoLink(null);
      next = removeInlineLink(value, existing);
    }
    if (next.text.length > 2000 || !writeTodoText(item, request.entryId, next.text)) return tooLong;
    setPendingTodoFocus({ itemId: item.id, entryId: request.entryId || null, caret: next.caret });
    setTodoLink(null);
  };
  const cancelTodoLink = () => {
    const request = todoLink;
    setTodoLink(null);
    // Back to the to-do that was being edited, with its selection as it was.
    if (request && request.entryId !== null) {
      setPendingTodoFocus({ itemId: request.itemId, entryId: request.entryId || null, caret: request.end });
    }
  };

  /** Where on the screen the card was pressed to be written in: the caret goes there. */
  const writeAt = useRef<Point | null>(null);
  /** Write in a card: its words take the keyboard until something else is pressed. */
  const write = (item: WhiteboardItem, at: Point | null = null) => {
    writeAt.current = at;
    if (item.type === "file" && !isSubject(item)) return;
    setPicked([item.id]);
    if (item.type === "todo") {
      setPendingTodoFocus({ itemId: item.id, entryId: item.todos?.at(-1)?.id ?? null });
      return;
    }
    setEditing(item.id);
    if (item.type === "shape") {
      window.setTimeout(() => stage.current?.querySelector<HTMLTextAreaElement>(`[data-whiteboard-id="${escapeAttr(item.id)}"] .shape-content textarea`)?.focus(), 0);
    } else setPendingCardFocusId(item.id);
  };
  /** The right button pressed and let go without moving the surface: the words under it get their menu, as if the card was being written. */
  const menuShown = useRef(false);
  const wordsMenu = (clientX: number, clientY: number) => {
    const pressed = document.elementFromPoint(clientX, clientY), id = pressed?.closest<HTMLElement>("[data-whiteboard-id]")?.dataset.whiteboardId;
    const item = latest.current.items.find((other) => other.id === id);
    // A to-do is written in the field under its words.
    const todo = item?.type === "todo" && pressed!.closest(".whiteboard-todo-field")?.querySelector("textarea");
    if (!item || (!todo && item.type !== "text") || isSubject(item)) return;
    flushSync(() => { setPicked([item.id]); setEditing(todo ? "" : item.id); if (todo) todo.focus({ preventScroll: true }); });
    menuShown.current = true;
    document.elementFromPoint(clientX, clientY)?.dispatchEvent(new window.MouseEvent("contextmenu", { clientX, clientY, button: 2, bubbles: true, cancelable: true }));
  };
  /**
   * A press on a card or a pen stroke. It selects it (Shift adds to what is
   * selected) and, if the hand moves, everything selected moves with it. A
   * press on the one card already selected begins writing in it.
   */
  const move = (event: ReactPointerEvent, item: { id: string }, onClick?: () => void) => {
    if (event.button !== 0 || panning) return;
    const card = latest.current.items.find((other) => other.id === item.id);
    // With the arrow tool in hand, a card is the start of a connection.
    if (arrowTool && card) { setArrowTool(false); connect(event, card); return; }
    event.preventDefault();
    event.stopPropagation();
    cleanupDrag.current?.();
    if (document.activeElement instanceof HTMLElement && document.activeElement !== event.currentTarget) document.activeElement.blur();
    setSelected("");
    setDeleting("");
    setEditing("");
    setShapeOpen(false);
    const before = pickedRef.current;
    const already = before.includes(item.id);
    if (event.shiftKey) {
      setPicked(already ? before.filter((id) => id !== item.id) : [...before, item.id]);
      if (already) return;
    } else if (!already) setPicked([item.id]);
    const ids = new Set(event.shiftKey ? [...before, item.id] : already ? before : [item.id]);
    const movingItems = latest.current.items.filter((other) => ids.has(other.id));
    const movingStrokes = latest.current.strokes.filter((other) => ids.has(other.id));
    const start = boxAround([...movingItems.map(rect), ...movingStrokes.map(strokeBox)]);
    const neighbours = latest.current.items.filter((other) => !ids.has(other.id)).map((other) => ({ ...rect(other) }));
    const id = event.pointerId;
    const sx = event.clientX;
    const sy = event.clientY;
    const scale =
      (stage.current?.offsetWidth
        ? stage.current.getBoundingClientRect().width / stage.current.offsetWidth || 1
        : 1) * frameRef.current.zoom;
    let by = { x: 0, y: 0 };
    let movedYet = false;
    const moving = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (Math.hypot(e.clientX - sx, e.clientY - sy) < 3 && !movedYet) return;
      movedYet = true;
      // A box dropped near a neighbour's edge sits on it: the picture is
      // being tidied, and a line the eye can see is a tidier canvas than a
      // freehand two pixels out.
      const dragged: CardRect = { ...start, x: clamp(start.x + (e.clientX - sx) / scale), y: clamp(start.y + (e.clientY - sy) / scale) };
      const snapped = snapBox(dragged, neighbours, 6 / frameRef.current.zoom);
      by = { x: Math.round(snapped.x - start.x), y: Math.round(snapped.y - start.y) };
      setGuides(snapped.guides);
      setPositions(Object.fromEntries(movingItems.map((other) => [other.id, { x: other.x + by.x, y: other.y + by.y }])));
      setStrokeShift(by);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", moving);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      cleanupDrag.current = null;
      setGuides([]);
      setPositions({});
      setStrokeShift({ x: 0, y: 0 });
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      cleanup();
      // The first press on a card selects it; what it holds answers the next one.
      if (movedYet || event.shiftKey || (!already && card?.type !== "todo")) swallowClick();
      if (movedYet) shiftBy(ids, by);
      else if (!event.shiftKey) {
        if (onClick) onClick();
        else if (card && (isSubject(card) || (card.type === "text" && !isMapCard(card)) ? !already || before.length === 1 : already && before.length === 1 && (card.type === "text" || card.type === "shape" || card.type === "todo"))) {
          // Words are written in from the first press, where it was; a map and a shape are selected by it.
          write(card, { x: e.clientX, y: e.clientY });
          // The branch that was pressed is the one that is written.
          if (isMapCard(card)) window.requestAnimationFrame(() => document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-mindmap-card]")?.focus({ preventScroll: true }));
        } else setPicked([item.id]);
      }
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === id) cleanup();
    };
    cleanupDrag.current = cleanup;
    window.addEventListener("pointermove", moving);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
  };
  const shiftBy = (ids: ReadonlySet<string>, by: Point, coalesceKey = "") => {
    if (!by.x && !by.y) return;
    commit({
      ...latest.current,
      items: latest.current.items.map((item) => (ids.has(item.id) ? { ...item, x: item.x + by.x, y: item.y + by.y } : item)),
      strokes: latest.current.strokes.map((stroke) => (ids.has(stroke.id) ? { ...stroke, points: stroke.points.map((p) => ({ ...p, x: p.x + by.x, y: p.y + by.y })) } : stroke)),
    }, coalesceKey);
  };

  /** The size a map has at 100%, as it is on the surface now. */
  const plainMapSize = (item: WhiteboardItem) => {
    const map = stage.current?.querySelector<HTMLElement>(`[data-whiteboard-id="${escapeAttr(item.id)}"] .comet-mindmap-sizer`);
    return { width: (map?.offsetWidth ?? 0) / mapScale(item.text), height: (map?.offsetHeight ?? 0) / mapScale(item.text) };
  };
  /** A map keeps its proportions: it is drawn larger or smaller, and the corner across stays where it is. */
  const scaledMap = (item: WhiteboardItem, shown: CardRect, corner: ResizeCorner, wanted: CardRect, plain = plainMapSize(item)) => {
    const wide = wanted.width / shown.width;
    const high = wanted.height / shown.height;
    const was = mapScale(item.text);
    return mapAt(item, shown, corner, plain, was * (Math.abs(Math.log(wide)) > Math.abs(Math.log(high)) ? wide : high));
  };
  const mapAt = (item: WhiteboardItem, shown: CardRect, corner: ResizeCorner, plain: { width: number; height: number }, wanted: number) => {
    const was = mapScale(item.text);
    const scale = Math.round(Math.max(0.5, Math.min(3, wanted)) * 1000) / 1000;
    const width = Math.max(placedSize(drawingOf(item) ?? "mindmap").width, plain.width * scale);
    const height = shown.height + plain.height * (scale - was);
    return {
      text: withMapScale(item.text, scale),
      x: corner.includes("w") ? Math.round(shown.x + shown.width - width) : item.x,
      y: corner.includes("n") ? Math.round(shown.y + shown.height - height) : item.y,
      width: clampRange(Math.round(width), 160, 1600),
      height: clampRange(Math.round(height), 110, 1200),
    };
  };

  const resize = (event: ReactPointerEvent, item: WhiteboardItem, corner: ResizeCorner = "se") => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    cleanupDrag.current?.();
    const id = event.pointerId;
    const sx = event.clientX;
    const sy = event.clientY;
    const scale =
      (stage.current?.offsetWidth
        ? stage.current.getBoundingClientRect().width / stage.current.offsetWidth || 1
        : 1) * frameRef.current.zoom;
    const map = isMapCard(item);
    const shown = map ? { ...item, ...size(item) } : { ...item, height: Math.min(1200, size(item).height) };
    const plain = plainMapSize(item);
    let next: Partial<WhiteboardItem> & CardRect = { x: item.x, y: item.y, width: item.width, height: item.height };
    let resized = false;
    const neighbours = latest.current.items.filter((other) => other.id !== item.id).map(rect);
    // The edges in the hand line up with the other boxes, and stop at their size.
    const snap = (box: CardRect) => snapResize(box, corner, neighbours, 6 / frameRef.current.zoom);
    const moving = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      resized = true;
      const dx = (e.clientX - sx) / scale;
      const dy = (e.clientY - sy) / scale;
      const free = resizeWhiteboardItem(shown, corner, dx, dy);
      if (map) {
        next = scaledMap(item, shown, corner, free, plain);
        // A map has one size to give, so it lines up one way: across, or else down.
        const pull = snap(next);
        const across = pull.guides[0]?.axis === "x" && plain.width * mapScale(next.text!) >= next.width - 1;
        const guide = across ? pull.guides[0] : pull.guides.find((one) => one.axis === "y");
        if (guide) {
          const width = next.width + (corner.includes("w") ? -pull.dx : pull.dx);
          const height = next.height + (corner.includes("n") ? -pull.dy : pull.dy);
          next = mapAt(item, shown, corner, plain, across ? width / plain.width : mapScale(item.text) + (height - shown.height) / plain.height);
        }
        setGuides(guide ? [guide] : []);
        setMapDrag({ id: item.id, scale: mapScale(next.text!) });
        setPositions({ [item.id]: { x: next.x, y: next.y } });
        return;
      }
      const pull = snap(free);
      const box = resizeWhiteboardItem(shown, corner, free.x - shown.x + (corner.includes("w") ? 0 : free.width - shown.width) + pull.dx, free.y - shown.y + (corner.includes("n") ? 0 : free.height - shown.height) + pull.dy);
      next = box;
      // A box that is as small or as large as it can be has no line to show.
      const edges = [box.x, box.x + box.width, box.y, box.y + box.height];
      setGuides(pull.guides.filter((guide) => edges.some((edge) => Math.abs(edge - guide.at) < 1)));
      setPositions({ [item.id]: { x: next.x, y: next.y } });
      setSizes({ [item.id]: { width: next.width, height: next.height } });
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", moving);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      cleanupDrag.current = null;
      setGuides([]);
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      cleanup();
      if (resized) update(item.id, next);
      setPositions({});
      setSizes({});
      setMapDrag(null);
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === id) {
        cleanup();
        setMapDrag(null);
        setPositions({});
        setSizes({});
      }
    };
    cleanupDrag.current = cleanup;
    window.addEventListener("pointermove", moving);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
  };

  const canvasPoint = (clientX: number, clientY: number): Point => {
    const surface = stage.current;
    if (!surface) return { x: 0, y: 0 };
    const r = surface.getBoundingClientRect();
    const scale = surface.offsetWidth ? r.width / surface.offsetWidth || 1 : 1;
    return {
      x: clamp(((clientX - r.left) / scale + surface.scrollLeft) / frameRef.current.zoom - frameRef.current.left),
      y: clamp(((clientY - r.top) / scale + surface.scrollTop) / frameRef.current.zoom - frameRef.current.top),
    };
  };

  const connect = (event: ReactPointerEvent, item: WhiteboardItem) => {
    if (event.button !== 0 || !stage.current) return;
    event.preventDefault();
    event.stopPropagation();
    cleanupDrag.current?.();
    const id = event.pointerId;
    const cardAt = (e: PointerEvent) =>
      document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-whiteboard-id]")?.dataset.whiteboardId;
    setDrawing({ from: item.id, end: canvasPoint(event.clientX, event.clientY) });
    const moving = (e: PointerEvent) => {
      if (e.pointerId === id) setDrawing({ from: item.id, end: canvasPoint(e.clientX, e.clientY), over: cardAt(e) });
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", moving);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      setDrawing(null);
      cleanupDrag.current = null;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const target = cardAt(e);
      cleanup();
      const current = latest.current;
      if (
        target &&
        target !== item.id &&
        current.items.some((other) => other.id === target) &&
        !current.connections.some((edge) => (edge.from === item.id && edge.to === target) || (edge.from === target && edge.to === item.id))
      ) {
        commit({
          ...current,
          connections: [...current.connections, { from: item.id, to: target, color: TODO_CONNECTION_COLOR }],
        });
      }
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === id) cleanup();
    };
    cleanupDrag.current = cleanup;
    window.addEventListener("pointermove", moving);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
  };

  const byId = new Map(board.items.map((item) => [item.id, item]));
  // A connection goes around the cards between its two ends, not behind them.
  const liveRects = board.items.map((item) => ({ id: item.id, box: rect(item) }));
  const routeAround = (from: WhiteboardItem, to: WhiteboardItem) =>
    routeConnection(
      rect(from),
      rect(to),
      liveRects.filter((entry) => entry.id !== from.id && entry.id !== to.id).map((entry) => entry.box),
    );
  const upload = (chosen: File | undefined) => {
    if (!chosen) return;
    if (!/^image\/(?:png|jpeg|gif|webp)$/i.test(chosen.type) || chosen.size > 2 * 1024 * 1024) {
      setError("Choose a PNG, JPEG, GIF or WebP image up to 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const data = reader.result;
      if (typeof data !== "string") return;
      // The card takes the picture's own shape, large enough to be read,
      // instead of squeezing every picture into one small box.
      const probe = new Image();
      probe.onload = () => hold("image", { image: data, size: pictureCardSize(probe.naturalWidth, probe.naturalHeight) });
      probe.onerror = () => hold("image", { image: data });
      probe.src = data;
    };
    reader.onerror = () => setError("Couldn't read that image.");
    reader.readAsDataURL(chosen);
  };

  const finishCanvas = (cancelled = false) => {
    canvasPointer.current = null;
    pan.current = null;
    if (stage.current) stage.current.style.cursor = "";
    const area = marqueeRef.current;
    marqueeRef.current = null;
    setMarquee(null);
    if (area && !cancelled) {
      const box = { x: Math.min(area.start.x, area.end.x), y: Math.min(area.start.y, area.end.y), width: Math.abs(area.end.x - area.start.x), height: Math.abs(area.end.y - area.start.y) };
      const inside = box.width + box.height < 6 / frameRef.current.zoom ? [] : [...latest.current.items.filter((item) => overlapping(box, rect(item))), ...latest.current.strokes.filter((item) => overlapping(box, strokeBox(item)))].map((item) => item.id);
      setPicked([...new Set([...area.keep, ...inside])]);
      return;
    }
    const stroke = strokeRef.current;
    const shape = shapeRef.current;
    strokeRef.current = null;
    shapeRef.current = null;
    setDraftStroke(null);
    setDraftShape(null);
    if (cancelled) return;
    if (stroke) commit({ ...latest.current, strokes: [...latest.current.strokes, stroke] });
    if (shape && placing) putDown(shape.start, shape.end);
    else if (shape) {
      const bounds = shapeBounds(shape.start, shape.end);
      const item = {
        ...newWhiteboardItem("shape", bounds.x, bounds.y, "", shape.shape),
        width: bounds.width,
        height: bounds.height,
      };
      const nextItems = [...latest.current.items, item];
      if (commit({ ...latest.current, items: nextItems })) {
        bringToFront(item.id, nextItems);
        setPicked([item.id]);
        setShapeTool(null);
      }
    }
  };

  // One-letter shortcuts for the tools, while nothing is being typed.
  const toolKeys = useRef<(key: string) => boolean>(() => false);
  toolKeys.current = (key) => {
    if (editing) return false;
    switch (key) {
      case "v": selectTool(); return true;
      case "h": { const next = !hand; selectTool(); setHand(next); return true; }
      case "n":
      case "t": hold("text"); return true;
      case "m": hold("mindmap"); return true;
      case "c": hold("flowchart"); return true;
      case "a": { const next = !arrowTool; selectTool(); setArrowTool(next); return true; }
      case "d": hold("todo"); return true;
      case "l": hold("link"); return true;
      case "f": if (!vault) return false; setPickingFile(true); return true;
      case "i": file.current?.click(); return true;
      case "s": setShapeOpen((value) => !value); return true;
      case "p": { const next = !pen; selectTool(); setPen(next); return true; }
      case "+": case "=": zoomTo.current(zoom * 1.2); return true;
      case "-": zoomTo.current(zoom / 1.2); return true;
      case "0": zoomTo.current(1); return true;
      case "1": fitAll(); return true;
      default: return false;
    }
  };
  /** Keys that act on what is selected. */
  const pickedKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  pickedKeys.current = (event) => {
    const control = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (event.key === "Escape") {
      // Out of the words first, then out of the tool, then the selection.
      if (editing) { (document.activeElement as HTMLElement | null)?.blur?.(); setPicked([editing]); setEditing(""); return true; }
      // A to-do gives the keyboard back to its card.
      if ((event.target as Element | null)?.matches?.(".whiteboard-todo-input")) { (event.target as HTMLElement).blur(); return true; }
      if (isTyping(event.target) || shapeTool || placing) return false;
      if (hand || pen || arrowTool) { selectTool(); return true; }
      if (picked.length || selected) { setPicked([]); setSelected(""); setDeleting(""); return true; }
      return false;
    }
    // While a card is written in, the keys are its own: a branch of a mind map takes Delete and the arrows too.
    if (editing || isTyping(event.target) || event.altKey) return false;
    if (control && !event.shiftKey && key === "a") { setPicked([...latest.current.items, ...latest.current.strokes].map((one) => one.id)); return true; }
    if (!control && event.key === " " && !(event.target as Element | null)?.closest?.("button, a, [role='button']")) { setSpaceHeld(true); return true; }
    if (!control && (event.key === "Delete" || event.key === "Backspace")) {
      if (selected) {
        commit({ ...latest.current, connections: latest.current.connections.filter((edge) => JSON.stringify([edge.from, edge.to]) !== selected) });
        setSelected("");
        return true;
      }
      if (!picked.length) return false;
      removePicked(picked);
      return true;
    }
    if (!picked.length) return false;
    if (control && !event.shiftKey && key === "d") { duplicate(picked); return true; }
    const step = event.shiftKey ? 10 : 1;
    const by = { x: key === "arrowright" ? step : key === "arrowleft" ? -step : 0, y: key === "arrowdown" ? step : key === "arrowup" ? -step : 0 };
    if (!control && (by.x || by.y) && !(event.target as Element | null)?.closest?.(".whiteboard-item button")) { shiftBy(new Set(picked), by, "nudge"); return true; }
    if (event.key === "Enter" && !placing && picked.length === 1 && !(event.target as Element | null)?.closest?.("button, a")) {
      const item = latest.current.items.find((one) => one.id === picked[0]);
      if (item && (["text", "shape", "todo"].includes(item.type) || isSubject(item))) { write(item); return true; }
    }
    return false;
  };
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || menuOpen()) return;
      if (pickedKeys.current(event)) { event.preventDefault(); event.stopPropagation(); }
    };
    const up = (event: KeyboardEvent) => { if (event.key === " ") setSpaceHeld(false); };
    const away = () => setSpaceHeld(false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up); window.removeEventListener("blur", away); };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target as (Element & { isContentEditable?: boolean }) | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName ?? ""))) return;
      if (document.querySelector(".modal-backdrop, [role='dialog'], [role='menu'], .app-select-panel, .context-menu")) return;
      if (toolKeys.current(event.key.toLowerCase())) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The words of the note this surface belongs to. They are read from the note
  // and written back to it: the surface never keeps a copy.
  const [noteText, setNoteText] = useState<string | null>(null);
  const noteWritten = useRef(-Infinity);
  const saveStateRef = useRef(saveState);
  saveStateRef.current = saveState;
  useEffect(() => {
    if (!note || !vault) return;
    let stale = false;
    // Read again whenever the workspace's list is (a sync may have changed the
    // note), but never over words that are still on their way to the file.
    const settled = () => performance.now() - noteWritten.current > 3000 && (saveStateRef.current === "saved" || noteWritten.current === -Infinity);
    if (!settled()) return;
    readNote(vault, note).then((text) => { if (!stale && settled()) setNoteText(text); }, () => { if (!stale) setError("Couldn't read this note."); });
    return () => { stale = true; };
  }, [note, vault, entries]);

  // Cards that hold text are measured as they are laid out.
  const measured = board.items.filter(growsWithText).map((item) => item.id).join(" ");
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver !== "function") return;
    const read = () => {
      const next: typeof laidOut = {};
      el.querySelectorAll<HTMLElement>(".whiteboard-item.grows").forEach((card) => { next[card.dataset.whiteboardId ?? ""] = { width: card.offsetWidth, height: card.offsetHeight }; });
      setLaidOut((now) => (Object.keys(next).length === Object.keys(now).length && Object.entries(next).every(([id, box]) => now[id]?.width === box.width && now[id].height === box.height) ? now : next));
    };
    const watch = new ResizeObserver(read);
    el.querySelectorAll(".whiteboard-item.grows").forEach((card) => watch.observe(card));
    return () => watch.disconnect();
  }, [measured, noteText === null]);

  // A flowchart that grows to the left or upwards grows there: what was in it stays where it is on the surface.
  const flowMoved = useRef<(id: string, x: number, y: number) => void>(() => {});
  flowMoved.current = (id, dx, dy) => {
    const item = latest.current.items.find((one) => one.id === id);
    if (item && editing === id) update(id, { x: item.x - dx, y: item.y - dy }, `text:${id}`);
  };
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const stood = new WeakMap<Element, { x: number; y: number }>();
    const arranged = (event: Event) => {
      const map = event.target as HTMLElement, card = map.closest<HTMLElement>(".whiteboard-item.is-flowchart"), sizer = map.querySelector<HTMLElement>(".comet-mindmap-sizer");
      if (!card || !sizer || !map.dataset.origin) return;
      const scale = Number(getComputedStyle(card).getPropertyValue("--map-scale")) || 1;
      const [x, y] = map.dataset.origin.split(" ").map(Number);
      // A chart smaller than its card stands in the middle of it.
      const now = { x: (card.offsetWidth - sizer.offsetWidth) / 2 + x * scale, y: y * scale };
      const before = stood.get(map);
      stood.set(map, now);
      const dx = before ? Math.round(now.x - before.x) : 0, dy = before ? Math.round(now.y - before.y) : 0;
      if ((!dx && !dy) || !card.classList.contains("is-editing")) return;
      card.style.left = `${parseFloat(card.style.left) - dx}px`;
      card.style.top = `${parseFloat(card.style.top) - dy}px`;
      flowMoved.current(card.dataset.whiteboardId ?? "", dx, dy);
    };
    el.addEventListener(MIND_MAP_ARRANGED, arranged);
    return () => el.removeEventListener(MIND_MAP_ARRANGED, arranged);
  }, []);

  // The bar over the selected card stays on screen when the card's top is not.
  placeBarRef.current = () => {
    const el = stage.current;
    if (!el) return;
    el.querySelectorAll<HTMLElement>(".edgeless-bar").forEach((bar) => {
      const card = bar.closest<HTMLElement>("[data-bar-for]");
      if (!card || !bar.offsetWidth || !el.offsetWidth) return;
      const view = el.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const scale = view.width / el.offsetWidth || 1;
      const left = (box.left + box.width / 2 - view.left) / scale - bar.offsetWidth / 2;
      const top = (box.top - view.top) / scale - bar.offsetHeight - BAR_GAP;
      const x = Math.max(10, Math.min(el.clientWidth - bar.offsetWidth - 10, left));
      // Without room above the card the bar goes under it, and on it only when the card fills the view.
      const end = (box.bottom - view.top) / scale;
      const under = end + BAR_GAP;
      const y = top >= 62 ? top : end > 0 && under + bar.offsetHeight < el.clientHeight - 90 ? under : Math.max(top, Math.min(62, end - bar.offsetHeight - BAR_GAP));
      bar.style.setProperty("--bar-x", `${(x - left) / frameRef.current.zoom}px`);
      bar.style.setProperty("--bar-y", `${(y - top) / frameRef.current.zoom}px`);
    });
  };
  useLayoutEffect(() => placeBarRef.current());

  const live = picked.filter((id) => byId.has(id) || board.strokes.some((stroke) => stroke.id === id));
  const groupBox = live.length > 1 || (live.length === 1 && !byId.has(live[0]))
    ? boxAround([...board.items.filter((item) => live.includes(item.id)).map(rect), ...board.strokes.filter((stroke) => live.includes(stroke.id)).map(strokeBox).map((box) => ({ ...box, x: box.x + strokeShift.x, y: box.y + strokeShift.y }))])
    : null;
  const removable = live.some((id) => { const item = byId.get(id); return !item || !isSubject(item); });

  const saveText = saveState === "error" ? "Save failed" : saveState === "saving" ? "Saving…" : saveState === "unsaved" ? "Unsaved changes" : "Saved";
  return (
    <section
      className={`todo-board whiteboard${fullScreen ? " is-full-screen" : ""}`}
      aria-labelledby="whiteboard-title"
    >
      <header className="edgeless-top">
        <div className="edgeless-pill">
          {lead}
          <h2 id="whiteboard-title">
            <button type="button" className="rename-title" title="Click to rename" onClick={onRename}>
              {name}
            </button>
          </h2>
          <div className={`save-indicator ${saveState}`} role="status" title={saveText} aria-label={saveText}>
            {saveState === "saving" ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}
            {saveState === "error" && <span>{saveText}</span>}
            {saveState === "error" && (
              <button type="button" onClick={onRetry}>
                Retry
              </button>
            )}
          </div>
        </div>
        <div className="edgeless-pill is-end">
          {actions}
          <button
            type="button"
            className={`icon-button full-screen-btn${fullScreen ? " active" : ""}`}
            aria-label={fullScreen ? "Leave full screen" : "Full screen"}
            aria-pressed={fullScreen}
            title={fullScreen ? "Leave full screen (Esc)" : "Full screen"}
            onClick={toggleFullScreen}
          >
            {fullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </header>

      <div className="whiteboard-toolbar" role="toolbar" aria-label="Edgeless tools">
        <div className="whiteboard-dock whiteboard-dock-tools">
          <button
            type="button"
            className={!panning && !pen && !drawsBox && !arrowTool ? "active" : ""}
            aria-pressed={!panning && !pen && !drawsBox && !arrowTool}
            title="Select and move (V)"
            onClick={selectTool}
          >
            <MousePointer2 size={18} /> <span className="tool-label">Select</span>
          </button>
          <button
            type="button"
            className={panning ? "active" : ""}
            aria-pressed={panning}
            title="Move around the surface (H, or hold Space)"
            onClick={() => { const next = !hand; selectTool(); setHand(next); }}
          >
            <Hand size={18} /> <span className="tool-label">Hand</span>
          </button>
          <span className="whiteboard-tool-sep" aria-hidden="true" />
          <button type="button" title="Add a note (N, or double-click the surface)" className={placing?.type === "text" ? "active" : ""} aria-pressed={placing?.type === "text"} onClick={() => hold("text")}>
            <Type size={18} /> <span className="tool-label">Note</span>
          </button>
          <button type="button" title="Add a mind map (M)" className={placing?.type === "mindmap" ? "active" : ""} aria-pressed={placing?.type === "mindmap"} onClick={() => hold("mindmap")}>
            <Network size={18} /> <span className="tool-label">Mind map</span>
          </button>
          <button type="button" title="Add a flowchart (C)" className={placing?.type === "flowchart" ? "active" : ""} aria-pressed={placing?.type === "flowchart"} onClick={() => hold("flowchart")}>
            <Workflow size={18} /> <span className="tool-label">Flowchart</span>
          </button>
          <button type="button" title="Add a to-do list (D)" className={placing?.type === "todo" ? "active" : ""} aria-pressed={placing?.type === "todo"} onClick={() => hold("todo")}>
            <ListChecks size={18} /> <span className="tool-label">To-do</span>
          </button>
          <button type="button" title="Add a link (L)" className={placing?.type === "link" ? "active" : ""} aria-pressed={placing?.type === "link"} onClick={() => hold("link")}>
            <Link2 size={18} /> <span className="tool-label">Link</span>
          </button>
          {vault && (
            <button type="button" title="Add a file of this workspace (F)" onClick={() => setPickingFile(true)}>
              <FileText size={18} /> <span className="tool-label">File</span>
            </button>
          )}
          <button type="button" title="Add a picture (I)" onClick={() => file.current?.click()}>
            <ImagePlus size={18} /> <span className="tool-label">Image</span>
          </button>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            hidden
            onChange={(event) => {
              upload(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
          />
          <span className="whiteboard-tool-sep" aria-hidden="true" />
          <div className="whiteboard-shape-menu">
            <button
              type="button"
              className={shapeTool ? "active" : ""}
              aria-pressed={!!shapeTool}
              aria-expanded={shapeOpen}
              aria-haspopup="menu"
              title="Draw a shape (S)"
              onClick={() => setShapeOpen((value) => !value)}
            >
              <Square size={18} /> <span className="tool-label">Shape</span> <ChevronDown size={13} />
            </button>
            {shapeOpen && (
              <div className="whiteboard-shape-options" role="menu" aria-label="Add a shape">
                {SHAPES.map(({ value, label, icon: Icon }) => (
                  <button
                    role="menuitem"
                    type="button"
                    key={value}
                    onClick={() => {
                      selectTool();
                      setShapeTool(value);
                    }}
                  >
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            className={arrowTool ? "active" : ""}
            aria-pressed={arrowTool}
            title="Join two boxes with a line (A)"
            onClick={() => { const next = !arrowTool; selectTool(); setArrowTool(next); }}
          >
            <Spline size={18} /> <span className="tool-label">Connect</span>
          </button>
          <button
            type="button"
            className={pen ? "active" : ""}
            aria-pressed={pen}
            title="Draw on the surface (P)"
            onClick={() => { const next = !pen; selectTool(); setPen(next); }}
          >
            <Pencil size={18} /> <span className="tool-label">Pen</span>
          </button>
          {/* What a tool needs appears beside it while it is in use, and goes away after. */}
          {(shapeTool || placing) && (
            <span className="whiteboard-shape-hint" role="status">
              {placing ? `Click to put the ${PLACED_NAMES[placing.type]} there, or drag to choose its size` : "Drag to draw the shape"}{" "}
              <button type="button" onClick={selectTool}>
                Cancel
              </button>
            </span>
          )}
          {pen && (
            <div className="whiteboard-pen-options" role="group" aria-label="Pen settings">
              <ColorMenu color={penColor} label="Pen color" onChange={setPenColor} />
              <span className="whiteboard-tool-sep" aria-hidden="true" />
              {([["Fine", 2], ["Medium", 4], ["Thick", 8]] as const).map(([label, width]) => (
                <button key={width} type="button" title={`${label} line`} aria-label={`${label} line`} aria-pressed={penWidth === width} onClick={() => setPenWidth(width)}>
                  <i style={{ width: width + 3, height: width + 3, background: penColor }} />
                </button>
              ))}
              <span className="whiteboard-tool-sep" aria-hidden="true" />
              <button
                type="button"
                aria-label="Remove last pen stroke"
                title="Remove last pen stroke"
                disabled={!board.strokes.length}
                onClick={() => commit({ ...latest.current, strokes: latest.current.strokes.slice(0, -1) })}
              >
                <RotateCcw size={15} />
              </button>
            </div>
          )}
        </div>

        <div className="whiteboard-dock whiteboard-dock-view">
          <button
            type="button"
            className="board-clear-button is-icon"
            disabled={!board.items.some((item) => !isSubject(item)) && !board.connections.length && !board.strokes.length}
            onClick={() => setClearOpen(true)}
            title="Clear the surface"
          >
            <Trash2 size={15} /> <span className="tool-label">Clear</span>
          </button>
          <span className="whiteboard-tool-sep" aria-hidden="true" />
          <button
            type="button"
            className="is-icon"
            aria-label="Zoom out"
            title="Zoom out (-)"
            onClick={() => zoomTo.current(zoom / 1.2)}
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="whiteboard-zoom-value"
            aria-label={`Zoom is ${Math.round(zoom * 100)}%. Back to 100%`}
            title="Back to 100% (0)"
            onClick={() => zoomTo.current(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="is-icon"
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => zoomTo.current(zoom * 1.2)}
          >
            <Plus size={15} />
          </button>
          <button type="button" className="is-icon" aria-label="Show everything" title="Show everything (1)" onClick={fitAll}>
            <Scan size={16} />
          </button>
        </div>
      </div>

      {quickView && (() => {
        const target = entries.find((entry) => entry.path === quickView);
        if (!target) return null;
        return (
          <WhiteboardQuickView
            key={quickView}
            vault={vault}
            entry={target}
            onClose={() => setQuickView("")}
            onOpen={() => { setQuickView(""); onOpenFile?.(target.path); }}
            onSaved={() => setFileStamp((value) => value + 1)}
          />
        );
      })()}
      {pickingFile && (
        <WhiteboardFilePicker
          vault={vault}
          entries={entries}
          exclude={path}
          onCancel={() => setPickingFile(false)}
          onPick={(entry) => {
            setPickingFile(false);
            void drawingFileSize(vault, entry).then((full) => hold("file", { text: relativePath(entry.path, vault), ...(full ? { size: full, view: "preview" as const } : {}) }));
          }}
        />
      )}
      {clearOpen && (
        <ClearBoardDialog
          kind="edgeless"
          onCancel={() => setClearOpen(false)}
          onConfirm={() => {
            if (!commit({ ...latest.current, items: latest.current.items.filter(isSubject), connections: [], strokes: [] }, "", true)) {
              return false;
            }
            historyRef.current.clear();
            cleanupDrag.current?.();
            setLayers([]);
            setPositions({});
            setSizes({});
            setSelected("");
            setPicked([]);
            setEditing("");
            setDeleting("");
            setDrawing(null);
            shapeRef.current = null;
            strokeRef.current = null;
            canvasPointer.current = null;
            pan.current = null;
            setDraftShape(null);
            setDraftStroke(null);
            setShapeOpen(false);
            setShapeTool(null);
            setPen(false);
            return true;
          }}
        />
      )}
      {todoLink && (
        <LinkDialog
          initialText={todoLink.text}
          initialUrl={todoLink.url}
          showText
          editing={todoLink.editing}
          onCancel={cancelTodoLink}
          onRemove={todoLink.removable ? () => void applyTodoLink(null) : undefined}
          onSubmit={applyTodoLink}
        />
      )}
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}

      <div
        className={`todo-canvas whiteboard-stage${pen || drawsBox ? " pen-mode" : ""}${panning ? " is-panning" : ""}${arrowTool ? " is-joining" : ""}`}
        style={{ "--z": zoom } as CSSProperties}
        ref={stage}
        aria-label="Edgeless surface"
        onScroll={onScroll}
        onDragOver={(event) => {
          // A file dragged in from the sidebar becomes a card that links to it.
          if (vault && [...event.dataTransfer.types].includes("application/x-comet-entry")) {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "link";
            return;
          }
          if (droppedBrowserLink(event.dataTransfer)) {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(event) => {
          if (vault && [...event.dataTransfer.types].includes("application/x-comet-entry")) {
            event.preventDefault();
            event.stopPropagation();
            void addFiles(draggedWorkspaceFiles(event.dataTransfer));
            return;
          }
          const url = droppedBrowserLink(event.dataTransfer);
          if (!url) return;
          event.preventDefault();
          event.stopPropagation();
          add("link", { links: [newWhiteboardLink(url, true)] });
        }}
        // The right button moves the surface, so its menu stays away, except where words are being written.
        onContextMenu={(event) => {
          // The menu of this press is open already.
          if (menuShown.current && event.nativeEvent.isTrusted) { event.preventDefault(); event.stopPropagation(); }
          else if (!(event.target as Element).closest(WRITING)) event.preventDefault();
        }}
        onPointerDown={(event) => {
          // The middle and right buttons move the surface around, whatever is under them.
          menuShown.current = false;
          const drags = event.button === 1 || (event.button === 2 && !(event.target as Element).closest(WRITING));
          if (drags) event.preventDefault();
          else if (
            event.button !== 0 ||
            (event.target as Element).closest(
              "button,input,textarea,.whiteboard-item,.todo-link-hit,.todo-link-controls",
            )
          ) {
            return;
          }
          if (canvasPointer.current !== null) return;
          const free = !pen && !drawsBox && !panning && event.button === 0;
          if (free) {
            setSelected("");
            setEditing("");
            setDeleting("");
          }
          setShapeOpen(false);
          if (!drags) {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            window.getSelection()?.removeAllRanges();
          }
          const el = event.currentTarget;
          canvasPointer.current = event.pointerId;
          el.setPointerCapture(event.pointerId);
          event.preventDefault();
          if (drags || panning) {
            el.style.cursor = "grabbing";
            const now = frameRef.current;
            pan.current = { x: event.clientX, y: event.clientY, left: el.scrollLeft / now.zoom - now.left, top: el.scrollTop / now.zoom - now.top, zoom: now.zoom };
          } else if (pen) {
            const stroke = {
              id: todoId(),
              color: penColor,
              width: penWidth,
              points: [{ ...canvasPoint(event.clientX, event.clientY), ...pressure(event) }],
            };
            strokeRef.current = stroke;
            setDraftStroke(stroke);
          } else if (drawsBox) {
            const start = canvasPoint(event.clientX, event.clientY);
            const draft = { shape: shapeTool ?? ("rectangle" as const), start, end: start };
            setGhost(null);
            shapeRef.current = draft;
            setDraftShape(draft);
          } else {
            // Nothing in hand: an area is drawn, and what it touches is selected.
            const start = canvasPoint(event.clientX, event.clientY);
            marqueeRef.current = { start, end: start, keep: event.shiftKey ? picked : [] };
            setMarquee(marqueeRef.current);
            if (!event.shiftKey) setPicked([]);
          }
        }}
        onPointerMove={(event) => {
          if (placing && canvasPointer.current === null && event.pointerType !== "touch") setGhost(canvasPoint(event.clientX, event.clientY));
          if (canvasPointer.current !== event.pointerId) return;
          const shape = shapeRef.current;
          if (shape) {
            const next = { ...shape, end: canvasPoint(event.clientX, event.clientY) };
            shapeRef.current = next;
            setDraftShape(next);
            return;
          }
          const stroke = strokeRef.current;
          if (stroke) {
            const next = { ...canvasPoint(event.clientX, event.clientY), ...pressure(event) };
            const last = stroke.points[stroke.points.length - 1];
            if (stroke.points.length < 5000 && Math.hypot(next.x - last.x, next.y - last.y) >= 2) {
              const updated = { ...stroke, points: [...stroke.points, next] };
              strokeRef.current = updated;
              setDraftStroke(updated);
            }
            return;
          }
          if (marqueeRef.current) {
            marqueeRef.current = { ...marqueeRef.current, end: canvasPoint(event.clientX, event.clientY) };
            setMarquee(marqueeRef.current);
            return;
          }
          const drag = pan.current;
          if (!drag) return;
          const scale = event.currentTarget.offsetWidth
            ? event.currentTarget.getBoundingClientRect().width / event.currentTarget.offsetWidth || 1
            : 1;
          showView(drag.left - (event.clientX - drag.x) / scale / drag.zoom, drag.top - (event.clientY - drag.y) / scale / drag.zoom, drag.zoom);
        }}
        onPointerLeave={() => setGhost(null)}
        onPointerUp={(event) => {
          if (canvasPointer.current === event.pointerId) {
            if (shapeRef.current) {
              shapeRef.current = { ...shapeRef.current, end: canvasPoint(event.clientX, event.clientY) };
            }
            const from = pan.current;
            finishCanvas();
            if (event.button === 2 && from && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 5) wordsMenu(event.clientX, event.clientY);
          }
        }}
        onPointerCancel={(event) => {
          if (canvasPointer.current === event.pointerId) finishCanvas(true);
        }}
        onDoubleClick={(event) => {
          if (pen || drawsBox || panning || (event.target as Element).closest("button,input,textarea,.whiteboard-item,.todo-link-hit,.todo-link-controls,.edgeless-group")) return;
          const place = canvasPoint(event.clientX, event.clientY);
          add("text", { at: { x: place.x - 20, y: place.y - 44 } });
        }}
      >
        <div
          className="todo-canvas-size"
          style={{ width: (dimensions.width + frame.left) * zoom, height: (dimensions.height + frame.top) * zoom, "--dots": `${dotGap(zoom)}px`, "--dot-ink": `${Math.round(10 + 28 * Math.min(1, zoom))}%`, backgroundPosition: `${frame.left * zoom}px ${frame.top * zoom}px` } as CSSProperties}
        >
          <div
            className="todo-canvas-inner"
            style={{
              width: dimensions.width,
              height: dimensions.height,
              left: frame.left * zoom,
              top: frame.top * zoom,
              transform: `scale(${zoom})`,
              transformOrigin: "top left",
            }}
          >
            <svg
              className="todo-connections-svg"
              width={dimensions.width}
              height={dimensions.height}
              aria-label="Edgeless connections and drawing"
            >
              {[...board.strokes, ...(draftStroke ? [draftStroke] : [])].map((stroke) => {
                const d = strokePath(stroke.points), outline = strokeOutline(stroke);
                const chosen = picked.includes(stroke.id);
                return (
                  <g key={stroke.id} transform={chosen ? `translate(${strokeShift.x} ${strokeShift.y})` : undefined}>
                    <path d={d} className="todo-link-hit" style={{ strokeWidth: stroke.width + 12 }} onPointerDown={(event) => { if (!pen && !drawsBox) move(event, stroke); }} />
                    {outline ? <path d={outline} fill={stroke.color} /> : <path d={d} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />}
                  </g>
                );
              })}
              {board.connections.map((edge) => {
                const from = byId.get(edge.from);
                const to = byId.get(edge.to);
                if (!from || !to) return null;
                const d = routeAround(from, to).path;
                const key = JSON.stringify([edge.from, edge.to]);
                return (
                  <g className={selected === key ? "selected" : ""} key={key}>
                    <path d={d} className="todo-link-selection" />
                    <path
                      d={d}
                      className="todo-link-hit"
                      role="button"
                      tabIndex={0}
                      aria-label="Select a connection"
                      onClick={() => { setSelected(key); setPicked([]); setEditing(""); }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelected(key);
                        }
                      }}
                    />
                    <path d={d} className="todo-link-line" style={{ stroke: edge.color }} />
                  </g>
                );
              })}
              {drawing && byId.has(drawing.from) && (
                <path
                  className="todo-link-preview"
                  style={{ stroke: TODO_CONNECTION_COLOR }}
                  d={connectionGeometry(rect(byId.get(drawing.from)!), drawing.over && drawing.over !== drawing.from && byId.has(drawing.over) ? rect(byId.get(drawing.over)!) : { ...drawing.end, width: 0, height: 0 }).path}
                />
              )}
            </svg>

            {board.connections.map((edge) => {
              const from = byId.get(edge.from);
              const to = byId.get(edge.to);
              const key = JSON.stringify([edge.from, edge.to]);
              if (!from || !to || key !== selected) return null;
              const { mid } = routeAround(from, to);
              return (
                <div
                  className="todo-link-controls"
                  key={key}
                  style={{ left: mid.x, top: mid.y }}
                >
                  <ColorMenu
                    color={edge.color}
                    label="Connection color"
                    onChange={(color) =>
                      commit({
                        ...latest.current,
                        connections: latest.current.connections.map((item) =>
                          item.from === edge.from && item.to === edge.to ? { ...item, color } : item,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="todo-link-remove"
                    aria-label="Remove this connection"
                    onClick={() => {
                      commit({
                        ...latest.current,
                        connections: latest.current.connections.filter(
                          (item) => item.from !== edge.from || item.to !== edge.to,
                        ),
                      });
                      setSelected("");
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}

            {placing && ghost && (
              <div className="edgeless-ghost" aria-hidden="true" style={{ left: centred(ghost).x, top: centred(ghost).y, ...(placing.options.size ?? placedSize(placing.type)) }}>
                {PLACED_NAMES[placing.type]}
              </div>
            )}
            {draftShape &&
              (() => {
                const bounds = shapeBounds(draftShape.start, draftShape.end);
                return (
                  <ShapeOutline
                    shape={draftShape.shape}
                    className={`whiteboard-shape-preview${placing ? " is-placing" : ""}`}
                    style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}
                  />
                );
              })()}

            {/* The lines a box has lined itself up with, while it is being
                dragged: the reason the box stopped where it did. */}
            {guides.map((guide) => (
              <div
                key={`${guide.axis}-${guide.at}`}
                className={`todo-guide is-${guide.axis}`}
                style={guide.axis === "x" ? { left: guide.at } : { top: guide.at }}
                aria-hidden="true"
              />
            ))}
            {marquee && (
              <div
                className="edgeless-marquee"
                aria-hidden="true"
                style={{ left: Math.min(marquee.start.x, marquee.end.x), top: Math.min(marquee.start.y, marquee.end.y), width: Math.abs(marquee.end.x - marquee.start.x), height: Math.abs(marquee.end.y - marquee.start.y) }}
              />
            )}
            {groupBox && (
              <div className="edgeless-group" data-bar-for="group" style={{ left: groupBox.x - 8, top: groupBox.y - 8, width: groupBox.width + 16, height: groupBox.height + 16 }}>
                {removable && (
                  <div className="edgeless-bar" role="toolbar" aria-label="Selected items" onPointerDown={(event) => event.stopPropagation()}>
                    <span className="edgeless-bar-count">{live.length} selected</span>
                    <ColorMenu
                      color={byId.get(live[0])?.color ?? board.strokes.find((stroke) => stroke.id === live[0])?.color ?? "#9c9fe1"}
                      label="Color the selected items"
                      onChange={(color) => {
                        const paint = <T extends { id: string; color: string }>(one: T): T => (live.includes(one.id) ? { ...one, color } : one);
                        commit({ ...latest.current, items: latest.current.items.map(paint), strokes: latest.current.strokes.map(paint) });
                      }}
                    />
                    <button type="button" aria-label="Duplicate the selected items" title="Duplicate (Ctrl+D)" onClick={() => duplicate(live)}><Copy size={15} /></button>
                    <button type="button" aria-label="Delete the selected items" title="Delete (Del)" onClick={() => removePicked(live)}><Trash2 size={15} /></button>
                  </div>
                )}
              </div>
            )}
            {board.items.map((item) => {
              const p = point(item);
              const subject = isSubject(item);
              const grows = growsWithText(item);
              const map = isMapCard(item);
              const isPicked = picked.includes(item.id);
              const alone = isPicked && live.length === 1;
              const isEditing = editing === item.id;
              const itemSize = size(item);
              const layer = layers.indexOf(item.id);
              const extraTodos = item.todos ?? [];
              const isRenamableWindow =
                (item.type === "text" && !subject) || item.type === "todo" || item.type === "link";
              const defaultWindowTitle =
                item.type === "todo" ? "To-do" : item.type === "link" ? "Links" : map ? (drawingOf(item) === "flowchart" ? "Flowchart" : "Mind map") : "Text";
              const titleAriaLabel =
                item.type === "todo"
                  ? "To-do card title"
                  : item.type === "link"
                    ? "Link card title"
                    : "Text card title";

              return (
                <article
                  className={`whiteboard-item whiteboard-${item.type}${item.type === "shape" && item.filled ? " is-filled" : ""}${item.type === "file" ? (item.view === "preview" ? " is-file-preview" : ` is-file-icon${itemSize.width < FILE_LABEL_ROOM ? " is-narrow" : ""}`) : ""}${subject ? " is-subject" : ""}${grows ? " grows" : ""}${map ? ` is-mindmap${drawingOf(item) === "flowchart" ? " is-flowchart" : ""}` : ""}${!isRenamableWindow && (itemSize.width < 170 || itemSize.height < 70) ? " is-small" : ""}${drawing && drawing.over === item.id && drawing.from !== item.id ? " is-target" : ""}${isPicked ? " is-picked" : ""}${alone ? " is-alone" : ""}${isEditing ? " is-editing" : ""}`}
                  data-whiteboard-id={item.id}
                  data-bar-for={item.id}
                  key={item.id}
                  onPointerDownCapture={(event) => {
                    if (event.button === 0) bringToFront(item.id);
                    // A map's own tools are used on a map that is being written, and footnotes on a card that is.
                    if (!isEditing && (event.target as Element).closest(map ? ".comet-mindmap-head, .comet-footnotes-head, .comet-footnote-ref" : ".comet-footnotes-head, .comet-footnote-ref")) { setPicked([item.id]); setEditing(item.id); }
                  }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    const pressed = event.target as Element;
                    // The strip beside the title still drags a card that is being written.
                    if (isEditing && !arrowTool && !pressed.matches(".whiteboard-title-row")) { event.stopPropagation(); return; }
                    // The controls inside a card answer the press themselves; the card is only selected by it.
                    if (!arrowTool && pressed.closest(item.type === "link" ? "button,input" : "button,input,textarea,select,a,.comet-link-embed")) {
                      if (!isPicked) setPicked([item.id]);
                      setSelected("");
                      setEditing("");
                      return;
                    }
                    move(event, item);
                  }}
                  onFocusCapture={() => bringToFront(item.id)}
                  style={
                    {
                      left: p.x,
                      top: p.y,
                      width: map ? "max-content" : itemSize.width,
                      minHeight: map ? undefined : grows ? (subject ? 220 : (sizes[item.id] ?? item).height) : undefined,
                      height: grows ? "auto" : itemSize.height,
                      zIndex: layer < 0 ? (item.type === "shape" ? 1 : 2) : layer + 3,
                      "--item-color": item.color,
                      ...(map ? { "--map-scale": mapDrag?.id === item.id ? mapDrag.scale : mapScale(item.text) } : {}),
                    } as CSSProperties
                  }
                >
                  {!subject && <div
                    className={`whiteboard-item-header${deleting === item.id ? " is-deleting" : ""}`}
                    role="toolbar"
                    aria-label={`${item.type} options`}
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    {item.type === "file" && findWorkspaceFile(entries, vault, item.text) && (
                      <>
                        <button
                          type="button"
                          aria-label={item.view === "preview" ? "Show as an icon" : "Show what is in the file"}
                          title={item.view === "preview" ? "Show as an icon" : "Show what is in the file, as a box"}
                          aria-pressed={item.view === "preview"}
                          onClick={async () => {
                            const target = findWorkspaceFile(entries, vault, item.text);
                            const toPreview = item.view !== "preview";
                            // The size given to the box belongs to the box: the icon keeps its
                            // own, and the box gets its size back when it is shown again.
                            // Each of the two looks keeps the size it was given.
                            (toPreview ? iconSizes : boxSizes).current.set(item.id, { width: item.width, height: item.height });
                            const next = !toPreview ? iconSizes.current.get(item.id) ?? FILE_ICON_SIZE : boxSizes.current.get(item.id) ?? (target ? await drawingFileSize(vault, target) : null) ?? (target && fileKind(target.path) === "image" ? FILE_PICTURE_SIZE : FILE_PREVIEW_SIZE);
                            update(item.id, { view: toPreview ? "preview" : "icon", width: next.width, height: next.height });
                          }}
                        >
                          {item.view === "preview" ? <FileText size={15} /> : <PanelTop size={15} />}
                        </button>
                        <button
                          type="button"
                          aria-label="Open this file"
                          title="Go to this file"
                          onClick={() => {
                            const target = findWorkspaceFile(entries, vault, item.text);
                            if (target) onOpenFile?.(target.path);
                          }}
                        >
                          <ArrowUpRight size={15} />
                        </button>
                      </>
                    )}
                    <ColorMenu
                      color={item.color}
                      label={`Color ${item.type}`}
                      onChange={(color) => update(item.id, { color })}
                    />
                    {item.type === "shape" && (
                      <button
                        type="button"
                        aria-label={item.filled ? "Remove shape fill" : "Fill shape"}
                        title={item.filled ? "Remove fill" : "Fill shape"}
                        aria-pressed={!!item.filled}
                        onClick={() => update(item.id, { filled: !item.filled })}
                      >
                        <PaintBucket size={15} />
                      </button>
                    )}
                    <button type="button" aria-label={`Duplicate ${item.type}`} title="Duplicate (Ctrl+D)" onClick={() => duplicate([item.id])}>
                      <Copy size={14} />
                    </button>
                    {deleting === item.id ? (
                      <>
                        <button
                          type="button"
                          className="whiteboard-delete-confirm"
                          onClick={() => {
                            commit({
                              ...latest.current,
                              items: latest.current.items.filter((other) => other.id !== item.id),
                              connections: latest.current.connections.filter(
                                (edge) => edge.from !== item.id && edge.to !== item.id,
                              ),
                            });
                            setDeleting("");
                            setEditing("");
                          }}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel deleting item"
                          onClick={() => setDeleting("")}
                        >
                          <X size={14} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${item.type}`}
                        onClick={() => setDeleting(item.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>}

                  {isRenamableWindow && (
                    <div className="whiteboard-title-row">
                    <span
                      className="whiteboard-title-wrap"
                      data-sizer={item.title || defaultWindowTitle}
                    >
                      <input
                        type="text"
                        className="whiteboard-title-input"
                        aria-label={titleAriaLabel}
                        maxLength={120}
                        placeholder={defaultWindowTitle}
                        value={item.title ?? ""}
                        onChange={(event) =>
                          update(item.id, { title: event.target.value }, `title:${item.id}`)
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                        }}
                      />
                    </span>
                    </div>
                  )}

                  {item.type === "image" ? (
                    <img src={item.image} alt={item.text || "Picture on the surface"} />
                  ) : item.type === "todo" ? (
                    <div className="whiteboard-item-content whiteboard-todo-body">
                      <div className="whiteboard-todo-list">
                        <div className="whiteboard-todo-row">
                          {extraTodos.length > 0 && todoGrip(item, "to-do item 1")}
                          <input
                            type="checkbox"
                            checked={item.done}
                            aria-label="Complete this to-do"
                            onChange={(event) => update(item.id, { done: event.target.checked })}
                          />
                          <WhiteboardTodoText
                            workspace={boardWorkspace(vault, entries, path, onOpenFile)}
                            value={item.text}
                            done={item.done}
                            entryId=""
                            ariaLabel="To-do text"
                            maxLength={2000}
                            placeholder="Something to do…"
                            onChange={(text) => update(item.id, { text }, `todo:${item.id}:0`)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                insertTodoEntry(item, 0);
                              }
                            }}
                          />
                          {extraTodos.length > 0 && (
                            <button
                              type="button"
                              className="whiteboard-todo-remove"
                              aria-label="Remove to-do item"
                              onClick={() => removeTodoEntry(item, null)}
                            >
                              <X size={13} />
                            </button>
                          )}
                        </div>
                        {extraTodos.map((entry, idx) => (
                          <div key={entry.id} className="whiteboard-todo-row">
                            {todoGrip(item, `to-do item ${idx + 2}`)}
                            <input
                              type="checkbox"
                              checked={entry.done}
                              aria-label={`Complete to-do item ${idx + 2}`}
                              onChange={(event) =>
                                updateTodoEntry(item, entry.id, { done: event.target.checked })
                              }
                            />
                            <WhiteboardTodoText
                              workspace={boardWorkspace(vault, entries, path, onOpenFile)}
                              value={entry.text}
                              done={entry.done}
                              entryId={entry.id}
                              ariaLabel={`To-do item ${idx + 2} text`}
                              maxLength={2000}
                              placeholder="Something to do…"
                              onChange={(text) =>
                                updateTodoEntry(item, entry.id, { text }, `todo:${item.id}:${entry.id}`)
                              }
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  insertTodoEntry(item, idx + 1);
                                } else if (event.key === "Backspace" && !entry.text) {
                                  event.preventDefault();
                                  removeTodoEntry(item, entry.id, idx);
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="whiteboard-todo-remove"
                              aria-label={`Remove to-do item ${idx + 2}`}
                              onClick={() => removeTodoEntry(item, entry.id)}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className="whiteboard-todo-actions">
                        <button
                          type="button"
                          className="whiteboard-todo-add"
                          aria-label="Add to-do item"
                          onClick={() => insertTodoEntry(item, extraTodos.length)}
                        >
                          <Plus size={14} /> Add item
                        </button>
                        <button
                          type="button"
                          className="whiteboard-todo-add whiteboard-todo-link"
                          aria-label="Add link to to-do"
                          title="Link the selected words, or add a link"
                          // Keeps the to-do being edited focused, so its selection is still there on click.
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => openTodoLink(item.id)}
                        >
                          <Link2 size={13} /> Link
                        </button>
                      </div>
                    </div>
                  ) : subject ? (
                    <div className="whiteboard-item-content whiteboard-text-body">
                      {noteText !== null && (
                        <WhiteboardRichText
                          note
                          boardPath={note}
                          itemId={item.id}
                          text={noteText}
                          autoFocus={pendingCardFocusId === item.id}
                          focusAt={writeAt}
                          onAutoFocused={() => setPendingCardFocusId(null)}
                          onChange={(text) => {
                            noteWritten.current = performance.now();
                            setNoteText(text);
                            onSaveNote?.(note, text);
                          }}
                          vault={vault}
                          entries={entries}
                          onOpenFile={onOpenFile}
                        />
                      )}
                    </div>
                  ) : item.type === "file" ? (
                    (() => {
                      const target = findWorkspaceFile(entries, vault, item.text);
                      return (
                        <WhiteboardFileBody
                          key={`${item.view ?? "icon"}:${fileStamp}`}
                          vault={vault}
                          place={item.text}
                          entry={target}
                          view={item.view === "preview" ? "preview" : "icon"}
                          onQuickView={() => target && setQuickView(target.path)}
                          onGrab={(event) => move(event, item, () => target && setQuickView(target.path))}
                        />
                      );
                    })()
                  ) : item.type === "link" ? (
                    <WhiteboardLinkBody
                      item={item}
                      autoFocus={pendingCardFocusId === item.id}
                      onAutoFocused={() => setPendingCardFocusId(null)}
                      onUpdateLinks={(nextLinks) =>
                        update(item.id, {
                          links: nextLinks,
                        })
                      }
                    />
                  ) : item.type === "text" ? (
                    <div className="whiteboard-item-content whiteboard-text-body">
                      <WhiteboardRichText
                        boardPath={path}
                        itemId={item.id}
                        text={item.text}
                        autoFocus={pendingCardFocusId === item.id}
                        focusAt={writeAt}
                        onAutoFocused={() => setPendingCardFocusId(null)}
                        onChange={(nextText) => update(item.id, { text: nextText }, `text:${item.id}`)}
                        vault={vault}
                        entries={entries}
                        onOpenFile={onOpenFile}
                      />
                    </div>
                  ) : (
                    <div className="whiteboard-item-content shape-content">
                      <ShapeOutline shape={item.shape} className="whiteboard-shape-visual" />
                      <textarea
                        aria-label="Shape text"
                        maxLength={10000}
                        placeholder=""
                        value={item.text}
                        onChange={(event) => update(item.id, { text: event.target.value }, `text:${item.id}`)}
                      />
                    </div>
                  )}

                  {JOIN_SIDES.map((side) => (
                    <button
                      key={side}
                      type="button"
                      className={`edgeless-join is-${side}`}
                      title="Drag to another box to join them"
                      aria-label={`Connect ${item.type} to another item`}
                      onPointerDown={(event) => connect(event, item)}
                    />
                  ))}
                  {RESIZE_CORNERS.map(({ corner, labelSuffix }) => (
                    <button
                      key={corner}
                      type="button"
                      className={`whiteboard-resize is-${corner}`}
                      title="Drag to resize"
                      aria-label={`Resize ${item.type}${labelSuffix}`}
                      onPointerDown={(event) => resize(event, item, corner)}
                      onKeyDown={(event) => {
                        const delta = event.shiftKey ? 20 : 5;
                        const dx =
                          event.key === "ArrowRight" ? delta : event.key === "ArrowLeft" ? -delta : 0;
                        const dy =
                          event.key === "ArrowDown" ? delta : event.key === "ArrowUp" ? -delta : 0;
                        if (dx || dy) {
                          event.preventDefault();
                          update(item.id, map ? scaledMap(item, { ...p, ...itemSize }, corner, resizeWhiteboardItem({ ...item, ...itemSize }, corner, dx * 4, dy * 4)) : resizeWhiteboardItem(item, corner, dx, dy));
                        }
                      }}
                    />
                  ))}
                </article>
              );
            })}
          </div>
        </div>
      </div>
            {!board.items.length && !board.strokes.length && !marquee && (
              <div className="todo-canvas-empty">
                <strong>A blank surface</strong>
                <span>Double-click anywhere to write a note, or choose a tool below.</span>
              </div>
            )}
    </section>
  );
}
