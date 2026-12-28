/** Making a page out of a photo of one: its four corners pulled straight, and its paper made white. */
export interface Point { x: number; y: number }
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

/** Where a point of a flat page (0 to 1 across and down) lies in the photo whose corners go round from the top left. */
export function onPhoto([p0, p1, p2, p3]: readonly Point[]): (u: number, v: number) => Point {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x, d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y;
  return (u, v) => { const w = g * u + h * v + 1; return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w }; };
}

/** The page between the corners, straight on, at most `most` pixels long. */
export function flatten(photo: Pixels, corners: readonly Point[], most = 1600): Pixels {
  const side = (a: number, b: number) => Math.hypot(corners[a].x - corners[b].x, corners[a].y - corners[b].y);
  const wide = Math.max(side(0, 1), side(3, 2)), tall = Math.max(side(0, 3), side(1, 2)), scale = Math.min(1, most / Math.max(wide, tall, 1));
  const width = Math.max(1, Math.round(wide * scale)), height = Math.max(1, Math.round(tall * scale)), data = new Uint8ClampedArray(width * height * 4), from = onPhoto(corners);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = from((x + 0.5) / width, (y + 0.5) / height), px = Math.max(0, Math.min(photo.width - 1.001, at.x - 0.5)), py = Math.max(0, Math.min(photo.height - 1.001, at.y - 0.5));
    const left = Math.floor(px), top = Math.floor(py), fx = px - left, fy = py - top, one = (top * photo.width + left) * 4, below = one + (top + 1 < photo.height ? photo.width * 4 : 0), out = (y * width + x) * 4;
    for (let c = 0; c < 3; c += 1) data[out + c] = (photo.data[one + c] * (1 - fx) + photo.data[one + 4 + c] * fx) * (1 - fy) + (photo.data[below + c] * (1 - fx) + photo.data[below + 4 + c] * fx) * fy;
    data[out + 3] = 255;
  }
  return { data, width, height };
}

/** Ink on white paper: each part of the page is measured against the paper around it, so a shadow over it goes. */
export function whiten(page: Pixels): Pixels {
  const { width, height, data } = page, block = 32, cols = Math.ceil(width / block) + 1, rows = Math.ceil(height / block) + 1;
  const light = (at: number) => data[at] * 0.3 + data[at + 1] * 0.59 + data[at + 2] * 0.11;
  // The paper is the lighter half of what is around a point.
  const paper = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1) {
    const all: number[] = [];
    for (let y = Math.max(0, row * block - block); y < Math.min(height, row * block + block); y += 4) for (let x = Math.max(0, col * block - block); x < Math.min(width, col * block + block); x += 4) all.push(light((y * width + x) * 4));
    all.sort((a, b) => a - b);
    paper[row * cols + col] = Math.max(40, all[Math.floor(all.length * 0.8)] ?? 255);
  }
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const col = Math.floor(x / block), row = Math.floor(y / block), fx = x / block - col, fy = y / block - row, at = row * cols + col;
    const around = (paper[at] * (1 - fx) + paper[at + 1] * fx) * (1 - fy) + (paper[at + cols] * (1 - fx) + paper[at + cols + 1] * fx) * fy;
    const pixel = (y * width + x) * 4, value = ((light(pixel) / around - 0.45) / 0.45) * 255;
    out[pixel] = out[pixel + 1] = out[pixel + 2] = value; out[pixel + 3] = 255;
  }
  return { data: out, width, height };
}
