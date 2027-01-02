import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as PressEvent } from "react";
import { createPortal } from "react-dom";
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Eraser, PanelTop, Plus, Table2, Trash2, type LucideIcon } from "lucide-react";
import type { Editor } from "@tiptap/core";
import {
  alignColumn, caretSpot, clearLine, columnAlign, deleteLine, deleteTable, duplicateLine, hasHeaderRow, insertLine, moveLine, tableAt, toggleHeaderRow,
  type Align, type Axis, type TableSpot,
} from "./utils/tableActions";
import { blockMarkdown, copyWhole } from "../../shared/ts/copyBlocks";

/**
 * The controls of a table, on the table, laid out the way AFFiNE lays out its
 * own: a grip over the column and beside the row the pointer is in, and a
 * strip along the right and the bottom edge that adds one more. A press on a
 * grip opens what can be done to that row or column, by name; dragging the
 * grip moves it.
 *
 * They are drawn inside the editor's own box, beside the writing and never in
 * it, so they scroll with the table and nothing has to chase it.
 */
interface Line { start: number; size: number }
interface Box { left: number; top: number; width: number; height: number }
interface View { spot: TableSpot; caret: TableSpot | null; cols: Line[]; rows: Line[]; box: Box }
interface Menu { axis: Axis; spot: TableSpot; x: number; y: number }
interface Drag { axis: Axis; from: number; to: number }

/** How far outside the table the pointer still counts as on it: far enough to reach every control. */
const REACH = 24;
const ALIGNS: Array<[Align, string, LucideIcon]> = [["left", "Align left", AlignLeft], ["center", "Align center", AlignCenter], ["right", "Align right", AlignRight]];

const tablesOf = (editor: Editor) => [...editor.view.dom.querySelectorAll<HTMLTableElement>("table.comet-table")];
const posOf = (editor: Editor, table: HTMLTableElement) => editor.view.posAtDOM(table.tBodies[0] ?? table, 0) - 1;
/** One box per column: the row with the most cells has no joined ones hiding a column. */
const colBoxes = (table: HTMLTableElement) => [...[...table.rows].reduce((most, row) => (row.cells.length > most.cells.length ? row : most)).cells].map((cell) => cell.getBoundingClientRect());
const rowBoxes = (table: HTMLTableElement) => [...table.rows].map((row) => row.getBoundingClientRect());
const lineAt = (ends: number[], at: number) => { const index = ends.findIndex((end) => at < end); return index < 0 ? ends.length - 1 : index; };
const cellAt = (table: HTMLTableElement, x: number, y: number) => ({
  row: lineAt(rowBoxes(table).map((box) => box.bottom), y),
  col: lineAt(colBoxes(table).map((box) => box.right), x),
});
/** The part of the table that can be seen: a wide one scrolls inside its wrapper. */
function seenBox(table: HTMLTableElement) {
  const box = table.getBoundingClientRect(), frame = (table.closest(".tableWrapper") ?? table).getBoundingClientRect();
  return { left: Math.max(box.left, frame.left), right: Math.min(box.right, frame.right), top: box.top, bottom: box.bottom };
}

function look(editor: Editor, pointer: { x: number; y: number } | null): View | null {
  const host = editor.view.dom.parentElement;
  if (!host || !editor.isEditable) return null;
  const caret = editor.isFocused ? caretSpot(editor) : null;
  const tables = tablesOf(editor).filter((table) => table.rows.length > 0);
  let table = pointer && tables.find((item) => {
    const box = seenBox(item);
    return pointer.x > box.left - REACH && pointer.x < box.right + REACH && pointer.y > box.top - REACH && pointer.y < box.bottom + REACH;
  });
  const pointed = Boolean(table);
  if (!table && caret) table = tables.find((item) => posOf(editor, item) === caret.pos);
  if (!table) return null;
  const pos = posOf(editor, table);
  if (!tableAt(editor, pos)) return null;
  // The page may be zoomed, so what is measured is put back into the box's own pixels.
  const frame = host.getBoundingClientRect(), scale = frame.width / host.offsetWidth || 1;
  const x = (at: number) => (at - frame.left) / scale, y = (at: number) => (at - frame.top) / scale;
  const seen = seenBox(table);
  return {
    spot: pointed && pointer ? { pos, ...cellAt(table, pointer.x, pointer.y) } : caret!,
    caret: caret?.pos === pos ? caret : null,
    cols: colBoxes(table).map((box) => ({ start: x(box.left), size: box.width / scale })),
    rows: rowBoxes(table).map((box) => ({ start: y(box.top), size: box.height / scale })),
    box: { left: x(seen.left), top: y(seen.top), width: (seen.right - seen.left) / scale, height: (seen.bottom - seen.top) / scale },
  };
}

