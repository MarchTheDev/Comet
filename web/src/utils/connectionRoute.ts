import { connectionGeometry, type CardRect, type ConnectionGeometry, type Point } from "./todoGeometry";

export interface RoutedConnection extends ConnectionGeometry {
  /** Half way along the line: where its controls are shown. */
  mid: Point;
  /** Whether the line had to go around something. */
  routed: boolean;
}

/** How far a line stays from a card it goes around. */
const CLEARANCES = [26, 18, 12];
/** A line this close to a card counts as touching it. */
const TOUCH = 10;
/** The straight piece that leaves a card before the line may turn. */
const STUB = 20;

const grow = (rect: CardRect, by: number): CardRect => ({ x: rect.x - by, y: rect.y - by, width: rect.width + by * 2, height: rect.height + by * 2 });
const inside = (rect: CardRect, point: Point) => point.x > rect.x && point.x < rect.x + rect.width && point.y > rect.y && point.y < rect.y + rect.height;
const overlap = (a: CardRect, b: CardRect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether the straight line from `a` to `b` passes through the inside of `rect`. */
export function segmentCrossesRect(a: Point, b: Point, rect: CardRect): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let enter = 0;
  let leave = 1;
  const edges: [number, number][] = [
    [-dx, a.x - rect.x],
    [dx, rect.x + rect.width - a.x],
    [-dy, a.y - rect.y],
    [dy, rect.y + rect.height - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) enter = Math.max(enter, t);
    else leave = Math.min(leave, t);
    if (enter >= leave) return false;
  }
  return (leave - enter) * Math.hypot(dx, dy) > 0.5;
}

const cubic = (p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point => {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
};

/** The shortest way from `start` to `end` that crosses none of `blocks`, turning only at their corners. */
function shortestWayAround(start: Point, end: Point, blocks: CardRect[], clearance: number): Point[] | null {
  const walls = blocks.map((rect) => grow(rect, TOUCH));
  const nodes: Point[] = [start, end];
  for (const rect of blocks) {
    const out = grow(rect, clearance);
    for (const corner of [
      { x: out.x, y: out.y },
      { x: out.x + out.width, y: out.y },
      { x: out.x, y: out.y + out.height },
      { x: out.x + out.width, y: out.y + out.height },
    ]) {
      if (corner.x < 0 || corner.y < 0) continue;
      if (!walls.some((wall) => inside(wall, corner))) nodes.push(corner);
    }
  }
  const clear = (a: Point, b: Point) => !walls.some((wall) => segmentCrossesRect(a, b, wall));
  const cost = new Array<number>(nodes.length).fill(Infinity);
  const before = new Array<number>(nodes.length).fill(-1);
  const done = new Array<boolean>(nodes.length).fill(false);
  cost[0] = 0;
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i += 1) if (!done[i] && (at < 0 || cost[i] < cost[at])) at = i;
    if (at < 0 || cost[at] === Infinity) return null;
    if (at === 1) break;
    done[at] = true;
    for (let i = 1; i < nodes.length; i += 1) {
      if (done[i]) continue;
      // Each turn costs a little, so a way with fewer bends wins a near tie.
      const next = cost[at] + Math.hypot(nodes[i].x - nodes[at].x, nodes[i].y - nodes[at].y) + 24;
      if (next < cost[i] && clear(nodes[at], nodes[i])) {
        cost[i] = next;
        before[i] = at;
      }
    }
  }
  const way: Point[] = [];
  for (let at = 1; at >= 0; at = before[at]) way.unshift(nodes[at]);
  return way;
}

