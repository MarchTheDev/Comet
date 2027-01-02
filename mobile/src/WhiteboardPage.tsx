/**
 * An edgeless board, on a phone or tablet: everything lies where it lies on a
 * computer. One finger moves across the board, two fingers (or the buttons)
 * make it larger and smaller. A tap chooses a card, which can then be
 * dragged, made another size, coloured, copied or removed; another tap writes
 * in it, right where it lies. Two taps beside the cards make a new one there.
 *
 * It is drawn on with the pen: with a finger once the pen is taken up, with a
 * pencil at any time. The harder a pencil is pressed the thicker its line,
 * and once there is a pencil a finger or a palm no longer draws, but moves
 * the board.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { TODO_MAX_COORD } from "../../shared/ts/todo";
import { connectionGeometry } from "../../shared/ts/todoGeometry";
import { newWhiteboardTodo, parseWhiteboard, serializeWhiteboard, strokeOutline, type WhiteboardDocument, type WhiteboardItem, type WhiteboardShape, type WhiteboardStroke, type WhiteboardStrokePoint } from "../../shared/ts/whiteboard";
import { tableColumns } from "../../shared/ts/copyBlocks";
import { drawingSize } from "../../shared/ts/drawingView";
import { DRAWINGS, drawingIn, mapScale, withMapScale, type DrawingKind } from "../../shared/ts/drawingFile";
import { FLOWCHART_START } from "../../shared/ts/flowchart";
import { MIND_MAP_START } from "../../shared/ts/mindMap";
import { FILE_ICON_SIZE } from "../../shared/ts/whiteboard";
import { useApp } from "./App";
import { useAttach } from "./Attach";
import { boardBounds, cardTodos, clearOf, sizeOf, strokesAt, withCardTodos, withCopy, withDrawing, withFile, withItem, withItemAt, withNewCard, withoutItem, withPicture, withStroke } from "./boards";
import { DrawingCard, DrawingFileSheet, DrawingSheet, drawingFile, FileCard, FilePicker, fullSize, ownSize } from "./BoardFiles";
import { BoardTodos, Words } from "./BoardTodos";
import { Icon, More as Art } from "./icons";
import { NoteEditor } from "./NoteEditor";
import { clipboardWords } from "./padActions";
import { TEXT_COLOURS } from "./WritingBar";
import { Boxes, Line, NoteView } from "./NoteView";
import type { BoardProps } from "./TodoPage";
import { ChoiceSheet, Empty, Menu } from "./ui";
import { ZOOM_MOST, useZoomView, zoomToFit } from "./zoomView";

function Outline({ shape }: { shape: WhiteboardShape }) {
  return shape === "ellipse" ? <ellipse cx="50" cy="50" rx="48" ry="47" /> : shape === "diamond" ? <polygon points="50,2 98,50 50,98 2,50" /> : shape === "triangle" ? <polygon points="50,3 98,96 2,96" /> : <rect x="2" y="2" width="96" height="96" rx="3" />;
}

const SHAPES: ReadonlyArray<{ id: WhiteboardShape; label: string }> = [{ id: "rectangle", label: "Rectangle" }, { id: "ellipse", label: "Circle" }, { id: "diamond", label: "Diamond" }, { id: "triangle", label: "Triangle" }];
const INKS = ["#25394a", "#c43f41", "#e07a2f", "#3f8f5f", "#3f7fc0", "#8b62c9", "#e8cf72", "#f4f7f9"] as const;
const WIDTHS = [{ width: 2, label: "Thin" }, { width: 4, label: "Medium" }, { width: 9, label: "Thick" }, { width: 20, label: "Very thick" }] as const;
const PEN = "comet-mobile:pen";
interface Pen { color: string; width: number; /** A pencil has been used here: fingers move the board. */ pencil: boolean }
function keptPen(): Pen {
  try {
    const kept = JSON.parse(localStorage.getItem(PEN) ?? "null") as Partial<Pen> | null;
    if (kept && INKS.includes(kept.color as (typeof INKS)[number]) && WIDTHS.some((item) => item.width === kept.width)) return { color: kept.color!, width: kept.width!, pencil: kept.pencil === true };
  } catch { /* the pen as it comes */ }
  // A line shows on a dark board as well as on a light one.
  return { color: "#3f7fc0", width: 4, pencil: false };
}
const lineOf = (points: readonly WhiteboardStrokePoint[]) => points.map((point, index) => `${index ? "L" : "M"}${point.x} ${point.y}`).join(" ") + (points.length === 1 ? ` L${points[0].x + 0.01} ${points[0].y}` : "");
function Stroke({ stroke }: { stroke: WhiteboardStroke }) {
  const outline = useMemo(() => strokeOutline(stroke), [stroke]);
  return outline ? <path d={outline} fill={stroke.color} className="is-ink" /> : <path d={lineOf(stroke.points)} stroke={stroke.color} strokeWidth={stroke.width} />;
}