export function TableBar({ editor, active = false }: { editor: Editor | null; active?: boolean }) {
  const [view, setView] = useState<View | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const press = useRef<{ axis: Axis; x: number; y: number; spot: TableSpot; to: number | null } | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    if (!editor || !active) return;
    const mount = document.createElement("div");
    mount.className = "table-controls";
    let frame = 0;
    const refresh = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      const host = editor.view.dom.parentElement;
      if (host && mount.parentElement !== host) { host.appendChild(mount); sizes.disconnect(); sizes.observe(host); }
      const next = look(editor, pointer.current);
      setView((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(refresh); };
    const sizes = new ResizeObserver(queue);
    const move = (event: PointerEvent) => { pointer.current = { x: event.clientX, y: event.clientY }; queue(); };
    const leave = () => { pointer.current = null; queue(); };
    refresh();
    setLayer(mount);
    editor.on("transaction", queue);
    editor.on("focus", queue);
    editor.on("blur", queue);
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
    document.addEventListener("scroll", queue, true);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      editor.off("transaction", queue);
      editor.off("focus", queue);
      editor.off("blur", queue);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      document.removeEventListener("scroll", queue, true);
      mount.remove();
      setLayer(null);
      setView(null);
      setMenu(null);
    };
  }, [editor, active]);

  const closeMenu = useCallback(() => setMenu(null), []);

  if (!editor || !active || !layer || !view) return null;
  // While a menu is open the grips stay with the row or column it is about.
  const spot = menu?.spot ?? view.spot;
  const { cols, rows, box } = view;
  const lines = { col: cols, row: rows };

  const startPress = (axis: Axis) => (event: PressEvent<HTMLButtonElement>) => {
    dragged.current = false;
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = { axis, x: event.clientX, y: event.clientY, spot, to: null };
  };
  const movePress = (event: PressEvent) => {
    const from = press.current;
    if (!from) return;
    if (!dragged.current && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) return;
    const table = tablesOf(editor).find((item) => posOf(editor, item) === from.spot.pos);
    if (!table) return;
    dragged.current = true;
    from.to = cellAt(table, event.clientX, event.clientY)[from.axis];
    setMenu(null);
    setDrag({ axis: from.axis, from: from.spot[from.axis], to: from.to });
  };
  const endPress = (drop: boolean) => () => {
    const from = press.current;
    press.current = null;
    setDrag(null);
    if (drop && from && from.to !== null && from.to !== from.spot[from.axis]) moveLine(editor, from.spot, from.axis, from.to);
  };
  const openMenu = (axis: Axis, button: HTMLElement) => {
    if (dragged.current) return;
    if (menu?.axis === axis) { setMenu(null); return; }
    const at = button.getBoundingClientRect(), scale = Number(document.documentElement.style.zoom) || 1;
    setMenu({ axis, spot, x: (axis === "col" ? at.left : at.right + 4) / scale, y: (axis === "col" ? at.bottom + 4 : at.top) / scale });
  };

  const grip = (axis: Axis) => {
    const line = lines[axis][drag?.axis === axis ? drag.from : spot[axis]];
    if (!line) return null;
    const middle = line.start + line.size / 2;
    // A column scrolled out of a wide table takes its grip with it.
    if (axis === "col" && (middle < box.left || middle > box.left + box.width)) return null;
    const name = axis === "col" ? "Column" : "Row";
    return (
      <button
        type="button"
        className={`table-grip is-${axis}${menu?.axis === axis || drag?.axis === axis ? " is-on" : ""}`}
        style={axis === "col" ? { left: middle, top: box.top } : { left: box.left, top: middle }}
        title={`${name} options. Drag to move`}
        aria-label={`${name} ${spot[axis] + 1} options`}
        aria-haspopup="menu"
        aria-expanded={menu?.axis === axis}
        onPointerDown={startPress(axis)}
        onPointerMove={movePress}
        onPointerUp={endPress(true)}
        onPointerCancel={endPress(false)}
        onClick={(event) => openMenu(axis, event.currentTarget)}
      ><i /><i /><i /></button>
    );
  };

  /** The whole of one row or column, tinted: what the open menu or the drag is about. */
  const held = menu ? { axis: menu.axis, at: menu.spot[menu.axis] } : drag ? { axis: drag.axis, at: drag.from } : null;
  const heldLine = held && lines[held.axis][held.at];
  const dropLine = drag && drag.to !== drag.from ? lines[drag.axis][drag.to] : null;
  const dropAt = dropLine && drag ? dropLine.start + (drag.to > drag.from ? dropLine.size : 0) : 0;
  const ring = view.caret && !held ? { col: cols[view.caret.col], row: rows[view.caret.row] } : null;
  const clip = (start: number, size: number) => { const left = Math.max(start, box.left); return { left, width: Math.max(0, Math.min(start + size, box.left + box.width) - left) }; };

  const add = (axis: Axis | "both") => () => {
    if (axis !== "row") insertLine(editor, view.spot, "col", cols.length);
    if (axis !== "col") insertLine(editor, view.spot, "row", rows.length);
  };
  const right = box.left + box.width + 3, bottom = box.top + box.height + 3;
  const lastCol = spot.col === cols.length - 1, lastRow = spot.row === rows.length - 1;

  return <>
    {createPortal(<div onMouseDown={(event) => event.preventDefault()}>
      {ring?.col && ring.row && <div className="table-ring" style={{ ...clip(ring.col.start, ring.col.size), top: ring.row.start, height: ring.row.size }} />}
      {held && heldLine && <div className="table-held" style={held.axis === "col" ? { ...clip(heldLine.start, heldLine.size), top: box.top, height: box.height } : { left: box.left, width: box.width, top: heldLine.start, height: heldLine.size }} />}
      {drag && dropLine && <div className="table-drop" style={drag.axis === "col" ? { left: dropAt - 2, top: box.top, width: 4, height: box.height } : { left: box.left, top: dropAt - 2, width: box.width, height: 4 }} />}
      {grip("col")}
      {grip("row")}
      {!drag && !menu && <>
        <button type="button" className={`table-add${lastCol ? " is-near" : ""}`} style={{ left: right, top: box.top, width: 16, height: box.height }} title="Add a column" aria-label="Add a column" onClick={add("col")}><Plus size={13} /></button>
        <button type="button" className={`table-add${lastRow ? " is-near" : ""}`} style={{ left: box.left, top: bottom, width: box.width, height: 16 }} title="Add a row" aria-label="Add a row" onClick={add("row")}><Plus size={13} /></button>
        <button type="button" className={`table-add${lastCol && lastRow ? " is-near" : ""}`} style={{ left: right, top: bottom, width: 16, height: 16 }} title="Add a row and a column" aria-label="Add a row and a column" onClick={add("both")}><Plus size={13} /></button>
      </>}
    </div>, layer)}
    {menu && createPortal(<TableMenu editor={editor} menu={menu} count={lines[menu.axis].length} onClose={closeMenu} />, document.body)}
  </>;
}

