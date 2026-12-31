/**
 * Changing a to-do board or a whiteboard, as plain functions: each takes the
 * board and gives a new one, so what a tap does can be checked without a
 * screen. The boards themselves, and how they are read and written, are the
 * desktop app's (shared/ts/todo.ts, shared/ts/whiteboard.ts): a board changed
 * on a phone is the same file a computer opens.
 */
import { TODO_MAX_COORD, todoId, type TodoCategory, type TodoDocument, type TodoTask } from "../../shared/ts/todo";
import type { Box } from "./zoomView";
import { newWhiteboardItem, newWhiteboardTodo, type WhiteboardDocument, type WhiteboardItem, type WhiteboardShape, type WhiteboardStroke } from "../../shared/ts/whiteboard";

// --- a to-do board --------------------------------------------------------------------------------------------------
export interface TodoGroup { category: TodoCategory | null; tasks: TodoTask[] }
/** The tasks under their categories, in the order the board has them; those without a category come first. Done ones go to the end of their group. */
export function todoGroups(board: TodoDocument): TodoGroup[] {
  const order = (tasks: TodoTask[]) => [...tasks.filter((task) => !task.done), ...tasks.filter((task) => task.done)];
  const known = new Set(board.categories.map((category) => category.id));
  const loose = board.tasks.filter((task) => !task.categoryId || !known.has(task.categoryId));
  return [
    ...(loose.length || !board.categories.length ? [{ category: null, tasks: order(loose) }] : []),
    ...board.categories.map((category) => ({ category, tasks: order(board.tasks.filter((task) => task.categoryId === category.id)) })),
  ];
}
/** A new task. On the board of a computer it lies under the lowest card there is, so it covers nothing. */
export function withNewTask(board: TodoDocument, text: string, categoryId: string | null = null): TodoDocument {
  const clean = text.trim().slice(0, 500);
  if (!clean || board.tasks.length >= 5000) return board;
  const lowest = board.tasks.reduce((most, task) => Math.max(most, task.y), -140);
  const task: TodoTask = { id: todoId(), text: clean, done: false, notes: "", x: board.tasks.length ? Math.min(...board.tasks.map((item) => item.x)) : 100, y: Math.min(TODO_MAX_COORD, lowest + 250), categoryId, subtasks: [] };
  return { ...board, tasks: [...board.tasks, task] };
}
export const withTask = (board: TodoDocument, id: string, change: Partial<TodoTask>): TodoDocument => ({ ...board, tasks: board.tasks.map((task) => (task.id === id ? { ...task, ...change } : task)) });
/** Without a task, and without the lines that led to or from it. */
export const withoutTask = (board: TodoDocument, id: string): TodoDocument => ({ ...board, tasks: board.tasks.filter((task) => task.id !== id), connections: board.connections.filter((edge) => edge.from !== id && edge.to !== id) });
export function withSubtask(board: TodoDocument, id: string, text: string): TodoDocument {
  const clean = text.trim().slice(0, 500), task = board.tasks.find((item) => item.id === id);
  if (!clean || !task || task.subtasks.length >= 100) return board;
  return withTask(board, id, { subtasks: [...task.subtasks, { id: todoId(), text: clean, done: false }] });
}
/** How much of a board is done, for the line under its name. */
export function todoTally(board: TodoDocument): string {
  const all = board.tasks.length, done = board.tasks.filter((task) => task.done).length;
  return all === 0 ? "Nothing to do yet" : done === all ? `All ${all} done` : `${done} of ${all} done`;
}