export function WhiteboardPage({ text, revision, onChange, state, failed, workspace, path, onLink }: BoardProps & { workspace: string; path: string; onLink(address: string): void }) {
  const app = useApp();
  const { device } = app;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const read = useMemo(() => parseWhiteboard(text), [revision]);
  const [board, setBoard] = useState<WhiteboardDocument | null>(read);
  useEffect(() => { setBoard(read); }, [read]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [moved, setMoved] = useState<{ id: string; x: number; y: number; width: number; height: number } | null>(null);
  const [sheet, setSheet] = useState<"add" | "file" | "shape" | "colour" | null>(null);
  /** The mind map or flowchart that is drawn on: a card of the board, or the file of one. */
  const [drawn, setDrawn] = useState<string | null>(null);
  /** The size a file had in full when it was made an icon. */
  const fullSizes = useRef(new Map<string, { width: number; height: number }>());
  /** The card that is written in, and where it was tapped. */
  const [editing, setEditing] = useState<{ id: string; at: { x: number; y: number } | null } | null>(null);
  const [below, setBelow] = useState<HTMLDivElement | null>(null);
  const dragged = useRef(false), tapped = useRef({ x: 0, y: 0, t: 0 });
  const loadPicture = useCallback((place: string) => device.bytes(workspace, place), [device, workspace]);
  const embeds = useMemo(() => ({ page: (url: string) => device.fetchText(url), player: () => device.player() }), [device]);
  const icons = useRef(false); icons.current = app.settings.iconsOnline;
  const cardEmbeds = useMemo(() => ({ ...embeds, icons: () => icons.current, scope: () => path, open: onLink }), [embeds, path, onLink]);

  const bounds = useMemo(() => (board ? boardBounds(board) : null), [board]);
  const { view, zoom, now: zoomNow, room, zoomTo, fit, show: lookAt, place, least } = useZoomView(bounds, board !== null, 0.2, `${workspace}/${path}`);

  // --- drawing ---------------------------------------------------------------------------------------------------------
  const [tool, setTool] = useState<"pen" | "eraser" | null>(null);
  const [pen, setPenState] = useState(keptPen);
  const setPen = (change: Partial<Pen>) => setPenState((before) => { const next = { ...before, ...change }; try { localStorage.setItem(PEN, JSON.stringify(next)); } catch { /* until the page is left */ } return next; });
  /** The line being drawn is put on the page without drawing the page again for each of its points. */
  const draft = useRef<SVGPathElement>(null);
  const [erased, setErased] = useState<ReadonlySet<string>>(new Set());
  const past = useRef<WhiteboardDocument[]>([]), future = useRef<WhiteboardDocument[]>([]), changed = useRef(0);
  // What arrived from the file is not a step that can be taken back here.
  useEffect(() => { past.current = []; future.current = []; }, [revision]);
  const hands = useRef<(event: PointerEvent) => ((event: PointerEvent, over: boolean) => void) | null>(() => null);
  hands.current = (event) => {
    const element = view.current, penned = event.pointerType === "pen";
    if (!board || !element || event.button > 0 && event.button !== 5 || !(event.target instanceof Element)) return null;
    if (editing || event.target.closest(".card-bar") || !tool && (!penned || event.target.closest(".card-on-board"))) return null;
    if (penned) { if (!pen.pencil) setPen({ pencil: true }); if (!tool) { setTool("pen"); setChosen(null); } }
    else if (pen.pencil && event.pointerType === "touch") return null;
    const at = (from: PointerEvent) => {
      const spot = place(from), keep = (value: number) => Math.max(0, Math.min(TODO_MAX_COORD, Math.round(value * 10) / 10));
      return { x: keep(spot.x), y: keep(spot.y) };
    };
    // Some pencils have an eraser at their other end.
    if (tool === "eraser" || event.buttons & 32) {
      const gone = new Set<string>();
      const wipe = (from: PointerEvent) => { const before = gone.size; for (const id of strokesAt(board, at(from), 10 / zoomNow.current)) gone.add(id); if (gone.size > before) setErased(new Set(gone)); };
      wipe(event);
      return (moving, over) => {
        if (!over) { for (const each of moving.getCoalescedEvents?.() ?? []) wipe(each); wipe(moving); return; }
        setErased(new Set());
        if (moving.type === "pointerup" && gone.size) put({ ...board, strokes: board.strokes.filter((stroke) => !gone.has(stroke.id)) }, true);
      };
    }
    const press = (from: PointerEvent) => (penned ? { p: Math.round(from.pressure * 100) / 100 } : {});
    const stroke: WhiteboardStroke = { id: newWhiteboardTodo().id, color: pen.color, width: pen.width, points: [{ ...at(event), ...press(event) }] };
    let line = "";
    const show = (points: WhiteboardStrokePoint[]) => {
      const path = draft.current;
      if (!path) return;
      path.setAttribute("class", penned ? "is-ink" : ""); path.setAttribute(penned ? "fill" : "stroke", stroke.color); path.setAttribute("stroke-width", String(stroke.width));
      line = penned ? line + strokeOutline({ width: stroke.width, points }) : lineOf(stroke.points);
      path.setAttribute("d", line);
    };
    const go = (from: PointerEvent) => {
      const next = { ...at(from), ...press(from) }, last = stroke.points[stroke.points.length - 1];
      if (stroke.points.length >= 5000 || Math.hypot(next.x - last.x, next.y - last.y) < 1.5 / zoomNow.current) return;
      stroke.points.push(next);
      show([last, next]);
    };
    show(stroke.points);
    return (moving, over) => {
      if (!over) { const all = moving.getCoalescedEvents?.() ?? []; for (const each of all.length ? all : [moving]) go(each); return; }
      draft.current?.removeAttribute("d"); for (const name of ["fill", "stroke"]) draft.current?.removeAttribute(name);
      if (moving.type !== "pointerup") return;
      const next = withStroke(board, stroke);
      if (next === board) app.say("This board is full."); else put(next, true);
    };
  };
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    let held: { id: number; go: (event: PointerEvent, over: boolean) => void } | null = null;
    const start = (event: PointerEvent) => {
      if (held) {
        // A second finger: the two of them move the board, and what the first one began is taken back.
        if (event.pointerType === "touch") { held.go(new PointerEvent("pointercancel"), true); held = null; }
        return;
      }
      const go = hands.current(event);
      if (go) held = { id: event.pointerId, go };
    };
    const move = (event: PointerEvent) => { if (held?.id === event.pointerId) held.go(event, false); };
    const end = (event: PointerEvent) => { if (held?.id === event.pointerId) { const { go } = held; held = null; go(event, true); } };
    // The board scrolls under a finger by itself; not under one that draws.
    const still = (event: TouchEvent) => { if (held && event.cancelable) event.preventDefault(); };
    element.addEventListener("pointerdown", start); window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    element.addEventListener("touchstart", still, { passive: false }); element.addEventListener("touchmove", still, { passive: false });
    return () => { element.removeEventListener("pointerdown", start); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end); element.removeEventListener("touchstart", still); element.removeEventListener("touchmove", still); };
  }, [view, board === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // While a pen or the keyboard is at work, the bar at the bottom of the app makes room.
  const busy = tool !== null || editing !== null;
  useEffect(() => { document.documentElement.classList.toggle("is-writing", busy); return () => document.documentElement.classList.remove("is-writing"); }, [busy]);
  const attach = useAttach({ picture: (address) => { const image = new Image(); image.onload = () => addPicture.current(address, image.naturalWidth, image.naturalHeight); image.src = address; } });
  const addPicture = useRef<(address: string, width: number, height: number) => void>(() => undefined);
  // A card that is written in grows with its words.
  const grow = useRef<() => void>(() => undefined);
  useLayoutEffect(() => grow.current(), [board, editing]);

  if (!board) return <div className="scroll"><Empty title="This edgeless can't be read" text="Its file isn't a surface Comet knows. Nothing in it was changed." /></div>;

  const show = (next: WhiteboardDocument, soon: boolean) => { setBoard(next); onChange(serializeWhiteboard(next), soon); };
  function put(next: WhiteboardDocument, soon = false) {
    if (!board || next === board) return;
    // Words typed one after the other are one step.
    if (soon || Date.now() - changed.current > 900) past.current = [...past.current.slice(-59), board];
    changed.current = soon ? 0 : Date.now();
    future.current = [];
    show(next, soon);
  }
  const back = (from: typeof past, to: typeof future) => { const next = from.current.pop(); if (next) { to.current.push(board); changed.current = 0; setChosen(null); setEditing(null); show(next, true); } };
  const boardNow = useRef(board); boardNow.current = board;
  const item = chosen ? board.items.find((found) => found.id === chosen) ?? null : null;
  const placeOf = (found: WhiteboardItem) => (moved?.id === found.id ? { ...found, ...moved } : found);
  const byId = new Map(board.items.map((found) => [found.id, placeOf(found)]));
  const width = Math.max((bounds?.right ?? 0) + 320, room.width / zoom), height = Math.max((bounds?.bottom ?? 0) + 320, room.height / zoom);

  // A chosen card follows the finger; it is put down where the finger leaves it.
  const drag = (event: ReactPointerEvent<HTMLElement>, found: WhiteboardItem, resize = false) => {
    dragged.current = false;
    if (tool || chosen !== found.id || editing?.id === found.id || (event.target instanceof Element && event.target.closest("button, a, input, summary, .comet-footnote-ref"))) return;
    const element = event.currentTarget, start = { x: event.clientX, y: event.clientY }, pointer = event.pointerId;
    let last = { x: found.x, y: found.y, width: found.width, height: found.height }, went = false;
    if (resize) event.stopPropagation();
    element.setPointerCapture?.(pointer);
    const move = (moving: PointerEvent) => {
      if (moving.pointerId !== pointer) return;
      const dx = (moving.clientX - start.x) / zoomNow.current, dy = (moving.clientY - start.y) / zoomNow.current;
      if (!went && Math.hypot(dx, dy) < 4) return;
      went = dragged.current = true;
      last = resize ? { ...last, ...sizeOf(found, found.width + dx, found.height + dy) } : { ...last, x: Math.max(0, found.x + dx), y: Math.max(0, found.y + dy) };
      setMoved({ id: found.id, ...last });
    };
    // A second finger means the board is being zoomed: the card stays where it was.
    const second = (other: PointerEvent) => { if (other.pointerType === "touch" && other.pointerId !== pointer) { went = false; end(new PointerEvent("pointercancel", { pointerId: pointer })); } };
    const end = (ending: PointerEvent) => {
      if (ending.pointerId !== pointer) return;
      window.removeEventListener("pointerdown", second, true);
      element.removeEventListener("pointermove", move); element.removeEventListener("pointerup", end); element.removeEventListener("pointercancel", end);
      setMoved(null);
      const kept = went && resize && found.type === "text" && drawingIn(found.text) ? asLarge(found, last) : { width: last.width, height: last.height };
      if (went && ending.type === "pointerup") put(resize ? withItem(board, found.id, kept) : withItemAt(board, found.id, last.x, last.y), true);
    };
    element.addEventListener("pointermove", move); element.addEventListener("pointerup", end); element.addEventListener("pointercancel", end);
    window.addEventListener("pointerdown", second, true);
  };

  /** A drawing of the board's own keeps its proportions: it is drawn as large as fits, and the card closes round it. */
  const asLarge = (found: WhiteboardItem, room: { width: number; height: number }): Partial<WhiteboardItem> => {
    const canvas = view.current?.querySelector<HTMLElement>(".is-chosen .comet-mindmap-canvas"), edges = ownSize({ width: 0, height: 0 }, 1);
    if (!canvas?.offsetWidth) return { width: room.width, height: room.height };
    const scale = Math.max(0.5, Math.min(3, (room.width - edges.width) / canvas.offsetWidth, (room.height - edges.height) / canvas.offsetHeight));
    const { width, height } = ownSize({ width: canvas.offsetWidth, height: canvas.offsetHeight }, scale);
    return { text: withMapScale(found.text, scale), ...sizeOf(found, width, height) };
  };
  const middle = () => { const box = view.current?.getBoundingClientRect(); return place({ clientX: (box?.left ?? 0) + room.width / 2, clientY: (box?.top ?? 0) + room.height * 0.42 }); };
  grow.current = () => {
    const box = editing && view.current?.querySelector(".is-editing .card-grow"), found = editing && board.items.find((other) => other.id === editing.id);
    const over = box ? box.scrollHeight - box.clientHeight : 0;
    if (found && over > 1 && found.height < 1200) put(withItem(board, found.id, { height: Math.min(1200, Math.ceil(found.height + over)) }));
  };
  addPicture.current = (address, wide, high) => { const made = withPicture(board, address, { width: wide, height: high }, middle()); if (made) { put(made.board, true); setChosen(made.id); } else app.say("That picture is too large for this board."); };
  /** Write in a card. It is there to be written in before the tap is over, or the keyboard of an iPhone would stay away. */
  const write = (found: WhiteboardItem, at: { x: number; y: number } | null) => {
    if (found.type === "text" ? drawingIn(found.text) : found.type === "file" && drawingFile(found.text)) {
      if (found.type === "text") { setChosen(found.id); setDrawn(found.id); }
      else void there(found).then((here) => { if (here) { setChosen(found.id); setDrawn(found.id); } });
      return;
    }
    if (found.type === "file") { void open(found); return; }
    if (found.type !== "text" && found.type !== "todo" && found.type !== "shape") return;
    flushSync(() => { setChosen(found.id); setEditing({ id: found.id, at }); });
    lookAt({ left: found.x, top: found.y, right: found.x + found.width, bottom: found.y + found.height });
  };
  /** Done writing. A card nothing was written in is not left lying there. */
  const finish = () => {
    const found = editing && board.items.find((other) => other.id === editing.id);
    setEditing(null);
    if (found && (found.type === "text" || found.type === "todo") && !found.text.trim() && !found.title && !found.todos?.length) { put(withoutItem(board, found.id), true); setChosen(null); }
  };
  const add = (type: "text" | "todo" | "shape", shape?: WhiteboardShape, at?: { x: number; y: number }) => {
    const made = withNewCard(board, type, at ?? middle(), shape);
    if (!made) { app.say("This board is full."); return; }
    // Asked for with the button it covers nothing: it goes under what lies there.
    if (!at) made.board = clearOf(made.board, made.id);
    put(made.board, true); setChosen(made.id);
    if (type !== "shape") write(made.board.items[made.board.items.length - 1], null);
  };
  /** Done drawing: the card is as large as what is drawn now. */
  const finishDrawing = () => {
    const found = board.items.find((other) => other.id === drawn), canvas = found?.type === "text" && document.querySelector<HTMLElement>(".board-drawing .comet-mindmap-canvas");
    setDrawn(null);
    if (!found || !canvas || !canvas.offsetWidth) return;
    const { width, height } = sizeOf(found, ...(Object.values(ownSize({ width: canvas.offsetWidth, height: canvas.offsetHeight }, mapScale(found.text))) as [number, number]));
    if (width !== found.width || height !== found.height) put(withItem(board, found.id, { width, height }));
  };
  /** A new card goes under what lies there already, chosen and in sight. */
  const lay = (made: { board: WhiteboardDocument; id: string }) => {
    const next = clearOf(made.board, made.id), { x, y, width: wide, height: high } = next.items[next.items.length - 1];
    flushSync(() => { put(next, true); setChosen(made.id); });
    if (wide * zoomNow.current > room.width - 32) zoomTo((room.width - 32) / wide);
    lookAt({ left: x, top: y, right: x + wide, bottom: y + high });
  };
  const addDrawing = (kind: DrawingKind) => {
    const made = withDrawing(board, DRAWINGS[kind].fence("", kind === "flowchart" ? FLOWCHART_START : MIND_MAP_START), kind === "flowchart" ? { width: 460, height: 290 } : { width: 400, height: 190 }, middle());
    if (!made) { app.say("This board is full."); return; }
    lay(made); setDrawn(made.id);
  };
  /** What was copied: a mind map, a flowchart or a table as it is, other words as a text. */
  const pasteHere = async () => {
    const text = (await clipboardWords())?.trim();
    if (!text) { app.say("There is nothing to paste."); return; }
    if (text.length > 10_000) { app.say("That is too large for a card."); return; }
    const kind = drawingIn(text), columns = tableColumns(text), size = kind && await drawingSize(document.body, kind, text);
    const { width, height } = size ? ownSize(size, 1) : { width: columns ? Math.min(760, columns * 130 + 40) : 260, height: columns ? 80 + 40 * text.split("\n").length : 160 };
    const made = withDrawing(boardNow.current, text, { width: Math.round(Math.max(160, Math.min(1600, width))), height: Math.round(Math.max(110, Math.min(1200, height))) }, middle());
    if (made) lay(made); else app.say("This board is full.");
  };
  const addFile = (place: string) => void fullSize(device, workspace, place).then((full) => {
    const made = withFile(boardNow.current, place, full, middle());
    if (!made) { app.say("This board is full."); return; }
    lay(made);
  });
  /** A file as an icon, or all of it. */
  const turn = async (found: WhiteboardItem) => {
    if (found.view === "preview") { fullSizes.current.set(found.id, { width: found.width, height: found.height }); put(withItem(board, found.id, { view: "icon", ...FILE_ICON_SIZE }), true); return; }
    const size = fullSizes.current.get(found.id) ?? await fullSize(device, workspace, found.text);
    if (size) put(withItem(boardNow.current, found.id, { view: "preview", ...size }), true); else app.say("That file is no longer in this workspace.");
  };
  const onCard = (event: React.MouseEvent, found: WhiteboardItem) => {
    // What was tapped may be gone by the time the board hears of it.
    event.stopPropagation();
    if (tool || editing?.id === found.id) return;
    // The end of a drag is no tap.
    if (dragged.current) { dragged.current = false; return; }
    if (editing) finish();
    if (chosen === found.id) write(found, { x: event.clientX, y: event.clientY }); else setChosen(found.id);
  };
  const onBoard = (event: React.MouseEvent) => {
    if (tool || (event.target instanceof Element && event.target.closest(".card-on-board, .card-bar"))) return;
    const { x, y, t } = tapped.current;
    tapped.current = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    if (editing) { finish(); setChosen(null); }
    else if (event.timeStamp - t < 350 && Math.hypot(event.clientX - x, event.clientY - y) < 30) { tapped.current.t = 0; add("text", undefined, place(event)); }
    else setChosen(null);
  };
  const there = (found: WhiteboardItem) => device.all(workspace).then((entries) => { const here = entries.some((entry) => entry.path === found.text && !entry.dir); if (!here) app.say("That file is no longer in this workspace."); return here; }, () => false);
  const open = async (found: WhiteboardItem) => { if (await there(found)) app.open({ kind: "file", workspace, path: found.text }); };

  const body = (found: WhiteboardItem): ReactNode => {
    if (editing?.id === found.id) {
      if (found.type === "text") return <div className="card-text card-grow"><NoteEditor text={found.text} revision={revision} path={path} writing begin={editing.at} bar={below} onWriting={(on) => { if (!on) finish(); }} label="Text of the card" onChange={(markdown) => put(withItem(board, found.id, { text: markdown.slice(0, 10_000) }))} onLink={onLink} embeds={cardEmbeds} loadPicture={loadPicture} loadAddress={(place) => device.address(workspace, place)} /></div>;
      if (found.type === "todo") return <BoardTodos item={found} change={(todos) => put(withCardTodos(board, found.id, todos))} />;
    }
    const own = found.type === "text" ? drawingIn(found.text) : null;
    if (own) return <DrawingCard kind={own} text={found.text} inNote most={moved?.id === found.id ? 3 : mapScale(found.text)} />;
    if (found.type === "text") return <div className="card-text"><NoteView text={found.text} path={path} onLink={onLink} embeds={cardEmbeds} loadPicture={loadPicture} /></div>;
    if (found.type === "todo") {
      const todos = cardTodos(found);
      return (
        <ul className="card-todos">
          {todos.map((entry, index) => (
            <li key={entry.id || index} className={entry.done ? "is-done" : undefined}>
              <button type="button" role="checkbox" aria-checked={entry.done} aria-label={entry.done ? `Not done: ${entry.text}` : `Done: ${entry.text}`} className={entry.done ? "tick is-done" : "tick"} onClick={(event) => { event.stopPropagation(); put(withCardTodos(board, found.id, todos.map((other, at) => (at === index ? { ...other, done: !other.done } : other))), true); }}>{entry.done ? Icon.check() : null}</button>
              <span><Line text={entry.text} path={path} onLink={onLink} loadPicture={loadPicture} /></span>
            </li>
          ))}
        </ul>
      );
    }
    if (found.type === "image") return found.image ? <img className="card-picture" src={found.image} alt={found.text || "Picture"} draggable={false} /> : null;
    if (found.type === "link") return <><ul className="card-links">{(found.links ?? []).map((link) => <li key={link.id}><button type="button" onClick={(event) => { event.stopPropagation(); onLink(link.url); }}>{link.url.replace(/^https?:\/\/(www\.)?/, "")}</button></li>)}</ul><div className="card-embeds"><Boxes urls={(found.links ?? []).map((link) => link.url)} host={cardEmbeds} /></div></>;
    if (found.type === "file") return <FileCard workspace={workspace} path={found.text} full={found.view === "preview"} />;
    return (
      <>
        <svg className="card-shape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style={{ color: found.color }} data-filled={found.filled || undefined}><Outline shape={found.shape} /></svg>
        {editing?.id === found.id ? <Words className="card-shape-text" label="Words in the shape" begin value={found.text} onChange={(value) => put(withItem(board, found.id, { text: value.slice(0, 2000) }))} /> : found.text ? <span className="card-shape-text"><Line text={found.text} path={path} onLink={onLink} loadPicture={loadPicture} /></span> : null}
      </>
    );
  };
  // A card with boxes under its links is as tall as they need. Shown so only: the file keeps the card's own size.
  // ponytail: the lines between cards and the bar of a card still go by that size.
  const heightOf = (found: WhiteboardItem, high: number) => (found.type === "link" || found.type === "text" && /https?:\/\//.test(found.text) ? { minHeight: high } : { height: high });
  const nameOf = (found: WhiteboardItem) => found.title || (found.type === "todo" ? "To-do" : found.type === "link" ? "Links" : found.type === "file" ? "File" : found.type === "image" ? "Picture" : found.type === "shape" ? "Shape" : found.type === "text" && drawingIn(found.text) ? DRAWINGS[drawingIn(found.text)!].name : "Text");

  const drawing = drawn ? board.items.find((found) => found.id === drawn) : undefined;
  /** The bar of a chosen card lies above it, or under it where there is no room above; never out of sight. */
  const barAt = (found: WhiteboardItem) => {
    const at = placeOf(found), seen = view.current?.scrollTop ?? 0, over = at.y * zoom - 62, under = (at.y + at.height) * zoom + 16;
    const top = over >= seen - 4 ? over : under + 60 < seen + room.height * 0.8 ? under : seen + 70;
    return { top, left: Math.max((view.current?.scrollLeft ?? 0) + Math.min(room.width / 2, found.type === "file" ? 150 : 130), (at.x + at.width / 2) * zoom) };
  };
  return (
    <>
      <div className={tool ? "board-view is-drawing" : "board-view"} data-pencil={pen.pencil || undefined} ref={view} onClick={onBoard}>
        <div className="board-space" style={{ width: width * zoom, height: height * zoom }}>
          <div className="board-layer" style={{ width, height, transform: `scale(${zoom})` }}>
            <svg className="board-lines" width={width} height={height} aria-hidden="true">
              {board.strokes.map((stroke) => (erased.has(stroke.id) ? null : <Stroke key={stroke.id} stroke={stroke} />))}
              <path ref={draft} />
              {board.connections.map((edge) => { const from = byId.get(edge.from), to = byId.get(edge.to); return from && to ? <path key={`${edge.from}\n${edge.to}`} d={connectionGeometry(from, to).path} stroke={edge.color} strokeWidth={2.5} /> : null; })}
            </svg>
            {board.items.map((found) => {
              const at = placeOf(found);
              return (
                <div key={found.id} role="button" tabIndex={0} aria-label={`${nameOf(found)}${chosen === found.id ? ", chosen" : ""}`} aria-pressed={chosen === found.id}
                  className={`card-on-board is-${found.type}${found.type === "text" && drawingIn(found.text) ? " is-drawing-card" : ""}${chosen === found.id ? " is-chosen" : ""}${editing?.id === found.id ? " is-editing" : ""}${moved?.id === found.id ? " is-moving" : ""}`}
                  style={{ left: at.x, top: at.y, width: at.width, ...heightOf(found, at.height), "--card": found.color } as unknown as React.CSSProperties}
                  onClick={(event) => onCard(event, found)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) { event.preventDefault(); if (chosen === found.id) write(found, null); else setChosen(found.id); } }} onPointerDown={(event) => drag(event, found)}>
                  {editing?.id === found.id && found.type !== "shape" ? <input className="card-title" aria-label="Title" placeholder="Title" value={found.title ?? ""} maxLength={80} autoComplete="off" onChange={(event) => put(withItem(board, found.id, { title: event.target.value }))} /> : found.type === "text" || found.type === "todo" || found.type === "link" ? (found.title || found.type !== "text" ? <div className="card-title">{nameOf(found)}</div> : null) : null}
                  {body(found)}
                  {chosen === found.id && editing?.id !== found.id && (found.type !== "file" || found.view === "preview") ? <span className="card-size" aria-hidden="true" onPointerDown={(event) => drag(event, found, true)} /> : null}
                </div>
              );
            })}
          </div>
          {item && !busy && !moved ? (
            <div className="card-bar" role="toolbar" aria-label={nameOf(item)} style={barAt(item)}>
              {item.type === "text" || item.type === "todo" || item.type === "shape" ? <button type="button" className="bar-button" aria-label="Edit" onClick={() => write(item, null)}>{Icon.edit()}</button> : null}
              {item.type === "file" && drawingFile(item.text) ? <>
                <button type="button" className="bar-button" aria-label="Edit" onClick={() => write(item, null)}>{Icon.edit()}</button>
                <button type="button" className="bar-button" aria-label={item.view === "preview" ? "Show as an icon" : "Show in full"} onClick={() => void turn(item)}>{item.view === "preview" ? Art.collapse() : Art.expand()}</button>
              </> : null}
              {item.type === "file" ? <button type="button" className="text-button" onClick={() => void open(item)}>Open</button> : null}
              {item.type === "shape" ? <button type="button" className={item.filled ? "bar-button is-active" : "bar-button"} aria-label="Filled" aria-pressed={!!item.filled} onClick={() => put(withItem(board, item.id, { filled: !item.filled }), true)}>{Art.fill()}</button> : null}
              {item.type === "image" ? null : <button type="button" className="bar-button" aria-label="Colour" onClick={() => setSheet("colour")}><i className="card-colour" style={{ background: item.color }} /></button>}
              <button type="button" className="bar-button" aria-label="Duplicate" onClick={() => { const made = withCopy(board, item.id); if (made) { put(made.board, true); setChosen(made.id); } }}>{Art.copy()}</button>
              <button type="button" className="bar-button is-danger" aria-label="Delete" onClick={() => { put(withoutItem(board, item.id), true); setChosen(null); }}>{Art.trash()}</button>
            </div>
          ) : null}
        </div>
        {board.items.length === 0 && board.strokes.length === 0 ? <div className="board-empty"><Empty title="Nothing on this surface yet" text="Tap twice to write somewhere, or take the pen and draw." /></div> : null}
      </div>
      <div className="board-zoom" role="group" aria-label="Size of the surface">
        <button type="button" aria-label="Smaller" disabled={zoom <= least} onClick={() => zoomTo(zoomNow.current / 1.25)}>−</button>
        <button type="button" aria-label="Show the whole surface" onClick={() => { if (Math.abs(zoom - zoomToFit(bounds, room, least)) < 0.06) zoomTo(1); else fit(); }}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Larger" disabled={zoom >= ZOOM_MOST} onClick={() => zoomTo(zoomNow.current * 1.25)}>+</button>
      </div>
      <div className="board-tools">
        {tool === "pen" ? (
          <div className="board-bar is-inks" role="group" aria-label="The pen">
            {INKS.map((ink) => <button key={ink} type="button" className={pen.color === ink ? "ink is-on" : "ink"} style={{ background: ink }} aria-label={`Ink ${ink}`} aria-pressed={pen.color === ink} onClick={() => setPen({ color: ink })} />)}
            <span className="bar-line" />
            {WIDTHS.map(({ width: wide, label }) => <button key={wide} type="button" className={pen.width === wide ? "nib is-on" : "nib"} aria-label={label} aria-pressed={pen.width === wide} onClick={() => setPen({ width: wide })}><i style={{ width: Math.min(18, wide + 1), height: Math.min(18, wide + 1) }} /></button>)}
          </div>
        ) : null}
        {editing ? (
          item?.type === "text" ? null : <div className="board-bar"><button type="button" className="button is-main" onClick={finish}>Done</button></div>
        ) : (
          <div className="board-bar" role="toolbar" aria-label="Tools">
            <button type="button" className={tool === "pen" ? "bar-button is-active" : "bar-button"} aria-label="Pen" aria-pressed={tool === "pen"} onClick={() => { setChosen(null); setTool(tool === "pen" ? null : "pen"); }}>{Art.pen()}</button>
            {tool ? <button type="button" className={tool === "eraser" ? "bar-button is-active" : "bar-button"} aria-label="Eraser" aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")}>{Art.erase()}</button> : (
              <>
                <button type="button" className="bar-button" aria-label="Add text" onClick={() => add("text")}>{Art.text()}</button>
                <button type="button" className="bar-button" aria-label="Add to-dos" onClick={() => add("todo")}>{Art.todo()}</button>
                <button type="button" className="bar-button" aria-label="Add a flowchart" onClick={() => addDrawing("flowchart")}>{Art.flow()}</button>
                <button type="button" className="bar-button" aria-label="Add something else" onClick={() => setSheet("add")}>{Icon.plus()}</button>
              </>
            )}
            {tool && pen.pencil ? <button type="button" className="bar-button" aria-label="Draw with a finger again" title="Draw with a finger again" onClick={() => { setPen({ pencil: false }); app.say("A finger draws again. Two fingers move the board."); }}>{Art.hand()}</button> : null}
            <span className="bar-line" />
            <button type="button" className="bar-button" aria-label="Undo" disabled={!past.current.length} onClick={() => back(past, future)}>{Art.undo()}</button>
            <button type="button" className="bar-button" aria-label="Redo" disabled={!future.current.length} onClick={() => back(future, past)}>{Art.redo()}</button>
            {tool ? <button type="button" className="text-button" onClick={() => setTool(null)}>Done</button> : null}
          </div>
        )}
      </div>
      <p className={failed ? "save-state is-failed" : "save-state"} role="status">{state}</p>
      {sheet === "add" ? <ChoiceSheet title="Add" onClose={() => setSheet(null)} choices={[
        { label: "Picture", icon: Icon.image(), run: attach.open },
        { label: "Shape", icon: Art.shapes(), run: () => setSheet("shape") },
        { label: "Mind map", icon: Art.tree(), run: () => addDrawing("mindmap") },
        { label: "File", icon: Icon.file(), run: () => setSheet("file") },
        { label: "Paste", icon: Art.paste(), run: () => void pasteHere() },
      ]} /> : null}
      {sheet === "file" ? <FilePicker workspace={workspace} except={path} onClose={() => setSheet(null)} onPick={addFile} /> : null}
      {drawing?.type === "text" ? <DrawingSheet name={nameOf(drawing)} kind={drawingIn(drawing.text) ?? "flowchart"} text={drawing.text} revision={revision} inNote onClose={finishDrawing}
        onChange={(fence) => { const next = withMapScale(fence, mapScale(drawing.text)); if (next.length > 10_000) app.say("This drawing is too large for a card. Save it as a file to go on."); else put(withItem(board, drawing.id, { text: next })); }} /> : null}
      {drawing?.type === "file" ? <DrawingFileSheet workspace={workspace} path={drawing.text} onClose={finishDrawing} /> : null}
      {sheet === "shape" ? <ChoiceSheet title="Add a shape" onClose={() => setSheet(null)} choices={SHAPES.map((shape) => ({ label: shape.label, icon: <svg className="card-shape is-small" viewBox="0 0 100 100"><Outline shape={shape.id} /></svg>, run: () => add("shape", shape.id) }))} /> : null}
      {sheet === "colour" && item ? (
        <Menu title="Colour" onClose={() => setSheet(null)}>
          <div className="swatches">{["#9c9fe1", ...TEXT_COLOURS.filter((colour) => colour !== "#9c9fe1")].map((colour) => <button key={colour} type="button" className={item.color.toLowerCase() === colour ? "swatch is-on" : "swatch"} style={{ background: colour }} aria-label={`Colour ${colour}`} aria-pressed={item.color.toLowerCase() === colour} onClick={() => { put(withItem(board, item.id, { color: colour }), true); setSheet(null); }} />)}</div>
        </Menu>
      ) : null}
      {attach.element}
      <div ref={setBelow} className="board-writing" />
    </>
  );
}
