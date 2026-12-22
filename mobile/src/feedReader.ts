/**
 * Reading feeds: what a site's feed says (RSS, Atom or JSON Feed), which
 * articles this device has fetched, and which of them were read or saved.
 *
 * Which feeds a workspace follows travels with the workspace (stores.ts). The
 * articles do not: each device fetches them itself, as the desktop app does.
 *
 * What a site sends is never put on the page as it came. An article is turned
 * into plain pieces first (text with a few marks, headings, lists, pictures),
 * and only those are drawn, so nothing a site wrote can run in the app.
 */
import { normalizeFeedUrl } from "../../shared/ts/feedAddress";

export interface Article {
  id: string;
  /** The address of the feed it came from. */
  feed: string;
  title: string;
  link: string;
  /** When it was published, in milliseconds; 0 when the feed does not say. */
  date: number;
  summary: string;
  /** What the feed carried of the article, as the site wrote it. Only ever read through `articleBlocks`. */
  html: string;
  image: string;
}
export interface ParsedFeed { title: string; siteUrl: string; articles: Article[] }

const MAX_ARTICLES = 40, MAX_HTML = 60_000, MAX_SUMMARY = 240;
const parser = (): DOMParser => (typeof DOMParser !== "undefined" ? new DOMParser() : new window.DOMParser());
const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

/** A web address a person may be sent to; "" for anything else (`javascript:` and the like). */
export function webAddress(raw: string | null | undefined, base: string): string {
  if (!raw) return "";
  try {
    const parsed = new URL(raw.trim(), base || undefined);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : "";
  } catch { return ""; }
}
/** The text of something a site wrote, without its marks. */
export function plainText(html: string): string {
  if (!/[<&]/.test(html)) return squeeze(html);
  // the end of a paragraph, a heading or a list item is the end of a word too
  const spaced = html.replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr|td|th|dd|dt|figcaption|section|article)\s*>|<br\s*\/?>/gi, "$& ");
  try { return squeeze(parser().parseFromString(spaced, "text/html").body?.textContent ?? ""); } catch { return squeeze(html.replace(/<[^>]*>/g, " ")); }
}
function articleId(feed: string, key: string): string {
  let a = 5381, b = 52711;
  for (const char of `${feed}\n${key}`) { const code = char.codePointAt(0)!; a = (a * 33 ^ code) >>> 0; b = (b * 31 + code) >>> 0; }
  return a.toString(36) + b.toString(36);
}
const when = (text: string): number => { const time = Date.parse(text.trim()); return Number.isFinite(time) ? time : 0; };

const children = (element: Element, name: string) => [...element.children].filter((child) => child.localName.toLowerCase() === name);
const child = (element: Element, ...names: string[]) => { for (const name of names) { const found = children(element, name)[0]; if (found) return found; } return undefined; };
const textOf = (element: Element, ...names: string[]) => (child(element, ...names)?.textContent ?? "").trim();

function finish(feed: string, base: string, raw: { key: string; title: string; link: string; date: number; html: string; summary: string; image: string }): Article | null {
  const link = webAddress(raw.link, base);
  const title = cut(plainText(raw.title), 300) || cut(plainText(raw.summary || raw.html), 80) || link;
  if (!title) return null;
  const html = raw.html.length > MAX_HTML ? "" : raw.html;
  return { id: articleId(feed, raw.key || link || `${title}${raw.date}`), feed, title, link, date: raw.date, summary: cut(plainText(raw.summary || raw.html), MAX_SUMMARY), html, image: webAddress(raw.image, base) };
}

