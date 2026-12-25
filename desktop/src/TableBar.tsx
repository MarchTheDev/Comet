import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Columns3, Merge, PanelLeft, PanelTop, Rows3, SplitSquareHorizontal, Table2, Trash2 } from "lucide-react";
import type { Editor } from "@tiptap/core";

/**
 * The controls of a table, on the table.
 *
 * A table on a desk is edited where it stands, so its controls sit against the
 * corner of the table itself and not in a strip at the top of the page: the
 * table you are working on and the presses that change it are in one place,
 * and a long page between the two is how the controls were being missed.
 *
 * Everything goes through the editor's own table commands, and every press
 * keeps the caret where it was, so a run of presses builds the table the
 * writer is looking at.
 */

/** The table the caret is in, as a box on screen. */
function tableBox(editor: Editor): DOMRect | null {
  try {
    const { from } = editor.state.selection;
    const at = editor.view.domAtPos(from);
    let node: Node | null = at.node;
    if (node.nodeType === 3) node = node.parentNode;
    let element = node instanceof HTMLElement ? node : null;
    while (element && element.tagName !== "TABLE") element = element.parentElement;
    if (!element) return null;
    return element.getBoundingClientRect();
  } catch {
    return null;
  }
}

export function TableBar({ editor, active = false }: { editor: Editor | null; active?: boolean }) {
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!editor || !active) {
      setSpot(null);
      return;
    }
    const measure = () => {
      const box = tableBox(editor);
      if (!box || (!box.width && !box.height)) {
        setSpot(null);
        return;
      }
      const scale = Number(document.documentElement.style.zoom) || 1;
      // Against the table's top-right corner, kept inside the window.
      const left = Math.min(Math.max(8, box.right / scale), window.innerWidth - 8);
      const top = Math.max(6, box.top / scale - 4);
      setSpot({ left, top });
    };
    measure();
    // The note scrolls, the window resizes, the caret moves: the controls
    // follow the table rather than the page.
    document.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    const timer = window.setInterval(measure, 400);
    return () => {
      document.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      window.clearInterval(timer);
    };
  }, [editor, active]);

  if (!editor || !active || !spot) return null;

  const run = (change: (current: Editor) => void) => () => change(editor);

  const panel = (
    <div
      className="table-bar"
      role="toolbar"
      aria-label="Table"
      style={{ left: spot.left, top: spot.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <span className="table-bar-name" aria-hidden="true"><Table2 size={14} /></span>
      <button type="button" title="Insert a row above" aria-label="Insert a row above" onClick={run((current) => void current.chain().focus().addRowBefore().run())}><ArrowUp size={14} /><Rows3 size={11} className="table-bar-mark" /></button>
      <button type="button" title="Insert a row below" aria-label="Insert a row below" onClick={run((current) => void current.chain().focus().addRowAfter().run())}><ArrowDown size={14} /><Rows3 size={11} className="table-bar-mark" /></button>
      <button type="button" title="Insert a column to the left" aria-label="Insert a column to the left" onClick={run((current) => void current.chain().focus().addColumnBefore().run())}><ArrowLeft size={14} /><Columns3 size={11} className="table-bar-mark" /></button>
      <button type="button" title="Insert a column to the right" aria-label="Insert a column to the right" onClick={run((current) => void current.chain().focus().addColumnAfter().run())}><ArrowRight size={14} /><Columns3 size={11} className="table-bar-mark" /></button>
      <span className="table-bar-split" aria-hidden="true" />
      <button type="button" title="Delete this row" aria-label="Delete this row" onClick={run((current) => void current.chain().focus().deleteRow().run())}><Rows3 size={14} /><span className="table-bar-x">−</span></button>
      <button type="button" title="Delete this column" aria-label="Delete this column" onClick={run((current) => void current.chain().focus().deleteColumn().run())}><Columns3 size={14} /><span className="table-bar-x">−</span></button>
      <span className="table-bar-split" aria-hidden="true" />
      {/* AFFiNE's tables keep a header row you can turn on and off. */}
      <button
        type="button"
        className={editor.isActive("tableHeader") ? "is-on" : ""}
        title="Header row"
        aria-label="Toggle the header row"
        aria-pressed={editor.isActive("tableHeader")}
        onClick={run((current) => void current.chain().focus().toggleHeaderRow().run())}
      >
        <PanelTop size={14} />
      </button>
      {/* The first column can be a heading column, as in AFFiNE, and the two
          marks beside it join a run of cells or take one apart again. */}
      <button
        type="button"
        className={editor.isActive("tableHeader") ? "is-on" : ""}
        title="Header column"
        aria-label="Toggle the header column"
        onClick={run((current) => void current.chain().focus().toggleHeaderColumn().run())}
      >
        <PanelLeft size={14} />
      </button>
      <span className="table-bar-split" aria-hidden="true" />
      <button type="button" title="Join the cells across" aria-label="Merge the selected cells" disabled={!editor.can().mergeCells()} onClick={run((current) => void current.chain().focus().mergeCells().run())}><Merge size={14} /></button>
      <button type="button" title="Take the cell apart" aria-label="Split this cell" disabled={!editor.can().splitCell()} onClick={run((current) => void current.chain().focus().splitCell().run())}><SplitSquareHorizontal size={14} /></button>
      <span className="table-bar-split" aria-hidden="true" />
      <button type="button" className="is-danger" title="Delete the whole table" aria-label="Delete the whole table" onClick={run((current) => void current.chain().focus().deleteTable().run())}><Trash2 size={14} /></button>
    </div>
  );

  // Drawn on the page, over the table: a table inside a scroller cannot clip
  // its own controls, and the corner stays put while the note scrolls under it.
  return typeof document === "undefined" ? panel : createPortal(panel, document.body);
}
