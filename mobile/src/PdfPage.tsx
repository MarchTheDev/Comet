/**
 * A PDF: its pages one under the other, as wide as the screen. Two fingers, or
 * two taps, make it larger. PDF.js draws it, from inside the app; only the
 * pages near the one that is read are kept drawn.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { holdPlace } from "../../shared/ts/lastPlace";
import { pageNumbers } from "../../shared/ts/noteMedia";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import PdfWorker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&inline";

/** The most a page is enlarged, and the most points it is drawn with: an iPhone has little room for large pictures. */
const MOST = 4, MOST_POINTS = 6_000_000;

function Page({ pdf, number, zoom, shape }: { pdf: PDFDocumentProxy; number: number; zoom: number; /** Its height for its width, until it has been read. */ shape: number }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false), [ratio, setRatio] = useState(shape), [failed, setFailed] = useState(false);
  useEffect(() => {
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: box.current!.closest(".scroll"), rootMargin: "100% 0px" });
    watcher.observe(box.current!);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    const sheet = canvas.current;
    if (!sheet) return;
    if (!near) { sheet.width = sheet.height = 0; return; }
    let alive = true, task: RenderTask | null = null;
    void (async () => {
      const page = await pdf.getPage(number);
      if (!alive) return;
      const plain = page.getViewport({ scale: 1 });
      setRatio(plain.height / plain.width);
      const wanted = ((box.current?.clientWidth || 360) * (window.devicePixelRatio || 1)) / plain.width;
      const viewport = page.getViewport({ scale: Math.min(wanted, Math.sqrt(MOST_POINTS / (plain.width * plain.height))) });
      // Drawn aside first: the page that is seen stays until the new one is ready.
      const aside = document.createElement("canvas");
      aside.width = Math.ceil(viewport.width); aside.height = Math.ceil(viewport.height);
      task = page.render({ canvas: aside, viewport });
      await task.promise;
      if (!alive) return;
      sheet.width = aside.width; sheet.height = aside.height;
      sheet.getContext("2d")!.drawImage(aside, 0, 0);
      aside.width = aside.height = 0;
    })().catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; task?.cancel(); };
  }, [pdf, number, zoom, near]);
  return <div ref={box} className="pdf-page" style={{ aspectRatio: `1 / ${ratio}` }}><canvas ref={canvas} role="img" aria-label={`Page ${number}`} />{failed ? <p>This page can't be shown.</p> : null}</div>;
}