/** What a feed says. Null when the text is not a feed. `address` is where it was fetched from. */
export function parseFeed(body: string, address: string): ParsedFeed | null {
  const feed = normalizeFeedUrl(address) ?? address;
  const text = body.replace(/^\uFEFF/, "").trimStart();
  const articles: Article[] = [];
  const add = (article: Article | null) => { if (article && articles.length < MAX_ARTICLES && !articles.some((known) => known.id === article.id)) articles.push(article); };
  if (text.startsWith("{")) {
    try {
      const doc = JSON.parse(text) as { version?: unknown; title?: unknown; home_page_url?: unknown; items?: unknown };
      if (typeof doc.version !== "string" || !doc.version.includes("jsonfeed") || !Array.isArray(doc.items)) return null;
      const word = (value: unknown) => (typeof value === "string" ? value : "");
      for (const item of doc.items as Array<Record<string, unknown>>) {
        if (!item || typeof item !== "object") continue;
        add(finish(feed, address, { key: word(item.id) || String(item.id ?? ""), title: word(item.title), link: word(item.url) || word(item.external_url), date: when(word(item.date_published) || word(item.date_modified)), html: word(item.content_html) || word(item.content_text), summary: word(item.summary), image: word(item.image) || word(item.banner_image) }));
      }
      return { title: cut(squeeze(word(doc.title)), 120), siteUrl: webAddress(word(doc.home_page_url), address), articles };
    } catch { return null; }
  }
  let root: Element | null = null;
  try {
    const doc = parser().parseFromString(text, "text/xml");
    if (doc.getElementsByTagName("parsererror").length) return null;
    root = doc.documentElement;
  } catch { return null; }
  if (!root) return null;
  const kind = root.localName.toLowerCase();
  const picture = (item: Element): string => {
    for (const media of [...children(item, "thumbnail"), ...children(item, "content"), ...children(item, "enclosure")]) {
      const url = media.getAttribute("url"), type = media.getAttribute("type") ?? "", medium = media.getAttribute("medium") ?? "";
      if (url && (media.localName === "thumbnail" || type.startsWith("image/") || medium === "image" || (!type && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url)))) return url;
    }
    return "";
  };
  if (kind === "feed") {
    const linkOf = (element: Element) => { const links = children(element, "link"); return (links.find((link) => (link.getAttribute("rel") ?? "alternate") === "alternate") ?? links[0])?.getAttribute("href") ?? ""; };
    for (const entry of children(root, "entry")) {
      add(finish(feed, address, { key: textOf(entry, "id"), title: textOf(entry, "title"), link: linkOf(entry), date: when(textOf(entry, "published", "updated")), html: textOf(entry, "content"), summary: textOf(entry, "summary"), image: picture(entry) }));
    }
    return { title: cut(plainText(textOf(root, "title")), 120), siteUrl: webAddress(linkOf(root), address), articles };
  }
  if (kind === "rss" || kind === "rdf") {
    const channel = child(root, "channel");
    if (!channel) return null;
    // RSS 1.0 lists its items beside the channel, the later versions inside it
    for (const item of [...children(channel, "item"), ...children(root, "item")]) {
      add(finish(feed, address, { key: textOf(item, "guid"), title: textOf(item, "title"), link: textOf(item, "link"), date: when(textOf(item, "pubdate", "date", "published")), html: textOf(item, "encoded") || textOf(item, "description"), summary: textOf(item, "description"), image: picture(item) }));
    }
    return { title: cut(plainText(textOf(channel, "title")), 120), siteUrl: webAddress(textOf(channel, "link"), address), articles };
  }
  return null;
}

/** The feed a web page names, when the address typed was a page and not a feed. */
export function discoverFeed(body: string, address: string): string {
  try {
    const doc = parser().parseFromString(body, "text/html");
    for (const link of doc.querySelectorAll("link[href]")) {
      const rel = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/), type = (link.getAttribute("type") ?? "").toLowerCase();
      if (rel.includes("alternate") && /rss|atom|feed\+json|xml/.test(type)) { const found = webAddress(link.getAttribute("href"), address); if (found) return found; }
    }
  } catch { /* not a page that can be read */ }
  return "";
}

export interface Fetcher { fetchText(url: string): Promise<{ finalUrl: string; contentType: string; body: string }> }
/** Fetch a feed. The address may be the site's page: the feed it names is fetched then, and its address is what is said back. */
export async function fetchFeed(device: Fetcher, address: string): Promise<{ url: string; feed: ParsedFeed }> {
  const first = await device.fetchText(address);
  const direct = parseFeed(first.body, address);
  if (direct) return { url: address, feed: direct };
  const named = normalizeFeedUrl(discoverFeed(first.body, first.finalUrl || address));
  if (!named || named === address) throw new Error("No feed was found at that address.");
  const second = await device.fetchText(named);
  const found = parseFeed(second.body, named);
  if (!found) throw new Error("No feed was found at that address.");
  return { url: named, feed: found };
}

// --- an article as plain pieces ---------------------------------------------------------------------------------------
export interface Run { text: string; bold?: boolean; italic?: boolean; code?: boolean; href?: string }
export type Block =
  | { kind: "text"; level: 0 | 2 | 3 | 4; quote: boolean; bullet: string; runs: Run[] }
  | { kind: "pre"; text: string }
  | { kind: "image"; src: string; alt: string }
  | { kind: "rule" };

