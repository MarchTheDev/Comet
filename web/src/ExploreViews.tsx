import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, GitBranch, Maximize2, Minimize2, Minus, Network, Plus, RotateCcw } from "lucide-react";
import { FileIcon } from "./FileIcon";
import { graphEdges, graphPositionWithoutOverlap, graphRepulsion } from "./utils/graph";
import { isStandaloneTextInput, UndoHistory, undoRedoKey } from "./utils/undoHistory";
import { displayEntryName, isMarkdown, isPathInside, normalizePath, noteTitle, parentPath, type Entry, type TreeNode } from "./utils/vault";
import { readNote } from "./utils/vaultBridge";
import { motionAllowed, useGlidingPoints } from "./utils/useGlide";
import { useFullScreen } from "./utils/useFullScreen";

/** How long a branch takes to fold away before it is removed. */
const FOLD_MS = 200;

interface Common { vault: string; name: string; onOpen: (entry: Entry) => void; selectedPaths: Set<string>; onActivate: (event: React.MouseEvent, entry: Entry, order: string[]) => void; onClearSelection: () => void; onContext?: (event: React.MouseEvent, entry: Entry) => void }

interface TreeMapProps extends Common {
  tree: TreeNode[];
  dropIndicator: { path: string; position: "before" | "after" | "into" } | null;
  dropGroup: string;
  onDragStart: (event: DragEvent, entry: Entry) => void;
  onDragOverNode: (event: DragEvent, entry: TreeNode) => void;
  onDropNode: (event: DragEvent, entry: TreeNode) => void;
  onDragOverRoot: (event: DragEvent) => void;
  onDropRoot: (event: DragEvent) => void;
}

