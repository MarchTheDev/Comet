/**
 * A mind map in a note, the way AFFiNE draws one: a central idea with its
 * branches, each one opening beside the one it grew from, joined by quiet
 * curves.
 *
 * The map is written as an outline — one line per branch, indented to say who
 * a branch belongs to — and saved as a Markdown code fence that names itself
 * (` ```mindmap `). Nothing new goes into the note's format: a mind map is an
 * ordinary fenced block to every other Markdown reader, and it reads back as a
 * map in Comet. The drawing is a pure calculation (`layoutMindMap`), so it can
 * be checked without a window.
 */

export interface MindMapBranch {
  text: string;
  children: MindMapBranch[];
  /** Its branches are put away behind a count. */
  folded?: boolean;
  /** Written under its words, inside the card; it may have several lines. `shut`: put away behind a sign. */
  note?: string;
  shut?: true;
}

/** What a card's note is kept as: no empty line at either end, no more than one space in a row. */
export const tidyNote = (text: string) => text.split(/\r\n?|\n/).map((line) => line.replace(/\s+/g, " ").trim()).join("\n").replace(/^\n+|\n+$/g, "");
/** A line of the outline that is part of the note of the branch above it: `> words`, or `>- words` where the first of them is put away. */
const NOTE_LINE = /^>(-?)(?: (.*))?$/;

/** Which way the map grows from its centre, or `tree`: one branch to a row,
 * each a step in from its parent. */
export type MindMapSide = "right" | "both" | "left" | "tree";
/** Filled branches, outlined ones, or no colour at all. */
export type MindMapLook = "color" | "outline" | "plain";

export const MIND_MAP_SIDES: readonly MindMapSide[] = ["left", "both", "right", "tree"];
export const MIND_MAP_LOOKS: readonly MindMapLook[] = ["color", "outline", "plain"];

export interface MindMapCard {
  /** A place in the tree: `0`, `0.1`, `0.1.2`, and so on. */
  id: string;
  depth: number;
  text: string;
  /** Which side of its parent the card stands on. */
  side: "left" | "right";
  /** The first-level branch it belongs to, which gives it its colour. */
  tone: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MindMapLink {
  from: string;
  to: string;
  tone: number;
  path: string;
}

export interface MindMapLayout {
  cards: MindMapCard[];
  links: MindMapLink[];
  width: number;
  height: number;
}

export interface OutlineLine {
  text: string;
  indent: number;
  /** The line as it stands in the fence, from 0. */
  line: number;
}

export const MIND_MAP_LANGUAGE = "mindmap";
export const MIND_MAP_START = "Central idea\n  First branch\n  Second branch\n  Third branch";
export const NEW_BRANCH = "New branch";

const ROW_GAP = 14;
const COLUMN_GAP = 64;
const TREE_GAP = 6;
/** How far a row of the tree stands in from its parent's, and where in that step its line runs. */
const TREE_STEP = 34;
const TREE_LINE = 16;
/** A map in columns: the height from which one is worth it, how much wider
 * than tall it wants to be, and the room beside the centre, between families, between columns, and over a row of columns. */
const TALL = 640;
const WIDE_SHAPE = 1.7;
const CENTRE_GAP = 96;
const FAMILY_GAP = 26;
const LIST_GAP = 22;
const BUS = 18;

/** How far a line is indented, counted in characters. A tab is four. */
export function lineIndent(line: string): number {
  let indent = 0;
  for (const character of line) {
    if (character === " ") indent += 1;
    else if (character === "\t") indent += 4;
    else break;
  }
  return indent;
}

/** The outline behind a fence, one entry per non-empty line. */
export function outlineLines(text: string): OutlineLine[] {
  const lines: OutlineLine[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    lines.push({ text: line.trim(), indent: lineIndent(line), line: index });
  });
  return lines;
}

/**
 * The tree an outline describes.
 *
 * Indentation alone decides the shape: a line more indented than the one
 * before it is that line's child, a line indented the same is its sibling,
 * and a line less indented climbs back up to the branch that matches. The
 * first line is the centre of the map whatever its indentation, so an outline
 * that starts indented still draws.
 */
