/**
 * A whiteboard, on a phone or tablet: everything lies where it lies on a
 * computer. One finger moves across the board, two fingers (or the buttons)
 * make it larger and smaller. A tap chooses a card; a chosen card can be
 * dragged to another place, changed, coloured or removed. Cards of text and of
 * to-dos can be added. Pictures, shapes, lines and pen strokes are shown as
 * they are, and kept as they are: they are made on a computer.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { connectionGeometry } from "../../shared/ts/todoGeometry";
import { newWhiteboardTodo, parseWhiteboard, serializeWhiteboard, type WhiteboardDocument, type WhiteboardItem, type WhiteboardShape } from "../../shared/ts/whiteboard";
import { useApp } from "./App";
import { boardBounds, cardTodos, withCardTodos, withItem, withItemAt, withNewCard, withoutItem, type CardTodo } from "./boards";
import { Icon, More as Art } from "./icons";
import { NoteEditor, TEXT_COLOURS } from "./NoteEditor";
import { NoteView } from "./NoteView";
import { fileKind, shownTitle } from "./paths";
import type { BoardProps } from "./TodoPage";
import { ChoiceSheet, Empty, Fab, Sheet, TextField } from "./ui";
import { ZOOM_MOST, useZoomView } from "./zoomView";

function Outline({ shape }: { shape: WhiteboardShape }) {
  return shape === "ellipse" ? <ellipse cx="50" cy="50" rx="48" ry="47" /> : shape === "diamond" ? <polygon points="50,2 98,50 50,98 2,50" /> : shape === "triangle" ? <polygon points="50,3 98,96 2,96" /> : <rect x="2" y="2" width="96" height="96" rx="3" />;
}

export function WhiteboardPage({ text, revision, onChange, state, failed, workspace, path, onLink }: BoardProps & { workspace: string; path: string; onLink(address: string): void }) {
  const app = useApp();
  const { device } = app;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const read = useMemo(() => parseWhiteboard(text), [revision]);
  const [board, setBoard] = useState<WhiteboardDocument | null>(read);
  useEffect(() => { setBoard(read); }, [read]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [moved, setMoved] = useState<{ id: string; x: number; y: number } | null>(null);
  const [sheet, setSheet] = useState<"add" | "edit" | "colour" | null>(null);
  const loadPicture = useCallback((place: string) => device.bytes(workspace, place), [device, workspace]);

  const bounds = useMemo(() => (board ? boardBounds(board) : null), [board]);
  const { view, zoom, now: zoomNow, room, zoomTo, fit, least } = useZoomView(bounds, board !== null);

  if (!board) return <div className="scroll"><Empty title="This edgeless can't be read" text="Its file isn't a surface Comet knows. Nothing in it was changed." /></div>;

  const put = (next: WhiteboardDocument, soon = false) => { if (next === board) return; setBoard(next); onChange(serializeWhiteboard(next), soon); };
  const item = chosen ? board.items.find((found) => found.id === chosen) ?? null : null;
  const placeOf = (found: WhiteboardItem) => (moved?.id === found.id ? { ...found, x: moved.x, y: moved.y } : found);
  const byId = new Map(board.items.map((found) => [found.id, placeOf(found)]));
  const width = Math.max((bounds?.right ?? 0) + 320, room.width / zoom), height = Math.max((bounds?.bottom ?? 0) + 320, room.height / zoom);

  // A chosen card follows the finger; it is put down where the finger leaves it.
  const drag = (event: ReactPointerEvent<HTMLElement>, found: WhiteboardItem) => {
    if (chosen !== found.id || (event.target instanceof Element && event.target.closest("button, a, input"))) return;
    const element = event.currentTarget, start = { x: event.clientX, y: event.clientY }, pointer = event.pointerId;
    let last = { x: found.x, y: found.y }, went = false;
    element.setPointerCapture?.(pointer);
    const move = (moving: PointerEvent) => {
      if (moving.pointerId !== pointer) return;
      const dx = (moving.clientX - start.x) / zoomNow.current, dy = (moving.clientY - start.y) / zoomNow.current;
      if (!went && Math.hypot(dx, dy) < 4) return;
      went = true;
      last = { x: Math.max(0, found.x + dx), y: Math.max(0, found.y + dy) };
      setMoved({ id: found.id, ...last });
    };
    const end = (ending: PointerEvent) => {
      if (ending.pointerId !== pointer) return;
      element.removeEventListener("pointermove", move); element.removeEventListener("pointerup", end); element.removeEventListener("pointercancel", end);
      setMoved(null);
      if (went && ending.type === "pointerup") put(withItemAt(board, found.id, last.x, last.y), true);
    };
    element.addEventListener("pointermove", move); element.addEventListener("pointerup", end); element.addEventListener("pointercancel", end);
  };

  const add = (type: "text" | "todo") => {
    const element = view.current;
    const made = withNewCard(board, type, { x: ((element?.scrollLeft ?? 0) + room.width / 2) / zoom, y: ((element?.scrollTop ?? 0) + room.height / 2) / zoom });
    if (!made) { app.say("This board is full."); return; }
    put(made.board, true); setChosen(made.id); setSheet("edit");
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
      <div className="board-view" ref={view} onClick={(event) => { if (!(event.target instanceof Element && event.target.closest(".card-on-board"))) setChosen(null); }}>
        <div className="board-space" style={{ width: width * zoom, height: height * zoom }}>
          <div className="board-layer" style={{ width, height, transform: `scale(${zoom})` }}>
            <svg className="board-lines" width={width} height={height} aria-hidden="true">
              {board.strokes.map((stroke) => <path key={stroke.id} d={stroke.points.map((point, index) => `${index ? "L" : "M"}${point.x} ${point.y}`).join(" ") + (stroke.points.length === 1 ? ` L${stroke.points[0].x + 0.01} ${stroke.points[0].y}` : "")} stroke={stroke.color} strokeWidth={stroke.width} />)}
              {board.connections.map((edge) => { const from = byId.get(edge.from), to = byId.get(edge.to); return from && to ? <path key={`${edge.from}\n${edge.to}`} d={connectionGeometry(from, to).path} stroke={edge.color} strokeWidth={2.5} /> : null; })}
            </svg>
            {board.items.map((found) => {
              const at = placeOf(found);
              return (
                <div key={found.id} role="button" tabIndex={0} aria-label={`${nameOf(found)}${chosen === found.id ? ", chosen" : ""}`} aria-pressed={chosen === found.id}
                  className={`card-on-board is-${found.type}${chosen === found.id ? " is-chosen" : ""}${moved?.id === found.id ? " is-moving" : ""}`}
                  style={{ left: at.x, top: at.y, width: found.width, height: found.height, "--card": found.color } as React.CSSProperties}
                  onClick={() => setChosen(found.id)} onKeyDown={(event) => { if (event.key === "Enter" && event.target === event.currentTarget) setChosen(found.id); }} onPointerDown={(event) => drag(event, found)}>
                  {found.type === "text" || found.type === "todo" || found.type === "link" ? (found.title || found.type !== "text" ? <div className="card-title">{nameOf(found)}</div> : null) : null}
                  {body(found)}
                </div>
              );
            })}
          </div>
        </div>
        {board.items.length === 0 && board.strokes.length === 0 ? <div className="board-empty"><Empty title="Nothing on this surface yet" text="Add a card of text or of to-dos with the + button." /></div> : null}
      </div>
      <div className="board-zoom" role="group" aria-label="Size of the surface">
        <button type="button" aria-label="Smaller" disabled={zoom <= least} onClick={() => zoomTo(zoomNow.current / 1.25)}>−</button>
        <button type="button" aria-label="Show the whole surface" onClick={fit}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Larger" disabled={zoom >= ZOOM_MOST} onClick={() => zoomTo(zoomNow.current * 1.25)}>+</button>
      </div>
      {item ? (
        <div className="board-bar" role="toolbar" aria-label={nameOf(item)}>
          <span className="board-bar-name">{nameOf(item)}<small>Drag to move</small></span>
          {item.type === "text" || item.type === "todo" ? <button type="button" className="button" onClick={() => setSheet("edit")}>Edit</button> : null}
          {item.type === "file" ? <button type="button" className="button" onClick={() => device.all(workspace).then((entries) => { if (entries.some((entry) => entry.path === item.text && !entry.dir)) app.open({ kind: "file", workspace, path: item.text }); else app.say("That file is no longer in this workspace."); }, () => undefined)}>Open</button> : null}
          <button type="button" className="button" onClick={() => setSheet("colour")}>Colour</button>
          <button type="button" className="button is-danger" onClick={() => { put(withoutItem(board, item.id), true); setChosen(null); }}>Delete</button>
        </div>
      ) : <Fab label="Add to the board" onClick={() => setSheet("add")}>{Icon.plus()}</Fab>}
      <footer className="note-foot"><span>{board.items.length === 1 ? "1 card" : `${board.items.length} cards`}</span><span className={failed ? "is-failed" : undefined} role="status">{state}</span></footer>
      {sheet === "add" ? <ChoiceSheet title="Add to the surface" onClose={() => setSheet(null)} choices={[{ label: "Text", icon: Icon.note(), run: () => add("text") }, { label: "To-do list", icon: Art.todo(), run: () => add("todo") }]} /> : null}
      {sheet === "colour" && item ? (
        <Sheet title="Colour" onClose={() => setSheet(null)}>
          <div className="swatches">{["#9c9fe1", ...TEXT_COLOURS.filter((colour) => colour !== "#9c9fe1")].map((colour) => <button key={colour} type="button" className={item.color.toLowerCase() === colour ? "swatch is-on" : "swatch"} style={{ background: colour }} aria-label={`Colour ${colour}`} aria-pressed={item.color.toLowerCase() === colour} onClick={() => { put(withItem(board, item.id, { color: colour }), true); setSheet(null); }} />)}</div>
        </Sheet>
      ) : null}
      {sheet === "edit" && item?.type === "text" ? (
        <Sheet title="Text" onClose={() => setSheet(null)}>
          <div className="form card-editor">
            <TextField label="Title" value={item.title ?? ""} onChange={(value) => put(withItem(board, item.id, { title: value.slice(0, 80) }))} />
            <div className="card-editor-text"><NoteEditor key={item.id} text={item.text} revision={revision} path={path} writing label="Text of the card" onChange={(markdown) => put(withItem(board, item.id, { text: markdown.slice(0, 10_000) }))} onLink={onLink} loadPicture={loadPicture} /></div>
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