/** A branching workspace map with safe, shared vault drag-and-drop. */
export function TreeExplore({ tree, name, vault, selectedPaths, onActivate, onContext, dropIndicator, dropGroup, onDragStart, onDragOverNode, onDropNode, onDragOverRoot, onDropRoot }: TreeMapProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [rootOpen, setRootOpen] = useState(false);
  const [height, setHeight] = useState(340);
  const content = useRef<HTMLDivElement>(null);
  const previousRects = useRef(new Map<string, { x: number; y: number }>());
  const ordered = useMemo(() => { const result: string[] = []; const walk = (nodes: TreeNode[]) => { for (const node of nodes) { result.push(node.path); if (node.kind === "folder" && expanded.has(node.path)) walk(node.children); } }; if (rootOpen) walk(tree); return result; }, [tree, expanded, rootOpen]);
  // Branches that are folding away: still drawn, fading towards their folder,
  // and removed when that has played. "" stands for the workspace itself.
  const [closing, setClosing] = useState<Set<string>>(() => new Set());
  const closeTimer = useRef<number | null>(null);
  const [fullScreen, toggleFullScreen] = useFullScreen("panel");
  useEffect(() => () => { if (closeTimer.current !== null) window.clearTimeout(closeTimer.current); }, []);
  const foldAway = (paths: string[], finish: () => void) => {
    if (closeTimer.current !== null) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
    if (!motionAllowed() || !paths.length) { setClosing(new Set()); finish(); return; }
    setClosing(new Set(paths));
    closeTimer.current = window.setTimeout(() => { closeTimer.current = null; setClosing(new Set()); finish(); }, FOLD_MS);
  };
  const toggle = (path: string) => {
    if (closing.size) return;
    if (!expanded.has(path)) { setExpanded((previous) => new Set(previous).add(path)); return; }
    foldAway([path], () => setExpanded((previous) => { const next = new Set(previous); next.delete(path); return next; }));
  };
  const toggleRoot = () => {
    if (closing.size) return;
    if (!rootOpen) setRootOpen(true);
    else foldAway([""], () => setRootOpen(false));
  };
  // Every folder at once: the whole workspace laid open, or folded back to its root.
  const allFolders = useMemo(() => { const result: string[] = []; const walk = (nodes: TreeNode[]) => { for (const node of nodes) if (node.kind === "folder") { result.push(node.path); walk(node.children); } }; walk(tree); return result; }, [tree]);
  const allOpen = rootOpen && allFolders.every((path) => expanded.has(path));
  const allClosed = (!rootOpen && expanded.size === 0) || closing.size > 0;
  const expandAll = () => { setRootOpen(true); setExpanded(new Set(allFolders)); };
  // Everything folds at once, the deepest branches into their folders and those into the root.
  const collapseAll = () => foldAway([...(rootOpen ? [""] : []), ...expanded], () => { setRootOpen(false); setExpanded(new Set()); });
  // Animate the viewport's actual measured height rather than jumping between
  // auto heights. Reduced-motion users get immediate changes.
  useLayoutEffect(() => {
    const element = content.current; if (!element) return;
    const measure = () => setHeight(Math.max(340, element.offsetHeight + 48));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // FLIP existing nodes into their new positions as neighboring branches open.
  useLayoutEffect(() => {
    const element = content.current; if (!element) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const origin = element.getBoundingClientRect(), scale = element.offsetWidth ? origin.width / element.offsetWidth || 1 : 1;
    const next = new Map<string, { x: number; y: number }>();
    for (const node of element.querySelectorAll<HTMLElement>("[data-map-path]")) {
      node.getAnimations?.().forEach((animation) => animation.cancel());
      const rect = node.getBoundingClientRect(), key = node.dataset.mapPath!;
      const point = { x: (rect.left - origin.left) / scale, y: (rect.top - origin.top) / scale };
      const old = previousRects.current.get(key); next.set(key, point);
      if (!reduce && old && node.animate && (Math.abs(old.x - point.x) > 1 || Math.abs(old.y - point.y) > 1)) node.animate([{ transform: `translate(${old.x - point.x}px, ${old.y - point.y}px)` }, { transform: "translate(0, 0)" }], { duration: 220, easing: "ease-out" });
    }
    previousRects.current = next;
  }, [expanded, rootOpen, tree]);
  const branch = (nodes: TreeNode[], owner: string): React.ReactNode => <ul className={`tree-map-children${closing.has(owner) ? " is-closing" : ""}`}>{nodes.map((node) => {
    const indicator = dropIndicator?.path === node.path ? dropIndicator.position : undefined;
    return <li className={`tree-map-branch${node.kind === "folder" && dropGroup === node.path ? " drop-group" : ""}`} key={node.path}>
      <button type="button" draggable data-map-path={node.path} data-tree-path={node.path} data-drop-folder={node.kind === "folder" ? node.path : undefined} className={`tree-map-node${selectedPaths.has(node.path) ? " multi-selected" : ""}${indicator && indicator !== "into" ? ` drop-${indicator}` : ""}`} aria-expanded={node.kind === "folder" ? expanded.has(node.path) : undefined} aria-pressed={node.kind === "file" ? selectedPaths.has(node.path) : undefined} onDragStart={(event) => { event.stopPropagation(); onDragStart(event, node); }} onDragOver={(event) => onDragOverNode(event, node)} onDrop={(event) => onDropNode(event, node)} onContextMenu={(event) => onContext?.(event, node)} onClick={(event) => { if (node.kind === "folder" && !event.ctrlKey && !event.metaKey && !event.shiftKey) toggle(node.path); else onActivate(event, node, ordered); }}>
        <span className={`tree-map-dot ${node.kind}`} aria-hidden="true" /><span className={`tree-map-icon ${node.kind === "folder" ? "folder" : "file"}`}><FileIcon entry={node} size={17} expanded={expanded.has(node.path)} /></span><span className="tree-map-name">{node.kind === "folder" ? node.name : isMarkdown(node.path) ? noteTitle(node.name) : displayEntryName(node.name)}</span>{node.kind === "folder" && <><small>{node.children.length}</small>{expanded.has(node.path) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</>}
      </button>{node.kind === "folder" && expanded.has(node.path) && (node.children.length ? branch(node.children, node.path) : <p className={`tree-map-empty${closing.has(node.path) ? " is-closing" : ""}`}>Empty folder</p>)}
    </li>;
  })}</ul>;
  const fullScreenButton = <button type="button" className={`full-screen-btn${fullScreen ? " active" : ""}`} aria-pressed={fullScreen} aria-label={fullScreen ? "Leave full screen" : "Full screen"} title={fullScreen ? "Leave full screen (Esc)" : "Full screen"} onClick={toggleFullScreen}>{fullScreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}{fullScreen ? "Exit full screen" : "Full screen"}</button>;
  return <section className={`explore-card tree-map-card can-full-screen${fullScreen ? " is-full-screen" : ""}`} aria-labelledby="tree-title"><div className="explore-heading"><span className="explore-heading-icon"><GitBranch size={20} /></span><div><span className="section-eyebrow">EXPLORE YOUR SPACE</span><h2 id="tree-title">Tree view</h2><p>Open a branch to explore. Drag an item onto a folder to move it, or between siblings to reorder.</p></div>
      <div className="explore-fold-actions" role="group" aria-label="Open or close every folder"><button type="button" disabled={allOpen} onClick={expandAll} title="Open every folder"><ChevronsUpDown size={14} />Expand all</button><button type="button" disabled={allClosed} onClick={collapseAll} title="Close every folder"><ChevronsDownUp size={14} />Collapse all</button>{fullScreenButton}</div></div>
    <div className={`tree-map${dropGroup === vault ? " drop-group" : ""}`} data-map-root={vault} style={fullScreen ? undefined : { height }} onDragOver={onDragOverRoot} onDrop={onDropRoot}>
      <div className="tree-map-content" ref={content}><button type="button" className="tree-map-node tree-map-root" data-map-path={vault} aria-expanded={rootOpen} onClick={toggleRoot}><span className="tree-map-dot root" /><span className="tree-map-name">{name}</span><small>{tree.length} items</small>{rootOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>{rootOpen && (tree.length ? branch(tree, "") : <p className={`tree-map-empty${closing.has("") ? " is-closing" : ""}`}>Your workspace is empty.</p>)}</div>
    </div>
  </section>;
}

type Point = { x: number; y: number };
interface Positioned extends Point { entry: Entry }
const graphKey = (vault: string) => `comet:graph-layout:v1:${encodeURIComponent(normalizePath(vault))}`;
function readPositions(vault: string): Record<string, Point> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(graphKey(vault)) || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([path, point]) => isPathInside(path, vault) && point && typeof point === "object" && Number.isFinite((point as Point).x) && Number.isFinite((point as Point).y) && Math.abs((point as Point).x) < 100_000 && Math.abs((point as Point).y) < 100_000).slice(0, 1000)) as Record<string, Point>;
  } catch { return {}; }
}

