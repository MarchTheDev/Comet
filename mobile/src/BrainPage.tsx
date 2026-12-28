/** A whole workspace at once: a map of its notes and the links between them. */
import { useEffect, useMemo, useState } from "react";
import { useApp } from "./App";
import { workspaceMap } from "./graph";
import { useEntries } from "./marks";
import { fileKind } from "./paths";
import { Header } from "./ui";
import { ZOOM_MOST, useZoomView } from "./zoomView";

/** How many notes are read to find the links between them. */
const READ_MOST = 300;
const isFile = (kind: string) => kind !== "workspace" && kind !== "folder";

export function BrainPage({ workspace }: { workspace: string }) {
  const app = useApp();
  const { device } = app;
  const entries = useEntries(workspace);
  const [texts, setTexts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!entries) return;
    let alive = true;
    const notes = entries.filter((entry) => !entry.dir && fileKind(entry.path) === "note").slice(0, READ_MOST);
    (async () => {
      const found: Record<string, string> = {};
      for (let at = 0; at < notes.length && alive; at += 12) await Promise.all(notes.slice(at, at + 12).map((note) => device.read(workspace, note.path).then((text) => { if (text !== null) found[note.path] = text; }, () => undefined)));
      if (alive) setTexts(found);
    })();
    return () => { alive = false; };
  }, [device, workspace, entries]);
  const map = useMemo(() => (entries ? workspaceMap(workspace, entries, texts) : null), [workspace, entries, texts]);
  // The map is laid out around its middle; on the page its top left corner is the corner of the surface.
  const bounds = useMemo(() => (map ? { left: 0, top: 0, right: map.right - map.left, bottom: map.bottom - map.top } : null), [map]);
  const { view, zoom, now, room, zoomTo, fit, least } = useZoomView(bounds, map !== null, 0.12);
  const [chosen, setChosen] = useState<string | null>(null);
  const linked = useMemo(() => { const near = new Set<string>(); if (map && chosen !== null) for (const edge of map.edges) { if (edge.from === chosen) near.add(edge.to); if (edge.to === chosen) near.add(edge.from); } return near; }, [map, chosen]);
  const links = map?.edges.filter((edge) => edge.kind === "link").length ?? 0;
  const width = Math.max(bounds?.right ?? 0, room.width / zoom), height = Math.max(bounds?.bottom ?? 0, room.height / zoom);
  const dx = map ? -map.left + Math.max(0, (width - (bounds?.right ?? 0)) / 2) : 0, dy = map ? -map.top + Math.max(0, (height - (bounds?.bottom ?? 0)) / 2) : 0;
  const at = new Map((map?.nodes ?? []).map((node) => [node.path, node]));
  const node = chosen !== null ? at.get(chosen) : undefined;
  
  return (
    <>
      <Header title="Brain" subtitle={workspace} />
      <div className="board-view brain-view" ref={view} onClick={(event) => { if (!(event.target instanceof Element && event.target.closest(".brain-node"))) setChosen(null); }}>
        {map ? (
          <div className="board-space" style={{ width: width * zoom, height: height * zoom }}>
            <div className="board-layer" style={{ width, height, transform: `scale(${zoom})` }}>
              <svg className="board-lines" width={width} height={height} aria-hidden="true">
                {map.edges.map((edge) => {
                  const from = at.get(edge.from), to = at.get(edge.to);
                  if (!from || !to) return null;
                  const lit = chosen !== null && (edge.from === chosen || edge.to === chosen);
                  return <line key={`${edge.kind}\n${edge.from}\n${edge.to}`} x1={from.x + dx} y1={from.y + dy} x2={to.x + dx} y2={to.y + dy} className={`brain-edge is-${edge.kind}${lit ? " is-lit" : ""}`} />;
                })}
              </svg>
              {map.nodes.map((point) => (
                <button key={point.path} type="button" className={`brain-node is-${point.kind}${chosen === point.path ? " is-chosen" : ""}${chosen !== null && chosen !== point.path && !linked.has(point.path) ? " is-far" : ""}`} style={{ left: point.x + dx, top: point.y + dy }}
                  aria-label={point.title} aria-pressed={chosen === point.path} onClick={() => { if (chosen === point.path && isFile(point.kind)) app.open({ kind: "file", workspace, path: point.path }); else setChosen(point.path); }}>
                  <i />
                  <span>{point.title}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <div className="board-zoom" role="group" aria-label="Size of the map">
        <button type="button" aria-label="Smaller" disabled={zoom <= least} onClick={() => zoomTo(now.current / 1.25)}>−</button>
        <button type="button" aria-label="Show the whole map" onClick={fit}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Larger" disabled={zoom >= ZOOM_MOST} onClick={() => zoomTo(now.current * 1.25)}>+</button>
      </div>
      {node ? (
        <div className="board-tools"><div className="board-bar" role="toolbar" aria-label={node.title}>
          <span className="board-bar-name">{node.title}<small>{linked.size === 1 ? "Joined to 1 other" : `Joined to ${linked.size} others`}</small></span>
          {isFile(node.kind) ? <button type="button" className="button is-main" onClick={() => app.open({ kind: "file", workspace, path: node.path })}>Open</button> : null}
        </div></div>
      ) : null}
      <p className="map-line">{map ? `${map.nodes.length - 1} ${map.nodes.length === 2 ? "item" : "items"}, ${links} ${links === 1 ? "link" : "links"} between notes${map.leftOut ? `, ${map.leftOut} more not shown` : ""}` : ""}</p>
    </>
  );
}