function TableMenu({ editor, menu, count, onClose }: { editor: Editor; menu: Menu; count: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { axis, spot } = menu;
  const at = spot[axis], isCol = axis === "col";
  const table = tableAt(editor, spot.pos);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Kept inside the window: measured, because the list differs by row and column.
    const scale = Number(document.documentElement.style.zoom) || 1;
    element.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth / scale - element.offsetWidth - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight / scale - element.offsetHeight - 8))}px`;
    element.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [menu]);
  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Element | null;
      if (!ref.current?.contains(target) && !target?.closest?.(".table-grip")) onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  if (!table) return null;
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); event.stopPropagation(); onClose(); editor.view.focus(); return; }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const items = [...ref.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    items[(items.indexOf(document.activeElement as HTMLButtonElement) + step + items.length) % items.length]?.focus();
  };
  const item = (label: string, Icon: LucideIcon, act: () => void, more: { disabled?: boolean; danger?: boolean; on?: boolean } = {}) => (
    <button type="button" role={more.on === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={more.on} className={more.danger ? "danger" : more.on ? "is-on" : undefined} disabled={more.disabled} onClick={() => { onClose(); act(); }}><Icon size={15} /> {label}</button>
  );
  const align = isCol ? columnAlign(table, at) : null;

  return (
    <div ref={ref} className="context-menu table-menu" role="menu" aria-label={isCol ? "Column options" : "Row options"} onKeyDown={keys} onMouseDown={(event) => event.preventDefault()} onContextMenu={(event) => event.preventDefault()}>
      {!isCol && at === 0 && <>{item("Header row", PanelTop, () => toggleHeaderRow(editor, spot), { on: hasHeaderRow(table) })}<hr /></>}
      {isCol && <><div className="table-menu-aligns">{ALIGNS.map(([value, label, Icon]) => (
        <button key={value} type="button" role="menuitemradio" aria-checked={align === value} aria-label={label} title={label} className={align === value ? "is-on" : undefined} onClick={() => { onClose(); alignColumn(editor, spot, value); }}><Icon size={15} /></button>
      ))}</div><hr /></>}
      {item(isCol ? "Insert left" : "Insert above", Plus, () => insertLine(editor, spot, axis, at))}
      {item(isCol ? "Insert right" : "Insert below", Plus, () => insertLine(editor, spot, axis, at + 1))}
      {item(isCol ? "Move left" : "Move up", isCol ? ArrowLeft : ArrowUp, () => moveLine(editor, spot, axis, at - 1), { disabled: at === 0 })}
      {item(isCol ? "Move right" : "Move down", isCol ? ArrowRight : ArrowDown, () => moveLine(editor, spot, axis, at + 1), { disabled: at === count - 1 })}
      <hr />
      {item("Duplicate", Copy, () => duplicateLine(editor, spot, axis))}
      {item("Clear contents", Eraser, () => clearLine(editor, spot, axis))}
      {item(isCol ? "Delete column" : "Delete row", Trash2, () => deleteLine(editor, spot, axis), { danger: true })}
      <hr />
      {item("Copy table", Copy, () => void copyWhole(blockMarkdown(editor, table)))}
      {item("Delete table", Table2, () => deleteTable(editor, spot), { danger: true })}
    </div>
  );
}
