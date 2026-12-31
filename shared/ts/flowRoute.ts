/**
 * Arrows of a flowchart whose steps were put where they are by hand. Each one
 * finds its own way: the sides it leaves and arrives by, unless it was given
 * them, and the bends between, round the steps in between and beside the
 * arrows that are there already. A pure calculation, like the layout.
 */
import type { FlowArrow } from "./flowchart";

export type FlowSide = "t" | "r" | "b" | "l";
export const FLOW_SIDES: readonly FlowSide[] = ["t", "r", "b", "l"];
/** A step by its middle. A `point` is where one arrow runs into another. */
export interface RouteBox { x: number; y: number; width: number; height: number; /** Its sides come to a point in the middle. */ question?: boolean; point?: boolean }
export type RoutePoint = [x: number, y: number];

const OUT: Record<FlowSide, RoutePoint> = { t: [0, -1], r: [1, 0], b: [0, 1], l: [-1, 0] };
const STUB = 18;
const CLEAR = 14;
const BEND = 30;

/** The middle of a side; the lines of a point all meet in it. */
export function sideOf(box: RouteBox, side: FlowSide): RoutePoint {
  return box.point ? [box.x, box.y] : [box.x + (OUT[side][0] * box.width) / 2, box.y + (OUT[side][1] * box.height) / 2];
}

type Segment = { a: RoutePoint; b: RoutePoint };
interface Drawn extends Segment { arrow: FlowArrow; out: FlowSide; into: FlowSide }
const segmentsOf = (points: RoutePoint[]): Segment[] => points.slice(1).map((b, index) => ({ a: points[index], b }));
/** Without repeated points and those in the middle of a straight part. */
function straight(points: RoutePoint[]): RoutePoint[] {
  const kept: RoutePoint[] = [];
  for (const point of points) {
    const last = kept[kept.length - 1], before = kept[kept.length - 2];
    if (last && Math.abs(last[0] - point[0]) < 0.5 && Math.abs(last[1] - point[1]) < 0.5) continue;
    if (before && ((before[0] === last[0] && last[0] === point[0] && (last[1] - before[1]) * (point[1] - last[1]) > 0) || (before[1] === last[1] && last[1] === point[1] && (last[0] - before[0]) * (point[0] - last[0]) > 0))) kept.pop();
    kept.push(point);
  }
  return kept;
}
const hits = ({ a, b }: Segment, box: RouteBox, by: number) =>
  Math.max(a[0], b[0]) > box.x - box.width / 2 - by && Math.min(a[0], b[0]) < box.x + box.width / 2 + by && Math.max(a[1], b[1]) > box.y - box.height / 2 - by && Math.min(a[1], b[1]) < box.y + box.height / 2 + by;

