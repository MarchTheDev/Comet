/**
 * What can be put into a note or on a surface from the device: photos, one
 * just taken, a page scanned with the camera, a drawing, or a file. Pictures
 * are kept in the note itself, as Comet on a computer keeps them, and made
 * small enough for that first.
 */
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { strokeOutline, type WhiteboardStrokePoint } from "../../shared/ts/whiteboard";
import { useApp } from "./App";
import { Icon, More as Art } from "./icons";
import { slide, useLeaving } from "./motion";
import { flatten, whiten, type Point } from "./scan";
import { ChoiceSheet, useOver, type Choice } from "./ui";

/** The longest side of a picture kept in a note, in pixels. */
const MOST = 1600;
const canvasOf = (width: number, height: number) => { const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height)); return canvas; };
async function photoOf(file: Blob, most: number): Promise<HTMLCanvasElement> {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const scale = Math.min(1, most / Math.max(image.naturalWidth, image.naturalHeight)), canvas = canvasOf(image.naturalWidth * scale, image.naturalHeight * scale);
    const pen = canvas.getContext("2d")!;
    // What is see-through would come out black.
    pen.fillStyle = "#fff"; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch { throw new Error("That picture can't be read."); } finally { URL.revokeObjectURL(address); }
}
const nameOf = (file: File) => file.name.replace(/\.[^.]+$/, "").replace(/[[\]()]/g, " ");

/** Something that takes the whole screen until it is done, with what to do at its top. */
function Over({ title, action, onDone, onClose, ready = true, children }: { title: string; action: string; onDone: () => void; onClose: () => void; ready?: boolean; children: ReactNode }) {
  useOver(onClose);
  const all = useRef<HTMLDivElement>(null);
  useLeaving(all, (copy) => slide(copy, { transform: "translateY(100%)" }));
  return createPortal(
    <div ref={all} className="over" role="dialog" aria-modal="true" aria-label={title}>
      <header className="over-head"><button type="button" className="text-button" onClick={onClose}>Cancel</button><h2>{title}</h2><button type="button" className="text-button is-strong" disabled={!ready} onClick={onDone}>{action}</button></header>
      {children}
    </div>,
    document.querySelector(".app") ?? document.body,
  );
}

function ScanSheet({ photo, onDone, onClose }: { photo: HTMLCanvasElement; onDone: (picture: string) => void; onClose: () => void }) {
  const { width, height } = photo;
  const [corners, setCorners] = useState<Point[]>(() => [[0.08, 0.08], [0.92, 0.08], [0.92, 0.92], [0.08, 0.92]].map(([x, y]) => ({ x: x * width, y: y * height })));
  const [plain, setPlain] = useState(true), [busy, setBusy] = useState(false);
  const page = useRef<SVGSVGElement>(null);
  const [address] = useState(() => photo.toDataURL("image/jpeg", 0.8));
  const drag = (index: number) => (event: React.PointerEvent<SVGCircleElement>) => {
    if (event.type === "pointerdown") { event.currentTarget.setPointerCapture(event.pointerId); return; }
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = page.current!.getBoundingClientRect();
    const at = { x: Math.max(0, Math.min(width, ((event.clientX - box.left) / box.width) * width)), y: Math.max(0, Math.min(height, ((event.clientY - box.top) / box.height) * height)) };
    setCorners((before) => before.map((corner, other) => (other === index ? at : corner)));
  };
  const done = () => {
    setBusy(true);
    // The page says that it is busy before it is.
    setTimeout(() => {
      const flat = flatten(photo.getContext("2d")!.getImageData(0, 0, width, height), corners, MOST), made = plain ? whiten(flat) : flat;
      const canvas = canvasOf(made.width, made.height), image = canvas.getContext("2d")!.createImageData(made.width, made.height);
      image.data.set(made.data); canvas.getContext("2d")!.putImageData(image, 0, 0);
      onDone(canvas.toDataURL("image/jpeg", 0.8));
    }, 30);
  };
  const size = Math.max(width, height);
  return (
    <Over title="Scan" action={busy ? "One moment…" : "Use"} ready={!busy} onDone={done} onClose={onClose}>
      <div className="scan">
        <svg ref={page} viewBox={`0 0 ${width} ${height}`} style={{ aspectRatio: `${width} / ${height}` }}>
          <image href={address} width={width} height={height} />
          <polygon points={corners.map(({ x, y }) => `${x},${y}`).join(" ")} />
          {corners.map(({ x, y }, index) => <circle key={index} cx={x} cy={y} r={size * 0.035} onPointerDown={drag(index)} onPointerMove={drag(index)} />)}
        </svg>
      </div>
      <p className="over-hint">Pull the four points to the corners of the page.</p>
      <div className="over-tools"><div className="segments" role="group" aria-label="Colours">{[true, false].map((on) => <button key={String(on)} type="button" className={plain === on ? "segment is-on" : "segment"} aria-pressed={plain === on} onClick={() => setPlain(on)}>{on ? "Black and white" : "Colour"}</button>)}</div></div>
    </Over>
  );
}

