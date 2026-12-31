/**
 * Where each document was last looked at, so that it opens there again. Kept on this device only: a phone and a
 * computer are rarely at the same line, and what is kept is about the size of their screens.
 *
 * A place is a few numbers under the file's path. A view that keeps more than one thing about a file adds
 * `\n` and a word to the path, which no path has.
 */
export type Place = Record<string, number>;

const KEY = "comet:places:v1", MOST = 500;
let on = true;
let places: Map<string, Place> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** As chosen in the settings. Off, nothing is kept and everything opens at its start. */
export const rememberPlaces = (wanted: boolean) => { on = wanted; };
export const remembersPlaces = () => on;

function all(): Map<string, Place> {
  if (places) return places;
  places = new Map();
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (kept && typeof kept === "object") for (const [key, place] of Object.entries(kept)) {
      if (place && typeof place === "object") places.set(key, Object.fromEntries(Object.entries(place).filter(([, value]) => Number.isFinite(value))) as Place);
    }
  } catch { /* everything opens at its start */ }
  return places;
}
/** Write what is waiting to be written, now. */
export function savePlaces(): void {
  if (timer === undefined) return;
  clearTimeout(timer); timer = undefined;
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all()))); } catch { /* remembered until the app closes */ }
}
const soon = () => { timer ??= setTimeout(savePlaces, 300); };
// A phone may end an app that is put aside without another word.
for (const leaving of ["pagehide", "visibilitychange"]) globalThis.addEventListener?.(leaving, savePlaces);

export const readPlace = (key: string): Place | undefined => (on && key ? all().get(key) : undefined);
export function keepPlace(key: string, place: Place): void {
  if (!on || !key) return;
  const kept = all();
  // The last one looked at is the last to be let go.
  kept.delete(key); kept.set(key, place);
  if (kept.size > MOST) kept.delete(kept.keys().next().value!);
  soon();
}
/** Files were renamed or moved: their places go with them. */
export function movePlaces(moved: (path: string) => string): void {
  for (const [key, place] of [...all()]) {
    const [path, view] = key.split("\n"), to = moved(path);
    if (to !== path) { all().delete(key); all().set(view ? `${to}\n${view}` : to, place); soon(); }
  }
}

/**
 * Scroll a document to where it was left, and remember from then on where it is. In a note or a PDF that is the block
 * at the top of the view and how far into it, so it holds at another width too. Pictures and embeds take their room
 * only once they have loaded: until the person does something, the place is found again each time the text grows.
 */
export function holdPlace(scroller: HTMLElement, key: string, start: Place | undefined = readPlace(key)): () => void {
  if (!on || !key) return () => {};
  const blocks = () => scroller.querySelector(".ProseMirror, .pdf-pages")?.children;
  /** The whole page may be scaled in the settings, and only what is measured on the screen knows of it. */
  const measure = () => { const box = scroller.getBoundingClientRect(); return { top: box.top, scale: box.height / scroller.offsetHeight || 1 }; };
  let held = !!(start?.top || start?.left), high = 0, at = 0, across = 0;
  const go = () => {
    if (!held || !start) return;
    const block = start.block === undefined ? undefined : blocks()?.[start.block];
    let top = start.top ?? 0;
    if (block) { const { top: edge, scale } = measure(), own = block.getBoundingClientRect(); top = scroller.scrollTop + (own.top - edge + own.height * (start.part ?? 0)) / scale; }
    scroller.scrollTop = top; scroller.scrollLeft = start.left ?? 0;
    high = scroller.scrollHeight; at = scroller.scrollTop; across = scroller.scrollLeft;
  };
  const grown = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(go);
  const page = scroller.ownerDocument, acts = ["wheel", "touchstart", "pointerdown", "keydown"];
  const release = () => {
    held = false; delete scroller.dataset.held;
    grown?.disconnect();
    for (const act of acts) page.removeEventListener(act, release, true);
  };
  const look = () => {
    if (held) {
      if (scroller.scrollHeight !== high) { go(); return; }
      if (Math.abs(scroller.scrollTop - at) < 3 && Math.abs(scroller.scrollLeft - across) < 3) return;
      // Something else moved it: a search, the outline, a scroll bar.
      release();
    }
    if (!scroller.clientHeight) return;
    const place: Place = { top: Math.round(scroller.scrollTop) };
    if (scroller.scrollLeft) place.left = Math.round(scroller.scrollLeft);
    const list = blocks(), { top: edge } = measure();
    if (list?.length && list[0].getBoundingClientRect().top < edge) {
      // The first block that ends below the top of the view; they stand in order.
      let low = 0, end = list.length - 1;
      while (low < end) { const middle = (low + end) >> 1; if (list[middle].getBoundingClientRect().bottom > edge) end = middle; else low = middle + 1; }
      const own = list[low].getBoundingClientRect();
      place.block = low; place.part = own.height ? Math.max(0, Math.min(1, (edge - own.top) / own.height)) : 0;
    }
    keepPlace(key, place);
  };
  if (held) {
    // Whoever watches the page move can tell this from the person scrolling.
    scroller.dataset.held = "";
    go();
    for (const child of [scroller, ...scroller.children, ...[scroller.querySelector(".ProseMirror, .pdf-pages")].filter((root) => root !== null)]) grown?.observe(child);
    for (const act of acts) page.addEventListener(act, release, { capture: true, passive: true });
  }
  scroller.addEventListener("scroll", look, { passive: true });
  return () => { release(); scroller.removeEventListener("scroll", look); };
}