/** The way of every arrow, by the corners it goes through. Those in `kept` stay as they are. */
export function routeArrows(boxes: Map<string, RouteBox>, arrows: FlowArrow[], way: "down" | "right", kept = new Map<FlowArrow, RoutePoint[]>()): Map<FlowArrow, RoutePoint[]> {
  const lines = new Map<FlowArrow, RoutePoint[]>();
  const drawn: Drawn[] = [];
  const all = [...boxes];
  const channels = [0, 1].map((axis) => all.filter(([, box]) => !box.point).flatMap(([, box]) => {
    const [middle, half] = axis ? [box.y, box.height / 2] : [box.x, box.width / 2];
    return [middle - half - CLEAR, middle + half + CLEAR];
  }));
  const usual: [FlowSide, FlowSide] = way === "down" ? ["b", "t"] : ["r", "l"];
  const far = (arrow: FlowArrow) => { const a = boxes.get(arrow.from)!, b = boxes.get(arrow.to)!; return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); };

  const sideAt = (box: RouteBox, [x, y]: RoutePoint) => FLOW_SIDES.find((side) => { const at = sideOf(box, side); return Math.hypot(at[0] - x, at[1] - y) < 14; }) ?? "t";
  for (const [arrow, line] of kept) {
    lines.set(arrow, line);
    const out = sideAt(boxes.get(arrow.from)!, line[0]), into = sideAt(boxes.get(arrow.to)!, line[line.length - 1]);
    drawn.push(...segmentsOf(line).map((part) => ({ ...part, arrow, out, into })));
  }
  /** One that leads back against the way the chart grows finds its way round the others. */
  const back = (arrow: FlowArrow) => { const a = boxes.get(arrow.from)!, b = boxes.get(arrow.to)!; return Number(way === "down" ? b.y < a.y - 8 : b.x < a.x - 8); };

  // The short ones first: they have the least choice.
  for (const arrow of arrows.filter((one) => !kept.has(one)).sort((a, b) => back(a) - back(b) || far(a) - far(b))) {
    const from = boxes.get(arrow.from)!, to = boxes.get(arrow.to)!;
    let best = Infinity;
    let found: { points: RoutePoint[]; out: FlowSide; into: FlowSide } | null = null;

    const attempt = (raw: RoutePoint[], out: FlowSide, into: FlowSide, extra: number) => {
      const points = straight(raw);
      let cost = extra + (points.length - 2) * BEND;
      const own = segmentsOf(points);
      for (const { a, b } of own) cost += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
      if (cost >= best) return;
      own.forEach((part, index) => {
        const next = own[index + 1];
        // Turning straight back along itself.
        if (next && (part.b[0] - part.a[0]) * (next.b[0] - next.a[0]) + (part.b[1] - part.a[1]) * (next.b[1] - next.a[1]) < 0) cost += 400;
        for (const [id, box] of all) {
          const mine = id === arrow.from || id === arrow.to;
          if (!(box.point && mine) && hits(part, box, mine ? -1 : 5)) cost += 600;
        }
      });
      if (cost >= best) return;
      for (const part of own) for (const other of drawn) {
        const upright = part.a[0] === part.b[0], same = upright === (other.a[0] === other.b[0]);
        const [along, aside] = upright ? [1, 0] : [0, 1];
        if (same) {
          if (Math.abs(part.a[aside] - other.a[aside]) >= 9) continue;
          const shared = Math.min(Math.max(part.a[along], part.b[along]), Math.max(other.a[along], other.b[along])) - Math.max(Math.min(part.a[along], part.b[along]), Math.min(other.a[along], other.b[along]));
          if (shared <= 2) continue;
          // Two that end, or begin, at the same place may run together.
          const together = (other.arrow.to === arrow.to && other.into === into) || (other.arrow.from === arrow.from && other.out === out);
          cost += together ? 4 : 60 + shared * 2;
        } else if (hits(part, { x: (other.a[0] + other.b[0]) / 2, y: (other.a[1] + other.b[1]) / 2, width: Math.abs(other.a[0] - other.b[0]), height: Math.abs(other.a[1] - other.b[1]) }, -1.5)) cost += 25;
      }
      if (cost < best) { best = cost; found = { points, out, into }; }
    };

    /** The ways round other steps, tried after the plain ones, which mostly are shorter already. */
    const round: (() => void)[] = [];
    for (const out of FLOW_SIDES) for (const into of FLOW_SIDES) {
      let extra = 0;
      if (arrow.out ? arrow.out !== out : out !== usual[0] && !from.question && !from.point) extra += arrow.out ? 1e6 : 24;
      if (arrow.into ? arrow.into !== into : into !== usual[1] && !to.point) extra += arrow.into ? 1e6 : 10;
      if (extra >= 1e6) continue;
      // A side is for what leaves or for what arrives, and each answer of a question likes one of its own.
      for (const other of drawn) {
        if (!from.point && ((other.arrow.to === arrow.from && other.into === out) || (from.question && other.arrow.from === arrow.from && other.out === out))) { extra += 70; break; }
      }
      for (const other of drawn) if (!to.point && other.arrow.from === arrow.to && other.out === into) { extra += 70; break; }

      const start = sideOf(from, out), end = sideOf(to, into);
      const [sx, sy] = OUT[out], [ex, ey] = OUT[into];
      // Two sides that face each other closely share the room between them.
      const gap = sx === -ex && sy === -ey ? (end[0] - start[0]) * sx + (end[1] - start[1]) * sy : 0;
      const aside = Math.abs(sx ? start[1] - end[1] : start[0] - end[0]);
      // Nearly in line is drawn in line, a little beside the middle of a side that is straight.
      if (gap > 0 && (aside < 0.5 || (aside < 12 && !to.question && !to.point))) attempt([start, sx ? [end[0], start[1]] : [start[0], end[1]]], out, into, extra + aside);
      const stub = gap > 0 ? Math.min(STUB, gap / 2) : STUB;
      const p: RoutePoint = [start[0] + sx * stub, start[1] + sy * stub], q: RoutePoint = [end[0] + ex * stub, end[1] + ey * stub];
      const across = (x: number) => { if (extra + Math.abs(p[0] - x) + Math.abs(x - q[0]) + Math.abs(p[1] - q[1]) < best) attempt([start, p, [x, p[1]], [x, q[1]], q, end], out, into, extra); };
      const along = (y: number) => { if (extra + Math.abs(p[1] - y) + Math.abs(y - q[1]) + Math.abs(p[0] - q[0]) < best) attempt([start, p, [p[0], y], [q[0], y], q, end], out, into, extra); };
      for (const x of [p[0], q[0], (p[0] + q[0]) / 2]) across(x);
      for (const y of [p[1], q[1], (p[1] + q[1]) / 2]) along(y);
      round.push(() => { channels[0].forEach(across); channels[1].forEach(along); });
    }
    for (const run of round) run();
    const line = found! as { points: RoutePoint[]; out: FlowSide; into: FlowSide };
    lines.set(arrow, line.points);
    drawn.push(...segmentsOf(line.points).map((part) => ({ ...part, arrow, out: line.out, into: line.into })));
  }
  return lines;
}

/** The place on a line nearest to a point. */
export function nearestOn(line: RoutePoint[], [x, y]: RoutePoint): RoutePoint {
  let best = Infinity, place = line[0];
  for (const { a, b } of segmentsOf(line)) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const part = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const at: RoutePoint = [a[0] + dx * part, a[1] + dy * part], away = Math.hypot(at[0] - x, at[1] - y);
    if (away < best) { best = away; place = at; }
  }
  // Close to a corner it is the corner, or the line would get a tiny step there.
  return line.slice(1, -1).find((corner) => Math.hypot(corner[0] - place[0], corner[1] - place[1]) < 12) ?? place;
}

/** Where words of this size are written on a line: early on it, on a part long enough for them, clear of everything else. */
export function wordsOn(line: RoutePoint[], size: { width: number; height: number }, taken: RouteBox[]): RoutePoint {
  let best = Infinity, place: RoutePoint = line[0];
  segmentsOf(line).forEach(({ a, b }, index) => {
    const long = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    const short = Math.max(0, (a[1] === b[1] ? size.width : size.height) + 14 - long);
    const at: RoutePoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const over = taken.filter((box) => Math.abs(box.x - at[0]) < (box.width + size.width) / 2 && Math.abs(box.y - at[1]) < (box.height + size.height) / 2).length;
    const cost = index * 12 + short * 3 + over * 100;
    if (cost < best) { best = cost; place = at; }
  });
  return place;
}
