export interface Point { x: number; y: number }
export interface CardRect extends Point { width: number; height: number }
export interface ConnectionGeometry { from: Point; to: Point; path: string; horizontal: boolean; c1: Point; c2: Point; sign: 1 | -1 }

/** Join the facing edges rather than forcing every line through the card sides. */
export function connectionGeometry(a: CardRect, b: CardRect): ConnectionGeometry {
  const ac = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const bc = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const dx = bc.x - ac.x, dy = bc.y - ac.y;
  const xGap = Math.max(0, Math.abs(dx) - (a.width + b.width) / 2);
  const yGap = Math.max(0, Math.abs(dy) - (a.height + b.height) / 2);
  const horizontal = xGap === yGap ? Math.abs(dx) >= Math.abs(dy) : xGap > yGap;
  const sign = (horizontal ? dx : dy) >= 0 ? 1 : -1;
  const from = horizontal ? { x: ac.x + sign * a.width / 2, y: ac.y } : { x: ac.x, y: ac.y + sign * a.height / 2 };
  const to = horizontal ? { x: bc.x - sign * b.width / 2, y: bc.y } : { x: bc.x, y: bc.y - sign * b.height / 2 };
  const curve = Math.max(30, Math.abs(horizontal ? to.x - from.x : to.y - from.y) * .42);
  const c1 = horizontal ? { x: from.x + sign * curve, y: from.y } : { x: from.x, y: from.y + sign * curve };
  const c2 = horizontal ? { x: to.x - sign * curve, y: to.y } : { x: to.x, y: to.y - sign * curve };
  return { from, to, horizontal, c1, c2, sign, path: `M ${from.x} ${from.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${to.x} ${to.y}` };
}

/** A line a box has lined itself up with, drawn while it is being dragged. */
export interface SnapGuide { axis: "x" | "y"; at: number }

/** The three lines across a box, and the three down it: its two edges and
 * its middle, which are the lines a person lines boxes up by. */
function linesAcross(box: CardRect): number[] {
  return [box.x, box.x + box.width / 2, box.x + box.width];
}
function linesDown(box: CardRect): number[] {
  return [box.y, box.y + box.height / 2, box.y + box.height];
}

/**
 * Move a box a little so that its edges or its middle sit on another box's.
 *
 * Dragging a card near a neighbour is how a canvas is tidied, and a tidy
 * canvas is one where the cards share a line. Under `tolerance` pixels the
 * box is pulled onto the nearest shared line, and that line is returned so it
 * can be drawn and the writer can see why the box stopped there.
 */
export function snapBox(box: CardRect, others: readonly CardRect[], tolerance = 6): { x: number; y: number; guides: SnapGuide[] } {
  let bestX: { delta: number; at: number } | null = null;
  let bestY: { delta: number; at: number } | null = null;
  for (const other of others) {
    for (const line of linesAcross(box)) {
      for (const target of linesAcross(other)) {
        const delta = target - line;
        if (Math.abs(delta) <= tolerance && (!bestX || Math.abs(delta) < Math.abs(bestX.delta))) bestX = { delta, at: target };
      }
    }
    for (const line of linesDown(box)) {
      for (const target of linesDown(other)) {
        const delta = target - line;
        if (Math.abs(delta) <= tolerance && (!bestY || Math.abs(delta) < Math.abs(bestY.delta))) bestY = { delta, at: target };
      }
    }
  }
  const guides: SnapGuide[] = [];
  if (bestX) guides.push({ axis: "x", at: bestX.at });
  if (bestY) guides.push({ axis: "y", at: bestY.at });
  return { x: box.x + (bestX?.delta ?? 0), y: box.y + (bestY?.delta ?? 0), guides };
}

/**
 * The same for a box that is being resized: the two edges in the hand are
 * pulled onto another box's lines, or to where the box is exactly as wide or
 * as high as another one. Returns how much further each edge has to go.
 */
export function snapResize(box: CardRect, corner: "nw" | "ne" | "sw" | "se", others: readonly CardRect[], tolerance = 6): { dx: number; dy: number; guides: SnapGuide[] } {
  const west = corner.endsWith("w");
  const north = corner.startsWith("n");
  const nearest = (edge: number, targets: number[]) => {
    const at = targets.reduce((best, target) => (Math.abs(target - edge) < Math.abs(best - edge) ? target : best), Infinity);
    return Math.abs(at - edge) <= tolerance ? at : null;
  };
  const edgeX = west ? box.x : box.x + box.width;
  const edgeY = north ? box.y : box.y + box.height;
  const x = nearest(edgeX, others.flatMap((other) => [...linesAcross(other), west ? box.x + box.width - other.width : box.x + other.width]));
  const y = nearest(edgeY, others.flatMap((other) => [...linesDown(other), north ? box.y + box.height - other.height : box.y + other.height]));
  const guides: SnapGuide[] = [];
  if (x !== null) guides.push({ axis: "x", at: x });
  if (y !== null) guides.push({ axis: "y", at: y });
  return { dx: x === null ? 0 : x - edgeX, dy: y === null ? 0 : y - edgeY, guides };
}