// --- a whiteboard ---------------------------------------------------------------------------------------------------
/** The room everything on a board takes; null when the board is empty. */
export function boardBounds(board: WhiteboardDocument): Box | null {
  const boxes: Box[] = [
    ...board.items.map((item) => ({ left: item.x, top: item.y, right: item.x + item.width, bottom: item.y + item.height })),
    ...board.strokes.filter((stroke) => stroke.points.length).map((stroke) => ({ left: Math.min(...stroke.points.map((point) => point.x)), top: Math.min(...stroke.points.map((point) => point.y)), right: Math.max(...stroke.points.map((point) => point.x)), bottom: Math.max(...stroke.points.map((point) => point.y)) })),
  ];
  if (!boxes.length) return null;
  return { left: Math.min(...boxes.map((box) => box.left)), top: Math.min(...boxes.map((box) => box.top)), right: Math.max(...boxes.map((box) => box.right)), bottom: Math.max(...boxes.map((box) => box.bottom)) };
}
export const withItem = (board: WhiteboardDocument, id: string, change: Partial<WhiteboardItem>): WhiteboardDocument => ({ ...board, items: board.items.map((item) => (item.id === id ? { ...item, ...change } : item)) });
/** Without a card, and without the lines that led to or from it. */
export const withoutItem = (board: WhiteboardDocument, id: string): WhiteboardDocument => ({ ...board, items: board.items.filter((item) => item.id !== id), connections: board.connections.filter((edge) => edge.from !== id && edge.to !== id) });
/** A card moved to a place on the board. A board has no room left of or above its corner, nor beyond its far edge. */
export function withItemAt(board: WhiteboardDocument, id: string, x: number, y: number): WhiteboardDocument {
  const keep = (value: number) => Math.max(0, Math.min(TODO_MAX_COORD, Math.round(value)));
  return withItem(board, id, { x: keep(x), y: keep(y) });
}
/** The size a card can have: a file with another could not be read again. */
export function sizeOf(item: WhiteboardItem, width: number, height: number): { width: number; height: number } {
  const [thin, low] = item.type === "shape" ? [30, 30] : [160, 110];
  return { width: Math.round(Math.max(thin, Math.min(1600, width))), height: Math.round(Math.max(low, Math.min(1200, height))) };
}
/** With one more stroke of the pen; the same board when it is full. */
export function withStroke(board: WhiteboardDocument, stroke: WhiteboardStroke): WhiteboardDocument {
  const points = board.strokes.reduce((sum, other) => sum + other.points.length, stroke.points.length);
  return board.strokes.length >= 5000 || points > 100_000 ? board : { ...board, strokes: [...board.strokes, stroke] };
}
/** The strokes an eraser of this radius touches. */
export function strokesAt(board: WhiteboardDocument, at: { x: number; y: number }, radius: number): string[] {
  return board.strokes.filter((stroke) => stroke.points.some((point, index) => {
    const last = stroke.points[index - 1] ?? point, dx = point.x - last.x, dy = point.y - last.y, long = dx * dx + dy * dy;
    const along = long ? Math.max(0, Math.min(1, ((at.x - last.x) * dx + (at.y - last.y) * dy) / long)) : 0;
    return Math.hypot(at.x - last.x - along * dx, at.y - last.y - along * dy) <= radius + stroke.width / 2;
  })).map((stroke) => stroke.id);
}
/** A new card or shape, with its middle at a point of the board. */
export function withNewCard(board: WhiteboardDocument, type: "text" | "todo" | "shape", centre: { x: number; y: number }, shape: WhiteboardShape = "rectangle"): { board: WhiteboardDocument; id: string } | null {
  if (board.items.length >= 1000) return null;
  const made = newWhiteboardItem(type, 0, 0, "", shape);
  const placed = withItemAt({ ...board, items: [...board.items, type === "todo" ? { ...made, todos: [] } : made] }, made.id, centre.x - made.width / 2, centre.y - made.height / 2);
  return { board: placed, id: made.id };
}
/** A mind map or flowchart of the surface's own: a card with that one block in it. */
export function withDrawing(board: WhiteboardDocument, text: string, size: { width: number; height: number }, centre: { x: number; y: number }): { board: WhiteboardDocument; id: string } | null {
  const made = withNewCard(board, "text", centre);
  if (!made) return null;
  return { id: made.id, board: withItemAt(withItem(made.board, made.id, { text, ...size }), made.id, Math.max(20, centre.x - size.width / 2), Math.max(20, centre.y - size.height / 2)) };
}
/** A file of the workspace: as an icon, or in full at this size. */
export function withFile(board: WhiteboardDocument, place: string, full: { width: number; height: number } | null, centre: { x: number; y: number }): { board: WhiteboardDocument; id: string } | null {
  if (board.items.length >= 1000) return null;
  const made: WhiteboardItem = { ...newWhiteboardItem("file", 0, 0), text: place, ...(full ? { ...full, view: "preview" as const } : {}) };
  return { board: withItemAt({ ...board, items: [...board.items, made] }, made.id, Math.max(20, centre.x - made.width / 2), Math.max(20, centre.y - made.height / 2)), id: made.id };
}
/** With this card moved down until it lies on none of the others. */
export function clearOf(board: WhiteboardDocument, id: string): WhiteboardDocument {
  const item = board.items.find((found) => found.id === id);
  if (!item) return board;
  let y = item.y;
  // From the highest to the lowest, so one way down is enough.
  for (const other of board.items.filter((found) => found.id !== id && found.x < item.x + item.width && found.x + found.width > item.x).sort((a, b) => a.y - b.y)) if (other.y < y + item.height && other.y + other.height > y) y = other.y + other.height + 20;
  return withItemAt(board, id, item.x, y);
}
/** A copy of a card, a little beside it. */
export function withCopy(board: WhiteboardDocument, id: string): { board: WhiteboardDocument; id: string } | null {
  const item = board.items.find((found) => found.id === id);
  if (!item || board.items.length >= 1000) return null;
  const made = todoId(), fresh = <T extends { id: string }>(list: T[] | undefined) => list?.map((entry) => ({ ...entry, id: todoId() }));
  const copy: WhiteboardItem = { ...item, id: made, ...(item.todos ? { todos: fresh(item.todos) } : {}), ...(item.links ? { links: fresh(item.links) } : {}) };
  return { board: withItemAt({ ...board, items: [...board.items, copy] }, made, item.x + 24, item.y + 24), id: made };
}
/** A picture, as wide as a card, with its middle at a point of the board. */
export function withPicture(board: WhiteboardDocument, image: string, size: { width: number; height: number }, centre: { x: number; y: number }): { board: WhiteboardDocument; id: string } | null {
  if (board.items.length >= 1000 || image.length > 2_900_000) return null;
  const made = newWhiteboardItem("image", 0, 0, image), scale = 300 / Math.max(size.width, size.height, 1), { width, height } = sizeOf(made, size.width * scale, size.height * scale);
  return { board: withItemAt({ ...board, items: [...board.items, { ...made, width, height }] }, made.id, centre.x - width / 2, centre.y - height / 2), id: made.id };
}
export interface CardTodo { id: string; text: string; done: boolean }
/**
 * The to-dos of a card, as the desktop app keeps them: the first is the card's own text and tick, the others are
 * listed after it. The first has no id of its own ("" here).
 */
export function cardTodos(item: WhiteboardItem): CardTodo[] {
  return [...(item.text.trim() ? [{ id: "", text: item.text, done: item.done }] : []), ...(item.todos ?? [])];
}
/** A card's to-dos, changed: the first goes back into the card's own text and tick, the others after it. */
export function withCardTodos(board: WhiteboardDocument, id: string, todos: readonly CardTodo[]): WhiteboardDocument {
  const kept = todos.filter((entry) => entry.text.trim()).slice(0, 200);
  const [first, ...rest] = kept;
  return withItem(board, id, { text: first ? first.text.slice(0, 2000) : "", done: first ? first.done : false, todos: rest.map((entry) => ({ id: entry.id || newWhiteboardTodo().id, text: entry.text.slice(0, 2000), done: entry.done })) });
}
