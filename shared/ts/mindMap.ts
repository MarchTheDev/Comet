/**
 * A mind map in a note, the way AFFiNE draws one: a central idea with its
 * branches, each branch opening to the right of the one it grew from, joined
 * by quiet curves.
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
}

export interface MindMapCard {
  /** A place in the tree: `0`, `0.1`, `0.1.2`, and so on. */
  id: string;
  depth: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MindMapLink {
  from: string;
  to: string;
  path: string;
}

export interface MindMapLayout {
  cards: MindMapCard[];
  links: MindMapLink[];
  width: number;
  height: number;
}

/** The parts of the CHOSEN code fence's own words: one per line, with the
 * indentation that says whether a branch is a child. */
export interface OutlineLine {
  text: string;
  indent: number;
  /** The line as it stands in the fence, from 0. */
  line: number;
}

export const MIND_MAP_LANGUAGE = "mindmap";
export const MIND_MAP_START = "Central idea\n  First branch\n  Second branch";

const ROW = 40;
const ROW_GAP = 18;
const COLUMN_GAP = 52;
const CARD_HEIGHT = 34;
const MIN_CARD_WIDTH = 96;
const MAX_CARD_WIDTH = 224;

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
  const root: MindMapBranch = { text: lines[0]?.text ?? "", children: [] };
  const stack: { indent: number; branch: MindMapBranch }[] = [{ indent: -1, branch: root }];
  for (const line of lines.slice(1)) {
    while (stack.length > 1 && stack[stack.length - 1].indent >= line.indent) stack.pop();
    const parent = stack[stack.length - 1].branch;
    const branch: MindMapBranch = { text: line.text, children: [] };
    parent.children.push(branch);
    stack.push({ indent: line.indent, branch });
  }
  return root;
}

/** A branch as the line that would write it: the map's words, ready for
 * `+ Branch` and `+ Child` to place in the outline. */
export function branchLine(text: string, depth: number): string {
  return `${"  ".repeat(Math.max(0, depth))}${text}`;
}

function cardWidth(text: string): number {
  const longest = text.split(/[\s/]+/).reduce((most, word) => Math.max(most, word.length), 0);
  const wanted = Math.max(longest * 7 + 26, Math.min(MAX_CARD_WIDTH, text.length * 6.6 + 26));
  return Math.round(Math.min(MAX_CARD_WIDTH, Math.max(MIN_CARD_WIDTH, wanted)));
}

interface Placed {
  branch: MindMapBranch;
  depth: number;
  id: string;
  width: number;
  /** How tall this branch and everything under it stands. */
  height: number;
  /** The middle of the card, from the top of the whole map. */
  middle: number;
}

/**
 * Where every card of the map stands, and the curve that joins it to the
 * branch it grew from.
 *
 * Branches are stacked in the order they are written, and a branch takes as
 * much room as its children need: the parents of a tall family sit in the
 * middle of it, which is what makes a mind map read as a map and not as a
 * list with lines on it.
 */
export function layoutMindMap(root: MindMapBranch): MindMapLayout {
  const widths: number[] = [];
  const measure = (branch: MindMapBranch, depth: number) => {
    widths[depth] = Math.max(widths[depth] ?? 0, cardWidth(branch.text));
    for (const child of branch.children) measure(child, depth + 1);
  };
  measure(root, 0);

  const columns: number[] = [];
  widths.forEach((_width, depth) => {
    columns[depth] = depth === 0 ? 0 : columns[depth - 1] + (widths[depth - 1] ?? MIN_CARD_WIDTH) + COLUMN_GAP;
  });

  // How tall each branch's own family stands.
  const familyHeight = (branch: MindMapBranch): number => {
    if (!branch.children.length) return Math.max(ROW, CARD_HEIGHT);
    const children = branch.children.map(familyHeight);
    return Math.max(CARD_HEIGHT, children.reduce((total, height) => total + height, 0) + ROW_GAP * (children.length - 1));
  };

  const placed: Placed[] = [];
  const walk = (branch: MindMapBranch, depth: number, id: string, top: number) => {
    const height = familyHeight(branch);
    const children = branch.children;
    const childrenHeight = children.length
      ? children.map(familyHeight).reduce((total, value) => total + value, 0) + ROW_GAP * (children.length - 1)
      : 0;
    const middle = children.length ? top + childrenHeight / 2 : top + height / 2;
    placed.push({ branch, depth, id, width: widths[depth] ?? MIN_CARD_WIDTH, height, middle });
    let cursor = top + (height - childrenHeight) / 2;
    children.forEach((child, index) => {
      const childHeight = familyHeight(child);
      walk(child, depth + 1, `${id}.${index}`, cursor);
      cursor += childHeight + ROW_GAP;
    });
  };
  walk(root, 0, "0", 0);

  const cards: MindMapCard[] = placed.map((entry) => ({
    id: entry.id,
    depth: entry.depth,
    text: entry.branch.text,
    x: columns[entry.depth] ?? 0,
    y: entry.middle - CARD_HEIGHT / 2,
    width: entry.width,
    height: CARD_HEIGHT,
  }));
  const byId = new Map(cards.map((card) => [card.id, card]));

  const links: MindMapLink[] = [];
  for (const entry of placed) {
    entry.branch.children.forEach((_child, index) => {
      const to = byId.get(`${entry.id}.${index}`);
      const from = byId.get(entry.id);
      if (!from || !to) return;
      const x1 = from.x + from.width;
      const y1 = from.y + from.height / 2;
      const x2 = to.x;
      const y2 = to.y + to.height / 2;
      const reach = Math.max(18, (x2 - x1) / 2);
      links.push({ from: from.id, to: to.id, path: `M ${x1} ${y1} C ${x1 + reach} ${y1}, ${x2 - reach} ${y2}, ${x2} ${y2}` });
    });
  }

  const width = cards.reduce((most, card) => Math.max(most, card.x + card.width), MIN_CARD_WIDTH);
  const height = placed.reduce((most, entry) => Math.max(most, entry.middle + entry.height / 2), CARD_HEIGHT);
  return { cards, links, width: Math.round(width), height: Math.round(height) };
}

/** The line the caret sits on, in the outline. */
function caretLine(text: string, caret: number): number {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const at = before.split(/\r?\n/).length - 1;
  // A caret at the very start of a line belongs to that line.
  return at >= 0 ? at : 0;
}

/**
 * `+ Branch`: a new line after the caret's own, at the same depth, so Enter
 * in an outline and this press build the same shape. `+ Child`: a line one
 * level deeper, under the caret's own, so a branch can grow without typing
 * spaces first.
 */
export function addOutlineLine(text: string, caret: number, text_after: string, asChild: boolean): { text: string; caret: number } {
  const lines = text.split(/\r?\n/);
  const at = caretLine(text, caret);
  const line = lines[at] ?? "";
  const depth = Math.floor(lineIndent(line) / 2);
  const nextDepth = asChild ? depth + 1 : depth;
  const added = branchLine(text_after, nextDepth);
  lines.splice(at + 1, 0, added);
  const joined = lines.join("\n");
  const caretAt = lines.slice(0, at + 1).join("\n").length + 1 + added.length;
  return { text: joined, caret: caretAt };
}

/** Everything the map says, for a reader who is not looking at the picture. */
export function mindMapWords(root: MindMapBranch): string {
  const words: string[] = [];
  const walk = (branch: MindMapBranch) => {
    if (branch.text) words.push(branch.text);
    branch.children.forEach(walk);
  };
  walk(root);
  return words.join(", ");
}
