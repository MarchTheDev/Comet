/** A page as it looks, only to look at: small on its card among what is open, and beside the page while swiping to it. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { parseTodo } from "../../shared/ts/todo";
import { parseWhiteboard } from "../../shared/ts/whiteboard";
import { pageOf, useApp } from "./App";
import { boardBounds } from "./boards";
import type { Route } from "./nav";
import { NoteView, isMedia, pictureInWorkspace } from "./NoteView";
import { fileKind, nameOf, parentOf, shownTitle } from "./paths";
import { routeIcon, routeTitle } from "./Tabs";

/** So much of a note fills any screen. */
const ENOUGH = 6000;
/** What each file held when it was last shown so: the next time it is drawn at once, and read again behind that. */
const shownBefore = new Map<string, string>();
/** The pictures of a note by their place in the workspace; a film, music or a PDF only by its name. */
const placed = (text: string, from: string) => text.replace(/!\[([^\]\n]*)\]\(([^)\s]*)\)/g, (_, words: string, address: string) => {
  const place = pictureInWorkspace(from, address);
  return !place ? words : isMedia(place) ? `**${nameOf(place)}**` : `![${words}](/${place.split("/").map(encodeURIComponent).join("/")})`;
});
function Surface({ text }: { text: string }) {
  const board = parseWhiteboard(text), box = board && boardBounds(board);
  if (!board || !box) return null;
  return (
    <svg className="preview-board" viewBox={`${box.left - 20} ${box.top - 20} ${box.right - box.left + 40} ${box.bottom - box.top + 40}`}>
      {board.strokes.map((stroke) => <polyline key={stroke.id} points={stroke.points.map(({ x, y }) => `${x},${y}`).join(" ")} stroke={stroke.color} strokeWidth={stroke.width} />)}
      {board.items.map((item) => (
        <g key={item.id} style={{ color: item.color }}>
          {item.type === "image" && item.image ? <image href={item.image} x={item.x} y={item.y} width={item.width} height={item.height} /> : <rect className={item.type === "shape" ? "is-shape" : undefined} x={item.x} y={item.y} width={item.width} height={item.height} rx={12} />}
          {item.type === "image" ? null : <foreignObject x={item.x} y={item.y} width={item.width} height={item.height}><div className="preview-words">{item.title ? <strong>{item.title}</strong> : null}{item.type === "file" ? shownTitle(item.text) : item.text.replace(/[*_`#]/g, "")}</div></foreignObject>}
        </g>
      ))}
    </svg>
  );
}
/** Shown as far down as the page was. */
function At({ depth, className, children }: { depth: number; className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const inner = box.current?.querySelector(".scroll") ?? box.current; if (inner) inner.scrollTop = depth; });
  return <div ref={box} className={className} inert aria-hidden="true">{children}</div>;
}
export function Preview({ route, whole = false, depth = 0 }: { route: Route; /** It is the page that is gone back to: the lists of the feeds are shown as well. */ whole?: boolean; depth?: number }) {
  const { device, live, wide } = useApp();
  const file = route.kind === "file" ? route : null, kind = file ? fileKind(file.path) : null;
  const held = file ? `${file.workspace}/${file.path}` : "";
  const [text, setText] = useState<string | null>(() => shownBefore.get(held) ?? null);
  useEffect(() => {
    if (!file || !kind || !["note", "text", "todo", "whiteboard"].includes(kind)) return;
    let alive = true;
    const show = (found: string | null) => { if (found !== null) shownBefore.set(held, found); if (alive) setText(found); };
    if (live.current?.path === file.path) show(live.current.text);
    else device.read(file.workspace, file.path).then(show, () => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, file?.workspace, file?.path]);
  const load = (path: string) => device.bytes(file!.workspace, path);
  // The pages that keep nothing of their own and ask nothing of the network are simply shown.
  if (["home", "calendar", "tools", "settings", "callouts", "callout", "tool", "workspaces", "templates", ...(whole ? ["feeds", "articles"] : [])].includes(route.kind)) return <At depth={depth} className={`preview page is-${route.kind}`}>{pageOf(route)}</At>;
  let inside: ReactNode = <div className="preview-icon">{routeIcon(route)}<strong>{routeTitle(route)}</strong></div>;
  if (file && kind === "note") inside = <NoteView text={placed((text ?? "").replace(/!\[[^\]\n]*\]\(data:[^)]*\)/g, "").slice(0, ENOUGH), file.path).replace(/(?<!!)\[([^\]\n]+)\]\((?!https?:)[^)\n]*\)/g, "$1")} path={file.path} onLink={() => undefined} loadPicture={load} />;
  else if (file && kind === "image") inside = <NoteView text={`![](/${file.path.split("/").map(encodeURIComponent).join("/")})`} path={file.path} onLink={() => undefined} loadPicture={load} />;
  else if (kind === "text") inside = <pre className="note-plain">{(text ?? "").slice(0, ENOUGH)}</pre>;
  else if (kind === "todo") inside = <NoteView text={(text ? parseTodo(text)?.tasks ?? [] : []).slice(0, 20).map((task) => `- [${task.done ? "x" : " "}] ${task.text}`).join("\n")} path="" onLink={() => undefined} loadPicture={load} />;
  else if (kind === "whiteboard") inside = text ? <Surface text={text} /> : null;
  return <At depth={depth} className={wide ? "preview" : "preview is-phone"}>{kind === "note" || kind === "text" || kind === "todo" ? <><p className="note-where">{[file!.workspace, ...parentOf(file!.path).split("/").filter(Boolean)].join(" › ")}</p><p className="note-title">{shownTitle(file!.path)}</p></> : null}{inside}</At>;
}
