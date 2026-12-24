import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Columns3, Rows3, Table2, Trash2 } from "lucide-react";
import type { Editor } from "@tiptap/core";

/**
 * The strip a note shows while the caret is inside a table.
 *
 * A table on a desk is edited where it stands, so its controls are here and
 * not in a menu: a row above, a row below, a column to either side, and the
 * three ways of taking one away. Columns can also be dragged wider with the
 * edge between two of them, which is the other half of "changing its sizes".
 *
 * Everything is done through the editor's own table commands, and every press
 * keeps the selection where it was: the caret stays in the cell it was in so
 * a run of presses builds the table the writer is looking at.
 */
export function TableBar({ editor, disabled = false }: { editor: Editor | null; disabled?: boolean }) {
  const blocked = disabled || !editor;
  const run = (change: (editor: Editor) => void) => {
    if (!editor) return;
    change(editor);
  };
  return (
    <div className="table-bar" role="toolbar" aria-label="Table">
      <span className="table-bar-name"><Table2 size={15} aria-hidden="true" /> Table</span>
      <span className="table-bar-group">
        <span className="table-bar-label">Row</span>
        <button type="button" title="Insert a row above" aria-label="Insert a row above" disabled={blocked} onClick={() => run((current) => void current.chain().focus().addRowBefore().run())}><ArrowUp size={15} /></button>
        <button type="button" title="Insert a row below" aria-label="Insert a row below" disabled={blocked} onClick={() => run((current) => void current.chain().focus().addRowAfter().run())}><ArrowDown size={15} /></button>
        <button type="button" title="Delete this row" aria-label="Delete this row" disabled={blocked} onClick={() => run((current) => void current.chain().focus().deleteRow().run())}><Rows3 size={15} /><span className="table-bar-x">−</span></button>
      </span>
      <span className="table-bar-group">
        <span className="table-bar-label">Column</span>
        <button type="button" title="Insert a column to the left" aria-label="Insert a column to the left" disabled={blocked} onClick={() => run((current) => void current.chain().focus().addColumnBefore().run())}><ArrowLeft size={15} /></button>
        <button type="button" title="Insert a column to the right" aria-label="Insert a column to the right" disabled={blocked} onClick={() => run((current) => void current.chain().focus().addColumnAfter().run())}><ArrowRight size={15} /></button>
        <button type="button" title="Delete this column" aria-label="Delete this column" disabled={blocked} onClick={() => run((current) => void current.chain().focus().deleteColumn().run())}><Columns3 size={15} /><span className="table-bar-x">−</span></button>
      </span>
      <span className="table-bar-group">
        <button type="button" className="is-danger" title="Delete the whole table" aria-label="Delete the whole table" disabled={blocked} onClick={() => run((current) => void current.chain().focus().deleteTable().run())}><Trash2 size={15} /> Delete table</button>
      </span>
      <span className="table-bar-hint">Drag a column's edge to make it wider</span>
    </div>
  );
}
