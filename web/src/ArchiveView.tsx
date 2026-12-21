import { useEffect, useMemo, useState } from "react";
import { ExternalLink, File, Folder, Package } from "lucide-react";
import { extensionOf } from "./utils/fileTypes";
import { archiveRows, formatBytes, listZip, type ArchiveListing, type ByteReader } from "./utils/zipListing";

const WHOLE_FILE_AT_MOST = 256 * 1024 * 1024;

/** A way to read parts of the file at `url`, and its size. Reads only what is asked for where it can. */
async function openBytes(url: string): Promise<{ size: number; read: ByteReader }> {
  if (!url.startsWith("data:")) {
    try {
      const probe = await fetch(url, { headers: { Range: "bytes=0-0" } });
      const total = Number(/\/(\d+)\s*$/.exec(probe.headers.get("Content-Range") ?? "")?.[1]);
      await probe.arrayBuffer().catch(() => undefined);
      if (probe.status === 206 && Number.isFinite(total) && total > 0) {
        return {
          size: total,
          read: async (start, end) => {
            const part = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } });
            if (part.status !== 206) throw new Error("The file could not be read.");
            return new Uint8Array(await part.arrayBuffer());
          },
        };
      }
    } catch {
      /* read it whole instead */
    }
  }
  const whole = await fetch(url);
  if (!whole.ok) throw new Error("The file could not be read.");
  const length = Number(whole.headers.get("Content-Length"));
  if (Number.isFinite(length) && length > WHOLE_FILE_AT_MOST) throw new Error("This file is too large to look inside here.");
  const bytes = new Uint8Array(await whole.arrayBuffer());
  return { size: bytes.length, read: async (start, end) => bytes.subarray(start, end) };
}

/**
 * A compressed folder kept in the workspace. Comet does not unpack it; for a
 * ZIP file it shows the list of what is inside.
 */
export function ArchiveView({ path, url, sample, onOpenExternal }: { path: string; url: string; sample: boolean; onOpenExternal: () => void }) {
  const zip = extensionOf(path) === "zip";
  const [state, setState] = useState<{ listing?: ArchiveListing; size?: number; error?: string; loading: boolean }>({ loading: zip && !!url });
  useEffect(() => {
    if (!zip || !url) { setState({ loading: false }); return; }
    let stale = false;
    setState({ loading: true });
    (async () => {
      const source = await openBytes(url);
      const listing = await listZip(source.read, source.size);
      if (!stale) setState({ listing, size: source.size, loading: false });
    })().catch((error: unknown) => {
      if (!stale) setState({ loading: false, error: error instanceof Error && error.message ? error.message : "The list of contents could not be read." });
    });
    return () => { stale = true; };
  }, [url, zip]);
  const rows = useMemo(() => (state.listing ? archiveRows(state.listing.entries) : []), [state.listing]);
  const files = rows.filter((row) => !row.folder).length;
  const folders = rows.length - files;

  return (
    <div className="archive-view">
      <div className="archive-summary">
        <span className="archive-summary-icon"><Package size={22} /></span>
        <div>
          <strong>Compressed folder</strong>
          <p>
            {state.listing
              ? `${files} ${files === 1 ? "file" : "files"}${folders ? ` in ${folders} ${folders === 1 ? "folder" : "folders"}` : ""} · ${formatBytes(state.listing.unpacked)} unpacked${state.size ? ` · ${formatBytes(state.size)} as stored` : ""}`
              : state.loading ? "Reading the list of contents…"
              : state.error ? state.error
              : zip ? "Its contents can be listed in the desktop app."
              : `Comet keeps ${extensionOf(path).toUpperCase()} archives safe but can only list what is inside ZIP files.`}
          </p>
          <p className="archive-hint">Comet stores it as it is and does not unpack it.{sample ? "" : " To unpack it, open it with your system's own tool."}</p>
        </div>
        {!sample && (
          <button className="secondary-button" type="button" onClick={onOpenExternal}>
            <ExternalLink size={15} /> Open with system app
          </button>
        )}
      </div>
      {state.listing && (
        <div className="archive-list" role="list" aria-label="Contents of the compressed folder">
          {rows.length === 0 && <p className="archive-empty">This compressed folder is empty.</p>}
          {rows.map((row) => (
            <div className={`archive-row${row.folder ? " is-folder" : ""}`} role="listitem" key={`${row.folder ? "d" : "f"}:${row.path}`} style={{ paddingLeft: 12 + row.depth * 18 }} title={row.path}>
              {row.folder ? <Folder size={15} aria-hidden="true" /> : <File size={15} aria-hidden="true" />}
              <span>{row.name}</span>
              {!row.folder && <small>{formatBytes(row.size)}</small>}
            </div>
          ))}
          {state.listing.total > state.listing.entries.length && <p className="archive-empty">Only the first {state.listing.entries.length.toLocaleString()} of {state.listing.total.toLocaleString()} are listed.</p>}
        </div>
      )}
    </div>
  );
}
