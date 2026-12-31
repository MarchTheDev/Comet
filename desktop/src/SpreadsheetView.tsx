import { holdPlace, keepPlace, readPlace } from "../../shared/ts/lastPlace";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { unzipSync } from "fflate";
import { Copy, ExternalLink, WrapText } from "lucide-react";
import { parseSpreadsheet, searchSpreadsheet, columnLetter, type SpreadsheetBook } from "../../shared/ts/spreadsheet";
import { fileName } from "./utils/vault";

/**
 * A workbook, read inside Comet the way a PDF is: sheets along the top, the
 * grid with its row numbers and column letters, and the selected cell's own
 * words (and formula, when it has one) in the bar above the grid. Reading
 * only — the file is never written back.
 */

const MAX_BYTES = 32 * 1024 * 1024;
const SHOWN_ROWS = 1000;

export function SpreadsheetView({ url, path, sample, onOpenExternal }: { url: string; path: string; sample: boolean; onOpenExternal: () => void }) {
  const [book, setBook] = useState<SpreadsheetBook | null>(null);
  const [error, setError] = useState("");
  const [sheetIndex, setSheetIndex] = useState(0);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>(null);
  const [query, setQuery] = useState("");
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setBook(null); setError(""); setSelected(null); setQuery(""); setCopied(false);
    void (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error("That file couldn't be opened.");
        const length = Number(response.headers.get("content-length") ?? 0);
        if (length > MAX_BYTES) throw new Error("That spreadsheet is too large to preview safely (over 32 MB).");
        const data = new Uint8Array(await response.arrayBuffer());
        if (data.byteLength > MAX_BYTES) throw new Error("That spreadsheet is too large to preview safely (over 32 MB).");
        // A sample workspace keeps binary files as data addresses; fetch handles those too.
        const entries = unzipSync(data);
        const parsed = parseSpreadsheet(new Map(Object.entries(entries)), fileName(path));
        if (!active) return;
        setBook(parsed);
        const index = Math.max(0, Math.min(parsed.sheets.length - 1, Math.round(readPlace(`${path}\nsheet`)?.sheet ?? 0)));
        setSheetIndex(index);
        const rows = parsed.sheets[index]?.rows ?? [], row = rows.findIndex((cells) => cells.some(Boolean));
        if (row >= 0) setSelected({ row, col: rows[row].findIndex(Boolean) });
      } catch (reason: unknown) {
        if (active) setError(reason instanceof Error ? reason.message : "Couldn't read this spreadsheet.");
      }
    })();
    return () => { active = false; };
  }, [url, path]);

  useEffect(() => { if (book) keepPlace(`${path}\nsheet`, { sheet: sheetIndex }); }, [book, path, sheetIndex]);
  useLayoutEffect(() => { if (book && gridRef.current) return holdPlace(gridRef.current, `${path}\ngrid`); }, [book, path]);

  const sheet = book?.sheets[Math.min(sheetIndex, (book?.sheets.length ?? 1) - 1)] ?? null;
  const matches = useMemo(() => (book && query.trim() ? searchSpreadsheet(book, query) : []), [book, query]);
  const matchRefs = useMemo(() => new Set(matches.filter((m) => m.sheet === sheet?.name).map((m) => m.ref)), [matches, sheet]);
  const selectedCell = selected && sheet ? sheet.rows[selected.row]?.[selected.col] ?? null : null;
  const shownRows = sheet ? Math.min(sheet.rows.length, SHOWN_ROWS) : 0;

  const chooseSheet = (index: number) => {
    setSheetIndex(index); setSelected(null); setCopied(false);
    const next = book?.sheets[index];
    const firstRow = next?.rows.findIndex((row) => row.some(Boolean)) ?? -1;
    if (next && firstRow >= 0) setSelected({ row: firstRow, col: Math.max(next.rows[firstRow].findIndex(Boolean), 0) });
    gridRef.current?.scrollTo({ top: 0, left: 0 });
  };

  const jumpToMatch = (step: 1 | -1) => {
    if (!matches.length || !book) return;
    const current = selected ? matches.findIndex((m) => m.sheet === sheet?.name && m.row === selected.row && m.col === selected.col) : -1;
    const next = matches[(current + step + matches.length) % matches.length];
    const index = book.sheets.findIndex((s) => s.name === next.sheet);
    if (index >= 0 && index !== sheetIndex) setSheetIndex(index);
    setSelected({ row: next.row, col: next.col });
    window.requestAnimationFrame(() => {
      gridRef.current?.querySelector(`[data-cell-ref="${next.ref}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  };

  const copyCell = async () => {
    if (!selectedCell) return;
    const text = selectedCell.formula ? `${selectedCell.text}\t=${selectedCell.formula}` : selectedCell.text;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { /* the cell's words are already in the bar above the grid */ }
  };

  if (error) {
    return <div className="pdf-view"><div className="pdf-message" role="alert"><strong>Couldn't preview this spreadsheet.</strong><p>{error}</p>{!sample && <button type="button" className="secondary-button" onClick={onOpenExternal}>Open with system app</button>}</div></div>;
  }
  if (!book || !sheet) {
    return <div className="pdf-view"><div className="pdf-message"><span className="pdf-loading is-static">Opening spreadsheet…</span></div></div>;
  }

  return (
    <div className="spreadsheet-view" aria-label={`Spreadsheet ${fileName(path)}`}>
      <div className="pdf-toolbar spreadsheet-toolbar">
        {/* The file's name is on the bar above, where every file's name is:
            it was here a second time, and the magnifier before the field said
            "search" to a field that already says it. */}
        <label className="spreadsheet-search">
          <input aria-label="Find in spreadsheet" placeholder="Find" value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); jumpToMatch(event.shiftKey ? -1 : 1); } }} />
          {query.trim() ? <span className="spreadsheet-matches">{matches.length} found</span> : null}
        </label>
        <button type="button" className={wrap ? "is-on" : ""} aria-pressed={wrap} aria-label="Wrap cell text" title="Wrap cell text" onClick={() => setWrap((v) => !v)}><WrapText size={16} /></button>
        <button type="button" aria-label="Copy the selected cell" title="Copy the selected cell" disabled={!selectedCell} onClick={() => void copyCell()}><Copy size={16} /></button>
        {!sample && <button type="button" aria-label="Open spreadsheet in system app" title="Open in system app" onClick={onOpenExternal}><ExternalLink size={16} /></button>}
      </div>

      <div className="spreadsheet-inspector" aria-live="polite">
        <span className="spreadsheet-ref">{selected ? `${columnLetter(selected.col)}${selected.row + 1}` : "—"}</span>
        <span className="spreadsheet-cell-text">
          {selectedCell ? (selectedCell.formula ? <><code>={selectedCell.formula}</code><span aria-hidden="true"> → </span>{selectedCell.text}</> : selectedCell.text || <em className="spreadsheet-empty">Empty cell</em>) : "Select a cell"}
        </span>
        {copied ? <span className="spreadsheet-copied">Copied</span> : null}
      </div>

      <div className="spreadsheet-tabs" role="tablist" aria-label="Sheets">
        {book.sheets.map((one, index) => (
          <button key={`${one.name}:${index}`} type="button" role="tab" aria-selected={index === sheetIndex} className={index === sheetIndex ? "is-on" : ""} onClick={() => chooseSheet(index)}>{one.name}</button>
        ))}
        <span className="spreadsheet-size">{sheet.width} × {sheet.height}</span>
      </div>

      <div className="spreadsheet-grid-wrap" ref={gridRef} tabIndex={0} aria-label={`Cells of ${sheet.name}`}
        onKeyDown={(event) => {
          if (!selected || !sheet) return;
          const moves: Record<string, { row: number; col: number }> = {
            ArrowRight: { row: selected.row, col: Math.min(selected.col + 1, Math.max(sheet.width - 1, 0)) },
            ArrowLeft: { row: selected.row, col: Math.max(selected.col - 1, 0) },
            ArrowDown: { row: Math.min(selected.row + 1, Math.max(sheet.height - 1, 0)), col: selected.col },
            ArrowUp: { row: Math.max(selected.row - 1, 0), col: selected.col },
          };
          const next = moves[event.key];
          if (!next) return;
          event.preventDefault();
          setSelected(next);
          window.requestAnimationFrame(() => gridRef.current?.querySelector(`[data-cell-ref="${columnLetter(next.col)}${next.row + 1}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
        }}>
        <table className={`spreadsheet-grid${wrap ? " is-wrap" : ""}`}>
          <thead>
            <tr>
              <th className="spreadsheet-corner" aria-hidden="true" />
              {Array.from({ length: sheet.width }, (_, col) => <th key={col} scope="col">{columnLetter(col)}</th>)}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.slice(0, shownRows).map((row, r) => (
              <tr key={r}>
                <th scope="row" className="spreadsheet-rowhead">{r + 1}</th>
                {Array.from({ length: sheet.width }, (_, c) => {
                  const cell = row[c];
                  const ref = `${columnLetter(c)}${r + 1}`;
                  const isSelected = selected?.row === r && selected?.col === c;
                  return (
                    <td key={c} data-cell-ref={ref}
                      className={`${cell ? `is-${cell.kind}` : ""}${isSelected ? " is-selected" : ""}${matchRefs.has(ref) ? " is-match" : ""}`}
                      aria-selected={isSelected}
                      onClick={() => { setSelected({ row: r, col: c }); setCopied(false); }}
                      title={cell?.formula ? `=${cell.formula}` : undefined}>{cell?.text ?? ""}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {sheet.height === 0 ? <p className="spreadsheet-blank">This sheet is empty.</p> : null}
      </div>
      {(sheet.truncated || book.truncated || sheet.height > shownRows) ? (
        <p className="spreadsheet-note">
          Showing the first {shownRows.toLocaleString()} of {sheet.height.toLocaleString()} rows{sheet.height > shownRows ? " — find above jumps to later matches" : ""}{sheet.truncated || book.truncated ? ". The rest of this file is beyond what the preview reads; open it in a spreadsheet app to see everything." : "."}
        </p>
      ) : null}
    </div>
  );
}
