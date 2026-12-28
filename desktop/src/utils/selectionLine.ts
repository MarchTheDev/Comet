export interface LineBox { left: number; right: number; top: number; bottom: number }

/**
 * The first line of the selected words that is on screen, for the formatting
 * bar to sit over. Only the words are measured: a box of the range itself can
 * be a whole block, as wide as the page, and Select all in a long note starts
 * far above what is being looked at.
 *
 * With no words on screen (an image, an empty line) it is the part of the
 * selection's own box that is; null when none of the selection is on screen.
 */
export function firstVisibleLine(range: Range, view: { top: number; bottom: number }): LineBox | null {
  const doc = range.startContainer.ownerDocument!;
  const words = doc.createRange();
  const walker = doc.createTreeWalker(range.commonAncestorContainer, 4 /* NodeFilter.SHOW_TEXT */);
  let line: LineBox | null = null;
  // A walker never visits its own root, which is the text itself when the
  // selection is inside a single run of words.
  let node: Node | null = walker.root.nodeType === 3 ? walker.root : walker.nextNode();
  walk: for (; node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    words.selectNodeContents(node);
    if (node === range.startContainer) words.setStart(node, range.startOffset);
    if (node === range.endContainer) words.setEnd(node, range.endOffset);
    for (const box of words.getClientRects()) {
      const middle = (box.top + box.bottom) / 2;
      if (box.width <= 0 || middle < view.top) continue;
      if (middle > view.bottom) break walk;
      if (!line) line = { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      else if (middle > line.bottom) break walk;
      else {
        line.left = Math.min(line.left, box.left);
        line.right = Math.max(line.right, box.right);
        line.top = Math.min(line.top, box.top);
        line.bottom = Math.max(line.bottom, box.bottom);
      }
    }
  }
  if (line) return line;
  const box = range.getBoundingClientRect();
  if (box.height <= 0 || box.bottom < view.top || box.top > view.bottom) return null;
  const top = Math.max(box.top, view.top);
  return { left: box.left, right: box.right, top, bottom: top };
}