export function BrainExplore({ vault, name, entries, onOpen, onActivate, onContext, selectedPaths, onClearSelection }: Common & { entries: Entry[] }) {
  const [contents, setContents] = useState<Record<string, string>>({});
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState(() => typeof window !== "undefined" && window.innerWidth <= 600 ? 1.3 : 1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [positions, setPositions] = useState<Record<string, Point>>(() => readPositions(vault));
  // Saved user moves and transient positions are intentionally separate. A
  // drag may freeze visible defaults for the gesture, but never writes them.
  const persistedPositions = useRef<Record<string, Point> | null>(null);
  if (!persistedPositions.current) persistedPositions.current = readPositions(vault);
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const graphHistory = useRef(new UndoHistory<{ persisted: Record<string, Point>; positions: Record<string, Point> }>(60, 0));
  useEffect(() => { graphHistory.current.clear(); }, [vault]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = undoRedoKey(event);
      if (!action || isStandaloneTextInput(event.target)) return;
      const currentSnap = {
        persisted: { ...(persistedPositions.current ?? {}) },
        positions: { ...positionsRef.current },
      };
      const target = action === "undo" ? graphHistory.current.undo(currentSnap) : graphHistory.current.redo(currentSnap);
      if (!target) return;
      persistedPositions.current = target.persisted;
      setPositions(target.positions);
      try {
        if (Object.keys(target.persisted).length > 0) localStorage.setItem(graphKey(vault), JSON.stringify(target.persisted));
        else localStorage.removeItem(graphKey(vault));
      } catch { /* layout is optional */ }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [vault]);
  // Folders that are closing: what is inside them is drawn gliding back into
  // the folder and fading, and only then taken out of the graph.
  const [folding, setFolding] = useState<Set<string>>(() => new Set());
  const foldTimer = useRef<number | null>(null);
  const [fullScreen, toggleFullScreen] = useFullScreen("panel");
  useEffect(() => () => { if (foldTimer.current !== null) window.clearTimeout(foldTimer.current); }, []);
  const foldThen = (keys: string[], finish: () => void) => {
    if (foldTimer.current !== null) { window.clearTimeout(foldTimer.current); foldTimer.current = null; }
    if (!motionAllowed() || !keys.length) { setFolding(new Set()); finish(); return; }
    setFolding(new Set(keys));
    foldTimer.current = window.setTimeout(() => { foldTimer.current = null; setFolding(new Set()); finish(); }, 280);
  };
  const toggleFolder = (path: string) => {
    if (folding.size) return;
    const key = normalizePath(path);
    if (expandedFolders.has(key)) { foldThen([key], () => closeFolder(key)); return; }
    setExpandedFolders((previous) => new Set(previous).add(key));
  };
  const closeFolder = (key: string) => {
    if (expandedFolders.has(key)) setPositions((previous) => Object.fromEntries(Object.entries(previous).filter(([item]) => item === key || !isPathInside(item, key) || !!persistedPositions.current?.[item])));
    setExpandedFolders((previous) => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  };
  const folderKeys = useMemo(() => entries.filter((entry) => entry.kind === "folder").map((entry) => normalizePath(entry.path)), [entries]);
  const allFoldersOpen = folderKeys.length > 0 && folderKeys.every((key) => expandedFolders.has(key));
  const expandAllFolders = () => setExpandedFolders(new Set(folderKeys));
  const collapseAllFolders = () => { if (!folding.size) foldThen([...expandedFolders], collapseAllNow); };
  const collapseAllNow = () => {
    // As when one folder is closed: places the graph worked out for itself are
    // forgotten, places the user chose are kept.
    setPositions((previous) => Object.fromEntries(Object.entries(previous).filter(([item]) => !!persistedPositions.current?.[item])));
    setExpandedFolders(new Set());
  };
  const [repelled, setRepelled] = useState<Record<string, Point>>({});
  const repulsionCurrent = useRef<Record<string, Point>>({}), repulsionTarget = useRef<Record<string, Point>>({}), repulsionFrame = useRef<number | null>(null), dragCleanup = useRef<(() => void) | null>(null);
  const animateRepulsion = () => {
    const target = repulsionTarget.current, current = repulsionCurrent.current, next: Record<string, Point> = {}; let moving = false;
    for (const key of new Set([...Object.keys(current), ...Object.keys(target)])) {
      const from = current[key] ?? { x: 0, y: 0 }, to = target[key] ?? { x: 0, y: 0 };
      const point = { x: from.x + (to.x - from.x) * .25, y: from.y + (to.y - from.y) * .25 };
      if (Math.hypot(point.x - to.x, point.y - to.y) > .3) moving = true;
      else { point.x = to.x; point.y = to.y; }
      if (Math.abs(point.x) > .01 || Math.abs(point.y) > .01) next[key] = point;
    }
    repulsionCurrent.current = next; setRepelled(next);
    repulsionFrame.current = moving ? window.requestAnimationFrame(animateRepulsion) : null;
  };
  const pushNeighbors = (targets: Record<string, Point>) => {
    repulsionTarget.current = targets;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      if (repulsionFrame.current !== null) window.cancelAnimationFrame(repulsionFrame.current);
      repulsionFrame.current = null; repulsionCurrent.current = targets; setRepelled(targets); return;
    }
    if (repulsionFrame.current === null) repulsionFrame.current = window.requestAnimationFrame(animateRepulsion);
  };
  useEffect(() => () => { dragCleanup.current?.(); if (repulsionFrame.current !== null) window.cancelAnimationFrame(repulsionFrame.current); }, []);
  const [dragging, setDragging] = useState(false);
  const [resetLayout, setResetLayout] = useState(false), [layoutError, setLayoutError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "notes">("all");
  const svg = useRef<SVGSVGElement>(null);
  const suppressClick = useRef(false);
  const notes = useMemo(() => entries.filter((entry) => entry.kind === "file" && isMarkdown(entry.path)), [entries]);
  useEffect(() => {
    let cancelled = false;
    setContents({}); setLoading(true);
    // Read only Markdown, with bounded concurrency and count. Binary files are
    // never decoded. The native reader enforces a 16 MB per-file limit.
    const pending = notes.slice(0, 120); const collected: Record<string, string> = {}; let index = 0;
    const worker = async () => {
      while (!cancelled) {
        const item = pending[index++]; if (!item) break;
        try { const content = await readNote(vault, item.path); if (!content.includes("\0") && !/^data:[^,\s]*;base64,/i.test(content)) collected[item.path] = content.slice(0, 256 * 1024); } catch { /* inaccessible notes are left unlinked */ }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker)).then(() => { if (!cancelled) { setContents(collected); setLoading(false); } });
    return () => { cancelled = true; };
  }, [notes, vault]);
  const filtered = useMemo(() => {
    const search = query.toLowerCase().trim(), root = normalizePath(vault);
    return entries.filter((entry) => {
      if (filter === "notes" && !(entry.kind === "file" && isMarkdown(entry.path))) return false;
      if (search && !entry.name.toLowerCase().includes(search)) return false;
      // Search and notes-only mode can find items inside collapsed folders.
      if (search || filter === "notes") return true;
      let parent = normalizePath(parentPath(entry.path));
      while (parent && parent !== root) {
        if (!expandedFolders.has(parent)) return false;
        const next = normalizePath(parentPath(parent)); if (next === parent) return false; parent = next;
      }
      return parent === root;
    }).slice(0, 150);
  }, [entries, filter, query, expandedFolders, vault]);
  const positioned = useMemo<Positioned[]>(() => {
    const ordered = [...filtered].sort((a, b) => normalizePath(a.path).split("/").length - normalizePath(b.path).split("/").length);
    const root = positions[normalizePath(vault)] ?? { x: 600, y: 520 };
    const placed = new Map<string, Point>([[normalizePath(vault), root]]);
    // Reserve explicit positions first, even when they appear later in the
    // traversal, so newly revealed default nodes cannot displace them.
    const occupied: Point[] = [root, ...ordered.map((entry) => positions[normalizePath(entry.path)]).filter((point): point is Point => Boolean(point))];
    const siblings = new Map<string, number>(), siblingCounts = new Map<string, number>();
    const rootPath = normalizePath(vault), visible = new Set(ordered.map((entry) => normalizePath(entry.path)));
    // When filtering hides folders, their notes become siblings of the root.
    // Count them together instead of putting the first child of each hidden
    // parent at the exact same position.
    const layoutParent = (entry: Entry) => { const parent = normalizePath(parentPath(entry.path)); return parent === rootPath || visible.has(parent) ? parent : rootPath; };
    ordered.forEach((entry) => { const parent = layoutParent(entry); siblingCounts.set(parent, (siblingCounts.get(parent) ?? 0) + 1); });
    return ordered.map((entry) => {
      const parent = layoutParent(entry), parentPosition = placed.get(parent);
      const sibling = siblings.get(parent) ?? 0; siblings.set(parent, sibling + 1);
      const rootChild = parent === normalizePath(vault) || !parentPosition;
      const origin = parentPosition ?? root;
      // Place children outward from their parent, rather than on top of the
      // workspace node. Existing user-arranged positions always take priority.
      const angle = rootChild ? sibling * 2.3999632297 - Math.PI / 2 : Math.atan2(origin.y - root.y, origin.x - root.x) + (sibling - ((siblingCounts.get(parent) ?? 1) - 1) / 2) * .7;
      // Keep at least one node's diameter between default siblings even for
      // the maximum 150 results; dense graphs can be panned to see outer nodes.
      const radius = rootChild ? 220 + Math.sqrt(sibling) * 45 : 155 + Math.floor(sibling / 7) * 55;
      const saved = positions[normalizePath(entry.path)];
      const desired = { x: origin.x + Math.cos(angle) * radius, y: origin.y + Math.sin(angle) * radius };
      const point = saved ?? graphPositionWithoutOverlap(desired, occupied); if (!saved) occupied.push(point);
      placed.set(normalizePath(entry.path), point);
      return { entry, ...point };
    });
  }, [filtered, positions, vault]);
  const edges = useMemo(() => graphEdges(vault, entries, contents), [vault, entries, contents]);
  const baseRoot = positions[normalizePath(vault)] ?? { x: 600, y: 520 };
  const rootShift = repelled[normalizePath(vault)] ?? { x: 0, y: 0 };
  const rootPosition = { x: baseRoot.x + rootShift.x, y: baseRoot.y + rootShift.y };
  const visualNodes = positioned.map((node) => { const shift = repelled[normalizePath(node.entry.path)] ?? { x: 0, y: 0 }; return { ...node, x: node.x + shift.x, y: node.y + shift.y }; });
  const restingMap = new Map([[normalizePath(vault), rootPosition], ...visualNodes.map(({ entry, x, y }) => [normalizePath(entry.path), { x, y }] as const)]);
  // The outermost closing folder a node sits in, if any: that is where it goes.
  const foldTarget = (key: string): string => {
    if (!folding.size) return "";
    const rootKey = normalizePath(vault);
    let found = "", parent = normalizePath(parentPath(key));
    while (parent && parent !== rootKey) {
      if (folding.has(parent) && restingMap.has(parent)) found = parent;
      const next = normalizePath(parentPath(parent)); if (next === parent) break; parent = next;
    }
    return found;
  };
  const positionMap = new Map([...restingMap].map(([key, point]) => { const into = foldTarget(key); return [key, into ? restingMap.get(into)! : point] as const; }));
  const drawn = edges.filter((edge) => positionMap.has(normalizePath(edge.from)) && positionMap.has(normalizePath(edge.to)));
  // What is drawn glides after what is laid out: a folder's contents unfold out
  // of it and the rest makes room, instead of everything jumping at once.
  const glide = useGlidingPoints(positionMap, {
    enabled: motionAllowed(),
    instant: dragging,
    originOf: (key) => { const parent = normalizePath(parentPath(key)); return positionMap.has(parent) ? parent : normalizePath(vault); },
  });
  const at = (key: string) => glide.get(key) ?? positionMap.get(key)!;
  // Pointing at a node lights it, what it is joined to, and the lines between.
  const [hovered, setHovered] = useState("");
  const lit = useMemo(() => {
    if (!hovered || !positionMap.has(hovered)) return null;
    const keys = new Set([hovered]);
    for (const edge of drawn) {
      const from = normalizePath(edge.from), to = normalizePath(edge.to);
      if (from === hovered) keys.add(to); else if (to === hovered) keys.add(from);
    }
    return keys;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hovered, drawn.length, positioned]);
  const litClass = (key: string) => (lit?.has(key) ? " is-lit" : "");
  const svgPoint = (clientX: number, clientY: number): Point => {
    const element = svg.current; if (!element) return { x: clientX, y: clientY };
    const point = element.createSVGPoint(); point.x = clientX; point.y = clientY;
    const matrix = element.getScreenCTM(); if (!matrix) return { x: clientX, y: clientY };
    const result = point.matrixTransform(matrix.inverse()); return { x: result.x, y: result.y };
  };
  const zoomState = useRef({ zoom, pan }); zoomState.current = { zoom, pan };
  useEffect(() => {
    const element = svg.current; if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const point = element.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
      const matrix = element.getScreenCTM(); if (!matrix) return;
      const cursor = point.matrixTransform(matrix.inverse());
      const old = zoomState.current;
      const next = Math.max(.6, Math.min(2, old.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
      const factor = next / old.zoom;
      const nextPan = { x: cursor.x - 600 - factor * (cursor.x - 600 - old.pan.x), y: cursor.y - 520 - factor * (cursor.y - 520 - old.pan.y) };
      zoomState.current = { zoom: next, pan: nextPan }; setZoom(next); setPan(nextPan);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  const startDrag = (event: ReactPointerEvent, node?: Positioned) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); dragCleanup.current?.();
    const pointer = event.pointerId, start = svgPoint(event.clientX, event.clientY), startX = event.clientX, startY = event.clientY;
    const initialPan = pan, key = node ? normalizePath(node.entry.path) : "";
    // Default placements are relative to their parents. Freeze what is already
    // visible before moving a node, so dragging the vault (or a folder) doesn't
    // drag its neighbors along with it.
    const frozen = Object.fromEntries(positioned.map(({ entry, x, y }) => [normalizePath(entry.path), { x, y }]));
    let moved = false, nextPoint = node ? { x: node.x, y: node.y } : null;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
      moved = true; setDragging(true); const current = svgPoint(e.clientX, e.clientY);
      if (node) {
        nextPoint = { x: Math.max(-99_999, Math.min(99_999, node.x + (current.x - start.x) / zoom)), y: Math.max(-99_999, Math.min(99_999, node.y + (current.y - start.y) / zoom)) };
        setPositions((previous) => ({ ...previous, ...frozen, [key]: nextPoint! }));
        const others = [{ key: normalizePath(vault), point: baseRoot }, ...positioned.map((item) => ({ key: normalizePath(item.entry.path), point: { x: item.x, y: item.y } }))];
        const targets: Record<string, Point> = {}; others.forEach((item, index) => { if (item.key !== key) targets[item.key] = graphRepulsion(nextPoint!, item.point, index); }); pushNeighbors(targets);
      }
      else setPan({ x: initialPan.x + current.x - start.x, y: initialPan.y + current.y - start.y });
    };
    const cleanup = (updateUi = true) => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", cancel); dragCleanup.current = null; if (updateUi) { setDragging(false); pushNeighbors({}); } };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return; cleanup();
      if (moved && node && nextPoint) {
        suppressClick.current = true;
        // Pointer-up can land outside the original node, in which case no
        // click follows. Do not swallow the user's next intentional click.
        window.setTimeout(() => { suppressClick.current = false; }, 0);
        graphHistory.current.record({
          persisted: { ...(persistedPositions.current ?? {}) },
          positions: { ...positions },
        });
        const saved = { ...persistedPositions.current, [key]: nextPoint }; persistedPositions.current = saved;
        try { localStorage.setItem(graphKey(vault), JSON.stringify(saved)); } catch { /* layout is optional */ }
      } else if (!node && !moved) onClearSelection();
    };
    const cancel = (e: PointerEvent) => { if (e.pointerId === pointer) { cleanup(); if (node && moved) setPositions(positions); else if (!node && moved) setPan(initialPan); } };
    dragCleanup.current = () => cleanup(false); window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", cancel);
  };
  return <section className={`explore-card brain-card can-full-screen${fullScreen ? " is-full-screen" : ""}`} aria-labelledby="brain-title"><div className="explore-heading"><span className="explore-heading-icon"><Network size={20} /></span><div><span className="section-eyebrow">EXPLORE YOUR SPACE</span><h2 id="brain-title">Brain view</h2><p>Click a folder to reveal its contents. Drag nodes or the background to arrange the graph; right-click a node for more actions.</p></div></div>
    <div className="brain-controls"><label><span className="sr-only">Filter graph</span><input aria-label="Filter graph" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a node…" /></label><button type="button" aria-pressed={filter === "notes"} onClick={() => setFilter((value) => value === "all" ? "notes" : "all")}>Notes only</button><button type="button" className="brain-fold" disabled={!folderKeys.length || allFoldersOpen} onClick={expandAllFolders} title="Open every folder"><ChevronsUpDown size={14} />Expand all</button><button type="button" className="brain-fold" disabled={expandedFolders.size === 0 || folding.size > 0} onClick={collapseAllFolders} title="Close every folder"><ChevronsDownUp size={14} />Collapse all</button><span className="brain-spacer" /><button type="button" onClick={() => { setResetLayout(true); setLayoutError(""); }}>Reset layout</button><button type="button" aria-label="Reset graph view" title="Reset view" onClick={() => { setZoom(window.innerWidth <= 600 ? 1.3 : 1); setPan({ x: 0, y: 0 }); }}><RotateCcw size={14} /></button><button type="button" aria-label="Zoom graph out" onClick={() => setZoom((value) => Math.max(.6, Math.round((value - .2) * 10) / 10))}><Minus size={15} /></button><span>{Math.round(zoom * 100)}%</span><button type="button" aria-label="Zoom graph in" onClick={() => setZoom((value) => Math.min(2, Math.round((value + .2) * 10) / 10))}><Plus size={15} /></button><button type="button" className={`full-screen-btn${fullScreen ? " active" : ""}`} aria-pressed={fullScreen} aria-label={fullScreen ? "Leave full screen" : "Full screen"} title={fullScreen ? "Leave full screen (Esc)" : "Full screen"} onClick={toggleFullScreen}>{fullScreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button></div>
    {resetLayout && <div className="brain-reset-confirm" role="group" aria-label="Reset saved graph layout"><span>Reset all saved node positions? Your files won't change.</span><button type="button" onClick={() => setResetLayout(false)}>Cancel</button><button type="button" onClick={() => { try { graphHistory.current.record({ persisted: { ...(persistedPositions.current ?? {}) }, positions: { ...positionsRef.current } }); localStorage.removeItem(graphKey(vault)); persistedPositions.current = {}; setPositions({}); setExpandedFolders(new Set()); setResetLayout(false); } catch { setLayoutError("Couldn't reset the saved graph positions on this device."); } }}>Reset positions</button>{layoutError && <span role="alert">{layoutError}</span>}</div>}
    <div className={`brain-stage${dragging ? " dragging" : ""}`}><svg ref={svg} viewBox="0 0 1200 1040" preserveAspectRatio="xMidYMid meet" role="group" aria-label={`Workspace graph for ${name}`} onPointerDown={(event) => startDrag(event)}>
      <g className={lit && !dragging ? "brain-graph has-hover" : "brain-graph"} transform={`translate(${pan.x} ${pan.y}) translate(600 520) scale(${zoom}) translate(-600 -520)`}>
        <g className="brain-edges">{drawn.map((edge) => { const fromKey = normalizePath(edge.from), toKey = normalizePath(edge.to), from = at(fromKey), to = at(toKey); return <line key={`${edge.kind}:${edge.from}:${edge.to}`} className={`${edge.kind}${foldTarget(fromKey) || foldTarget(toKey) ? " is-folding" : ""}${lit && fromKey !== toKey && lit.has(fromKey) && lit.has(toKey) && (fromKey === hovered || toKey === hovered) ? " is-lit" : ""}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />; })}</g>
        <g className={`brain-root${litClass(normalizePath(vault))}`} data-graph-root transform={`translate(${at(normalizePath(vault)).x} ${at(normalizePath(vault)).y})`} onPointerEnter={() => setHovered(normalizePath(vault))} onPointerLeave={() => setHovered("")} aria-label={`Drag ${name} workspace node`} onPointerDown={(event) => startDrag(event, { entry: { path: vault, name, kind: "folder" }, ...baseRoot })}><circle r="35" /><text textAnchor="middle" y="57">{name.slice(0, 22)}</text></g>
        {visualNodes.map((node) => { const { entry } = node; const nodeKey = normalizePath(entry.path); const { x, y } = at(nodeKey); const folderOpen = expandedFolders.has(nodeKey); return <g className={`brain-node ${entry.kind}${selectedPaths.has(entry.path) ? " multi-selected" : ""}${litClass(nodeKey)}${foldTarget(nodeKey) ? " is-folding" : ""}`} data-graph-path={entry.path} key={entry.path} transform={`translate(${x} ${y})`} onPointerEnter={() => setHovered(nodeKey)} onPointerLeave={() => setHovered((current) => current === nodeKey ? "" : current)} onFocus={() => setHovered(nodeKey)} onBlur={() => setHovered((current) => current === nodeKey ? "" : current)} role="button" tabIndex={0} aria-label={entry.kind === "folder" ? `${folderOpen ? "Collapse" : "Expand"} ${entry.name}` : `Open ${entry.name}`} aria-expanded={entry.kind === "folder" ? folderOpen : undefined} aria-pressed={entry.kind === "file" ? selectedPaths.has(entry.path) : undefined} onPointerDown={(event) => startDrag(event, node)} onContextMenu={(event) => onContext?.(event, entry)} onClick={(event) => { if (suppressClick.current) { suppressClick.current = false; return; } if (entry.kind === "folder" && !event.ctrlKey && !event.metaKey && !event.shiftKey) toggleFolder(entry.path); else onActivate(event, entry, positioned.map((item) => item.entry.path)); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (entry.kind === "folder") toggleFolder(entry.path); else onOpen(entry); } }}><title>{entry.path}</title><circle className="brain-node-hit" r="36" /><circle r={entry.kind === "folder" ? 25 : 20} />{entry.kind === "folder" && <text className="brain-folder-glyph" textAnchor="middle" y="7">{folderOpen ? "−" : "+"}</text>}<text textAnchor="middle" y="45">{(entry.kind === "folder" ? entry.name : isMarkdown(entry.path) ? noteTitle(entry.name) : displayEntryName(entry.name)).slice(0, 22)}</text></g>; })}
      </g>
    </svg></div>
    <div className="brain-caption"><span>{loading ? "Reading note links…" : `${drawn.filter((edge) => edge.kind === "link").length} note links`} · {positioned.length} items shown</span><span>{entries.length > 150 ? "Graph displays up to 150 matching items. " : ""}{notes.length > 120 ? "Links are read from the first 120 notes." : ""}</span></div>
  </section>;
}