const SKIPPED = new Set(["script", "style", "iframe", "noscript", "svg", "math", "form", "template", "object", "embed", "video", "audio", "canvas", "head", "title", "button", "input", "select", "textarea", "nav", "link", "meta"]);
const BOXES = new Set(["p", "div", "section", "article", "main", "header", "footer", "aside", "figure", "figcaption", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "dl", "dt", "dd", "details", "summary", "center", "address", "li"]);

/** The pieces of an article: text, headings, list items, pictures. Nothing else of what the site wrote survives. */
export function articleBlocks(html: string, base: string): Block[] {
  if (!html.trim()) return [];
  let body: Element | null = null;
  try { body = parser().parseFromString(html, "text/html").body; } catch { return []; }
  if (!body) return [];
  const blocks: Block[] = [];
  let line: Run[] = [];
  let shape = { level: 0 as 0 | 2 | 3 | 4, quote: false, bullet: "" };
  let room = 200_000;
  const flush = () => {
    const runs = line; line = [];
    while (runs.length && !runs[0].text.trim()) runs.shift();
    while (runs.length && !runs[runs.length - 1].text.trim()) runs.pop();
    if (!runs.length || blocks.length >= 600) return;
    runs[0] = { ...runs[0], text: runs[0].text.trimStart() };
    runs[runs.length - 1] = { ...runs[runs.length - 1], text: runs[runs.length - 1].text.trimEnd() };
    blocks.push({ kind: "text", ...shape, runs });
    shape = { ...shape, bullet: "" };
  };
  const walk = (node: Node, marks: Omit<Run, "text">) => {
    if (room <= 0) return;
    if (node.nodeType === 3) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ");
      if (!text || (text === " " && (!line.length || line[line.length - 1].text.endsWith(" ")))) return;
      room -= text.length;
      line.push({ text, ...marks });
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as Element, tag = element.localName.toLowerCase();
    if (SKIPPED.has(tag)) return;
    const inside = (next: Omit<Run, "text"> = marks) => { for (const item of [...element.childNodes]) walk(item, next); };
    if (tag === "br") { if (line.length) line.push({ text: "\n", ...marks }); return; }
    if (tag === "hr") { flush(); blocks.push({ kind: "rule" }); return; }
    if (tag === "img") {
      // a picture one dot wide is there to count readers, not to be seen
      const small = ["width", "height"].some((side) => { const size = Number(element.getAttribute(side)); return element.hasAttribute(side) && Number.isFinite(size) && size <= 2; });
      const src = webAddress(element.getAttribute("src") || element.getAttribute("data-src"), base);
      if (src && !small) { flush(); blocks.push({ kind: "image", src, alt: cut(squeeze(element.getAttribute("alt") ?? ""), 200) }); }
      return;
    }
    if (tag === "pre") { flush(); const text = (element.textContent ?? "").replace(/\s+$/, "").slice(0, 20_000); room -= text.length; if (text.trim()) blocks.push({ kind: "pre", text }); return; }
    if (/^h[1-6]$/.test(tag)) { flush(); const was = shape; shape = { ...shape, level: tag === "h1" || tag === "h2" ? 2 : tag === "h3" ? 3 : 4 }; inside(); flush(); shape = { ...was, bullet: "" }; return; }
    if (tag === "blockquote") { flush(); const was = shape; shape = { ...shape, quote: true }; inside(); flush(); shape = { ...was, bullet: "" }; return; }
    if (tag === "ul" || tag === "ol") {
      flush();
      let number = 0;
      for (const item of [...element.childNodes]) {
        if (item.nodeType === 1 && (item as Element).localName.toLowerCase() === "li") { number += 1; shape = { ...shape, bullet: tag === "ol" ? `${number}.` : "•" }; }
        walk(item, marks);
        flush();
      }
      shape = { ...shape, bullet: "" };
      return;
    }
    if (BOXES.has(tag)) { flush(); inside(); flush(); return; }
    if (tag === "a") { const href = webAddress(element.getAttribute("href"), base); inside(href ? { ...marks, href } : marks); return; }
    if (tag === "b" || tag === "strong") { inside({ ...marks, bold: true }); return; }
    if (tag === "i" || tag === "em" || tag === "cite") { inside({ ...marks, italic: true }); return; }
    if (tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt") { inside({ ...marks, code: true }); return; }
    inside();
  };
  walk(body, {});
  flush();
  return blocks;
}

// --- what this device has fetched, read and saved -----------------------------------------------------------------------
type Store = Pick<Storage, "getItem" | "setItem">;
const browserStore = (): Store | undefined => { try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; } };
const KEPT = "comet-mobile:articles:v1:";

