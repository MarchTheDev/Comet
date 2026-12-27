/**
 * An edgeless board, on a phone or tablet: everything lies where it lies on a
 * computer. One finger moves across the board, two fingers (or the buttons)
 * make it larger and smaller. A tap chooses a card; a chosen card can be
 * dragged, made another size, changed, coloured or removed.
 *
 * It is drawn on with the pen: with a finger once the pen is taken up, with a
 * pencil at any time. The harder a pencil is pressed the thicker its line,
 * and once there is a pencil a finger or a palm no longer draws, but moves
 * the board.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { TODO_MAX_COORD } from "../../shared/ts/todo";
import { connectionGeometry } from "../../shared/ts/todoGeometry";
import { newWhiteboardTodo, parseWhiteboard, serializeWhiteboard, strokeOutline, type WhiteboardDocument, type WhiteboardItem, type WhiteboardShape, type WhiteboardStroke, type WhiteboardStrokePoint } from "../../shared/ts/whiteboard";
import { useApp } from "./App";
import { boardBounds, cardTodos, sizeOf, strokesAt, withCardTodos, withItem, withItemAt, withNewCard, withoutItem, withStroke, type CardTodo } from "./boards";
import { Icon, More as Art } from "./icons";
import { NoteEditor } from "./NoteEditor";
import { TEXT_COLOURS } from "./WritingBar";
import { NoteView } from "./NoteView";
import { fileKind, shownTitle } from "./paths";
import type { BoardProps } from "./TodoPage";
import { ChoiceSheet, Empty, Sheet, Switch, TextField } from "./ui";
import { ZOOM_MOST, useZoomView } from "./zoomView";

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
  const [sheet, setSheet] = useState<"shape" | "edit" | "colour" | null>(null);
  const loadPicture = useCallback((place: string) => device.bytes(workspace, place), [device, workspace]);

  const bounds = useMemo(() => (board ? boardBounds(board) : null), [board]);
  const { view, zoom, now: zoomNow, room, zoomTo, fit, least } = useZoomView(bounds, board !== null);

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
    if (!tool && (!penned || event.target.closest(".card-on-board"))) return null;
    if (penned) { if (!pen.pencil) setPen({ pencil: true }); if (!tool) { setTool("pen"); setChosen(null); } }
    else if (pen.pencil && event.pointerType === "touch") return null;
    const at = (from: PointerEvent) => {
      const box = element.getBoundingClientRect(), keep = (value: number) => Math.max(0, Math.min(TODO_MAX_COORD, Math.round(value * 10) / 10));
      return { x: keep((from.clientX - box.left + element.scrollLeft) / zoomNow.current), y: keep((from.clientY - box.top + element.scrollTop) / zoomNow.current) };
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
  const back = (from: typeof past, to: typeof future) => { const next = from.current.pop(); if (next) { to.current.push(board); changed.current = 0; setChosen(null); show(next, true); } };
  const item = chosen ? board.items.find((found) => found.id === chosen) ?? null : null;
  const placeOf = (found: WhiteboardItem) => (moved?.id === found.id ? { ...found, ...moved } : found);
  const byId = new Map(board.items.map((found) => [found.id, placeOf(found)]));
  const width = Math.max((bounds?.right ?? 0) + 320, room.width / zoom), height = Math.max((bounds?.bottom ?? 0) + 320, room.height / zoom);

  // A chosen card follows the finger; it is put down where the finger leaves it.
  const drag = (event: ReactPointerEvent<HTMLElement>, found: WhiteboardItem, resize = false) => {
    if (tool || chosen !== found.id || (event.target instanceof Element && event.target.closest("button, a, input"))) return;
    const element = event.currentTarget, start = { x: event.clientX, y: event.clientY }, pointer = event.pointerId;
    let last = { x: found.x, y: found.y, width: found.width, height: found.height }, went = false;
    if (resize) event.stopPropagation();
    element.setPointerCapture?.(pointer);
    const move = (moving: PointerEvent) => {
      if (moving.pointerId !== pointer) return;
      const dx = (moving.clientX - start.x) / zoomNow.current, dy = (moving.clientY - start.y) / zoomNow.current;
      if (!went && Math.hypot(dx, dy) < 4) return;
      went = true;
      last = resize ? { ...last, ...sizeOf(found, found.width + dx, found.height + dy) } : { ...last, x: Math.max(0, found.x + dx), y: Math.max(0, found.y + dy) };
      setMoved({ id: found.id, ...last });
    };
    const end = (ending: PointerEvent) => {
      if (ending.pointerId !== pointer) return;
      element.removeEventListener("pointermove", move); element.removeEventListener("pointerup", end); element.removeEventListener("pointercancel", end);
      setMoved(null);
      if (went && ending.type === "pointerup") put(resize ? withItem(board, found.id, { width: last.width, height: last.height }) : withItemAt(board, found.id, last.x, last.y), true);
    };
    element.addEventListener("pointermove", move); element.addEventListener("pointerup", end); element.addEventListener("pointercancel", end);
  };

  const add = (type: "text" | "todo" | "shape", shape?: WhiteboardShape) => {
    const element = view.current;
    const made = withNewCard(board, type, { x: ((element?.scrollLeft ?? 0) + room.width / 2) / zoom, y: ((element?.scrollTop ?? 0) + room.height / 2) / zoom }, shape);
    if (!made) { app.say("This board is full."); return; }
    put(made.board, true); setChosen(made.id); if (type !== "shape") setSheet("edit");
  };

  const body = (found: WhiteboardItem): ReactNode => {
    if (found.type === "text") return <div className="card-text"><NoteView text={found.text} path={path} onLink={onLink} loadPicture={loadPicture} /></div>;
    if (found.type === "todo") {
      const todos = cardTodos(found);
      return (
        <ul className="card-todos">
          {todos.map((entry, index) => (
            <li key={entry.id || index} className={entry.done ? "is-done" : undefined}>
              <button type="button" role="checkbox" aria-checked={entry.done} aria-label={entry.done ? `Not done: ${entry.text}` : `Done: ${entry.text}`} className={entry.done ? "tick is-done" : "tick"} onClick={(event) => { event.stopPropagation(); put(withCardTodos(board, found.id, todos.map((other, at) => (at === index ? { ...other, done: !other.done } : other))), true); }}>{entry.done ? Icon.check() : null}</button>
              <span>{entry.text}</span>
            </li>
          ))}
        </ul>
      );
    }
    if (found.type === "image") return found.image ? <img className="card-picture" src={found.image} alt={found.text || "Picture"} draggable={false} /> : null;
    if (found.type === "link") return <ul className="card-links">{(found.links ?? []).map((link) => <li key={link.id}><button type="button" onClick={(event) => { event.stopPropagation(); onLink(link.url); }}>{link.url.replace(/^https?:\/\/(www\.)?/, "")}</button></li>)}</ul>;
    if (found.type === "file") return <div className="card-file">{fileKind(found.text) === "todo" ? Art.todo() : fileKind(found.text) === "whiteboard" ? Icon.board() : Icon.note()}<span>{shownTitle(found.text) || "File"}</span></div>;
    return (
      <>
        <svg className="card-shape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style={{ color: found.color }} data-filled={found.filled || undefined}><Outline shape={found.shape} /></svg>
        {found.text ? <span className="card-shape-text">{found.text}</span> : null}
      </>
    );
  };
  const nameOf = (found: WhiteboardItem) => found.title || (found.type === "todo" ? "To-do" : found.type === "link" ? "Links" : found.type === "file" ? "File" : found.type === "image" ? "Picture" : found.type === "shape" ? "Shape" : "Text");

  return (
    <>
      <div className={tool ? "board-view is-drawing" : "board-view"} data-pencil={pen.pencil || undefined} ref={view} onClick={(event) => { if (!(event.target instanceof Element && event.target.closest(".card-on-board"))) setChosen(null); }}>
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
                  className={`card-on-board is-${found.type}${chosen === found.id ? " is-chosen" : ""}${moved?.id === found.id ? " is-moving" : ""}`}
                  style={{ left: at.x, top: at.y, width: at.width, height: at.height, "--card": found.color } as React.CSSProperties}
                  onClick={() => setChosen(found.id)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setChosen(found.id); }} onPointerDown={(event) => drag(event, found)}>
                  {found.type === "text" || found.type === "todo" || found.type === "link" ? (found.title || found.type !== "text" ? <div className="card-title">{nameOf(found)}</div> : null) : null}
                  {body(found)}
                  {chosen === found.id && found.type !== "file" ? <span className="card-size" aria-hidden="true" onPointerDown={(event) => drag(event, found, true)} /> : null}
                </div>
              );
            })}
          </div>
        </div>
        {board.items.length === 0 && board.strokes.length === 0 ? <div className="board-empty"><Empty title="Nothing on this surface yet" text="Add a card, or take the pen and draw." /></div> : null}
      </div>
      <div className="board-zoom" role="group" aria-label="Size of the surface">
        <button type="button" aria-label="Smaller" disabled={zoom <= least} onClick={() => zoomTo(zoomNow.current / 1.25)}>−</button>
        <button type="button" aria-label="Show the whole surface" onClick={fit}>{Math.round(zoom * 100)}%</button>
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
        {item && !tool ? (
          <div className="board-bar" role="toolbar" aria-label={nameOf(item)}>
            {item.type === "text" || item.type === "todo" || item.type === "shape" ? <button type="button" className="button" onClick={() => setSheet("edit")}>Edit</button> : null}
            {item.type === "file" ? <button type="button" className="button" onClick={() => device.all(workspace).then((entries) => { if (entries.some((entry) => entry.path === item.text && !entry.dir)) app.open({ kind: "file", workspace, path: item.text }); else app.say("That file is no longer in this workspace."); }, () => undefined)}>Open</button> : null}
            <button type="button" className="button" onClick={() => setSheet("colour")}>Colour</button>
            <button type="button" className="button is-quiet-danger" onClick={() => { put(withoutItem(board, item.id), true); setChosen(null); }}>Delete</button>
          </div>
        ) : (
          <div className="board-bar" role="toolbar" aria-label="Tools">
            <button type="button" className={tool === "pen" ? "bar-button is-active" : "bar-button"} aria-label="Pen" aria-pressed={tool === "pen"} onClick={() => { setChosen(null); setTool(tool === "pen" ? null : "pen"); }}>{Art.pen()}</button>
            {tool ? <button type="button" className={tool === "eraser" ? "bar-button is-active" : "bar-button"} aria-label="Eraser" aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")}>{Art.erase()}</button> : (
              <>
                <button type="button" className="bar-button" aria-label="Add text" onClick={() => add("text")}>{Art.text()}</button>
                <button type="button" className="bar-button" aria-label="Add to-dos" onClick={() => add("todo")}>{Art.todo()}</button>
                <button type="button" className="bar-button" aria-label="Add a shape" onClick={() => setSheet("shape")}>{Art.shapes()}</button>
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
      {sheet === "shape" ? <ChoiceSheet title="Add a shape" onClose={() => setSheet(null)} choices={SHAPES.map((shape) => ({ label: shape.label, icon: <svg className="card-shape is-small" viewBox="0 0 100 100"><Outline shape={shape.id} /></svg>, run: () => add("shape", shape.id) }))} /> : null}
      {sheet === "colour" && item ? (
        <Sheet title="Colour" onClose={() => setSheet(null)}>
          <div className="swatches">{["#9c9fe1", ...TEXT_COLOURS.filter((colour) => colour !== "#9c9fe1")].map((colour) => <button key={colour} type="button" className={item.color.toLowerCase() === colour ? "swatch is-on" : "swatch"} style={{ background: colour }} aria-label={`Colour ${colour}`} aria-pressed={item.color.toLowerCase() === colour} onClick={() => { put(withItem(board, item.id, { color: colour }), true); setSheet(null); }} />)}</div>
        </Sheet>
      ) : null}
      {sheet === "edit" && item?.type === "text" ? (
        <Sheet title="Text" onClose={() => setSheet(null)}>
          <div className="form card-editor">
            <TextField label="Title" value={item.title ?? ""} onChange={(value) => put(withItem(board, item.id, { title: value.slice(0, 80) }))} />
            <div className="card-editor-text"><NoteEditor key={item.id} text={item.text} revision={revision} path={path} writing onWriting={(on) => { if (!on) setSheet(null); }} label="Text of the card" onChange={(markdown) => put(withItem(board, item.id, { text: markdown.slice(0, 10_000) }))} onLink={onLink} loadPicture={loadPicture} /></div>
            <div className="form-actions"><button type="button" className="button is-main" onClick={() => setSheet(null)}>Done</button></div>
          </div>
        </Sheet>
      ) : null}
      {sheet === "edit" && item?.type === "shape" ? (
        <Sheet title="Shape" onClose={() => setSheet(null)}>
          <div className="form">
            <TextField label="Words in it" value={item.text} onChange={(value) => put(withItem(board, item.id, { text: value.slice(0, 2000) }))} />
            <div className="setting"><div><strong>Filled</strong></div><Switch label="Filled" on={!!item.filled} onChange={(filled) => put(withItem(board, item.id, { filled }), true)} /></div>
            <div className="form-actions"><button type="button" className="button is-main" onClick={() => setSheet(null)}>Done</button></div>
          </div>
        </Sheet>
      ) : null}
      {sheet === "edit" && item?.type === "todo" ? <CardTodosSheet key={item.id} item={item} onClose={() => setSheet(null)} title={(value) => put(withItem(board, item.id, { title: value.slice(0, 80) }))} change={(todos) => put(withCardTodos(board, item.id, todos), true)} /> : null}
    </>
  );
}

function CardTodosSheet({ item, title, change, onClose }: { item: WhiteboardItem; title(value: string): void; change(todos: CardTodo[]): void; onClose(): void }) {
  // The list is kept here while it is worked on, so a line being retyped is not lost the moment it is empty.
  const [todos, setTodos] = useState<CardTodo[]>(() => cardTodos(item).map((entry) => ({ ...entry, id: entry.id || newWhiteboardTodo().id })));
  const [draft, setDraft] = useState("");
  const put = (next: CardTodo[]) => { setTodos(next); change(next); };
  const add = (event: FormEvent) => { event.preventDefault(); const text = draft.trim().slice(0, 2000); if (!text || todos.length >= 200) return; put([...todos, { id: newWhiteboardTodo().id, text, done: false }]); setDraft(""); };
  return (
    <Sheet title="To-do list" onClose={onClose}>
      <div className="form">
        <TextField label="Title" value={item.title ?? ""} onChange={title} />
        <div className="field"><span>To-dos</span>
          {todos.length ? (
            <ul className="steps">
              {todos.map((entry) => (
                <li key={entry.id} className={entry.done ? "is-done" : undefined}>
                  <button type="button" role="checkbox" aria-checked={entry.done} aria-label={entry.done ? `Not done: ${entry.text}` : `Done: ${entry.text}`} className={entry.done ? "tick is-done" : "tick"} onClick={() => put(todos.map((other) => (other.id === entry.id ? { ...other, done: !other.done } : other)))}>{entry.done ? Icon.check() : null}</button>
                  <input className="step-text" value={entry.text} maxLength={2000} aria-label="To-do" onChange={(event) => put(todos.map((other) => (other.id === entry.id ? { ...other, text: event.target.value } : other)))} />
                  <button type="button" className="bar-button" aria-label={`Remove ${entry.text}`} onClick={() => put(todos.filter((other) => other.id !== entry.id))}>{Icon.close()}</button>
                </li>
              ))}
            </ul>
          ) : null}
          <form className="todo-add" onSubmit={add}>
            <input className="field-box" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} aria-label="New to-do" enterKeyHint="done" />
            <button type="submit" className="button" disabled={!draft.trim()}>Add</button>
          </form>
        </div>
        <div className="form-actions"><button type="button" className="button is-main" onClick={onClose}>Done</button></div>
      </div>
    </Sheet>
  );
}
