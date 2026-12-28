import { dataBus } from "./dataBus";
import { storedObjectReadable } from "../../../shared/ts/portable";
import { isPathInside, normalizePath } from "./vault";

/** Where the user put the nodes of the brain view, by the path of the file or folder. */
export type GraphPoint = { x: number; y: number };
export const MAX_GRAPH_POSITIONS = 1000;
const graphKey = (vault: string) => `comet:graph-layout:v1:${encodeURIComponent(normalizePath(vault))}`;
export const validGraphPoint = (point: unknown): point is GraphPoint =>
  !!point && typeof point === "object" && Number.isFinite((point as GraphPoint).x) && Number.isFinite((point as GraphPoint).y) && Math.abs((point as GraphPoint).x) < 100_000 && Math.abs((point as GraphPoint).y) < 100_000;

export function readGraphLayout(vault: string): Record<string, GraphPoint> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(graphKey(vault)) || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([path, point]) => isPathInside(path, vault) && validGraphPoint(point)).slice(0, MAX_GRAPH_POSITIONS)) as Record<string, GraphPoint>;
  } catch { return {}; }
}

/** Throws when the device's storage refuses, as `localStorage` does. `quiet` is for positions that arrived from another device. */
export function saveGraphLayout(vault: string, positions: Record<string, GraphPoint>, quiet = false): void {
  if (Object.keys(positions).length > 0) localStorage.setItem(graphKey(vault), JSON.stringify(positions));
  else localStorage.removeItem(graphKey(vault));
  if (!quiet) dataBus.touched("layout", vault);
}

/** False when positions are stored for this workspace but can't be read: that must not be taken for "none". */
export function graphLayoutReadable(vault: string): boolean {
  try { return storedObjectReadable(localStorage.getItem(graphKey(vault))); } catch { return false; }
}