export function PdfPage({ bytes, place = "", only = "", wanted, onPlace, onProblem }: { bytes: Uint8Array; /** Under what its last place is remembered; the pages in a note have none. */ place?: string; /** The pages to show, as written in a note ("2-5,8"); all of them when empty. */ only?: string; /** The page that was last asked for. */ wanted: { page: number } | null; onPlace: (page: number, of: number) => void; onProblem: (text: string) => void }) {
  const [opened, setOpened] = useState<{ pdf: PDFDocumentProxy; shape: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const view = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), now = useRef(1);
  const tell = useRef({ onPlace, onProblem }); tell.current = { onPlace, onProblem };
  useEffect(() => {
    let alive = true;
    const port = new PdfWorker();
    GlobalWorkerOptions.workerPort = port;
    const base = new URL("./pdfjs/", window.location.href).href;
    // PDF.js takes the bytes for itself, so it gets a copy.
    const task = getDocument({ data: bytes.slice(), cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`, iccUrl: `${base}iccs/`, useWorkerFetch: false, maxImageSize: 32_000_000 });
    task.promise.then(async (pdf) => {
      const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
      if (alive) { setOpened({ pdf, shape: height / width }); tell.current.onPlace(1, pdf.numPages); }
    }).catch((error: unknown) => { if (alive) tell.current.onProblem((error as Error)?.name === "PasswordException" ? "This PDF is locked with a password." : "This PDF can't be read."); });
    return () => { alive = false; void task.destroy().catch(() => undefined).finally(() => port.terminate()); };
  }, [bytes]);

  useEffect(() => { if (opened && wanted) sheet.current?.children[wanted.page - 1]?.scrollIntoView({ block: "start" }); }, [opened, wanted]);
  useLayoutEffect(() => { if (opened && place && view.current) return holdPlace(view.current, place); }, [opened, place]);
  const seen = useRef(1);
  const onScroll = () => {
    const pages = sheet.current?.children, box = view.current?.getBoundingClientRect();
    if (!opened || !pages || !box) return;
    // The page that is under the middle of the screen, looked for from the one that was.
    const middle = box.top + box.height / 2;
    let at = seen.current;
    while (at < pages.length && pages[at - 1].getBoundingClientRect().bottom < middle) at += 1;
    while (at > 1 && pages[at - 1].getBoundingClientRect().top > middle) at -= 1;
    if (at !== seen.current) { seen.current = at; tell.current.onPlace(at, opened.pdf.numPages); }
  };

  // --- larger and smaller: what is under the fingers stays there ----------------------------------------------------------
  const held = useRef<{ x: number; y: number; toX: number; toY: number } | null>(null);
  const zoomTo = useCallback((next: number, x: number, y: number, toX = x, toY = y) => {
    const box = sheet.current?.getBoundingClientRect(), kept = Math.max(1, Math.min(MOST, next));
    if (!box) return;
    if (sheet.current) sheet.current.style.transform = "";
    held.current = { x: (x - box.left) / box.width, y: (y - box.top) / box.height, toX, toY };
    if (kept === now.current) { held.current = null; return; }
    now.current = kept; setZoom(kept);
  }, []);
  useLayoutEffect(() => {
    const point = held.current, box = sheet.current?.getBoundingClientRect();
    held.current = null;
    if (!point || !box || !view.current) return;
    view.current.scrollLeft += box.left + point.x * box.width - point.toX;
    view.current.scrollTop += box.top + point.y * box.height - point.toY;
  }, [zoom]);
  useEffect(() => {
    const element = view.current;
    if (!element || !opened) return;
    let from: { x: number; y: number; span: number } | null = null, scale = 1, at = { x: 0, y: 0 }, tap = { x: 0, y: 0, time: -1e9 };
    const middle = ([a, b]: TouchList | Touch[]) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 });
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      from = middle(event.touches); at = from; scale = 1; tap.time = -1e9;
      const box = sheet.current!.getBoundingClientRect();
      sheet.current!.style.transformOrigin = `${from.x - box.left}px ${from.y - box.top}px`;
    };
    const move = (event: TouchEvent) => {
      if (!from || event.touches.length !== 2) return;
      event.preventDefault();
      const next = middle(event.touches), wanted = (now.current * next.span) / from.span, kept = Math.max(1, Math.min(MOST, wanted));
      at = next;
      // Past its least and its most it gives a little, and no more.
      scale = (kept * (wanted / kept) ** 0.25) / now.current;
      sheet.current!.style.transform = `translate(${at.x - from.x}px, ${at.y - from.y}px) scale(${scale})`;
    };
    const end = (event: TouchEvent) => {
      if (from) { const was = from; from = null; sheet.current!.style.transform = ""; zoomTo(now.current * scale, was.x, was.y, at.x, at.y); return; }
      const touch = event.changedTouches[0];
      if (event.type !== "touchend" || !touch) return;
      const twice = event.timeStamp - tap.time < 300 && Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) < 30;
      tap = { x: touch.clientX, y: touch.clientY, time: twice ? -1e9 : event.timeStamp };
      if (twice) { event.preventDefault(); zoomTo(now.current > 1 ? 1 : 2, touch.clientX, touch.clientY); }
    };
    element.addEventListener("touchstart", start, { passive: true }); element.addEventListener("touchmove", move, { passive: false });
    element.addEventListener("touchend", end); element.addEventListener("touchcancel", end);
    return () => { element.removeEventListener("touchstart", start); element.removeEventListener("touchmove", move); element.removeEventListener("touchend", end); element.removeEventListener("touchcancel", end); };
  }, [opened, zoomTo]);

  return (
    <div ref={view} className="scroll pdf" onScroll={onScroll}>
      {opened ? <div ref={sheet} className="pdf-pages" style={{ "--zoom": zoom } as React.CSSProperties}>{pageNumbers(only, opened.pdf.numPages).map((number) => <Page key={number} pdf={opened.pdf} number={number} zoom={zoom} shape={opened.shape} />)}</div> : <p className="notice" role="status">Opening the PDF…</p>}
    </div>
  );
}
