/** A workbook, read on the phone: sheets as chips, the grid you can scroll sideways, and the tapped cell's words above it. Reading only, like the desktop viewer. */
import { useEffect, useMemo, useState } from "react";
import { unzipSync } from "fflate";
import { parseSpreadsheet, columnLetter, type SpreadsheetBook } from "../../shared/ts/spreadsheet";
import { nameOf } from "./paths";
import { Empty } from "./ui";

const SHOWN_ROWS = 200;

export function SpreadsheetPage({ path, bytes }: { path: string; bytes: Uint8Array }) {
  const [book, setBook] = useState<SpreadsheetBook | null>(null);
  const [error, setError] = useState("");
  const [sheetIndex, setSheetIndex] = useState(0);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>(null);

  useEffect(() => {
    setBook(null); setError(""); setSheetIndex(0); setSelected(null);
    try {
      if (bytes.byteLength > 32 * 1024 * 1024) throw new Error("That spreadsheet is too large to preview safely (over 32 MB).");
      const parsed = parseSpreadsheet(new Map(Object.entries(unzipSync(bytes))), nameOf(path));
      setBook(parsed);
      const firstRow = parsed.sheets[0]?.rows.findIndex((row) => row.some(Boolean)) ?? -1;
      if (firstRow >= 0 && parsed.sheets[0]) {
        setSelected({ row: firstRow, col: Math.max(parsed.sheets[0].rows[firstRow].findIndex(Boolean), 0) });
      }
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Couldn't read this spreadsheet.");
    }
  }, [bytes, path]);

  const sheet = book?.sheets[Math.min(sheetIndex, (book?.sheets.length ?? 1) - 1)] ?? null;
  const cell = selected && sheet ? sheet.rows[selected.row]?.[selected.col] ?? null : null;
  const shown = useMemo(() => (sheet ? sheet.rows.slice(0, SHOWN_ROWS) : []), [sheet]);

  if (error) return <div className="scroll"><Empty title="Couldn't preview this spreadsheet" text={error} /></div>;
  if (!book || !sheet) return <div className="scroll"><p className="notice">Opening spreadsheet…</p></div>;

  return (
    <div className="sheet-book">
      <div className="sheet-inspector" aria-live="polite">
        <span className="sheet-ref">{selected ? `${columnLetter(selected.col)}${selected.row + 1}` : "—"}</span>
        <span className="sheet-cell-text">
          {cell ? (cell.formula ? <><code>={cell.formula}</code> → {cell.text}</> : cell.text || "Empty cell") : "Tap a cell"}
        </span>
      </div>
      <div className="sheet-tabs" role="tablist" aria-label="Sheets">
        {book.sheets.map((one, index) => (
          <button key={`${one.name}:${index}`} type="button" role="tab" aria-selected={index === sheetIndex} className={index === sheetIndex ? "chip is-on" : "chip"}
            onClick={() => {
              setSheetIndex(index); setSelected(null);
              const firstRow = one.rows.findIndex((row) => row.some(Boolean));
              if (firstRow >= 0) setSelected({ row: firstRow, col: Math.max(one.rows[firstRow].findIndex(Boolean), 0) });
            }}>{one.name}</button>
        ))}
      </div>
      <div className="sheet-grid-wrap">
        <table className="sheet-grid">
          <thead>
            <tr><th className="sheet-corner" aria-hidden="true" />{Array.from({ length: sheet.width }, (_, col) => <th key={col}>{columnLetter(col)}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((row, r) => (
              <tr key={r}>
                <th className="sheet-rowhead">{r + 1}</th>
                {Array.from({ length: sheet.width }, (_, c) => {
                  const one = row[c];
                  const isSelected = selected?.row === r && selected?.col === c;
                  return <td key={c} className={`${one ? `is-${one.kind}` : ""}${isSelected ? " is-selected" : ""}`} onClick={() => setSelected({ row: r, col: c })}>{one?.text ?? ""}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {sheet.height === 0 ? <p className="sheet-blank">This sheet is empty.</p> : null}
      </div>
      {(sheet.height > shown.length || sheet.truncated || book.truncated) ? (
        <p className="sheet-note">Showing the first {shown.length} of {sheet.height} rows{sheet.truncated || book.truncated ? ". The rest is beyond what the preview reads" : ""}.</p>
      ) : null}
    </div>
  );
}