export interface Kept { articles: Article[]; read: string[]; saved: string[]; fetched: Record<string, number> }
export const NOTHING_KEPT: Kept = { articles: [], read: [], saved: [], fetched: {} };

export function readKept(workspace: string, store: Store | undefined = browserStore()): Kept {
  try {
    const parsed = JSON.parse(store?.getItem(KEPT + workspace) ?? "null") as Partial<Kept> | null;
    if (!parsed || !Array.isArray(parsed.articles)) return NOTHING_KEPT;
    const words = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
    const articles = parsed.articles.filter((item): item is Article => !!item && typeof item.id === "string" && typeof item.feed === "string" && typeof item.title === "string" && typeof item.link === "string" && typeof item.date === "number" && typeof item.summary === "string" && typeof item.html === "string" && typeof item.image === "string");
    return { articles, read: words(parsed.read), saved: words(parsed.saved), fetched: parsed.fetched && typeof parsed.fetched === "object" ? Object.fromEntries(Object.entries(parsed.fetched).filter(([, at]) => typeof at === "number")) : {} };
  } catch { return NOTHING_KEPT; }
}
/** Keep it for next time. When the device has no room for all of it, the text of the older articles goes first: they can be fetched again. */
export function saveKept(workspace: string, kept: Kept, store: Store | undefined = browserStore()): void {
  if (!store) return;
  const saved = new Set(kept.saved);
  for (const most of [Infinity, 60, 15, 0]) {
    const byAge = [...kept.articles].sort((a, b) => b.date - a.date).map((article) => article.id);
    const full = new Set(byAge.slice(0, most === Infinity ? byAge.length : most));
    try { store.setItem(KEPT + workspace, JSON.stringify({ ...kept, articles: kept.articles.map((article) => (full.has(article.id) || saved.has(article.id) ? article : { ...article, html: "" })) })); return; } catch { /* no room: try with less */ }
  }
}
/** What is kept once a feed has been fetched again: its newest articles, and every saved one however old. */
export function withFetched(kept: Kept, feed: string, fresh: readonly Article[], now: number): Kept {
  const saved = new Set(kept.saved), known = new Map(kept.articles.filter((article) => article.feed === feed).map((article) => [article.id, article]));
  // an article the feed no longer lists stays while there is room, so a read mark is not lost between two visits
  const mine = [...fresh, ...[...known.values()].filter((article) => !fresh.some((item) => item.id === article.id))];
  // the text fetched before is kept when the feed now sends none
  const merged = mine.map((article) => (article.html ? article : { ...article, html: known.get(article.id)?.html ?? "" }));
  const newest = merged.slice().sort((a, b) => b.date - a.date).slice(0, MAX_ARTICLES).map((article) => article.id);
  const stays = new Set([...newest, ...merged.filter((article) => saved.has(article.id)).map((article) => article.id)]);
  const articles = [...kept.articles.filter((article) => article.feed !== feed), ...merged.filter((article) => stays.has(article.id))];
  const here = new Set(articles.map((article) => article.id));
  return { articles, read: kept.read.filter((id) => here.has(id)), saved: kept.saved.filter((id) => here.has(id)), fetched: { ...kept.fetched, [feed]: now } };
}
/** Without the articles of feeds no longer followed. Saved articles go too: the feed they came from was removed. */
export function withoutOthers(kept: Kept, feeds: readonly string[]): Kept {
  const followed = new Set(feeds);
  if (kept.articles.every((article) => followed.has(article.feed)) && Object.keys(kept.fetched).every((feed) => followed.has(feed))) return kept;
  const articles = kept.articles.filter((article) => followed.has(article.feed)), here = new Set(articles.map((article) => article.id));
  return { articles, read: kept.read.filter((id) => here.has(id)), saved: kept.saved.filter((id) => here.has(id)), fetched: Object.fromEntries(Object.entries(kept.fetched).filter(([feed]) => followed.has(feed))) };
}
export const marked = (list: readonly string[], id: string, on: boolean): string[] => (on ? (list.includes(id) ? [...list] : [...list, id]) : list.filter((item) => item !== id));