const INKS = ["#25394a", "#c43f41", "#e07a2f", "#3f8f5f", "#3f7fc0", "#8b62c9"] as const;
interface Line { color: string; width: number; points: WhiteboardStrokePoint[] }
const outline = (line: Line) => strokeOutline({ width: line.width, points: line.points.map((point) => ({ ...point, p: point.p ?? 0.5 })) }) ?? "";
/** The strokes as a picture, no larger than what was drawn, on white. */
function pictureOf(lines: readonly Line[]): string {
  const all = lines.flatMap((line) => line.points), edge = 24, left = Math.min(...all.map(({ x }) => x)) - edge, top = Math.min(...all.map(({ y }) => y)) - edge;
  const width = Math.max(...all.map(({ x }) => x)) + edge - left, height = Math.max(...all.map(({ y }) => y)) + edge - top, scale = Math.min(2, MOST / Math.max(width, height)), canvas = canvasOf(width * scale, height * scale), pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff"; pen.fillRect(0, 0, canvas.width, canvas.height); pen.scale(scale, scale); pen.translate(-left, -top);
  for (const line of lines) { pen.fillStyle = line.color; pen.fill(new Path2D(outline(line))); }
  return canvas.toDataURL("image/png");
}
function DrawSheet({ onDone, onClose }: { onDone: (picture: string) => void; onClose: () => void }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [color, setColor] = useState<string>(INKS[0]), [thick, setThick] = useState(4);
  const page = useRef<SVGSVGElement>(null), held = useRef<number | null>(null), pencil = useRef(false);
  const at = (event: { clientX: number; clientY: number; pressure: number; pointerType: string }): WhiteboardStrokePoint => { const box = page.current!.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top, ...(event.pointerType === "pen" ? { p: event.pressure } : {}) }; };
  const down = (event: React.PointerEvent) => {
    if (event.pointerType === "pen") pencil.current = true;
    // Once there is a pencil, the hand that rests on the page leaves no marks.
    else if (pencil.current && event.pointerType === "touch") return;
    if (held.current !== null) return;
    held.current = event.pointerId; page.current?.setPointerCapture?.(event.pointerId);
    const first = at(event);
    setLines((before) => [...before, { color, width: thick, points: [first] }]);
  };
  const move = (event: React.PointerEvent) => {
    if (held.current !== event.pointerId) return;
    const all = event.nativeEvent.getCoalescedEvents?.() ?? [], next = (all.length ? all : [event.nativeEvent]).map(at);
    setLines((before) => [...before.slice(0, -1), { ...before[before.length - 1], points: [...before[before.length - 1].points, ...next] }]);
  };
  const up = (event: React.PointerEvent) => { if (held.current === event.pointerId) held.current = null; };
  return (
    <Over title="Drawing" action="Insert" ready={lines.length > 0} onDone={() => onDone(pictureOf(lines))} onClose={onClose}>
      <svg ref={page} className="draw" role="img" aria-label="The page to draw on" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {lines.map((line, index) => <path key={index} d={outline(line)} fill={line.color} />)}
      </svg>
      <div className="over-tools">
        <div className="board-bar">
          {INKS.map((ink) => <button key={ink} type="button" className={ink === color ? "ink is-on" : "ink"} style={{ background: ink }} aria-label={`Ink ${ink}`} aria-pressed={ink === color} onClick={() => setColor(ink)} />)}
          <span className="bar-line" />
          {[2, 4, 9].map((width) => <button key={width} type="button" className={width === thick ? "nib is-on" : "nib"} aria-label={width === 2 ? "Thin" : width === 4 ? "Medium" : "Thick"} aria-pressed={width === thick} onClick={() => setThick(width)}><i style={{ width: width + 1, height: width + 1 }} /></button>)}
          <button type="button" className="bar-button" aria-label="Undo the last line" disabled={!lines.length} onClick={() => setLines((before) => before.slice(0, -1))}>{Art.undo()}</button>
        </div>
      </div>
    </Over>
  );
}

