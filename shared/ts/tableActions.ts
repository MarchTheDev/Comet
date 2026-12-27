import type { Editor } from "@tiptap/core";
import type { Node as DocNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";

/**
 * What the presses on a table do.
 *
 * A table in a note is saved as Markdown, which has one header row, no joined
 * cells and one alignment per column. So a change reads the table as a plain
 * grid, edits the grid and writes it back as one step of undo, and what is on
 * screen is always what the file can hold.
 */
export type Axis = "row" | "col";
export interface TableSpot { pos: number; row: number; col: number }
export type Align = "left" | "center" | "right";
type Grid = DocNode[][];

const HEADER = "tableHeader", CELL = "tableCell";

export function tableAt(editor: Editor, pos: number): DocNode | null {
  if (pos < 0 || pos >= editor.state.doc.content.size) return null;
  const node = editor.state.doc.nodeAt(pos);
  return node?.type.name === "table" ? node : null;
}

export const hasHeaderRow = (table: DocNode): boolean => table.firstChild?.firstChild?.type.name === HEADER;

export const columnAlign = (table: DocNode, col: number): Align =>
  (table.firstChild?.maybeChild(col)?.attrs.align as Align | null | undefined) ?? "left";

/** The cell the caret is in. */
export function caretSpot(editor: Editor): TableSpot | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name === "table") return { pos: $from.before(depth), row: $from.index(depth), col: $from.index(depth + 1) };
  }
  return null;
}

/** Change the table at `spot`, and leave the caret in the cell the change names. */
function edit(editor: Editor, spot: TableSpot, change: (grid: Grid, blank: (col: number) => DocNode) => Partial<TableSpot> | void, header?: boolean): void {
  const table = tableAt(editor, spot.pos);
  if (!table) return;
  const { nodes } = editor.schema;
  const map = TableMap.get(table);
  const blankLike = (cell?: DocNode | null) => nodes[CELL].createAndFill({ align: cell?.attrs.align ?? null })!;
  const seen = new Set<number>();
  // A cell pasted in as two wide becomes the cell and an empty one beside it.
  const grid: Grid = Array.from({ length: map.height }, (_, row) => Array.from({ length: map.width }, (_, col) => {
    const at = map.map[row * map.width + col], cell = table.nodeAt(at);
    if (seen.has(at)) return blankLike(cell);
    seen.add(at);
    return cell ?? blankLike();
  }));
  const top = grid[0];
  const caret = { ...spot, ...change(grid, (col) => blankLike(top[col])) };
  const { tr } = editor.state;
  const end = spot.pos + table.nodeSize;
  if (!grid.length || !grid[0].length) {
    // The last row or column takes the table with it, and leaves a line to write on.
    tr.replaceWith(spot.pos, end, nodes.paragraph.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(spot.pos + 1)));
  } else {
    const withHeader = header ?? hasHeaderRow(table);
    const next = table.type.create(table.attrs, grid.map((cells, row) => nodes.tableRow.create(null, cells.map((cell) =>
      nodes[withHeader && row === 0 ? HEADER : CELL].create({ ...cell.attrs, colspan: 1, rowspan: 1, colwidth: null }, cell.content)))));
    tr.replaceWith(spot.pos, end, next);
    const nextMap = TableMap.get(next);
    const row = Math.min(caret.row, nextMap.height - 1), col = Math.min(caret.col, nextMap.width - 1);
    tr.setSelection(TextSelection.near(tr.doc.resolve(spot.pos + 1 + nextMap.map[row * nextMap.width + col] + 1)));
  }
  editor.view.dispatch(tr);
  editor.view.focus();
}

/** Put an empty row or column at `at`, pushing what is there along. */
export const insertLine = (editor: Editor, spot: TableSpot, axis: Axis, at: number) => edit(editor, spot, (grid, blank) => {
  if (axis === "row") grid.splice(at, 0, grid[0].map((_, col) => blank(col)));
  else grid.forEach((cells) => cells.splice(at, 0, blank(-1)));
  return { [axis]: at };
});

export const moveLine = (editor: Editor, spot: TableSpot, axis: Axis, to: number) => edit(editor, spot, (grid) => {
  const from = spot[axis];
  for (const line of axis === "row" ? [grid] : grid) (line as unknown[]).splice(to, 0, ...(line as unknown[]).splice(from, 1));
  return { [axis]: to };
});

export const duplicateLine = (editor: Editor, spot: TableSpot, axis: Axis) => edit(editor, spot, (grid) => {
  const at = spot[axis];
  if (axis === "row") grid.splice(at, 0, [...grid[at]]);
  else grid.forEach((cells) => cells.splice(at, 0, cells[at]));
  return { [axis]: at + 1 };
});

export const clearLine = (editor: Editor, spot: TableSpot, axis: Axis) => edit(editor, spot, (grid, blank) => {
  if (axis === "row") grid[spot.row] = grid[spot.row].map((_, col) => blank(col));
  else grid.forEach((cells) => { cells[spot.col] = blank(spot.col); });
});

export const deleteLine = (editor: Editor, spot: TableSpot, axis: Axis) => edit(editor, spot, (grid) => {
  if (axis === "row") grid.splice(spot.row, 1);
  else grid.forEach((cells) => cells.splice(spot.col, 1));
});

export const alignColumn = (editor: Editor, spot: TableSpot, align: Align) => edit(editor, spot, (grid) => {
  // Left is how a column stands anyway, so the file is not made to say it.
  grid.forEach((cells) => { cells[spot.col] = cells[spot.col].type.create({ ...cells[spot.col].attrs, align: align === "left" ? null : align }, cells[spot.col].content); });
});

export const toggleHeaderRow = (editor: Editor, spot: TableSpot) => {
  const table = tableAt(editor, spot.pos);
  if (table) edit(editor, spot, () => undefined, !hasHeaderRow(table));
};

export const deleteTable = (editor: Editor, spot: TableSpot) => edit(editor, spot, (grid) => { grid.length = 0; });