export function parseOutline(text: string): MindMapBranch {
  const lines = outlineLines(text);
  const root: MindMapBranch = { text: (lines[0]?.text ?? "").replace(/^\\(?=\\*>)/, ""), children: [] };
  const stack: { indent: number; branch: MindMapBranch }[] = [{ indent: -1, branch: root }];
  for (const line of lines.slice(1)) {
    const note = NOTE_LINE.exec(line.text);
    if (note) {
      const { branch } = stack[stack.length - 1];
      if (branch.note === undefined && note[1]) branch.shut = true;
      branch.note = branch.note === undefined ? note[2] ?? "" : `${branch.note}\n${note[2] ?? ""}`;
      continue;
    }
    while (stack.length > 1 && stack[stack.length - 1].indent >= line.indent) stack.pop();
    const parent = stack[stack.length - 1].branch;
    // Words that begin as a note does are written with a stroke before them.
    const branch: MindMapBranch = { text: line.text.replace(/^\\(?=\\*>)/, ""), children: [] };
    parent.children.push(branch);
    stack.push({ indent: line.indent, branch });
  }
  return root;
}

/** The outline a tree is written as: the opposite of `parseOutline`. */
export function formatOutline(root: MindMapBranch): string {
  const lines: string[] = [];
  const walk = (branch: MindMapBranch, depth: number) => {
    // A line with no words would not be read back, and its branches would
    // land under someone else; a line of backticks would end the fence.
    const text = branch.text.replace(/\s+/g, " ").trim().replace(/^`{3,}$/, "").replace(/^(?=\\*>)/, "\\");
    lines.push("  ".repeat(depth) + (text || (depth ? NEW_BRANCH : "Central idea")));
    const note = tidyNote(branch.note ?? "");
    if (note) note.split("\n").forEach((line, index) => lines.push(`${"  ".repeat(depth + 1)}>${branch.shut && !index ? "-" : ""}${line && ` ${line}`}`));
    branch.children.forEach((child) => walk(child, depth + 1));
  };
  walk(root, 0);
  return lines.join("\n");
}

/** Every branch in the order the outline writes them. */
function branchesInOrder(root: MindMapBranch): MindMapBranch[] {
  return [root, ...root.children.flatMap(branchesInOrder)];
}

/**
 * How the map is shown, kept in the fence after its name:
 * ` ```mindmap both outline folded=2,5 `. The numbers are lines of the
 * outline, from 0. A map shown the usual way is a bare ` ```mindmap `; `usual`
 * is the side that stands for, which is not the same in a note and in a file.
 */
export function readMapOptions(options: string, root: MindMapBranch, usual: MindMapSide = "right"): { side: MindMapSide; look: MindMapLook; scale: string } {
  const words = options.split(/\s+/);
  const folded = words.find((word) => word.startsWith("folded="))?.slice(7).split(",").map(Number) ?? [];
  const branches = branchesInOrder(root);
  for (const line of folded) if (line > 0 && branches[line]?.children.length) branches[line].folded = true;
  return {
    // `spread` was a view of its own for a day; both sides do what it did.
    side: MIND_MAP_SIDES.find((side) => words.includes(side)) ?? (words.includes("spread") ? "both" : usual),
    look: MIND_MAP_LOOKS.find((look) => words.includes(look)) ?? "color",
    // How large the edgeless draws it; a note always draws it at its own size.
    scale: words.find((word) => /^scale=[\d.]+$/.test(word)) ?? "",
  };
}

export function writeMapOptions(side: MindMapSide, look: MindMapLook, root: MindMapBranch, scale = "", usual: MindMapSide = "right"): string {
  const folded = branchesInOrder(root).flatMap((branch, line) => (branch.folded && branch.children.length ? [line] : []));
  return [side === usual ? "" : side, look === "color" ? "" : look, folded.length ? `folded=${folded.join(",")}` : "", scale].filter(Boolean).join(" ");
}

/** A map as the fence a note keeps it in; a `.mindmap` file holds this and nothing else. */
export function mindMapFence(options: string, outline: string): string {
  return ["```" + [MIND_MAP_LANGUAGE, options].filter(Boolean).join(" "), outline, "```"].join("\n");
}

/** A `.mindmap` file. One without the fence, written by hand, is an outline too. */
export function readMindMapFile(text: string): { options: string; outline: string } {
  const fence = /^\s*```mindmap\b([^\n]*)\n([\s\S]*?)\n?```\s*$/.exec(text.replace(/\r\n?/g, "\n"));
  return fence ? { options: fence[1].trim(), outline: fence[2] } : { options: "", outline: text.trim() ? text : "" };
}

/** Every branch that is on the map, in the order it is read: what Tab goes through. */
export function shownIds(root: MindMapBranch, id = "0"): string[] {
  return [id, ...(root.folded ? [] : root.children.flatMap((child, index) => shownIds(child, `${id}.${index}`)))];
}

/** Fold every branch under the first level away, or open them all again when none is left open. */
export function foldAll(root: MindMapBranch): void {
  const branches = branchesInOrder(root).slice(1).filter((branch) => branch.children.length);
  const fold = branches.some((branch) => !branch.folded);
  for (const branch of branches) branch.folded = fold;
}

export function parentId(id: string): string {
  return id.slice(0, Math.max(0, id.lastIndexOf(".")));
}

export function branchAt(root: MindMapBranch, id: string): MindMapBranch | undefined {
  return id.split(".").slice(1).reduce<MindMapBranch | undefined>((branch, index) => branch?.children[Number(index)], root);
}

function idOf(root: MindMapBranch, wanted: MindMapBranch, id = "0"): string {
  if (root === wanted) return id;
  for (const [index, child] of root.children.entries()) {
    const found = idOf(child, wanted, `${id}.${index}`);
    if (found) return found;
  }
  return "";
}

export type MindMapPlace = "before" | "after" | "into";

/** Put a branch beside or under another, and say where it landed. The centre
 * has no beside, so anything put there goes under it. */
export function placeBranch(root: MindMapBranch, branch: MindMapBranch, target: string, place: MindMapPlace): string {
  const beside = place === "into" ? undefined : branchAt(root, parentId(target));
  const under = branchAt(root, target);
  if (!under) return "";
  if (beside && target !== "0") beside.children.splice(beside.children.indexOf(under) + (place === "after" ? 1 : 0), 0, branch);
  else {
    under.children.push(branch);
    under.folded = false;
  }
  return idOf(root, branch);
}

/** Take a branch, with all that hangs from it, out of the map. */
export function takeBranch(root: MindMapBranch, id: string): MindMapBranch | undefined {
  const parent = id === "0" ? undefined : branchAt(root, parentId(id));
  return parent?.children.splice(Number(id.slice(id.lastIndexOf(".") + 1)), 1)[0];
}

/** Move a branch somewhere else; "" when it cannot go there (into itself). */
export function moveBranch(root: MindMapBranch, id: string, target: string, place: MindMapPlace): string {
  const under = branchAt(root, target);
  if (id === "0" || !under || target === id || target.startsWith(`${id}.`)) return "";
  const branch = takeBranch(root, id);
  // Taking it out may have moved the target up one, so ask for it again.
  return branch ? placeBranch(root, branch, idOf(root, under), place) : "";
}

/** Branches out of pasted text: an indented list, with or without bullets. */
export function pastedBranches(text: string): MindMapBranch[] {
  const plain = text.replace(/^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, "$1");
  // A quoted line has no branch above it to be the note of.
  return parseOutline(`-\n${plain.replace(/^\s*(?=>)/, "$&\\")}`).children;
}

/** A card's size when there is no page to measure it on. */
function guessedSize(branch: MindMapBranch): { width: number; height: number } {
  return { width: Math.min(240, Math.max(48, branch.text.length * 7 + 26)), height: 34 };
}

/**
 * Where every card of the map stands, and the curve that joins it to the
 * branch it grew from. The arrangement is AFFiNE's: a branch takes as much
 * height as its family needs and stands in the middle of it, one step out
 * from its parent, to the right, to the left, or half on each side. A map
 * that would be tall and narrow that way is put in columns (`planColumns`).
 */
export function layoutMindMap(
  root: MindMapBranch,
  side: MindMapSide = "right",
  sizeOf: (branch: MindMapBranch, id: string) => { width: number; height: number } = guessedSize,
  plan: MindMapColumns | null = planColumns(root, side),
): MindMapLayout {
  if (side === "tree") return layoutRows(root, sizeOf);
  if (plan) return layoutColumns(root, sizeOf, plan);
  const cards: MindMapCard[] = [];
  const joined: [MindMapCard, MindMapCard][] = [];
  const sizes = new Map<string, { width: number; height: number; family: number }>();
  const shown = (branch: MindMapBranch) => (branch.folded ? [] : branch.children);
  const stack = (ids: string[]) => ids.reduce((total, id) => total + sizes.get(id)!.family, ROW_GAP * Math.max(0, ids.length - 1));
  const measure = (branch: MindMapBranch, id: string) => {
    const ids = shown(branch).map((child, index) => {
      measure(child, `${id}.${index}`);
      return `${id}.${index}`;
    });
    const size = sizeOf(branch, id);
    sizes.set(id, { ...size, family: Math.max(size.height, stack(ids)) });
  };
  measure(root, "0");

  const place = (branch: MindMapBranch, id: string, x: number, middle: number, way: "left" | "right", tone: number): MindMapCard => {
    const { width, height } = sizes.get(id)!;
    const card: MindMapCard = { id, depth: id.split(".").length - 1, text: branch.text, side: way, tone, x: way === "right" ? x : x - width, y: middle - height / 2, width, height };
    cards.push(card);
    return card;
  };
  const grow = (from: MindMapCard, children: { branch: MindMapBranch; id: string }[], way: "left" | "right") => {
    const middle = from.y + from.height / 2;
    let top = middle - stack(children.map((child) => child.id)) / 2;
    for (const { branch, id } of children) {
      const family = sizes.get(id)!.family;
      const x = way === "right" ? from.x + from.width + COLUMN_GAP : from.x - COLUMN_GAP;
      const card = place(branch, id, x, top + family / 2, way, from.depth === 0 ? Number(id.slice(2)) : from.tone);
      joined.push([from, card]);
      grow(card, shown(branch).map((child, index) => ({ branch: child, id: `${id}.${index}` })), way);
      top += family + ROW_GAP;
    }
  };
  // The centre stands at 0,0 while the map is built; everything is moved
  // afterwards so that the top left corner of the map is 0,0 instead.
  const centre = place(root, "0", 0, 0, "right", -1);
  const first = root.children.map((branch, index) => ({ branch, id: `0.${index}` }));
  const toRight = side === "right" ? first.length : side === "left" ? 0 : Math.ceil(first.length / 2);
  grow(centre, first.slice(0, toRight), "right");
  grow(centre, first.slice(toRight), "left");
  if (side === "left") centre.side = "left";

  const left = Math.min(...cards.map((card) => card.x));
  const top = Math.min(...cards.map((card) => card.y));
  for (const card of cards) { card.x -= left; card.y -= top; }
  const links = joined.map(([from, to]): MindMapLink => {
    const start = to.side === "right" ? from.x + from.width : from.x;
    const end = to.side === "right" ? to.x : to.x + to.width;
    const half = (start + end) / 2;
    const y1 = from.y + from.height / 2;
    const y2 = to.y + to.height / 2;
    return { from: from.id, to: to.id, tone: to.tone, path: `M ${start} ${y1} C ${half} ${y1}, ${half} ${y2}, ${end} ${y2}` };
  });
  return {
    cards,
    links,
    width: Math.ceil(Math.max(...cards.map((card) => card.x + card.width))),
    height: Math.ceil(Math.max(...cards.map((card) => card.y + card.height))),
  };
}

/** A branch with its family under it, in one column or several. */
interface Family {
  id: string;
  branch: MindMapBranch;
  own: { width: number; height: number };
  columns: { width: number; families: Family[] }[];
  width: number;
  height: number;
}

const stacked = (families: Family[], gap: number) => families.reduce((total, family) => total + family.height + gap, -gap);

/** Cut a list into at most `most` pieces, none much taller than the others. */
function cutList(heights: number[], most: number): number[] {
  const total = heights.reduce((sum, height) => sum + height + TREE_GAP, 0);
  for (let room = Math.max(total / most, ...heights); ; room *= 1.05) {
    const pieces: number[] = [];
    let used = Infinity;
    for (const height of heights) {
      if (used + height > room) { pieces.push(0); used = 0; }
      pieces[pieces.length - 1] += 1;
      used += height + TREE_GAP;
    }
    if (pieces.length <= most) return pieces;
  }
}

/** Which lists of a map go on in another column, and how many first-level branches stand to the right. */
export interface MindMapColumns {
  cuts: Map<string, number[]>;
  toRight: number;
}

type SizeOf = (branch: MindMapBranch, id: string) => { width: number; height: number };

/** Measure a branch with its family; `cut` says how many of a list go into each column. */
function gather(branch: MindMapBranch, id: string, size: SizeOf, cut: (id: string, inside: Family[]) => number[]): Family {
  const own = size(branch, id);
  const inside = branch.folded ? [] : branch.children.map((child, index) => gather(child, `${id}.${index}`, size, cut));
  const columns: Family["columns"] = [];
  let next = 0;
  for (const count of inside.length ? cut(id, inside) : []) {
    const families = inside.slice(next, (next += count));
    columns.push({ families, width: TREE_STEP + Math.max(...families.map((family) => family.width)) });
  }
  return {
    id, branch, own, columns,
    width: Math.max(own.width, columns.reduce((total, column) => total + column.width + LIST_GAP, -LIST_GAP)),
    height: own.height + (columns.length ? (columns.length > 1 ? BUS : TREE_GAP) + Math.max(...columns.map((column) => stacked(column.families, TREE_GAP))) : 0),
  };
}

const reach = (families: Family[]) => (families.length ? CENTRE_GAP + Math.max(...families.map((family) => family.width)) : 0);

/**
 * Whether a map is better in columns, and which. Every first-level branch then
 * heads a block with its family in it, the blocks stand beside the centre, and
 * a list too long for its block goes on in a column beside the first. How long
 * is too long is what brings the map nearest to the shape of a screen, and
 * within `room` where there is an edge to run into.
 *
 * This is decided from rough sizes and as if nothing were folded, so that
 * neither a letter typed nor a branch put away sends the others to new places.
 *
 * ponytail: first-level branches always stand in one stack to a side, so a
 * hundred of them with nothing under them is still a tall map.
 */
export function planColumns(map: MindMapBranch, side: MindMapSide, room = Infinity): MindMapColumns | null {
  if (side === "tree") return null;
  const opened = (branch: MindMapBranch): MindMapBranch => ({ text: branch.text, note: branch.note, children: branch.children.map(opened) });
  const root = opened(map);
  const roughly: SizeOf = ({ text, note = "" }) => ({
    width: Math.min(240, 70 + 84 * Math.floor(Math.max(text.length, note.length) / 12)),
    height: 30 + 19 * Math.floor(text.length / 34) + (note ? note.split("\n").reduce((tall, line) => tall + 17 * (1 + Math.floor(line.length / 36)), 8) : 0),
  });
  const curves = layoutMindMap(root, side, roughly, null);
  if (curves.height < TALL || curves.width > curves.height * 1.2) return null;

  const plan = (limit: number) => {
    const cuts = new Map<string, number[]>();
    const families = root.children.map((branch, index) => gather(branch, `0.${index}`, roughly, (id, inside) => {
      // What is deeper has less of the height left to it.
      const left = Math.max(60, limit - 36 * (id.split(".").length - 1));
      const cut = cutList(inside.map((family) => family.height), Math.min(inside.length, Math.ceil(stacked(inside, TREE_GAP) / left)));
      cuts.set(id, cut);
      return cut;
    }));
    // The first of them go to the right, as many as make the two sides equally tall.
    const tall = (count: number) => Math.max(stacked(families.slice(0, count), FAMILY_GAP), stacked(families.slice(count), FAMILY_GAP));
    let toRight = side === "left" ? 0 : families.length;
    if (side === "both") for (let count = families.length - 1; count > 0; count -= 1) if (tall(count) < tall(toRight)) toRight = count;
    const width = reach(families.slice(0, toRight)) + 160 + reach(families.slice(toRight)), height = tall(toRight);
    return { cuts, toRight, height, off: Math.abs(Math.log(width / height / WIDE_SHAPE)) + 5 * Math.max(0, width / room - 1) };
  };
  let best = plan(4000);
  for (let limit = 3000; limit > 90; limit /= 1.25) {
    const next = plan(limit);
    if (next.off < best.off - 0.001) best = next;
  }
  return best.height < curves.height * 0.85 ? best : null;
}

function layoutColumns(root: MindMapBranch, sizeOf: SizeOf, plan: MindMapColumns): MindMapLayout {
  const cards: MindMapCard[] = [];
  const links: MindMapLink[] = [];
  const add = (id: string, branch: MindMapBranch, side: "left" | "right", x: number, y: number, size: { width: number; height: number }): MindMapCard => {
    const card: MindMapCard = { id, depth: id.split(".").length - 1, text: branch.text, side, tone: id === "0" ? -1 : Number(id.split(".")[1]), x, y, width: size.width, height: size.height };
    cards.push(card);
    return card;
  };
  const middle = sizeOf(root, "0");
  const families = root.children.map((branch, index) => gather(branch, `0.${index}`, sizeOf, (id) => plan.cuts.get(id)!));
  const right = families.slice(0, plan.toRight), left = families.slice(plan.toRight);
  const height = Math.max(middle.height, stacked(right, FAMILY_GAP), stacked(left, FAMILY_GAP));
  const start = reach(left), end = start + middle.width;
  add("0", root, plan.toRight ? "right" : "left", start, (height - middle.height) / 2, middle);

  for (const [way, side] of [[1, right], [-1, left]] as const) {
    // Both sides are laid out as the right one is; the left is its mirror image.
    const put = (family: Family, from: number, y: number): MindMapCard => {
      const card = add(family.id, family.branch, way > 0 ? "right" : "left", way > 0 ? from : from - family.own.width, y, family.own);
      const under = y + card.height;
      const bus = under + BUS / 2;
      const line = from + way * TREE_LINE;
      let edge = from;
      for (const column of family.columns) {
        const trunk = edge + way * TREE_LINE;
        let top = under + (family.columns.length > 1 ? BUS : TREE_GAP);
        for (const child of column.families) {
          const at = put(child, edge + way * TREE_STEP, top);
          const level = top + at.height / 2;
          const over = trunk === line ? "" : ` V ${bus - 6} Q ${line} ${bus} ${line + way * 6} ${bus} H ${trunk - way * 6} Q ${trunk} ${bus} ${trunk} ${bus + 6}`;
          links.push({ from: family.id, to: child.id, tone: card.tone, path: `M ${line} ${under}${over} V ${level - 8} Q ${trunk} ${level} ${trunk + way * 8} ${level} H ${edge + way * TREE_STEP}` });
          top += child.height + TREE_GAP;
        }
        edge += way * (column.width + LIST_GAP);
      }
      return card;
    };
    const from = way > 0 ? end : start, to = from + way * CENTRE_GAP, half = (from + to) / 2;
    let top = (height - stacked(side, FAMILY_GAP)) / 2;
    for (const family of side) {
      const card = put(family, to, top);
      const level = top + card.height / 2;
      links.push({ from: "0", to: family.id, tone: card.tone, path: `M ${from} ${height / 2} C ${half} ${height / 2}, ${half} ${level}, ${to} ${level}` });
      top += family.height + FAMILY_GAP;
    }
  }
  return { cards, links, width: Math.ceil(end + reach(right)), height: Math.ceil(height) };
}

/** The tree: a row to a branch, joined to its parent by a line down the side. */
function layoutRows(root: MindMapBranch, sizeOf: (branch: MindMapBranch, id: string) => { width: number; height: number }): MindMapLayout {
  const cards: MindMapCard[] = [];
  const links: MindMapLink[] = [];
  let y = 0;
  const walk = (branch: MindMapBranch, id: string, from?: MindMapCard) => {
    const depth = id.split(".").length - 1;
    const card: MindMapCard = { id, depth, text: branch.text, side: "right", tone: from ? (depth === 1 ? Number(id.slice(2)) : from.tone) : -1, x: depth * TREE_STEP, y, ...sizeOf(branch, id) };
    cards.push(card);
    y += card.height + TREE_GAP;
    if (from) {
      const x = from.x + TREE_LINE;
      const middle = card.y + card.height / 2;
      // The first line down is shared by every first-level branch, so it has no one's colour.
      links.push({ from: from.id, to: id, tone: depth === 1 ? -1 : card.tone, path: `M ${x} ${from.y + from.height} V ${middle - 8} Q ${x} ${middle} ${x + 8} ${middle} H ${card.x}` });
    }
    if (!branch.folded) branch.children.forEach((child, index) => walk(child, `${id}.${index}`, card));
  };
  walk(root, "0");
  return { cards, links, width: Math.ceil(Math.max(...cards.map((card) => card.x + card.width))), height: Math.ceil(y - TREE_GAP) };
}

/** Everything the map says, for a reader who is not looking at the picture. */
export function mindMapWords(root: MindMapBranch): string {
  const words: string[] = [];
  const walk = (branch: MindMapBranch) => {
    if (branch.text) words.push(branch.text);
    if (branch.note) words.push(branch.note);
    branch.children.forEach(walk);
  };
  walk(root);
  return words.join(", ");
}
