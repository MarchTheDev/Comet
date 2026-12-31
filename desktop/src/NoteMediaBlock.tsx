import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileText, Film, Music2, Pause, Play } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { insideDocument, showDocument } from "../../shared/ts/documentView";
import { pageNumbers, writePages, type DocumentKind, type NoteMedia } from "../../shared/ts/noteMedia";
import { entryIcon } from "./FileIcon";
import { AudioPlayer, VideoPlayer } from "./MediaPlayer";
import { NoteReadOnly } from "./NoteReadOnly";
import { openExternalWebUrl } from "./utils/linkEmbeds";
import { fileName, resolveVaultAsset } from "./utils/vault";
import { onNoteWritten, readNote } from "./utils/vaultBridge";

const PdfPage = lazy(() => import("./PdfView").then((module) => ({ default: module.PdfPage })));

interface Props {
  kind: "pdf" | "video" | "audio" | DocumentKind; media: NoteMedia; url: string; path: string; vault: string; name: string; editable: boolean;
  onChange: (change: Partial<NoteMedia>) => void; onOpen?: (path?: string) => void;
}

/** A PDF, a film, a song or a document of the workspace inside a note: a thin bar with its name, and the reader or player below it until it is folded. */
export function NoteMediaBlock({ kind, media, url, path, vault, name, editable, onChange, onOpen }: Props) {
  const [folded, setFolded] = useState(media.folded);
  const [playing, setPlaying] = useState(false);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => setFolded(media.folded), [media.folded]);
  useEffect(() => {
    if (kind !== "pdf" || !url) return;
    let active = true, close = () => {};
    setPdf(null); setError("");
    void import("./PdfView").then(({ loadPdf }) => {
      if (!active) return;
      const opened = loadPdf(url); close = opened.close;
      return opened.document.then((result) => { if (active) setPdf(result); });
    }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Couldn't read this PDF."); });
    return () => { active = false; close(); };
  }, [kind, url]);

  const pages = pdf ? pageNumbers(media.pages, pdf.numPages) : [];
  const at = Math.max(0, pages.findIndex((number) => number >= page)), shown = pages[at] ?? 1;
  const Icon = kind === "pdf" ? FileText : kind === "video" ? Film : kind === "audio" ? Music2 : entryIcon({ path, name, kind: "file" });
  const fold = () => { setFolded(!folded); onChange({ folded: !folded }); };
  // The player keeps going while it is folded, so its button is the player's own media element.
  const toggle = () => { const player = body.current?.querySelector<HTMLMediaElement>("audio, video"); if (player) void (player.paused ? player.play().catch(() => undefined) : player.pause()); };

  return <>
    <div className="note-media-bar">
      {folded && (kind === "video" || kind === "audio") ? <button type="button" aria-label={playing ? `Pause ${name}` : `Play ${name}`} title={playing ? "Pause" : "Play"} onClick={toggle}>{playing ? <Pause size={15} /> : <Play size={15} />}</button> : <Icon size={15} aria-hidden="true" />}
      {onOpen ? <button type="button" className="note-media-name" title={`Open ${name}`} onClick={() => onOpen()}>{media.label || name}</button> : <span className="note-media-name">{media.label || name}</span>}
      {pdf && !folded && <>
        {pages.length > 1 && <>
          <button type="button" aria-label="Previous page" title="Previous page" disabled={at === 0} onClick={() => setPage(pages[at - 1])}><ChevronLeft size={15} /></button>
          <span className="note-media-count">{shown} / {pdf.numPages}</span>
          <button type="button" aria-label="Next page" title="Next page" disabled={at === pages.length - 1} onClick={() => setPage(pages[at + 1])}><ChevronRight size={15} /></button>
        </>}
        {editable && <PagesField key={media.pages} written={media.pages} total={pdf.numPages} onChange={(next) => onChange({ pages: next })} />}
        {editable && (pages.length > 1
          ? <button type="button" className="note-media-word" title={`Show page ${shown} and no other`} onClick={() => onChange({ pages: String(shown) })}>Only this page</button>
          : pdf.numPages > 1 && <button type="button" className="note-media-word" onClick={() => { setPage(shown); onChange({ pages: "" }); }}>All pages</button>)}
      </>}
      <button type="button" aria-expanded={!folded} aria-label={folded ? `Show ${name}` : `Minimize ${name}`} title={folded ? "Show" : "Minimize"} onClick={fold}>{folded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}</button>
    </div>
    <div ref={body} className="note-media-content" hidden={folded} onPlayCapture={() => setPlaying(true)} onPauseCapture={() => setPlaying(false)} onEndedCapture={() => setPlaying(false)}>
      {!url || error ? <p className="note-media-error" role="alert">{error || `${name} is not in this workspace.`}</p>
        : kind === "video" ? <VideoPlayer url={url} name={name} embedded />
        : kind === "audio" ? <AudioPlayer url={url} name={name} path={path} vault={vault} autoCoverArt={false} embedded />
        : kind !== "pdf" ? <DocumentBody kind={kind} url={url} path={path} vault={vault} onOpen={onOpen} />
        : !folded && (pdf ? <FittedPage pdf={pdf} page={shown} /> : <span className="pdf-loading">Opening PDF…</span>)}
    </div>
  </>;
}