/** The menu of what can be put in, and everything that follows from it. `file` is left out where only pictures fit. */
export function useAttach({ picture, file }: { picture: (address: string, name: string) => void; file?: (file: File) => void }): { open: () => void; element: ReactNode } {
  const app = useApp();
  const [shown, setShown] = useState<"menu" | "draw" | { photo: HTMLCanvasElement } | null>(null);
  const inputs = { photos: useRef<HTMLInputElement>(null), camera: useRef<HTMLInputElement>(null), scan: useRef<HTMLInputElement>(null), files: useRef<HTMLInputElement>(null) };
  const take = (what: keyof typeof inputs) => async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    try {
      for (const one of files) {
        if (what === "scan") setShown({ photo: await photoOf(one, 2400) });
        else if ((what === "files" || what === "photos") && file && !/^image\/(png|jpe?g|gif|webp|hei[cf])$/i.test(one.type)) file(one);
        else picture((await photoOf(one, MOST)).toDataURL("image/jpeg", 0.8), what === "camera" ? "Photo" : nameOf(one));
      }
    } catch (error) { app.say(error instanceof Error ? error.message : "That couldn't be put in."); }
  };
  const pick = (label: string, icon: ReactNode, what: keyof typeof inputs): Choice => ({ label, icon, run: () => inputs[what].current?.click() });
  const input = (what: keyof typeof inputs, more: React.InputHTMLAttributes<HTMLInputElement>) => <input ref={inputs[what]} type="file" hidden data-attach={what} onChange={(event) => void take(what)(event)} {...more} />;
  return {
    open: () => setShown("menu"),
    element: (
      <>
        {input("photos", { accept: file ? "image/*,video/*" : "image/*", multiple: true })}{input("camera", { accept: "image/*", capture: "environment" })}{input("scan", { accept: "image/*", capture: "environment" })}{file ? input("files", { multiple: true }) : null}
        {shown === "menu" ? (
          <ChoiceSheet title="Put in" onClose={() => setShown(null)} choices={[
            pick(file ? "Photos and videos" : "Photos", Icon.image(), "photos"), pick("Take a photo", Art.camera(), "camera"), pick("Scan a page", Art.scan(), "scan"),
            ...(file ? [{ label: "Drawing", icon: Art.pen(), apart: true, run: () => setShown("draw") }, pick("File", Icon.file(), "files")] : []),
          ]} />
        ) : null}
        {shown === "draw" ? <DrawSheet onClose={() => setShown(null)} onDone={(address) => { setShown(null); picture(address, "Drawing"); }} /> : null}
        {shown && typeof shown === "object" ? <ScanSheet photo={shown.photo} onClose={() => setShown(null)} onDone={(address) => { setShown(null); picture(address, "Scan"); }} /> : null}
      </>
    ),
  };
}