/** A line through the points with its corners rounded off. */
function roundedPath(points: Point[], swing: number): string {
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const previous = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const inLength = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const outLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    // How much of each side the bend may take. A gentle turn gets a long, soft
    // curve; a sharp one a tighter curve, so that the line never swings in as
    // far as the card it is going around (it may swing in by `swing`, less than its distance from the card).
    const cos = inLength && outLength ? ((previous.x - corner.x) * (next.x - corner.x) + (previous.y - corner.y) * (next.y - corner.y)) / (inLength * outLength) : -1;
    const halfAngle = Math.acos(Math.max(-1, Math.min(1, cos))) / 2;
    const reach = (2 * swing) / Math.max(0.12, Math.cos(halfAngle));
    const radius = Math.min(reach, inLength / 2, outLength / 2);
    if (radius < 1) {
      d += ` L ${corner.x} ${corner.y}`;
      continue;
    }
    const a = { x: corner.x - ((corner.x - previous.x) / inLength) * radius, y: corner.y - ((corner.y - previous.y) / inLength) * radius };
    const b = { x: corner.x + ((next.x - corner.x) / outLength) * radius, y: corner.y + ((next.y - corner.y) / outLength) * radius };
    d += ` L ${round(a.x)} ${round(a.y)} Q ${round(corner.x)} ${round(corner.y)}, ${round(b.x)} ${round(b.y)}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}
const round = (value: number) => Math.round(value * 10) / 10;

function halfWay(points: Point[]): Point {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  let left = total / 2;
  for (let i = 1; i < points.length; i += 1) {
    const length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (left <= length && length > 0) {
      const t = left / length;
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
    }
    left -= length;
  }
  return points[points.length - 1];
}

/** A way from `start` to `end` that touches none of the cards, or null when there is none at this clearance. */
function wayPast(start: Point, end: Point, ends: CardRect[], avoidable: CardRect[], clearance: number): Point[] | null {
  const blocks = [...ends];
  for (let pass = 0; pass < 8; pass += 1) {
    const found = shortestWayAround(start, end, blocks, clearance);
    if (!found) return null;
    const hit = avoidable.filter(
      (rect) => !blocks.includes(rect) && found.some((point, index) => index > 0 && segmentCrossesRect(found[index - 1], point, grow(rect, TOUCH))),
    );
    if (!hit.length) return found;
    blocks.push(...hit);
  }
  return null;
}

/**
 * The line that joins card `a` to card `b`.
 *
 * It is the usual gentle curve whenever that curve touches no other card. When
 * a card is in the way, the line goes around it instead of behind it, keeping a
 * little distance, so it stays clear what is joined to what. `others` are the
 * cards that may be in the way (neither `a` nor `b`).
 */
export function routeConnection(a: CardRect, b: CardRect, others: CardRect[]): RoutedConnection {
  const base = connectionGeometry(a, b);
  const plain: RoutedConnection = { ...base, mid: cubic(base.from, base.c1, base.c2, base.to, 0.5), routed: false };
  if (!others.length) return plain;
  // Only cards near the pair can matter; the rest are never looked at again.
  const reach = grow(
    {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x),
      height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y),
    },
    260,
  );
  const near = others.filter((rect) => rect.width > 0 && rect.height > 0 && overlap(rect, reach));
  if (!near.length) return plain;

  const samples: Point[] = [];
  for (let i = 1; i < 32; i += 1) samples.push(cubic(base.from, base.c1, base.c2, base.to, i / 32));
  if (!near.some((rect) => samples.some((point) => inside(grow(rect, 4), point)))) return plain;

  const out = base.horizontal ? { x: base.sign, y: 0 } : { x: 0, y: base.sign };
  const start = { x: base.from.x + out.x * STUB, y: base.from.y + out.y * STUB };
  const end = { x: base.to.x - out.x * STUB, y: base.to.y - out.y * STUB };
  // A card sitting right on a line's first or last step cannot be gone around.
  const avoidable = near.filter((rect) => { const wall = grow(rect, TOUCH); return !inside(wall, start) && !inside(wall, end); });
  if (!avoidable.length) return plain;

  // Roomy first; where cards stand too close together for that, tighter.
  let way: Point[] | null = null;
  let kept = 0;
  for (const clearance of CLEARANCES) {
    way = wayPast(start, end, [a, b], avoidable, clearance);
    kept = clearance;
    if (way) break;
  }
  if (!way) return plain;
  const points = [base.from, ...way, base.to];
  return { ...base, path: roundedPath(points, kept * 0.65), mid: halfWay(points), routed: true };
}