/** What a document of the workspace holds. It follows the file: when Comet saves it, and when the window is come back to. */
function DocumentBody({ kind, url, path, vault, onOpen }: { kind: DocumentKind; url: string; path: string; vault: string; onOpen?: (path?: string) => void }) {
  const place = useRef<HTMLDivElement>(null);
  const open = useRef(onOpen); open.current = onOpen;
  useEffect(() => {
    const element = place.current!;
    if (insideDocument(element)) { element.className = "comet-document"; element.textContent = `Open ${fileName(path)} to see it.`; return; }
    const shown = showDocument(element, kind, {
      text: () => readNote(vault, path),
      bytes: async () => { const answer = await fetch(url); if (!answer.ok) throw new Error("This file can't be read. It may have been moved or deleted."); return new Uint8Array(await answer.arrayBuffer()); },
      note: (into, markdown) => { const root = createRoot(into); root.render(<NoteReadOnly vault={vault} path={path} markdown={markdown} />); return () => { setTimeout(() => root.unmount()); }; },
    });
    // A link in the document starts from the document, not from the note it is shown in.
    const follow = (event: MouseEvent) => {
      const href = (event.target as Element).closest("a")?.getAttribute("href");
      if (!href) return;
      event.preventDefault(); event.stopPropagation();
      if (/^(?:https?|mailto):/i.test(href)) { openExternalWebUrl(href); return; }
      const to = resolveVaultAsset(vault, path, href.replace(/#.*$/, ""));
      if (to) open.current?.(to);
    };
    element.addEventListener("click", follow);
    const stop = onNoteWritten((written) => { if (written === path) shown.again(); });
    window.addEventListener("focus", shown.again);
    return () => { element.removeEventListener("click", follow); stop(); window.removeEventListener("focus", shown.again); shown.destroy(); };
  }, [kind, url, path, vault]);
  return <div ref={place} />;
}

/** One page, as wide as the block. */
function FittedPage({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    const element = host.current; if (!element) return;
    let active = true, own = 0;
    const fit = () => { if (active && own && element.clientWidth) setZoom(element.clientWidth / own); };
    void pdf.getPage(page).then((sheet) => { own = sheet.getViewport({ scale: 1 }).width; fit(); }).catch(() => undefined);
    const watch = new ResizeObserver(fit); watch.observe(element);
    return () => { active = false; watch.disconnect(); };
  }, [pdf, page]);
  return <div ref={host} className="note-media-page">{zoom > 0 && <Suspense fallback={null}><PdfPage document={pdf} page={page} zoom={zoom} /></Suspense>}</div>;
}

function PagesField({ written, total, onChange }: { written: string; total: number; onChange: (pages: string) => void }) {
  const [draft, setDraft] = useState(written.replace(/,/g, ", "));
  const commit = () => {
    const pages = pageNumbers(draft, total), next = pages.length === total ? "" : writePages(pages);
    setDraft(next.replace(/,/g, ", "));
    if (next !== written) onChange(next);
  };
  return <input className="note-media-pages" aria-label="Pages to show" title="The pages to show, such as 3 or 2-5, 8. Leave it empty for all of them" placeholder="All pages" value={draft}
    onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />;
}
