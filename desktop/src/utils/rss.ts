import { invoke } from "@tauri-apps/api/core";
import { normalizeFeedUrl } from "../../../shared/ts/feedAddress";
import { normalizePath } from "./vault";

export const RSS_ICON_PRESETS = [
  "rss",
  "newspaper",
  "globe",
  "code",
  "cpu",
  "sparkles",
  "terminal",
  "book",
  "headphones",
  "film",
  "flame",
  "compass",
  "feather",
  "layers",
  "zap",
  "gamepad",
] as const;

export type RssIconPreset = (typeof RSS_ICON_PRESETS)[number];

export const RSS_ACCENT_COLORS = [
  "#e6a17f",
  "#d97757",
  "#e5b567",
  "#7fb08a",
  "#68a8ad",
  "#7aa2f7",
  "#9d86e9",
  "#d3869b",
] as const;

export type RssFeedIcon =
  | { kind: "auto" }
  | { kind: "preset"; preset: RssIconPreset }
  | { kind: "emoji"; value: string }
  | { kind: "image"; url: string };

export interface RssFeed {
  id: string;
  name: string;
  url: string;
  siteUrl: string;
  feedIconUrl: string;
  icon: RssFeedIcon;
  color: string;
  lastFetchedAt: string;
  lastError: string;
}

/** A stretch of a text that is a link, bold, italic or code: from the character `at` up to, not including, `to`. */
export interface RssMark {
  at: number;
  to: number;
  href?: string;
  bold?: true;
  italic?: true;
  code?: true;
}

export type RssReaderBlock =
  | { kind: "paragraph"; text: string; marks?: RssMark[] }
  | { kind: "heading"; level: 2 | 3; text: string }
  | { kind: "quote"; text: string; marks?: RssMark[] }
  | { kind: "code"; text: string }
  /** `marks` and `numbers` go item by item. A number of 0 is a bullet; an item inside another starts with "– ". */
  | { kind: "list"; ordered: boolean; items: string[]; marks?: RssMark[][]; numbers?: number[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "image"; url: string; altUrl?: string; alt: string; caption?: string };

export const CURRENT_EXTRACTOR_VERSION = 7;

export interface RssArticle {
  id: string;
  feedId: string;
  guid: string;
  title: string;
  url: string;
  commentsUrl?: string;
  points?: number;
  commentCount?: number;
  author: string;
  publishedAt: string;
  summary: string;
  blocks: RssReaderBlock[];
  fullBlocks?: RssReaderBlock[];
  extractorVersion?: number;
  imageUrl: string;
  categories: string[];
}

export interface RssState {
  feeds: RssFeed[];
  articles: RssArticle[];
  readIds: string[];
  savedIds: string[];
}

interface RssDocument extends RssState {
  format: "comet-rss";
  version: 1;
}

export type RssReadResult =
  | { status: "ready"; state: RssState }
  | { status: "unavailable" | "invalid"; state: RssState };

export interface ParsedFeedResult {
  title: string;
  siteUrl: string;
  feedUrl: string;
  iconUrl: string;
  items: Omit<RssArticle, "id" | "feedId">[];
}

export interface StarterFeedSuggestion {
  name: string;
  url: string;
  description: string;
  icon: RssFeedIcon;
  color: string;
}

export const STARTER_RSS_FEEDS: StarterFeedSuggestion[] = [
  {
    name: "Hacker News",
    url: "https://hnrss.org/frontpage",
    description: "Top stories & discussions from Hacker News",
    icon: { kind: "preset", preset: "flame" },
    color: "#e6a17f",
  },
  {
    name: "The Verge",
    url: "https://www.theverge.com/rss/index.xml",
    description: "Technology, science, art & digital culture",
    icon: { kind: "preset", preset: "newspaper" },
    color: "#9d86e9",
  },
  {
    name: "Ars Technica",
    url: "https://feeds.arstechnica.com/arstechnica/index",
    description: "In-depth technology, science & policy reporting",
    icon: { kind: "preset", preset: "cpu" },
    color: "#d97757",
  },
  {
    name: "NASA Breaking News",
    url: "https://www.nasa.gov/news-release/feed/",
    description: "Space missions, discoveries & science updates",
    icon: { kind: "preset", preset: "sparkles" },
    color: "#7aa2f7",
  },
  {
    name: "BBC World",
    url: "https://feeds.bbci.co.uk/news/world/rss.xml",
    description: "International news & global headlines",
    icon: { kind: "preset", preset: "globe" },
    color: "#68a8ad",
  },
];

export const MAX_RSS_FEEDS = 100;
export const MAX_ITEMS_PER_FEED = 50;
const MAX_LIST_ITEMS = 60;
const MAX_MARKS = 200;
const MAX_CUSTOM_ICON_DATA_URL = 64 * 1024;
const PREFIX = "comet:rss:v1:";

type Store = Pick<Storage, "getItem" | "setItem">;

function storage(): Store | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

const keyFor = (vault: string) => `${PREFIX}${encodeURIComponent(normalizePath(vault))}`;

export function rssErrorMessage(err: unknown, fallback = "Couldn't refresh feed."): string {
  if (typeof err === "string" && err.trim()) return err.trim();
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === "object" && "message" in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m.trim();
  }
  return fallback;
}

export function emptyRssState(): RssState {
  return { feeds: [], articles: [], readIds: [], savedIds: [] };
}

export function rssId(prefix = "rss"): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );
}

export { normalizeFeedUrl };

export function safeExternalHttpUrl(raw: string, baseUrl?: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /^data:|^javascript:|^blob:|^about:/i.test(trimmed)) return "";
  try {
    const parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function isValidCustomIconImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= MAX_CUSTOM_ICON_DATA_URL;
  }
  return Boolean(safeExternalHttpUrl(trimmed));
}

export function sanitizeFeedIcon(value: unknown): RssFeedIcon {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { kind: "auto" };
  }
  const obj = value as Record<string, unknown>;
  if (obj.kind === "preset" && typeof obj.preset === "string") {
    if ((RSS_ICON_PRESETS as readonly string[]).includes(obj.preset)) {
      return { kind: "preset", preset: obj.preset as RssIconPreset };
    }
  }
  if (obj.kind === "emoji" && typeof obj.value === "string") {
    const chars = [...obj.value.trim()].slice(0, 6).join("");
    if (chars) return { kind: "emoji", value: chars };
  }
  if (obj.kind === "image" && typeof obj.url === "string" && isValidCustomIconImageUrl(obj.url)) {
    return { kind: "image", url: obj.url.trim() };
  }
  return { kind: "auto" };
}

export function sanitizeAccentColor(value: unknown): string {
  if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return RSS_ACCENT_COLORS[0];
}

export function faviconForSite(siteOrFeedUrl: string): string {
  try {
    const parsed = new URL(siteOrFeedUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return `${parsed.origin}/favicon.ico`;
  } catch {
    return "";
  }
}

/** Marks as they were stored, without any that could not belong to this text. */
function sanitizeMarks(value: unknown, text: string): RssMark[] {
  if (!Array.isArray(value)) return [];
  const out: RssMark[] = [];
  for (const raw of value.slice(0, MAX_MARKS)) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Record<string, unknown>;
    if (!Number.isInteger(m.at) || !Number.isInteger(m.to)) continue;
    const at = m.at as number;
    const to = Math.min(m.to as number, text.length);
    if (at < 0 || to <= at) continue;
    const href = typeof m.href === "string" ? safeExternalHttpUrl(m.href) : "";
    if (!href && m.bold !== true && m.italic !== true && m.code !== true) continue;
    out.push({
      at,
      to,
      ...(href ? { href } : {}),
      ...(m.bold === true ? { bold: true } : {}),
      ...(m.italic === true ? { italic: true } : {}),
      ...(m.code === true ? { code: true } : {}),
    });
  }
  return out;
}
const withMarks = (marks: RssMark[]): { marks?: RssMark[] } => (marks.length ? { marks } : {});

function sanitizeReaderBlocks(value: unknown, maxBlocks = 260): RssReaderBlock[] {
  if (!Array.isArray(value)) return [];
  const out: RssReaderBlock[] = [];
  for (const raw of value.slice(0, maxBlocks)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const b = raw as Record<string, unknown>;
    if (b.kind === "paragraph" && typeof b.text === "string" && b.text.trim()) {
      const text = b.text.slice(0, 6000);
      out.push({ kind: "paragraph", text, ...withMarks(sanitizeMarks(b.marks, text)) });
    } else if (
      b.kind === "heading" &&
      (b.level === 2 || b.level === 3) &&
      typeof b.text === "string" &&
      b.text.trim()
    ) {
      out.push({ kind: "heading", level: b.level, text: b.text.slice(0, 500) });
    } else if (b.kind === "quote" && typeof b.text === "string" && b.text.trim()) {
      const text = b.text.slice(0, 3000);
      out.push({ kind: "quote", text, ...withMarks(sanitizeMarks(b.marks, text)) });
    } else if (b.kind === "code" && typeof b.text === "string" && b.text.trim()) {
      out.push({ kind: "code", text: b.text.slice(0, 12000) });
    } else if (b.kind === "list" && Array.isArray(b.items)) {
      const markLists = Array.isArray(b.marks) ? b.marks : [];
      const numberList = Array.isArray(b.numbers) ? b.numbers : null;
      const lines: ListLine[] = [];
      b.items.forEach((x, i) => {
        if (typeof x !== "string" || !x.trim() || lines.length >= MAX_LIST_ITEMS) return;
        const text = x.slice(0, 1500);
        const number = numberList?.[i];
        lines.push({ text, marks: sanitizeMarks(markLists[i], text), number: Number.isInteger(number) ? (number as number) : 0 });
      });
      if (lines.length) out.push(listBlock(Boolean(b.ordered), lines, Boolean(numberList)));
    } else if (b.kind === "table" && Array.isArray(b.rows)) {
      const headers = Array.isArray(b.headers)
        ? b.headers
            .slice(0, 24)
            .map((h) => (typeof h === "string" ? h.slice(0, 400) : ""))
        : [];
      const rows = b.rows
        .filter((r): r is unknown[] => Array.isArray(r))
        .slice(0, 150)
        .map((r) => r.slice(0, 24).map((c) => (typeof c === "string" ? c.slice(0, 800) : "")));
      if (rows.length > 0 || headers.some(Boolean)) {
        out.push({ kind: "table", headers, rows });
      }
    } else if (b.kind === "image" && typeof b.url === "string") {
      const safe = safeExternalHttpUrl(b.url);
      const safeAlt =
        typeof b.altUrl === "string" ? safeExternalHttpUrl(b.altUrl) : "";
      if (safe) {
        const safeCaption =
          typeof b.caption === "string" ? b.caption.trim().slice(0, 240) : "";
        out.push({
          kind: "image",
          url: safe,
          ...(safeAlt && safeAlt !== safe ? { altUrl: safeAlt } : {}),
          alt: typeof b.alt === "string" ? b.alt.slice(0, 240) : "",
          ...(safeCaption ? { caption: safeCaption } : {}),
        });
      }
    }
  }
  return out;
}

export function readRssState(vault: string, store: Store | undefined = storage()): RssReadResult {
  try {
    if (!store) return { status: "unavailable", state: emptyRssState() };
    const raw = store.getItem(keyFor(vault));
    if (raw === null) return { status: "ready", state: emptyRssState() };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: "invalid", state: emptyRssState() };
    }
    const doc = parsed as Partial<RssDocument>;
    if (doc.format !== "comet-rss" || doc.version !== 1 || !Array.isArray(doc.feeds)) {
      return { status: "invalid", state: emptyRssState() };
    }
    const seenFeedIds = new Set<string>();
    const feeds: RssFeed[] = [];
    for (const item of doc.feeds.slice(0, MAX_RSS_FEEDS)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const f = item as unknown as Record<string, unknown>;
      const id = typeof f.id === "string" ? f.id.trim().slice(0, 120) : "";
      const url = typeof f.url === "string" ? normalizeFeedUrl(f.url) : null;
      const name = typeof f.name === "string" ? f.name.trim().slice(0, 120) : "";
      if (!id || !url || !name || seenFeedIds.has(id)) continue;
      seenFeedIds.add(id);
      feeds.push({
        id,
        name,
        url,
        siteUrl: typeof f.siteUrl === "string" ? safeExternalHttpUrl(f.siteUrl) : "",
        feedIconUrl: typeof f.feedIconUrl === "string" ? safeExternalHttpUrl(f.feedIconUrl) : "",
        icon: sanitizeFeedIcon(f.icon),
        color: sanitizeAccentColor(f.color),
        lastFetchedAt: typeof f.lastFetchedAt === "string" ? f.lastFetchedAt.slice(0, 60) : "",
        lastError: typeof f.lastError === "string" ? f.lastError.slice(0, 280) : "",
      });
    }

    const articles: RssArticle[] = [];
    const seenArticleIds = new Set<string>();
    if (Array.isArray(doc.articles)) {
      for (const rawArt of doc.articles.slice(0, MAX_RSS_FEEDS * MAX_ITEMS_PER_FEED)) {
        if (!rawArt || typeof rawArt !== "object" || Array.isArray(rawArt)) continue;
        const a = rawArt as unknown as Record<string, unknown>;
        const id = typeof a.id === "string" ? a.id.trim().slice(0, 320) : "";
        const feedId = typeof a.feedId === "string" ? a.feedId.trim() : "";
        const title = typeof a.title === "string" ? a.title.trim().slice(0, 320) : "";
        if (!id || !feedId || !seenFeedIds.has(feedId) || !title || seenArticleIds.has(id)) continue;
        seenArticleIds.add(id);
        const storedVersion =
          typeof a.extractorVersion === "number" ? a.extractorVersion : 0;
        // Discard stale v1 fullBlocks so articles re-extract cleanly with v2 (tables, images, metadata cleanup)
        const fullBlocks =
          storedVersion === CURRENT_EXTRACTOR_VERSION && Array.isArray(a.fullBlocks)
            ? sanitizeReaderBlocks(a.fullBlocks, 280)
            : undefined;
        const rawBlocks = sanitizeReaderBlocks(a.blocks, 260);
        let cleanedUrl = typeof a.url === "string" ? safeExternalHttpUrl(a.url) : "";
        let cleanedCommentsUrl =
          typeof a.commentsUrl === "string" && safeExternalHttpUrl(a.commentsUrl)
            ? safeExternalHttpUrl(a.commentsUrl)
            : undefined;
        let cleanedPoints =
          typeof a.points === "number" && Number.isFinite(a.points) ? a.points : undefined;
        let cleanedCommentCount =
          typeof a.commentCount === "number" && Number.isFinite(a.commentCount)
            ? a.commentCount
            : undefined;
        let cleanedSummary = typeof a.summary === "string" ? a.summary.slice(0, 1200) : "";

        const isLegacyAggregatorStub =
          rawBlocks.length > 0 &&
          rawBlocks.length <= 6 &&
          rawBlocks.some(
            (b) => b.kind === "paragraph" && /^Comments\s*URL\s*:/i.test(b.text.trim()),
          );
        const filteredBlocks = isLegacyAggregatorStub
          ? rawBlocks.filter((b) => {
              if (b.kind !== "paragraph") return true;
              const t = b.text.trim();
              const artMatch = /^Article\s*URL\s*:\s*(https?:\/\/\S+)/i.exec(t);
              if (artMatch) {
                const u = safeExternalHttpUrl(artMatch[1]);
                if (u) cleanedUrl = u;
                return false;
              }
              const cmtMatch = /^Comments\s*URL\s*:\s*(https?:\/\/\S+)/i.exec(t);
              if (cmtMatch) {
                const u = safeExternalHttpUrl(cmtMatch[1]);
                if (u) cleanedCommentsUrl = u;
                return false;
              }
              const ptsMatch = /^Points\s*:\s*(\d+)/i.exec(t);
              if (ptsMatch) {
                cleanedPoints = Number(ptsMatch[1]);
                return false;
              }
              const cntMatch = /^#?\s*Comments\s*:\s*(\d+)/i.exec(t);
              if (cntMatch) {
                cleanedCommentCount = Number(cntMatch[1]);
                return false;
              }
              return true;
            })
          : rawBlocks;
        if (isLegacyAggregatorStub && /^Article\s*URL\s*:/i.test(cleanedSummary.trim())) {
          cleanedSummary = "";
        }

        articles.push({
          id,
          feedId,
          guid: typeof a.guid === "string" ? a.guid.slice(0, 300) : id,
          title,
          url: cleanedUrl,
          commentsUrl: cleanedCommentsUrl,
          points: cleanedPoints,
          commentCount: cleanedCommentCount,
          author: typeof a.author === "string" ? a.author.slice(0, 140) : "",
          publishedAt: typeof a.publishedAt === "string" ? a.publishedAt.slice(0, 60) : "",
          summary: cleanedSummary,
          blocks: filteredBlocks,
          ...(fullBlocks && fullBlocks.length > 0
            ? { fullBlocks, extractorVersion: CURRENT_EXTRACTOR_VERSION }
            : {}),
          imageUrl: typeof a.imageUrl === "string" ? safeExternalHttpUrl(a.imageUrl) : "",
          categories: Array.isArray(a.categories)
            ? a.categories
                .filter((c): c is string => typeof c === "string" && Boolean(c.trim()))
                .slice(0, 8)
                .map((c) => c.slice(0, 60))
            : [],
        });
      }
    }

    const readIds = Array.isArray(doc.readIds)
      ? [...new Set(doc.readIds.filter((x): x is string => typeof x === "string" && Boolean(x)))].slice(
          0,
          8000,
        )
      : [];
    const savedIds = Array.isArray(doc.savedIds)
      ? [...new Set(doc.savedIds.filter((x): x is string => typeof x === "string" && Boolean(x)))].slice(
          0,
          2000,
        )
      : [];

    return { status: "ready", state: { feeds, articles, readIds, savedIds } };
  } catch (error) {
    return {
      status: error instanceof SyntaxError ? "invalid" : "unavailable",
      state: emptyRssState(),
    };
  }
}

export function pruneArticlesForStorage(
  feeds: RssFeed[],
  articles: RssArticle[],
  savedIds: Set<string>,
): RssArticle[] {
  const validFeeds = new Set(feeds.map((f) => f.id));
  const grouped = new Map<string, RssArticle[]>();
  for (const art of articles) {
    if (!validFeeds.has(art.feedId)) continue;
    const list = grouped.get(art.feedId) ?? [];
    list.push(art);
    grouped.set(art.feedId, list);
  }
  const kept: RssArticle[] = [];
  for (const list of grouped.values()) {
    list.sort((a, b) => compareArticleDates(b.publishedAt, a.publishedAt));
    let nonSavedCount = 0;
    for (const item of list) {
      if (savedIds.has(item.id)) {
        kept.push(item);
      } else if (nonSavedCount < MAX_ITEMS_PER_FEED) {
        kept.push(item);
        nonSavedCount += 1;
      }
    }
  }
  kept.sort((a, b) => compareArticleDates(b.publishedAt, a.publishedAt));
  return kept;
}

export function saveRssState(
  vault: string,
  state: RssState,
  store: Store | undefined = storage(),
): boolean {
  try {
    if (!store || state.feeds.length > MAX_RSS_FEEDS) return false;
    const current = readRssState(vault, store);
    if (current.status === "invalid") return false;
    const savedSet = new Set(state.savedIds);
    const prunedArticles = pruneArticlesForStorage(state.feeds, state.articles, savedSet);
    const activeIds = new Set(prunedArticles.map((a) => a.id));
    const doc: RssDocument = {
      format: "comet-rss",
      version: 1,
      feeds: state.feeds.slice(0, MAX_RSS_FEEDS),
      articles: prunedArticles,
      readIds: state.readIds.filter((id) => activeIds.has(id) || savedSet.has(id)).slice(0, 8000),
      savedIds: state.savedIds.filter((id) => activeIds.has(id)).slice(0, 2000),
    };
    try {
      store.setItem(keyFor(vault), JSON.stringify(doc));
    } catch {
      // No room for all of it. The full posts of articles that were not saved go: opening one fetches it again.
      doc.articles = doc.articles.map((a) => (savedSet.has(a.id) ? a : { ...a, fullBlocks: undefined, extractorVersion: undefined }));
      store.setItem(keyFor(vault), JSON.stringify(doc));
    }
    return true;
  } catch {
    return false;
  }
}

export function compareArticleDates(a: string, b: string): number {
  const ta = a ? Date.parse(a) : NaN;
  const tb = b ? Date.parse(b) : NaN;
  const na = Number.isFinite(ta) ? ta : 0;
  const nb = Number.isFinite(tb) ? tb : 0;
  return na - nb;
}

function normalizeDateString(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const ts = Date.parse(trimmed);
  if (Number.isFinite(ts)) return new Date(ts).toISOString();
  return "";
}

function decodeHtmlText(raw: string): string {
  if (!raw) return "";
  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(`<!doctype html><body>${raw}</body>`, "text/html");
      return (doc.body?.textContent ?? "").replace(/\s+/g, " ").trim();
    } catch {
      // Fall through to entity decode
    }
  }
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface AggregatorMetadata {
  isStub: boolean;
  articleUrl: string;
  commentsUrl: string;
  points?: number;
  commentCount?: number;
  remainingHtml: string;
}

export function parseAggregatorMetadata(rawHtml: string, baseUrl?: string): AggregatorMetadata {
  const trimmed = rawHtml.trim();
  if (!trimmed || !/Comments\s*URL\s*:|news\.ycombinator\.com\/item\?id=/i.test(trimmed)) {
    return { isStub: false, articleUrl: "", commentsUrl: "", remainingHtml: rawHtml };
  }

  let articleUrl = "";
  let commentsUrl = "";
  let points: number | undefined;
  let commentCount: number | undefined;

  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(`<!doctype html><body>${trimmed}</body>`, "text/html");
    const paragraphs = [...doc.body.querySelectorAll("p")];
    for (const p of paragraphs) {
      const txt = (p.textContent ?? "").replace(/\s+/g, " ").trim();
      const firstHref = safeExternalHttpUrl(
        p.querySelector("a[href]")?.getAttribute("href") || "",
        baseUrl,
      );
      if (/^Article\s*URL\s*:/i.test(txt)) {
        if (firstHref) articleUrl = firstHref;
        p.remove();
        continue;
      }
      if (/^Comments\s*URL\s*:/i.test(txt)) {
        if (firstHref) commentsUrl = firstHref;
        p.remove();
        continue;
      }
      const ptsMatch = /^Points\s*:\s*(\d+)/i.exec(txt);
      if (ptsMatch) {
        points = Number(ptsMatch[1]);
        p.remove();
        continue;
      }
      const cmtsMatch = /^#?\s*Comments\s*:\s*(\d+)/i.exec(txt);
      if (cmtsMatch) {
        commentCount = Number(cmtsMatch[1]);
        p.remove();
        continue;
      }
      if (/^\s*Comments\s*$/i.test(txt) && firstHref.includes("news.ycombinator.com/item")) {
        commentsUrl = firstHref;
        p.remove();
      }
    }
    doc.body.querySelectorAll("hr").forEach((hr) => hr.remove());
    const remainingText = (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
    return {
      isStub: remainingText.length < 160,
      articleUrl,
      commentsUrl,
      points,
      commentCount,
      remainingHtml: remainingText ? doc.body.innerHTML : "",
    };
  }

  return { isStub: true, articleUrl, commentsUrl, points, commentCount, remainingHtml: "" };
}

const STANDALONE_AD_TEXT_RE =
  /^(?:ads?|advert(?:isement)?s?|pubblicit[àa]|annuncio(?: pubblicitario)?|sponsored|sponsorizzato|continua a leggere dopo la pubblicit[àa]|-+\s*(?:ads?|advertisement)\s*-+)$/i;

const HIDDEN_UTILITY_CLASSES = new Set([
  "hidden",
  "d-none",
  "sr-only",
  "visually-hidden",
  "screen-reader-text",
  "invisible",
  "u-hidden",
  "is-hidden",
  "print-only",
]);

function isLikelyAvatarOrBadgeUrl(url: string): boolean {
  return /(?:\/(?:pixel|tracker|beacon|1x1|spacer)\b|\/images\/users\/|\/avatars?\/|gravatar\.com\/avatar|ca\.slack-edge\.com\/|\/\/avatars\.githubusercontent\.com\/)/i.test(
    url,
  );
}

function unwrapNextOrProxyImageUrl(resolvedUrl: string): { primary: string; fallback?: string } {
  try {
    const u = new URL(resolvedUrl);
    if (
      (u.pathname === "/_next/image" || u.pathname === "/_vercel/image") &&
      u.searchParams.get("url")
    ) {
      const innerRaw = u.searchParams.get("url")!;
      const inner = safeExternalHttpUrl(innerRaw, u.origin);
      if (inner && inner !== resolvedUrl) {
        return { primary: inner, fallback: resolvedUrl };
      }
    }
  } catch {
    // ignore
  }
  return { primary: resolvedUrl };
}

function resolveWithSlugBundleSupport(
  rawSrc: string,
  baseUrl?: string,
): { primary: string; altUrl?: string } {
  const trimmed = rawSrc.trim();
  if (!trimmed || /^data:|^javascript:|^blob:|^about:/i.test(trimmed)) {
    return { primary: "" };
  }
  const rfcUrl = safeExternalHttpUrl(trimmed, baseUrl);
  if (!rfcUrl) return { primary: "" };

  const unwrapped = unwrapNextOrProxyImageUrl(rfcUrl);

  // If rawSrc is a relative child filename (e.g. "chart.png" or "./chart.png") and baseUrl is a
  // clean slug URL without trailing slash or file extension (e.g. "https://site.com/blog/my-post"),
  // Hugo/Astro/MDX page bundles serve the asset at "https://site.com/blog/my-post/chart.png".
  if (
    baseUrl &&
    !/^(?:https?:|\/|\.\.\/)/i.test(trimmed) &&
    !trimmed.startsWith("#")
  ) {
    try {
      const baseParsed = new URL(baseUrl);
      const path = baseParsed.pathname;
      const lastSeg = path.split("/").filter(Boolean).pop() ?? "";
      const hasFileExt = /\.[a-z0-9]{2,5}$/i.test(lastSeg);
      if (!path.endsWith("/") && lastSeg && !hasFileExt) {
        const slugBase = `${baseParsed.origin}${path}/${baseParsed.search}`;
        const bundleUrl = safeExternalHttpUrl(trimmed, slugBase);
        if (bundleUrl && bundleUrl !== unwrapped.primary) {
          return { primary: bundleUrl, altUrl: unwrapped.primary };
        }
      }
    } catch {
      // ignore
    }
  }

  return { primary: unwrapped.primary, altUrl: unwrapped.fallback };
}

function bestCandidateFromSrcset(srcsetRaw: string): string {
  const parts = srcsetRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  let bestUrl = "";
  let bestWeight = -1;
  for (const part of parts) {
    const tokens = part.split(/\s+/);
    const candidate = tokens[0] ?? "";
    if (!candidate || /^data:/i.test(candidate)) continue;
    const desc = tokens[1] ?? "";
    let weight = 1;
    const wMatch = /^(\d+)w$/i.exec(desc);
    const xMatch = /^(\d+(?:\.\d+)?)x$/i.exec(desc);
    if (wMatch) weight = Number(wMatch[1]);
    else if (xMatch) weight = Number(xMatch[1]) * 1000;
    if (weight >= bestWeight) {
      bestWeight = weight;
      bestUrl = candidate;
    }
  }
  return bestUrl;
}

function extractImageCandidateAttr(img: Element, pictureEl?: Element | null): string {
  const directAttrs = [
    "data-src",
    "data-original",
    "data-lazy-src",
    "data-hi-res-src",
    "data-url",
    "src",
  ];
  let srcCandidate = "";
  for (const attr of directAttrs) {
    const val = (img.getAttribute(attr) || "").trim();
    if (
      val &&
      !/^data:|^about:|^blob:/i.test(val) &&
      !/\/(?:1x1|spacer|blank)\.(?:gif|png|svg)/i.test(val)
    ) {
      srcCandidate = val;
      break;
    }
  }

  // Prefer higher-res srcset URL when src is missing or a Next.js/low-res placeholder
  const srcsetRaw =
    img.getAttribute("data-srcset") ||
    img.getAttribute("srcset") ||
    pictureEl?.querySelector("source[srcset]")?.getAttribute("srcset") ||
    "";
  const fromSrcset = srcsetRaw ? bestCandidateFromSrcset(srcsetRaw) : "";

  if (!srcCandidate && fromSrcset) return fromSrcset;
  if (srcCandidate && srcCandidate.includes("/_next/image") && fromSrcset) {
    return fromSrcset;
  }
  return srcCandidate;
}

function promoteNoscriptImages(root: ParentNode): void {
  if (typeof DOMParser === "undefined") return;
  for (const ns of [...root.querySelectorAll("noscript")]) {
    const inner = (ns.textContent || ns.innerHTML || "").trim();
    if (!inner || !/<img\b/i.test(inner)) {
      ns.remove();
      continue;
    }
    const frag = new DOMParser().parseFromString(`<!doctype html><body>${inner}</body>`, "text/html");
    const nsImg = frag.body.querySelector("img");
    if (nsImg && ns.parentElement) {
      const siblingHasHttpImg = [...ns.parentElement.querySelectorAll("img")].some((existing) => {
        const s = extractImageCandidateAttr(existing);
        return Boolean(s && !/^data:/i.test(s));
      });
      if (!siblingHasHttpImg) {
        const imported = ns.ownerDocument.importNode(nsImg, true);
        ns.replaceWith(imported);
        continue;
      }
    }
    ns.remove();
  }
}

function removeHiddenAndAdNodes(root: Element): void {
  root
    .querySelectorAll(
      "script, style, iframe, object, embed, svg, canvas, form, input, button, select, dialog, [hidden], a.anchor, a.headerlink, a.hash-link, ins.adsbygoogle, [data-ad], [data-ad-slot], [data-ad-client], [id^='google_ads']",
    )
    .forEach((el) => el.remove());

  for (const el of [...root.querySelectorAll("[aria-hidden='true']")]) {
    if (el.querySelector("article, main, [role='main'], [itemprop='articleBody'], h1")) continue;
    el.remove();
  }

  for (const el of [...root.querySelectorAll("*")]) {
    if (el.tagName.toLowerCase() === "article" || el.tagName.toLowerCase() === "main") continue;
    if (el.querySelector("article, main, [role='main'], [itemprop='articleBody']")) continue;
    const style = (el.getAttribute("style") || "").toLowerCase().replace(/\s+/g, "");
    if (style.includes("display:none") || style.includes("visibility:hidden")) {
      el.remove();
      continue;
    }
    if (el.classList && [...el.classList].some((c) => HIDDEN_UTILITY_CLASSES.has(c.toLowerCase()))) {
      el.remove();
      continue;
    }
  }
}

function parseHtmlTable(tableEl: Element): { headers: string[]; rows: string[][] } | null {
  if (tableEl.querySelector("table")) return null;

  const extractRowCells = (tr: Element): { cells: string[]; allHeader: boolean } => {
    const rawCells = [...tr.children].filter((c) => {
      const t = c.tagName.toLowerCase();
      return t === "th" || t === "td";
    });
    const cells: string[] = [];
    let thCount = 0;
    let nonEmptyCount = 0;
    for (const cell of rawCells) {
      const isTh = cell.tagName.toLowerCase() === "th";
      const txt = (cell.textContent ?? "").replace(/\s+/g, " ").trim();
      if (txt) nonEmptyCount += 1;
      if (isTh) thCount += 1;
      const colspan = Math.min(8, Math.max(1, Number(cell.getAttribute("colspan") || 1) || 1));
      cells.push(txt);
      for (let k = 1; k < colspan; k += 1) cells.push("");
    }
    const allHeader =
      rawCells.length > 0 && (thCount === rawCells.length || (thCount > 0 && thCount >= nonEmptyCount));
    return { cells, allHeader };
  };

  let headers: string[] = [];
  const rows: string[][] = [];

  const theadRows = [...tableEl.querySelectorAll(":scope > thead > tr")];
  const tbodyRows = [
    ...tableEl.querySelectorAll(":scope > tbody > tr, :scope > tr, :scope > tfoot > tr"),
  ];

  if (theadRows.length > 0) {
    headers = extractRowCells(theadRows[theadRows.length - 1]).cells;
    for (const tr of tbodyRows) {
      const { cells } = extractRowCells(tr);
      if (cells.some(Boolean)) rows.push(cells);
    }
  } else {
    const allTrs = tbodyRows.length > 0 ? tbodyRows : [...tableEl.querySelectorAll("tr")];
    for (let i = 0; i < allTrs.length; i += 1) {
      const { cells, allHeader } = extractRowCells(allTrs[i]);
      if (!cells.some(Boolean)) continue;
      if (i === 0 && allHeader && headers.length === 0) {
        headers = cells;
      } else {
        rows.push(cells);
      }
    }
  }

  const colCount = Math.min(
    24,
    Math.max(headers.length, ...rows.map((r) => r.length), 0),
  );
  if (colCount === 0 || (rows.length === 0 && !headers.some(Boolean))) {
    return null;
  }
  if (colCount === 1 && rows.length <= 1 && !headers.some(Boolean)) {
    return null;
  }

  const padRow = (r: string[]) => {
    const sliced = r.slice(0, colCount);
    while (sliced.length < colCount) sliced.push("");
    return sliced;
  };

  return {
    headers: headers.length > 0 ? padRow(headers) : [],
    rows: rows.slice(0, 150).map(padRow),
  };
}

export function htmlToReaderBlocks(
  rawHtml: string,
  baseUrl?: string,
  maxBlocks = 220,
): { summary: string; blocks: RssReaderBlock[]; firstImage: string } {
  const trimmed = rawHtml.trim();
  if (!trimmed) return { summary: "", blocks: [], firstImage: "" };

  if (typeof DOMParser === "undefined") {
    const plain = decodeHtmlText(trimmed);
    return {
      summary: plain.slice(0, 320),
      blocks: plain ? [{ kind: "paragraph", text: plain.slice(0, 6000) }] : [],
      firstImage: "",
    };
  }

  const doc = new DOMParser().parseFromString(`<!doctype html><body>${trimmed}</body>`, "text/html");
  promoteNoscriptImages(doc.body);
  doc.querySelectorAll("nav, footer").forEach((el) => el.remove());
  removeHiddenAndAdNodes(doc.body);

  return extractBlocksFromRoot(doc.body, baseUrl, maxBlocks);
}

function cleanHeadingText(raw: string): string {
  return raw
    .replace(/\s*\{#[a-z0-9_-]+\}\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Elements that begin and end on a line of their own inside a quotation or a paragraph. */
const LINE_BOXES = new Set(["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "footer", "dt", "dd"]);

/** The text of an element, keeping the line breaks its author made. */
function textWithLines(root: Element): string {
  let out = "";
  const visit = (node: Node) => {
    if (node.nodeType === 3) {
      out += (node.textContent ?? "").replace(/\s+/g, " ");
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = (node as Element).tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "template") return;
    if (tag === "br") {
      out += "\n";
      return;
    }
    const box = LINE_BOXES.has(tag);
    const edge = tag === "li" ? "\n" : "\n\n";
    if (box) out += edge;
    for (const child of [...node.childNodes]) visit(child);
    if (box) out += edge;
  };
  for (const child of [...root.childNodes]) visit(child);
  return tidyLines(out);
}
/** One space at most between words, and one empty line at most between lines. */
const tidyLines = (text: string): string =>
  text.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Where in `text` the links, bold, italic and code of `nodes` are.
 *
 * `text` is what was read from the same nodes, with its spaces tidied, so the
 * two are followed side by side by their other characters. When they turn out
 * not to match, there are no marks and the text is still shown whole.
 */
function marksFor(text: string, nodes: Node[], baseUrl?: string, start = 0): RssMark[] {
  const marks: RssMark[] = [];
  let pos = start;
  let matches = true;
  const skipSpace = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos += 1;
  };
  const visit = (node: Node) => {
    if (!matches || pos >= text.length) return;
    if (node.nodeType === 3) {
      for (const char of (node.textContent ?? "").replace(/\s+/g, "").split("")) {
        skipSpace();
        if (pos >= text.length) return;
        if (text[pos] !== char) {
          matches = false;
          return;
        }
        pos += 1;
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "template" || tag === "noscript") return;
    const style: Omit<RssMark, "at" | "to"> = {};
    if (tag === "a") {
      const raw = el.getAttribute("href")?.trim() ?? "";
      // A link to a place on the same page (a footnote) leads nowhere in the reader.
      const href = raw && !raw.startsWith("#") ? safeExternalHttpUrl(raw, baseUrl) : "";
      if (href && href.length <= 2000) style.href = href;
    } else if (tag === "b" || tag === "strong") style.bold = true;
    else if (tag === "i" || tag === "em" || tag === "cite") style.italic = true;
    else if (tag === "code" || tag === "kbd" || tag === "samp") style.code = true;
    skipSpace();
    const at = pos;
    for (const child of [...el.childNodes]) visit(child);
    if (pos > at && marks.length < MAX_MARKS && Object.keys(style).length) marks.push({ at, to: pos, ...style });
  };
  for (const node of nodes) visit(node);
  return matches ? marks : [];
}

function extractBlocksFromRoot(
  root: Element,
  baseUrl?: string,
  maxBlocks = 240,
): { summary: string; blocks: RssReaderBlock[]; firstImage: string } {
  const blocks: RssReaderBlock[] = [];
  let firstImage = "";
  let lastImageUrl = "";

  const pushImageFromElement = (
    img: Element,
    captionOverride?: string,
    pictureEl?: Element | null,
  ) => {
    if (blocks.length >= maxBlocks) return;
    const w = Number(img.getAttribute("width") || 0);
    const h = Number(img.getAttribute("height") || 0);
    if ((w > 0 && w <= 28) || (h > 0 && h <= 28)) return;

    const rawCandidate = extractImageCandidateAttr(img, pictureEl);
    if (!rawCandidate) return;
    const { primary, altUrl } = resolveWithSlugBundleSupport(rawCandidate, baseUrl);
    if (!primary || isLikelyAvatarOrBadgeUrl(primary)) return;
    if (primary === lastImageUrl) return;
    lastImageUrl = primary;
    if (!firstImage) firstImage = primary;

    const alt = (captionOverride ?? img.getAttribute("alt") ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 240);
    blocks.push({
      kind: "image",
      url: primary,
      ...(altUrl && altUrl !== primary ? { altUrl } : {}),
      alt,
    });
  };

  const inlineBuffer: Node[] = [];
  const flushInline = () => {
    if (!inlineBuffer.length) return;
    const line = root.ownerDocument.createElement("div");
    line.append(...inlineBuffer.map((node) => node.cloneNode(true)));
    inlineBuffer.length = 0;
    const text = textWithGaps(line).replace(/\s+/g, " ").trim().slice(0, 6000);
    if (text && !STANDALONE_AD_TEXT_RE.test(text) && blocks.length < maxBlocks) {
      blocks.push({ kind: "paragraph", text, ...withMarks(marksFor(text, [line], baseUrl)) });
      lastImageUrl = "";
    }
  };


  const walk = (parent: ParentNode) => {
    for (const node of [...parent.childNodes]) {
      if (blocks.length >= maxBlocks) break;
      if (node.nodeType === 3) {
        // The space between two links is part of the line too.
        inlineBuffer.push(node);
        continue;
      }
      if (node.nodeType !== 1) continue;
      const el = node as Element;
      const tag = el.tagName.toLowerCase();

      if (tag === "br") {
        flushInline();
        continue;
      }

      // A command on a line of its own (<code> with nothing beside it) is a
      // code block in all but name; as running text it reads as a stray sentence.
      if ((tag === "code" || tag === "samp" || tag === "kbd") && standsOnOwnLine(el)) {
        const code = (el.textContent ?? "").replace(/\r\n?/g, "\n").trim();
        if (code.length >= 8) {
          flushInline();
          blocks.push({ kind: "code", text: code.slice(0, 12000) });
          lastImageUrl = "";
          continue;
        }
      }

      if (INLINE_TAGS.has(tag)) {
        const nestedImgs = [...el.querySelectorAll("img")];
        if (nestedImgs.length > 0) {
          flushInline();
          for (const img of nestedImgs) {
            pushImageFromElement(img, undefined, img.closest("picture"));
          }
        }
        const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        // A link that is really a button ("Download GIF") is not part of the sentence.
        if (txt && !(tag === "a" && ACTION_LABEL_RE.test(txt))) inlineBuffer.push(el);
        continue;
      }

      flushInline();

      if (tag === "img") {
        pushImageFromElement(el);
        continue;
      }

      if (tag === "picture") {
        const img = el.querySelector("img");
        if (img) {
          pushImageFromElement(img, undefined, el);
        } else {
          const srcEl = el.querySelector("source[srcset]");
          const raw = srcEl ? bestCandidateFromSrcset(srcEl.getAttribute("srcset") || "") : "";
          const { primary, altUrl } = resolveWithSlugBundleSupport(raw, baseUrl);
          if (primary && !isLikelyAvatarOrBadgeUrl(primary) && primary !== lastImageUrl) {
            lastImageUrl = primary;
            if (!firstImage) firstImage = primary;
            blocks.push({
              kind: "image",
              url: primary,
              ...(altUrl && altUrl !== primary ? { altUrl } : {}),
              alt: "",
            });
          }
        }
        continue;
      }

      if (tag === "figure") {
        const img = el.querySelector("img");
        const caption = el.querySelector("figcaption")?.textContent ?? undefined;
        if (img) {
          pushImageFromElement(img, caption, el.querySelector("picture"));
          continue;
        }
      }

      if (tag === "table") {
        const parsedTable = parseHtmlTable(el);
        if (parsedTable) {
          blocks.push({
            kind: "table",
            headers: parsedTable.headers,
            rows: parsedTable.rows,
          });
          lastImageUrl = "";
        }
        continue;
      }

      if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
        const txt = cleanHeadingText(el.textContent ?? "");
        if (txt && !STANDALONE_AD_TEXT_RE.test(txt)) {
          blocks.push({
            kind: "heading",
            level: tag === "h1" || tag === "h2" ? 2 : 3,
            text: txt.slice(0, 500),
          });
          lastImageUrl = "";
        }
        continue;
      }

      if (tag === "pre") {
        const code = (el.textContent ?? "").replace(/\r\n?/g, "\n").trim();
        if (code) {
          blocks.push({ kind: "code", text: code.slice(0, 12000) });
          lastImageUrl = "";
        }
        continue;
      }

      if (tag === "blockquote") {
        const quote = textWithLines(el).slice(0, 3000);
        if (quote && !STANDALONE_AD_TEXT_RE.test(quote)) {
          blocks.push({ kind: "quote", text: quote, ...withMarks(marksFor(quote, [el], baseUrl)) });
          lastImageUrl = "";
        }
        continue;
      }

      if (tag === "ul" || tag === "ol") {
        const lines = listLines(el, baseUrl)
          .filter((line) => !STANDALONE_AD_TEXT_RE.test(line.text))
          .slice(0, MAX_LIST_ITEMS);
        if (lines.length) {
          blocks.push(listBlock(tag === "ol", lines));
          lastImageUrl = "";
        }
        continue;
      }

      if (tag === "p") {
        const pImgs = [...el.querySelectorAll("img")];
        const txt = textWithLines(el).slice(0, 6000);
        for (const img of pImgs) {
          pushImageFromElement(img, undefined, img.closest("picture"));
        }
        if (txt && !STANDALONE_AD_TEXT_RE.test(txt)) {
          blocks.push({ kind: "paragraph", text: txt, ...withMarks(marksFor(txt, [el], baseUrl)) });
          lastImageUrl = "";
        }
        continue;
      }

      walk(el);
      flushInline();
    }
  };

  walk(root);
  flushInline();

  if (blocks.length === 0) {
    const fallback = (root.textContent ?? "").replace(/\s+/g, " ").trim();
    if (fallback && !STANDALONE_AD_TEXT_RE.test(fallback)) {
      blocks.push({ kind: "paragraph", text: fallback.slice(0, 6000) });
    }
  }

  const summarySource = blocks
    .filter((b): b is Extract<RssReaderBlock, { text: string }> => "text" in b && b.kind !== "code")
    .map((b) => b.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  const summary =
    summarySource.length <= 280 ? summarySource : `${summarySource.slice(0, 277).trimEnd()}…`;

  return { summary, blocks, firstImage };
}

function detectPageAuthor(doc: Document): string {
  const selectors = [
    'meta[name="author"]',
    'meta[property="author"]',
    'meta[name="twitter:creator"]',
    '[itemprop="author"] [itemprop="name"]',
    '[itemprop="author"]',
    'a[rel="author"]',
    'a[href*="/autori/"]',
    'a[href*="/autore/"]',
    'a[href*="/authors/"]',
    'a[href*="/author/"]',
  ];
  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    if (!el) continue;
    const raw =
      el.tagName.toLowerCase() === "meta"
        ? el.getAttribute("content") || ""
        : el.textContent || "";
    const cleaned = raw.replace(/\s+/g, " ").trim();
    if (
      cleaned &&
      cleaned.length >= 2 &&
      cleaned.length <= 70 &&
      !/^https?:\/\//i.test(cleaned) &&
      !cleaned.startsWith("/")
    ) {
      return cleaned;
    }
  }
  return "";
}

function normalizeTitleForCompare(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u2032`]/g, "'")
    .replace(/[\u201c\u201d\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function isLeadingMetadataLine(text: string, knownAuthor: string, articleTitle?: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (t.length >= 110) return false;

  // 1. Exact duplicate of article title or author name
  if (articleTitle && normalizeTitleForCompare(t) === normalizeTitleForCompare(articleTitle)) {
    return true;
  }
  if (knownAuthor) {
    const normAuthor = normalizeTitleForCompare(knownAuthor).replace(/^@/, "");
    const normLine = normalizeTitleForCompare(t)
      .replace(/^(?:by|di|written by|scritto da|autore:?)\s+/i, "")
      .trim();
    if (normAuthor && normLine === normAuthor) return true;
  }
  if (/^(?:by|written by)\s+[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ.' -]{2,45}$/.test(t) && !/[!?:;()]/.test(t)) {
    return true;
  }

  // 2. Bare URL paths or social handle paths ("/pubblicazioni/...", "/autori/...", "in/patrickmgarrity/")
  if (/^\/[a-z0-9/_.,%-]+$/i.test(t)) return true;
  if (/^(?:in|u|r)\/[a-z0-9_.-]+\/?$/i.test(t)) return true;

  // 3. Bare numeric IDs / Unix epoch timestamps ("1794296406097")
  if (/^\d{5,18}$/.test(t)) return true;

  // 4. Back links / breadcrumbs
  if (/^(?:←\s*)?(?:go back|back(?: to [a-z ]+)?|torna(?: indietro| al blog)?|indietro)$/i.test(t)) {
    return true;
  }

  // 5. Standalone relative/calendar timestamps & reading times (English, AP style, Italian, & ISO)
  if (/^(?:oggi|ieri)\s+alle\s+\d{1,2}[:.]\d{2}$/i.test(t)) return true;
  if (/^\d+\s*(?:sec|min|mins|minute|minutes|hour|hours|day|days|ora|ore|minuti|giorni)\s+ago$/i.test(t)) {
    return true;
  }
  if (/^\d+\s*(?:min|minute|minutes|minuti)\s*(?:read|di lettura)$/i.test(t)) return true;
  if (
    /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2},?\s+\d{4}(?:[,\s·•|-]+(?:\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)?|\d+\s*min\s*read))?$/i.test(
      t,
    )
  ) {
    return true;
  }
  if (
    /^\d{1,2}\s+(?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+\d{4}(?:\s*[,-]?\s*(?:alle\s+)?\d{1,2}[:.]\d{2})?$/i.test(
      t,
    )
  ) {
    return true;
  }
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?/.test(t) && t.length <= 32) {
    return true;
  }

  return false;
}

const TRAILING_FOOTER_HEADING_RE =
  /^(?:condividi(?: su)?|suggeriti|articoli correlati|potrebbe interessarti|leggi anche|seguici(?: sui social)?|recenti|share(?: this(?: post| article)?)?|related (?:posts|articles|stories)|recommended(?: for you)?|more from [a-z0-9 ._-]+)$/i;

function cleanExtractedArticleBlocks(
  rawBlocks: RssReaderBlock[],
  knownAuthor: string,
  articleTitle?: string,
): RssReaderBlock[] {
  // 1. Filter standalone ad labels anywhere
  let blocks = rawBlocks.filter((b) => {
    if ("text" in b && STANDALONE_AD_TEXT_RE.test(b.text.trim())) {
      return false;
    }
    return true;
  });

  // 2. Scrub leading byline/microdata clutter before the first real content block
  let startIdx = 0;
  let strippedAnyMeta = false;
  while (startIdx < blocks.length && startIdx < 12) {
    const b = blocks[startIdx];
    if (b.kind === "heading") {
      if (
        articleTitle &&
        normalizeTitleForCompare(b.text) === normalizeTitleForCompare(articleTitle)
      ) {
        startIdx += 1;
        strippedAnyMeta = true;
        continue;
      }
      break;
    }
    if (b.kind === "paragraph") {
      if (isLeadingMetadataLine(b.text, knownAuthor, articleTitle)) {
        startIdx += 1;
        strippedAnyMeta = true;
        continue;
      }
      // A short 2-3 word capitalized author name sitting immediately next to other metadata lines
      const nextBlock = blocks[startIdx + 1];
      const nextIsMeta =
        nextBlock?.kind === "paragraph" &&
        isLeadingMetadataLine(nextBlock.text, knownAuthor, articleTitle);
      if (
        (strippedAnyMeta || nextIsMeta) &&
        b.text.length <= 42 &&
        !/[.!?:;()]/.test(b.text) &&
        /^[A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ'-]+(?:\s+[A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ.'-]+){1,3}$/.test(b.text.trim())
      ) {
        startIdx += 1;
        strippedAnyMeta = true;
        continue;
      }
      break;
    }
    if (b.kind === "image") {
      // Keep genuine lead hero image, skip tiny/avatar URLs
      if (isLikelyAvatarOrBadgeUrl(b.url)) {
        startIdx += 1;
        continue;
      }
      break;
    }
    break;
  }
  blocks = blocks.slice(startIdx);

  // If the first block was a valid hero image followed immediately by a photo credit and/or
  // post-H1 metadata lines (byline, date), attach any parenthesized photo credit as caption and
  // scrub the metadata lines right after it.
  if (blocks.length > 1 && blocks[0].kind === "image") {
    let heroBlock = blocks[0];
    let afterHero = 1;
    const creditCandidate = blocks[afterHero];
    if (
      creditCandidate?.kind === "paragraph" &&
      !heroBlock.caption &&
      /^\([^()]{4,110}\)$/.test(creditCandidate.text.trim())
    ) {
      heroBlock = {
        ...heroBlock,
        caption: creditCandidate.text.trim().replace(/^\(|\)$/g, "").trim(),
      };
      afterHero += 1;
    }
    let strippedAfter = false;
    while (afterHero < blocks.length && afterHero < 14) {
      const b = blocks[afterHero];
      if (
        b.kind === "heading" &&
        articleTitle &&
        normalizeTitleForCompare(b.text) === normalizeTitleForCompare(articleTitle)
      ) {
        afterHero += 1;
        strippedAfter = true;
        continue;
      }
      if (b.kind === "paragraph") {
        if (isLeadingMetadataLine(b.text, knownAuthor, articleTitle)) {
          afterHero += 1;
          strippedAfter = true;
          continue;
        }
        const nextB = blocks[afterHero + 1];
        const nextIsMeta =
          nextB?.kind === "paragraph" &&
          isLeadingMetadataLine(nextB.text, knownAuthor, articleTitle);
        if (
          (strippedAfter || nextIsMeta) &&
          b.text.length <= 42 &&
          !/[.!?:;()]/.test(b.text) &&
          /^[A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ'-]+(?:\s+[A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ.'-]+){1,3}$/.test(b.text.trim())
        ) {
          afterHero += 1;
          strippedAfter = true;
          continue;
        }
      }
      break;
    }
    if (afterHero > 1) {
      blocks = [heroBlock, ...blocks.slice(afterHero)];
    }
  }

  // 3. Truncate trailing share / related-articles footer sections near the bottom
  const minBodyIdx = Math.max(1, Math.floor(blocks.length * 0.45));
  for (let i = minBodyIdx; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (
      (b.kind === "heading" || b.kind === "paragraph") &&
      b.text.trim().length <= 48 &&
      TRAILING_FOOTER_HEADING_RE.test(b.text.trim())
    ) {
      blocks = blocks.slice(0, i);
      break;
    }
  }

  return blocks;
}

function extractJsonLdArticleBody(doc: Document): string {
  const scripts = [...doc.querySelectorAll('script[type="application/ld+json"]')];
  let best = "";
  const inspectNode = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(inspectNode);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (Array.isArray(rec["@graph"])) inspectNode(rec["@graph"]);
    const body =
      typeof rec.articleBody === "string"
        ? rec.articleBody
        : typeof rec.text === "string" &&
            typeof rec["@type"] === "string" &&
            /article|posting|report|news/i.test(rec["@type"])
          ? rec.text
          : "";
    if (body && body.trim().length > best.length) {
      best = body.trim();
    }
  };
  for (const s of scripts) {
    const raw = (s.textContent ?? "").trim();
    if (!raw) continue;
    try {
      inspectNode(JSON.parse(raw));
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return best;
}

const EXACT_NOISE_CLASS_TOKENS = new Set([
  "nav",
  "navbar",
  "menu",
  "sidebar",
  "widget-area",
  "footer",
  "site-footer",
  "comment",
  "comments",
  "comments-area",
  "comment-list",
  "comment-respond",
  "disqus",
  "share",
  "sharer",
  "social-share",
  "share-buttons",
  "sharedaddy",
  "related",
  "related-posts",
  "related-articles",
  "recommended",
  "suggeriti",
  "newsletter",
  "newsletter-box",
  "newsletter-signup",
  "newsletter-widget",
  "subscribe-box",
  "cookie",
  "cookie-banner",
  "cookie-consent",
  "consent",
  "popup",
  "modal",
  "promo",
  "advert",
  "advertisement",
  "ads",
  "adsense",
  "adsbygoogle",
  "ad-slot",
  "ad-banner",
  "ad-container",
  "breadcrumb",
  "breadcrumbs",
  "pagination",
  "post-navigation",
  "outbrain",
  "taboola",
  "author-bio",
]);

function hasNoiseToken(el: Element): boolean {
  const rawTokens = `${typeof el.className === "string" ? el.className : ""} ${el.id || ""}`
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (rawTokens.length === 0) return false;
  // Never treat content/layout wrapper tokens ("has-sidebar", "comments-open", "post-content") as noise
  if (
    rawTokens.some((tok) =>
      /^(article|post|entry|story|content|main|markdown|single|page|site-content|primary|container|wrapper|layout)/.test(
        tok,
      ) ||
      /^(has|with|no|without|is)-/.test(tok) ||
      /-(open|closed|enabled|disabled|wrapper|layout|template)$/.test(tok),
    )
  ) {
    return false;
  }
  return rawTokens.some((tok) => EXACT_NOISE_CLASS_TOKENS.has(tok));
}

/**
 * Extracts the main readable article body from a full webpage HTML document
 * (Readability-style container scoring + hidden/ad/metadata removal + table & image support).
 */
/** Elements that sit inside a line of text rather than starting one. */
const INLINE_TAGS = new Set([
  "a",
  "span",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "code",
  "mark",
  "small",
  "sup",
  "sub",
  "abbr",
  "time",
]);

/** True when nothing else shares the line with this element: no text, no other inline element. */
function standsOnOwnLine(el: Element): boolean {
  const parent = el.parentNode;
  if (!parent) return false;
  for (const sibling of [...parent.childNodes]) {
    if (sibling === el) continue;
    if (sibling.nodeType === 3) {
      if ((sibling.textContent ?? "").trim()) return false;
    } else if (sibling.nodeType === 1) {
      const tag = (sibling as Element).tagName.toLowerCase();
      if (tag === "br" || !INLINE_TAGS.has(tag)) continue;
      // Another command of the same kind, each under its own caption.
      if ((tag === "code" || tag === "samp" || tag === "kbd") && (sibling.textContent ?? "").trim().length >= 8) continue;
      // A "Copy" or "Download ZIP" button beside the command does not make it a sentence.
      if (ACTION_LABEL_RE.test((sibling.textContent ?? "").replace(/\s+/g, " ").trim())) continue;
      return false;
    }
  }
  return true;
}

/**
 * The lines of a list. A list inside an item used to be read as part of that
 * item's sentence ("Input You REST GraphQL"); its entries now follow the item
 * as lines of their own, marked with a dash.
 */
function listLines(list: Element, baseUrl?: string, depth = 0): ListLine[] {
  const out: ListLine[] = [];
  const ordered = list.tagName.toLowerCase() === "ol";
  let number = Number.parseInt(list.getAttribute("start") ?? "", 10) || 1;
  for (const li of [...list.children]) {
    if (li.tagName.toLowerCase() !== "li") continue;
    number = Number.parseInt(li.getAttribute("value") ?? "", 10) || number;
    const inner = [...li.querySelectorAll("ul, ol")].filter((nested) => nested.parentElement?.closest("li") === li);
    const own = li.cloneNode(true) as Element;
    own.querySelectorAll("ul, ol").forEach((nested) => nested.remove());
    const words = textWithGaps(own).replace(/\s+/g, " ").trim();
    if (words) {
      const dash = "– ".repeat(depth);
      const text = dash + words;
      out.push({ text, marks: marksFor(text, [own], baseUrl, dash.length), number: ordered ? number : 0 });
      number += 1;
    }
    if (depth < 3) for (const nested of inner) out.push(...listLines(nested, baseUrl, depth + 1));
  }
  return out;
}

interface ListLine {
  text: string;
  marks: RssMark[];
  number: number;
}
function listBlock(ordered: boolean, lines: ListLine[], numbered = true): RssReaderBlock {
  return {
    kind: "list",
    ordered,
    items: lines.map((line) => line.text),
    ...(lines.some((line) => line.marks.length) ? { marks: lines.map((line) => line.marks) } : {}),
    // An ordinary bullet list needs no numbers kept with it.
    ...(numbered && lines.some((line) => line.number) ? { numbers: lines.map((line) => line.number) } : {}),
  };
}

/** How many words a text has. */
const wordCount = (text: string): number => (text.trim() ? text.trim().split(/\s+/).length : 0);

/**
 * True for a sentence or more of running text, false for page furniture:
 * labels, counters, captions, and several of those run together
 * ("Stars16,945Forks1.6kmainClone"). Running text is mostly small words and
 * ends like a sentence; furniture is short, capitalised, numeric or glued.
 */
export function isRunningText(raw: string): boolean {
  const text = raw.replace(/\s+/g, " ").trim();
  const words = text.split(" ").filter(Boolean);
  if (words.length < 6) return false;
  if (!/[.!?…:;)"”’»]$/.test(text) && words.length < 14) return false;
  // Words stuck together across what were separate boxes: "mainClone", "points53".
  const glued = words.filter((word) => /[a-z][A-Z][a-z]|[A-Za-z]{2}\d|\d[A-Za-z]{3}/.test(word) && !/^https?:|[./_-]/.test(word)).length;
  if (glued / words.length > 0.2) return false;
  // One long word made of several boxes ("Stars16,945Forks1.6kContributors319mainClone") is enough.
  if (words.some((word) => !/^https?:|\//.test(word) && (word.match(/[a-z][A-Z]|[A-Za-z]\d|\d[A-Za-z]/g) ?? []).length >= 3)) return false;
  // Figures are neither here nor there; among the words, most start small.
  const lettered = words.filter((word) => /^[("“‘«]?\p{L}/u.test(word));
  const small = lettered.filter((word) => /^[("“‘«]?\p{Ll}/u.test(word)).length;
  return lettered.length >= 4 && small / lettered.length >= 0.45;
}

const GIT_CLONE_RE = /^\s*(?:\$\s*)?git clone\b/i;
/** A line of counters made by compactFragmentRuns: "Stars 81,173 · Forks 6.3k". */
const isCounterLine = (text: string): boolean => text.includes(" · ") && /\d/.test(text) && !isRunningText(text);

/**
 * A page that presents a thing rather than telling a story (a repository, a
 * package, a product) is mostly furniture: counters, a "clone" box, tabs,
 * diagrams drawn with lists, labels over every box. Read as an article that
 * is noise around a few real paragraphs.
 *
 * When a page is clearly of that kind, only what reads is kept: paragraphs of
 * running text, quotations, lists whose lines say something, tables, pictures,
 * and the counters as one line each time they are given in full. A short label standing over something
 * kept ("Why it was picked") becomes its heading; a heading left with nothing
 * under it goes. An ordinary article never gets here.
 */
export function tidyCatalogPage(blocks: RssReaderBlock[]): RssReaderBlock[] {
  const paragraphs = blocks.filter((block): block is { kind: "paragraph"; text: string } => block.kind === "paragraph");
  const furniture = paragraphs.filter((block) => !isRunningText(block.text));
  const cloneBox = blocks.some((block) => block.kind === "code" && GIT_CLONE_RE.test(block.text));
  const counters = paragraphs.some((block) => isCounterLine(block.text));
  if (!(cloneBox || counters) || furniture.length < 4 || furniture.length < paragraphs.length * 0.4) return blocks;

  const says = (items: string[]): boolean => {
    const sizes = items.map(wordCount).sort((a, b) => a - b);
    return sizes.length > 0 && sizes[Math.floor(sizes.length / 2)] >= 4;
  };
  // What is worth keeping whatever stands around it.
  const worth = (block: RssReaderBlock): boolean =>
    block.kind === "paragraph" ? isRunningText(block.text)
    : block.kind === "quote" ? wordCount(block.text) >= 3
    : block.kind === "list" ? says(block.items)
    : block.kind === "code" ? !GIT_CLONE_RE.test(block.text) && block.text.trim().length >= 8
    : block.kind === "table" ? block.rows.length >= 1
    : block.kind === "image";

  // Counters each in a box of their own ("Stars 16,945 +19 this week", "Forks 1.6k") read as one line.
  const isCounter = (block: RssReaderBlock | undefined): block is { kind: "paragraph"; text: string } =>
    !!block && block.kind === "paragraph" && !isRunningText(block.text) && /\d/.test(block.text) && wordCount(block.text) <= 8 && /^\p{Lu}/u.test(block.text.trim());
  const joined: RssReaderBlock[] = [];
  for (let i = 0; i < blocks.length; ) {
    let end = i;
    while (isCounter(blocks[end])) end += 1;
    if (end - i >= 2) {
      joined.push({ kind: "paragraph", text: blocks.slice(i, end).map((block) => (block as { text: string }).text.trim()).join(" · ") });
      i = end;
    } else {
      joined.push(blocks[i]);
      i += 1;
    }
  }
  blocks = joined;
  // The counters at the top of the page come again, in full, lower down: the later line is the one kept.
  const firstLabel = (text: string) => text.trim().split(/\s+/)[0].toLowerCase();
  const repeatedLater = (index: number, text: string) =>
    blocks.some((later, at) => at > index && later.kind === "paragraph" && isCounterLine(later.text) && later.text.toLowerCase().split(" · ").some((part) => firstLabel(part) === firstLabel(text)));
  const out: RssReaderBlock[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.kind === "heading") {
      out.push(block);
      continue;
    }
    if (block.kind === "paragraph") {
      const text = block.text.trim();
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      if (isRunningText(text)) {
        seen.add(key);
        out.push(block);
        continue;
      }
      const next = blocks[i + 1];
      if (isCounterLine(text)) {
        if (repeatedLater(i, text)) continue;
        seen.add(key);
        out.push(block);
        continue;
      }
      if (!next || next.kind === "heading" || !worth(next) || next.kind === "image") continue;
      // "Features:" introduces what follows and stays as it is.
      if (/:$/.test(text) && wordCount(text) <= 8 && (next.kind === "list" || next.kind === "quote")) {
        out.push(block);
        continue;
      }
      // A label over something kept becomes its heading: "Why it was picked", "Try it".
      if (wordCount(text) <= 6 && text.length <= 48 && !/\d/.test(text) && /^\p{Lu}/u.test(text) && !ACTION_LABEL_RE.test(text)) {
        out.push({ kind: "heading", level: 3, text });
      }
      continue;
    }
    if (worth(block)) out.push(block);
  }

  // Headings left with nothing under them (their section was all furniture).
  const kept: RssReaderBlock[] = [];
  for (let i = 0; i < out.length; i += 1) {
    const block = out[i];
    if (block.kind === "heading") {
      let hasBody = false;
      for (let j = i + 1; j < out.length; j += 1) {
        const later = out[j];
        if (later.kind === "heading") {
          if (later.level <= block.level) break;
          continue;
        }
        hasBody = true;
        break;
      }
      if (!hasBody) continue;
    }
    kept.push(block);
  }
  // Never leave the reader with nothing because the rules were too strict for a page.
  const readable = kept.filter((block) => block.kind !== "heading" && block.kind !== "image");
  return readable.length ? kept : blocks;
}

/**
 * The text of an element, with a space where two separate boxes met without
 * one. Pages lay "189 points", "53 comments" and a date side by side with
 * styling, not with spaces; read plainly they come out as "points53 comments8
 * Dec". A single letter in a box of its own (a drop cap) and raised or lowered
 * figures (H₂O, x²) are left joined.
 */
export function textWithGaps(root: Node): string {
  let out = "";
  let boundary = false;
  const visit = (node: Node) => {
    if (node.nodeType === 3) {
      const text = node.textContent ?? "";
      if (!text) return;
      if (boundary && /[\p{L}\p{N}%)]$/u.test(out) && /^[\p{L}\p{N}(#+]/u.test(text)) out += " ";
      boundary = false;
      out += text;
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "template" || tag === "noscript") return;
    if (tag === "br") { out += " "; boundary = false; return; }
    const joined = tag === "sub" || tag === "sup" || tag === "b" || tag === "i" || tag === "em" || tag === "strong" || tag === "u" || tag === "mark" || tag === "code" || (el.textContent ?? "").trim().length <= 1;
    if (!joined) boundary = true;
    for (const child of [...el.childNodes]) visit(child);
    if (!joined) boundary = true;
  };
  for (const child of [...root.childNodes]) visit(child);
  return out;
}

/** Buttons that came through as text: "Download ZIP", "Copy", "Clone". */
const ACTION_LABEL_RE = /^(download( (zip|gif|png|svg|pdf|image))?|copy( (link|url|command))?|copied!?|clone|share|star|fork|watch|sponsor|https|ssh|github cli|open in github|view on github)$/i;

/** A scrap of page furniture rather than a sentence: "Stars", "81,173", "Clone". */
function isFragmentBlock(block: RssReaderBlock): block is { kind: "paragraph"; text: string } {
  if (block.kind !== "paragraph") return false;
  const text = block.text.trim();
  return text.length > 0 && text.length <= 28 && !/[.!?:…]$/.test(text) && text.split(/\s+/).length <= 4;
}

/**
 * Pages that are not articles (a project card, a product page, a profile) are
 * built from counters and labels, each in a box of its own. Read as text they
 * come out as a column of one-word paragraphs, which looks broken. A run of
 * three or more such scraps becomes one line instead: "Stars 81,173 · Forks
 * 6.3k" when they pair up as label and number, otherwise joined as they are.
 */
export function compactFragmentRuns(input: RssReaderBlock[]): RssReaderBlock[] {
  // Buttons first, so that they neither stand alone nor end up inside a joined line.
  // A page made of nothing else is left as it is rather than emptied.
  const kept = input.filter((block) => block.kind !== "paragraph" || !ACTION_LABEL_RE.test(block.text.trim()));
  const blocks = kept.length ? kept : input;
  const out: RssReaderBlock[] = [];
  for (let i = 0; i < blocks.length; ) {
    let end = i;
    while (end < blocks.length && isFragmentBlock(blocks[end])) end += 1;
    const run = blocks.slice(i, end) as { kind: "paragraph"; text: string }[];
    if (run.length < 3) {
      out.push(blocks[i]);
      i += 1;
      continue;
    }
    const texts = run.map((block) => block.text.trim());
    const startsWithNumber = (text: string) => /^[+\-−]?[\d#]/.test(text);
    const parts: string[] = [];
    for (let at = 0; at < texts.length; at += 1) {
      // A label takes every number that follows it: "Stars" "81,173" "+81 this week".
      if (!startsWithNumber(texts[at])) {
        let label = texts[at];
        while (at + 1 < texts.length && startsWithNumber(texts[at + 1])) {
          label += ` ${texts[at + 1]}`;
          at += 1;
        }
        parts.push(label);
      } else parts.push(texts[at]);
    }
    out.push({ kind: "paragraph", text: parts.join(" · ") });
    i = end;
  }
  return out;
}

export function extractReadableArticleFromHtml(
  rawHtml: string,
  articleUrl: string,
  articleTitle?: string,
  knownAuthor?: string,
): { blocks: RssReaderBlock[]; heroImage: string; author: string } {
  if (typeof DOMParser === "undefined" || !rawHtml.trim()) {
    return { blocks: [], heroImage: "", author: "" };
  }
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");

  const baseTagHref = doc.querySelector("base[href]")?.getAttribute("href") || "";
  const effectiveBaseUrl =
    (baseTagHref ? safeExternalHttpUrl(baseTagHref, articleUrl) : "") || articleUrl;

  const detectedAuthor = knownAuthor?.trim() || detectPageAuthor(doc);
  const jsonLdBody = extractJsonLdArticleBody(doc);

  const ogImage = safeExternalHttpUrl(
    doc
      .querySelector('meta[property="og:image"], meta[name="twitter:image"]')
      ?.getAttribute("content") || "",
    effectiveBaseUrl,
  );

  promoteNoscriptImages(doc.body);
  removeHiddenAndAdNodes(doc.body);

  doc
    .querySelectorAll(
      "nav, footer, aside, header nav, [role='navigation'], [role='banner'], [role='contentinfo']",
    )
    .forEach((el) => {
      if (
        el.querySelector(
          "article, main, [role='main'], [itemprop='articleBody'], .entry-content, .post-content, .article-body, .story-body",
        )
      ) {
        return;
      }
      el.remove();
    });

  // Remove social share links & containers composed purely of share actions
  doc
    .querySelectorAll(
      'a[href*="facebook.com/sharer"], a[href*="twitter.com/intent"], a[href*="x.com/intent"], a[href^="whatsapp://"], a[href*="t.me/share"], a[href*="linkedin.com/share"]',
    )
    .forEach((el) => el.remove());

  for (const el of [...doc.body.querySelectorAll("div, section, ul, aside, header, form")]) {
    const tag = el.tagName.toLowerCase();
    if (tag === "article" || tag === "main") continue;
    if (!hasNoiseToken(el)) continue;
    // Never delete an ancestor of the main article container, main heading, or substantial prose
    if (
      el.querySelector(
        "article, main, [role='main'], [itemprop='articleBody'], .entry-content, .post-content, .article-body, .article-content, .story-body, .markdown-body, h1",
      )
    ) {
      continue;
    }
    const pCount = el.querySelectorAll("p").length;
    const proseLen = (el.textContent ?? "").trim().length;
    if (pCount >= 3 || proseLen >= 550) continue;
    el.remove();
  }

  const PRIORITY_SELECTORS = [
    "article.markdown-body",
    ".markdown-body",
    "[itemprop='articleBody']",
    "article .post-content",
    "article .entry-content",
    "article .article-body",
    "article .article-content",
    "article .story-content",
    "article .story-body",
    ".post-content",
    ".entry-content",
    ".article-body",
    ".article-content",
    ".story-content",
    ".story-body",
    "article",
    "main",
    "[role='main']",
  ];

  const candidates = new Set<Element>();
  for (const sel of PRIORITY_SELECTORS) {
    doc.body.querySelectorAll(sel).forEach((el) => candidates.add(el));
  }
  for (const p of [...doc.body.querySelectorAll("p")]) {
    if (p.parentElement) candidates.add(p.parentElement);
    if (p.parentElement?.parentElement) candidates.add(p.parentElement.parentElement);
  }

  const scoreElement = (el: Element): number => {
    const pTextLen = [...el.querySelectorAll("p, pre, blockquote, table")]
      .reduce((acc, node) => acc + (node.textContent ?? "").trim().length, 0);
    const totalLen = (el.textContent ?? "").trim().length;
    if (totalLen < 120) return -1;
    const linkLen = [...el.querySelectorAll("a")]
      .reduce((acc, a) => acc + (a.textContent ?? "").trim().length, 0);
    const linkDensity = totalLen > 0 ? linkLen / totalLen : 0;
    if (linkDensity > 0.58) return -1;
    const tag = el.tagName.toLowerCase();
    const bonus = el.matches(
      "[itemprop='articleBody'], .post-content, .entry-content, .article-body, .article-content, .story-content, .story-body, .markdown-body",
    )
      ? 650
      : tag === "article"
        ? 450
        : tag === "main"
          ? 250
          : 0;
    return (pTextLen > 0 ? pTextLen * 1.4 : totalLen * 0.6) * (1 - linkDensity * 0.8) + bonus;
  };

  let bestEl: Element = doc.body;
  let bestScore = -1;
  for (const cand of candidates) {
    const s = scoreElement(cand);
    if (s > bestScore) {
      bestScore = s;
      bestEl = cand;
    }
  }

  // If bestEl starts with pre-H1 header tags/breadcrumbs/newsletter prompts before the post's <h1>,
  // prune non-hero elements before <h1> so tag clouds, signup boxes, and "Go back" links don't pollute the body.
  const firstH1 = bestEl.querySelector("h1");
  if (firstH1 && bestEl.contains(firstH1)) {
    const normH1 = normalizeTitleForCompare(cleanHeadingText(firstH1.textContent ?? ""));
    const normTitle = articleTitle ? normalizeTitleForCompare(articleTitle) : "";
    const titleMatches =
      !normTitle ||
      normH1 === normTitle ||
      normTitle.includes(normH1) ||
      normH1.includes(normTitle);
    if (titleMatches) {
      for (const child of [...bestEl.children]) {
        if (child === firstH1 || child.contains(firstH1)) {
          firstH1.remove();
          break;
        }
        const heroImg = child.tagName.toLowerCase() === "img" ? child : child.querySelector("img");
        const heroCandidate = heroImg ? extractImageCandidateAttr(heroImg) : "";
        const resolvedHero = heroCandidate
          ? resolveWithSlugBundleSupport(heroCandidate, effectiveBaseUrl).primary
          : "";
        if (
          resolvedHero &&
          !isLikelyAvatarOrBadgeUrl(resolvedHero) &&
          (child.textContent ?? "").trim().length < 60
        ) {
          continue;
        }
        child.remove();
      }
    }
  }

  const extracted = extractBlocksFromRoot(bestEl, effectiveBaseUrl, 280);
  let cleanedBlocks = tidyCatalogPage(
    compactFragmentRuns(cleanExtractedArticleBlocks(extracted.blocks, detectedAuthor, articleTitle)),
  );

  // Fallback to JSON-LD articleBody if DOM extraction produced little/no prose
  if (readerBlocksCharLength(cleanedBlocks) < 140 && jsonLdBody.length >= 140) {
    const paragraphs = jsonLdBody
      .split(/\n{2,}|\r\n\r\n/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const fallbackBlocks: RssReaderBlock[] = [];
    if (ogImage && !isLikelyAvatarOrBadgeUrl(ogImage)) {
      fallbackBlocks.push({ kind: "image", url: ogImage, alt: "" });
    }
    for (const p of paragraphs) {
      fallbackBlocks.push({ kind: "paragraph", text: p });
    }
    cleanedBlocks = cleanExtractedArticleBlocks(fallbackBlocks, detectedAuthor, articleTitle);
  }

  return {
    blocks: cleanedBlocks,
    // The page's own card picture stands in when the body has none worth showing.
    heroImage: extracted.firstImage || (ogImage && !isLikelyAvatarOrBadgeUrl(ogImage) ? ogImage : ""),
    author: detectedAuthor,
  };
}

export function readerBlocksCharLength(blocks: RssReaderBlock[]): number {
  let total = 0;
  for (const b of blocks) {
    if ("text" in b) total += b.text.length;
    else if (b.kind === "list") total += b.items.join(" ").length;
    else if (b.kind === "table") {
      total += b.headers.join(" ").length;
      for (const r of b.rows) total += r.join(" ").length;
    }
  }
  return total;
}

export function articleNeedsFullExtraction(article: RssArticle): boolean {
  if (!article.url || /\.(?:pdf|mp4|mp3|zip|dmg|exe|deb)(?:\?|$)/i.test(article.url)) {
    return false;
  }
  if (
    article.fullBlocks &&
    article.fullBlocks.length > 0 &&
    article.extractorVersion === CURRENT_EXTRACTOR_VERSION
  ) {
    return false;
  }
  return readerBlocksCharLength(article.blocks) < 900;
}

type ParsedFeedItem = Omit<RssArticle, "id" | "feedId">;

const comparableText = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** "Keep on reading: …", "Continue reading …", "The post … appeared first on …". */
const TEASER_LEAD_RE =
  /^(?:keep (?:on )?reading|continue reading|read (?:the )?(?:more|full (?:article|story|post))|read on|leggi (?:tutto|di pi[uù]|l'articolo)|continua a leggere|source|via)\b\s*[:\-–—»→]*\s*/i;
const APPEARED_FIRST_RE = /^the post\b[\s\S]{0,400}\bappeared first on\b[\s\S]{0,160}$/i;

/**
 * True when a line of feed text says nothing the headline has not said.
 *
 * Some feeds carry no article text at all. VideoCardz sends a picture and
 * "Keep on reading: <the headline again>"; Best GitHub Repos sends the half of
 * the headline that follows "owner/repo:". Shown as an excerpt under the very
 * same headline, and as the whole article in the reader, that looked broken.
 */
export function feedTextOnlyRepeatsTitle(text: string, title: string): boolean {
  const clean = text.replace(/\]\]>/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return true;
  if (APPEARED_FIRST_RE.test(clean)) return true;
  const withoutLead = clean.replace(TEASER_LEAD_RE, "");
  const hadLead = withoutLead.length !== clean.length;
  const body = comparableText(withoutLead);
  const head = comparableText(title);
  if (!body) return hadLead;
  if (!head) return false;
  if (body === head) return true;
  // A cut-off copy of the headline ("Free tool addresses years-old…").
  if (head.startsWith(body) && body.length >= Math.min(24, head.length)) return true;
  // The tail of the headline, after "owner/repo:" or "Site name |".
  if (head.endsWith(body) && body.length >= 12 && head.length - body.length <= 80) return true;
  return hadLead && withoutLead.length <= 12;
}

/** Drops text that only repeats the headline, and loose markup left by the feed. */
function tidyFeedItem(item: ParsedFeedItem): ParsedFeedItem {
  const scrub = (text: string) => tidyLines(text.replace(/\s*\]\]>\s*/g, " "));
  const blocks: RssReaderBlock[] = [];
  for (const block of item.blocks) {
    if (block.kind === "paragraph" || block.kind === "heading" || block.kind === "quote") {
      const text = scrub(block.text);
      if (!text) continue;
      if (block.kind !== "quote" && feedTextOnlyRepeatsTitle(text, item.title)) continue;
      if (text === block.text) blocks.push(block);
      // The marks count characters, so they do not outlive a change to the text.
      else blocks.push(block.kind === "heading" ? { ...block, text } : { kind: block.kind, text });
    } else blocks.push(block);
  }
  const summary = scrub(item.summary).replace(/\s+/g, " ");
  return {
    ...item,
    title: scrub(item.title) || item.title,
    summary: feedTextOnlyRepeatsTitle(summary, item.title) ? "" : summary,
    blocks,
  };
}

function directChildText(parent: Element, localNames: string[]): string {
  for (const child of [...parent.children]) {
    const name = (child.localName || child.tagName).toLowerCase();
    const full = child.tagName.toLowerCase();
    if (localNames.includes(name) || localNames.includes(full)) {
      const val = (child.textContent ?? "").trim();
      if (val) return val;
    }
  }
  return "";
}

function directChildRichHtml(parent: Element, localNames: string[]): string {
  for (const child of [...parent.children]) {
    const name = (child.localName || child.tagName).toLowerCase();
    const full = child.tagName.toLowerCase();
    if (localNames.includes(name) || localNames.includes(full)) {
      if (child.children.length > 0 && typeof XMLSerializer !== "undefined") {
        const ser = new XMLSerializer();
        const inner = [...child.childNodes].map((n) => ser.serializeToString(n)).join("");
        if (inner.trim()) return inner.trim();
      }
      const val = (child.textContent ?? "").trim();
      if (val) return val;
    }
  }
  return "";
}

const NAMED_XML_ENTITIES: Record<string, string> = {
  nbsp: "&#160;",
  mdash: "&#8212;",
  ndash: "&#8211;",
  rsquo: "&#8217;",
  lsquo: "&#8216;",
  ldquo: "&#8220;",
  rdquo: "&#8221;",
  hellip: "&#8230;",
  copy: "&#169;",
  reg: "&#174;",
  trade: "&#8482;",
  euro: "&#8364;",
  pound: "&#163;",
  yen: "&#165;",
  bull: "&#8226;",
  middot: "&#183;",
  rarr: "&#8594;",
  larr: "&#8592;",
  laquo: "&#171;",
  raquo: "&#187;",
};

function repairXmlForDomParser(rawXml: string): string {
  const parts = rawXml.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/g);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]
      .replace(/&([a-zA-Z]+);/g, (full, name: string) => {
        const lower = name.toLowerCase();
        if (lower === "amp" || lower === "lt" || lower === "gt" || lower === "quot" || lower === "apos") {
          return full;
        }
        return NAMED_XML_ENTITIES[lower] ?? full;
      })
      .replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;")
      // A CDATA section closed twice leaves "]]>" loose in the text, which XML
      // forbids; the whole feed was thrown away for it.
      .replace(/\]\]>/g, "");
  }
  return parts.join("");
}

function findMediaImage(item: Element, baseUrl: string): string {
  for (const child of [...item.children]) {
    const full = child.tagName.toLowerCase();
    const local = (child.localName || "").toLowerCase();
    if (local === "enclosure") {
      const type = (child.getAttribute("type") || "").toLowerCase();
      const url = safeExternalHttpUrl(child.getAttribute("url") || "", baseUrl);
      if (url && (type.startsWith("image/") || /\.(?:png|jpe?g|webp|gif)(?:\?|$)/i.test(url))) {
        return url;
      }
    }
    if (full === "media:thumbnail" || full === "media:content" || local === "thumbnail") {
      const medium = (child.getAttribute("medium") || "").toLowerCase();
      const type = (child.getAttribute("type") || "").toLowerCase();
      const url = safeExternalHttpUrl(child.getAttribute("url") || "", baseUrl);
      if (
        url &&
        (full === "media:thumbnail" ||
          medium === "image" ||
          type.startsWith("image/") ||
          /\.(?:png|jpe?g|webp|gif)(?:\?|$)/i.test(url))
      ) {
        return url;
      }
    }
  }
  return "";
}

export function discoverFeedUrlFromHtml(html: string, baseUrl: string): string | null {
  if (typeof DOMParser === "undefined") return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const link of [...doc.querySelectorAll("link[rel]")]) {
    const rel = (link.getAttribute("rel") || "").toLowerCase().split(/\s+/);
    if (!rel.includes("alternate")) continue;
    const type = (link.getAttribute("type") || "").toLowerCase();
    if (
      type.includes("rss") ||
      type.includes("atom") ||
      type.includes("feed+json") ||
      type.includes("xml")
    ) {
      const href = safeExternalHttpUrl(link.getAttribute("href") || "", baseUrl);
      if (href) return href;
    }
  }
  return null;
}

/**
 * Places a feed may live when the page does not announce one in its <head>:
 * links on the page that look like a feed first, then the usual addresses.
 * Same site only, most likely first, never the page itself.
 */
export function feedUrlCandidatesFromHtml(html: string, baseUrl: string): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const found: string[] = [];
  const add = (raw: string) => {
    const href = safeExternalHttpUrl(raw, base.href);
    if (!href) return;
    try {
      const url = new URL(href);
      url.hash = "";
      const sameSite = url.hostname.replace(/^www\./, "") === base.hostname.replace(/^www\./, "");
      const isFeedHost = /(?:^|\.)(?:feedburner\.com|feeds\.[a-z0-9-]+\.[a-z.]+)$/i.test(url.hostname);
      if (!sameSite && !isFeedHost) return;
      if (url.href === base.href || found.includes(url.href)) return;
      found.push(url.href);
    } catch {
      // not an address
    }
  };
  if (typeof DOMParser !== "undefined" && html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const looksLikeFeed = /(?:^|[\/._-])(?:rss|atom|feeds?)(?:[\/._-]|$)|\.(?:rss|atom)(?:$|\?)|(?:feed|rss|atom|index)\.xml(?:$|\?)/i;
    for (const link of [...doc.querySelectorAll("a[href], link[href]")]) {
      const href = link.getAttribute("href") || "";
      if (!href || href.startsWith("#") || /^(?:mailto|javascript|tel):/i.test(href)) continue;
      const rel = (link.getAttribute("rel") || "").toLowerCase();
      if (link.tagName.toLowerCase() === "link" && !/alternate|feed/.test(rel)) continue;
      let path = href;
      try {
        const url = new URL(href, base.href);
        path = url.pathname + url.search;
      } catch {
        continue;
      }
      if (looksLikeFeed.test(path)) add(href);
      if (found.length >= 4) break;
    }
  }
  for (const path of ["/feed", "/feed.xml", "/rss", "/rss.xml", "/atom.xml", "/index.xml", "/rss-feed", "/feed/atom"]) {
    add(path);
  }
  return found.slice(0, 10);
}

/** True for a web page rather than a feed: the address of a site, not of its feed. */
function looksLikeWebPage(contentType: string, text: string): boolean {
  const start = text.replace(/^\uFEFF/, "").trimStart().slice(0, 600).toLowerCase();
  if (start.startsWith("<rss") || start.startsWith("<feed") || start.startsWith("<rdf") || start.startsWith("{")) return false;
  if (start.startsWith("<?xml") && !/<html[\s>]/.test(start)) return false;
  return contentType.includes("text/html") || /<!doctype html|<html[\s>]/.test(start);
}

/**
 * Finds the feed behind a site's own address. The page was already fetched and
 * turned out not to be a feed; each likely address is tried until one holds
 * articles. Throws the first parse error if none does.
 */
async function findFeedBehindPage(
  html: string,
  pageUrl: string,
  load: (url: string) => Promise<{ text: string; url: string; contentType: string } | null>,
): Promise<ParsedFeedResult | null> {
  for (const candidate of feedUrlCandidatesFromHtml(html, pageUrl)) {
    try {
      const loaded = await load(candidate);
      if (!loaded || looksLikeWebPage(loaded.contentType, loaded.text)) continue;
      const parsed = parseFeedDocument(loaded.text, loaded.url || candidate);
      if (parsed.items.length > 0) return parsed;
    } catch {
      // not a feed here; try the next address
    }
  }
  return null;
}

export function parseFeedDocument(raw: string, feedUrl: string): ParsedFeedResult {
  const trimmed = raw.replace(/^\uFEFF/, "").trim();
  if (!trimmed) throw new Error("Feed response was empty.");

  // 1. JSON Feed 1.0 / 1.1
  if (trimmed.startsWith("{")) {
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error("Invalid JSON feed format.");
    }
    if (
      typeof json.version === "string" &&
      json.version.toLowerCase().includes("jsonfeed.org") &&
      Array.isArray(json.items)
    ) {
      const siteUrl =
        typeof json.home_page_url === "string"
          ? safeExternalHttpUrl(json.home_page_url, feedUrl)
          : "";
      const iconUrl =
        typeof json.icon === "string"
          ? safeExternalHttpUrl(json.icon, feedUrl)
          : typeof json.favicon === "string"
            ? safeExternalHttpUrl(json.favicon, feedUrl)
            : "";
      const title =
        typeof json.title === "string" && json.title.trim()
          ? json.title.trim().slice(0, 120)
          : hostnameLabel(siteUrl || feedUrl);

      const items: Omit<RssArticle, "id" | "feedId">[] = [];
      for (const rawItem of json.items.slice(0, MAX_ITEMS_PER_FEED)) {
        if (!rawItem || typeof rawItem !== "object") continue;
        const entry = rawItem as Record<string, unknown>;
        const itemUrl =
          typeof entry.url === "string"
            ? safeExternalHttpUrl(entry.url, siteUrl || feedUrl)
            : typeof entry.external_url === "string"
              ? safeExternalHttpUrl(entry.external_url, siteUrl || feedUrl)
              : "";
        const htmlBody =
          typeof entry.content_html === "string" && entry.content_html.trim()
            ? entry.content_html
            : typeof entry.content_text === "string" && entry.content_text.trim()
              ? `<p>${entry.content_text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`
              : typeof entry.summary === "string"
                ? `<p>${entry.summary.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`
                : "";
        const agg = parseAggregatorMetadata(htmlBody, itemUrl || siteUrl || feedUrl);
        const parsedBody = htmlToReaderBlocks(
          agg.remainingHtml,
          agg.articleUrl || itemUrl || siteUrl || feedUrl,
        );
        const rawTitle =
          typeof entry.title === "string" && entry.title.trim()
            ? decodeHtmlText(entry.title)
            : parsedBody.summary.slice(0, 90) || "Untitled entry";
        const guid =
          typeof entry.id === "string" && entry.id.trim()
            ? entry.id.trim()
            : itemUrl || `${rawTitle}-${String(entry.date_published ?? "")}`;
        let author = "";
        if (Array.isArray(entry.authors) && entry.authors[0] && typeof entry.authors[0] === "object") {
          const a0 = entry.authors[0] as Record<string, unknown>;
          if (typeof a0.name === "string") author = a0.name.trim();
        } else if (entry.author && typeof entry.author === "object") {
          const a0 = entry.author as Record<string, unknown>;
          if (typeof a0.name === "string") author = a0.name.trim();
        }
        const directImg =
          typeof entry.image === "string"
            ? safeExternalHttpUrl(entry.image, itemUrl || siteUrl || feedUrl)
            : typeof entry.banner_image === "string"
              ? safeExternalHttpUrl(entry.banner_image, itemUrl || siteUrl || feedUrl)
              : "";
        items.push({
          guid: guid.slice(0, 300),
          title: rawTitle.slice(0, 300),
          url: agg.articleUrl || itemUrl,
          ...(agg.commentsUrl ? { commentsUrl: agg.commentsUrl } : {}),
          ...(agg.points !== undefined ? { points: agg.points } : {}),
          ...(agg.commentCount !== undefined ? { commentCount: agg.commentCount } : {}),
          author: author.slice(0, 140),
          publishedAt: normalizeDateString(
            typeof entry.date_published === "string"
              ? entry.date_published
              : typeof entry.date_modified === "string"
                ? entry.date_modified
                : "",
          ),
          summary:
            typeof entry.summary === "string" && entry.summary.trim() && !agg.isStub
              ? decodeHtmlText(entry.summary).slice(0, 320)
              : parsedBody.summary,
          blocks: parsedBody.blocks,
          imageUrl: directImg || parsedBody.firstImage,
          categories: Array.isArray(entry.tags)
            ? entry.tags.filter((t): t is string => typeof t === "string").slice(0, 8)
            : [],
        });
      }

      return { title, siteUrl, feedUrl, iconUrl, items: items.map(tidyFeedItem) };
    }
    throw new Error("Unsupported JSON format (expected JSON Feed).");
  }

  // 2. XML: RSS 2.0, RDF 1.0, or Atom 1.0 (with HTML-entity repair fallback)
  if (typeof DOMParser === "undefined") {
    throw new Error("XML parser unavailable in this environment.");
  }
  let xml = new DOMParser().parseFromString(trimmed, "application/xml");
  if (xml.querySelector("parsererror")) {
    xml = new DOMParser().parseFromString(repairXmlForDomParser(trimmed), "application/xml");
  }
  const rootName = (xml.documentElement?.localName || xml.documentElement?.tagName || "").toLowerCase();

  if (!rootName || rootName === "parsererror" || xml.querySelector("parsererror")) {
    throw new Error("This URL doesn't contain a valid RSS, Atom, or JSON feed.");
  }

  // Atom 1.0 (<feed>)
  if (rootName === "feed") {
    const feedEl = xml.documentElement;
    const rawTitle = directChildText(feedEl, ["title"]);
    let siteUrl = "";
    for (const link of [...feedEl.children].filter(
      (c) => (c.localName || c.tagName).toLowerCase() === "link",
    )) {
      const rel = (link.getAttribute("rel") || "alternate").toLowerCase();
      const href = safeExternalHttpUrl(link.getAttribute("href") || "", feedUrl);
      if (href && (rel === "alternate" || !siteUrl)) {
        siteUrl = href;
        if (rel === "alternate") break;
      }
    }
    const iconUrl = safeExternalHttpUrl(
      directChildText(feedEl, ["icon"]) || directChildText(feedEl, ["logo"]),
      siteUrl || feedUrl,
    );
    const title = decodeHtmlText(rawTitle) || hostnameLabel(siteUrl || feedUrl);

    const entries = [...feedEl.children].filter(
      (c) => (c.localName || c.tagName).toLowerCase() === "entry",
    );
    const items: Omit<RssArticle, "id" | "feedId">[] = entries
      .slice(0, MAX_ITEMS_PER_FEED)
      .map((entry) => {
        let entryUrl = "";
        let commentsUrl = "";
        for (const link of [...entry.children].filter(
          (c) => (c.localName || c.tagName).toLowerCase() === "link",
        )) {
          const rel = (link.getAttribute("rel") || "alternate").toLowerCase();
          const href = safeExternalHttpUrl(link.getAttribute("href") || "", siteUrl || feedUrl);
          if (!href) continue;
          if (rel === "replies") {
            commentsUrl = href;
          } else if (rel === "alternate" || !entryUrl) {
            entryUrl = href;
          }
        }
        const contentRaw =
          directChildRichHtml(entry, ["content"]) || directChildRichHtml(entry, ["summary"]);
        const summaryRaw = directChildRichHtml(entry, ["summary"]);
        const agg = parseAggregatorMetadata(contentRaw, entryUrl || siteUrl || feedUrl);
        const finalUrl = agg.articleUrl || entryUrl;
        const finalComments = agg.commentsUrl || commentsUrl;
        const parsedBody = htmlToReaderBlocks(
          agg.remainingHtml,
          finalUrl || siteUrl || feedUrl,
        );
        const entryTitle =
          decodeHtmlText(directChildText(entry, ["title"])) ||
          parsedBody.summary.slice(0, 90) ||
          "Untitled entry";
        const guid =
          directChildText(entry, ["id"]) ||
          finalUrl ||
          `${entryTitle}-${directChildText(entry, ["published", "updated"])}`;
        const authorEl = [...entry.children].find(
          (c) => (c.localName || c.tagName).toLowerCase() === "author",
        );
        const author = authorEl
          ? decodeHtmlText(directChildText(authorEl, ["name"]) || authorEl.textContent || "")
          : "";
        const categories = [...entry.children]
          .filter((c) => (c.localName || c.tagName).toLowerCase() === "category")
          .map((c) => (c.getAttribute("label") || c.getAttribute("term") || c.textContent || "").trim())
          .filter(Boolean)
          .slice(0, 8);
        const mediaImg = findMediaImage(entry, finalUrl || siteUrl || feedUrl);

        return {
          guid: guid.slice(0, 300),
          title: entryTitle.slice(0, 300),
          url: finalUrl,
          ...(finalComments ? { commentsUrl: finalComments } : {}),
          ...(agg.points !== undefined ? { points: agg.points } : {}),
          ...(agg.commentCount !== undefined ? { commentCount: agg.commentCount } : {}),
          author: author.slice(0, 140),
          publishedAt: normalizeDateString(
            directChildText(entry, ["published"]) || directChildText(entry, ["updated"]),
          ),
          summary:
            summaryRaw && !agg.isStub
              ? decodeHtmlText(summaryRaw).slice(0, 320)
              : parsedBody.summary,
          blocks: parsedBody.blocks,
          imageUrl: mediaImg || parsedBody.firstImage,
          categories,
        };
      });

    return { title: title.slice(0, 120), siteUrl, feedUrl, iconUrl, items: items.map(tidyFeedItem) };
  }

  // RSS 2.0 / RSS 1.0 (RDF)
  const channel = [...xml.getElementsByTagName("channel")][0] ?? xml.documentElement;
  const rawTitle = directChildText(channel, ["title"]);
  const siteUrl = safeExternalHttpUrl(directChildText(channel, ["link"]), feedUrl);
  const imageEl = [...channel.children].find(
    (c) => (c.localName || c.tagName).toLowerCase() === "image",
  );
  const iconUrl = imageEl
    ? safeExternalHttpUrl(directChildText(imageEl, ["url"]), siteUrl || feedUrl)
    : "";
  const title = decodeHtmlText(rawTitle) || hostnameLabel(siteUrl || feedUrl);

  const rawItems = [...xml.getElementsByTagName("item")];
  if (rawItems.length === 0 && rootName !== "rss" && rootName !== "rdf") {
    throw new Error("Unrecognized XML document (expected RSS or Atom feed).");
  }

  const items: Omit<RssArticle, "id" | "feedId">[] = rawItems
    .slice(0, MAX_ITEMS_PER_FEED)
    .map((item) => {
      const itemLink = safeExternalHttpUrl(directChildText(item, ["link"]), siteUrl || feedUrl);
      const itemCommentsTag = safeExternalHttpUrl(
        directChildText(item, ["comments"]),
        siteUrl || feedUrl,
      );
      const encoded = directChildRichHtml(item, ["encoded", "content:encoded"]);
      const description = directChildRichHtml(item, ["description"]);
      const bodySource =
        encoded.length >= description.length ? encoded || description : description;
      const agg = parseAggregatorMetadata(bodySource, itemLink || siteUrl || feedUrl);
      const finalUrl = agg.articleUrl || itemLink;
      const finalComments = agg.commentsUrl || itemCommentsTag;
      const parsedBody = htmlToReaderBlocks(
        agg.remainingHtml,
        finalUrl || siteUrl || feedUrl,
      );
      const itemTitle =
        decodeHtmlText(directChildText(item, ["title"])) ||
        parsedBody.summary.slice(0, 90) ||
        "Untitled item";
      const guid =
        directChildText(item, ["guid"]) ||
        finalUrl ||
        `${itemTitle}-${directChildText(item, ["pubdate", "date", "dc:date"])}`;
      const author = decodeHtmlText(
        directChildText(item, ["creator", "dc:creator", "author"]),
      );
      const pubRaw = directChildText(item, ["pubdate", "date", "dc:date", "published"]);
      const categories = [...item.children]
        .filter((c) => (c.localName || c.tagName).toLowerCase() === "category")
        .map((c) => decodeHtmlText(c.textContent || ""))
        .filter(Boolean)
        .slice(0, 8);
      const mediaImg = findMediaImage(item, finalUrl || siteUrl || feedUrl);

      return {
        guid: guid.slice(0, 300),
        title: itemTitle.slice(0, 300),
        url: finalUrl,
        ...(finalComments ? { commentsUrl: finalComments } : {}),
        ...(agg.points !== undefined ? { points: agg.points } : {}),
        ...(agg.commentCount !== undefined ? { commentCount: agg.commentCount } : {}),
        author: author.slice(0, 140),
        publishedAt: normalizeDateString(pubRaw),
        summary:
          description && !agg.isStub
            ? decodeHtmlText(description).slice(0, 320) || parsedBody.summary
            : parsedBody.summary,
        blocks: parsedBody.blocks,
        imageUrl: mediaImg || parsedBody.firstImage,
        categories,
      };
    });

  return { title: title.slice(0, 120), siteUrl, feedUrl, iconUrl, items: items.map(tidyFeedItem) };
}

export function hostnameLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "") || "Feed";
  } catch {
    return "Feed";
  }
}

export function isDesktopTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

interface DesktopFetchedRssResponse {
  finalUrl: string;
  contentType: string;
  body: string;
  bodyGzipBase64?: string;
}

async function decodeDesktopRssBody(res: DesktopFetchedRssResponse): Promise<string> {
  if (res.body || !res.bodyGzipBase64) return res.body;
  if (typeof DecompressionStream !== "function" || typeof atob !== "function") {
    return res.body;
  }
  try {
    const bin = atob(res.bodyGzipBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  } catch {
    return res.body;
  }
}

/** The text at a public web address, asked for the way a feed is. */
export async function fetchWebText(url: string): Promise<string> {
  if (isDesktopTauriRuntime()) {
    try { return await decodeDesktopRssBody(await invoke<DesktopFetchedRssResponse>("fetch_rss_feed", { url })); }
    catch (failure) { throw new Error(typeof failure === "string" ? failure : "Couldn't reach that site."); }
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The site answered with an error (${response.status}).`);
  return response.text();
}

export async function fetchAndParseFeed(rawUrl: string): Promise<ParsedFeedResult> {
  const normalized = normalizeFeedUrl(rawUrl);
  if (!normalized) {
    throw new Error("Enter a valid http:// or https:// feed address.");
  }

  if (isDesktopTauriRuntime()) {
    try {
      const res = await invoke<DesktopFetchedRssResponse>("fetch_rss_feed", {
        url: normalized,
      });
      const text = await decodeDesktopRssBody(res);
      const base = res.finalUrl || normalized;
      if (
        res.contentType.includes("text/html") &&
        !text.trimStart().startsWith("<rss") &&
        !text.trimStart().startsWith("<?xml") &&
        !text.trimStart().startsWith("<feed")
      ) {
        const discovered = discoverFeedUrlFromHtml(text, base);
        if (discovered && discovered !== base) {
          const second = await invoke<DesktopFetchedRssResponse>("fetch_rss_feed", {
            url: discovered,
          });
          return parseFeedDocument(
            await decodeDesktopRssBody(second),
            second.finalUrl || discovered,
          );
        }
      }
      if (looksLikeWebPage(res.contentType.toLowerCase(), text)) {
        // A site's own address with no feed announced on the page.
        const behind = await findFeedBehindPage(text, base, async (url) => {
          const next = await invoke<DesktopFetchedRssResponse>("fetch_rss_feed", { url });
          return { text: await decodeDesktopRssBody(next), url: next.finalUrl || url, contentType: next.contentType.toLowerCase() };
        });
        if (behind) return behind;
        throw new Error("No RSS or Atom feed was found on this site. Paste the address of the feed itself.");
      }
      return parseFeedDocument(text, base);
    } catch (err) {
      throw new Error(rssErrorMessage(err, "Couldn't refresh feed."));
    }
  }

  try {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(normalized, {
        headers: {
          Accept:
            "application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, application/json;q=0.9, text/html;q=0.5",
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Feed returned HTTP ${response.status}.`);
      }
      const text = await response.text();
      const ctype = (response.headers.get("content-type") || "").toLowerCase();
      if (
        ctype.includes("text/html") &&
        !text.trimStart().startsWith("<rss") &&
        !text.trimStart().startsWith("<?xml")
      ) {
        const discovered = discoverFeedUrlFromHtml(text, response.url || normalized);
        if (discovered && discovered !== normalized) {
          const second = await fetch(discovered, { signal: controller.signal });
          if (second.ok) {
            return parseFeedDocument(await second.text(), second.url || discovered);
          }
        }
      }
      if (looksLikeWebPage(ctype, text)) {
        const behind = await findFeedBehindPage(text, response.url || normalized, async (url) => {
          const next = await fetch(url, { signal: controller.signal });
          if (!next.ok) return null;
          return { text: await next.text(), url: next.url || url, contentType: (next.headers.get("content-type") || "").toLowerCase() };
        });
        if (behind) return behind;
        throw new Error("No RSS or Atom feed was found on this site. Paste the address of the feed itself.");
      }
      return parseFeedDocument(text, response.url || normalized);
    } finally {
      globalThis.clearTimeout(timer);
    }
  } catch (err) {
    const msg = rssErrorMessage(err, "Couldn't load that feed.");
    if (/failed to fetch|networkerror|load failed|cors/i.test(msg)) {
      throw new Error(
        "This site blocks cross-origin feed requests in the browser preview. In the Comet desktop app, all public RSS/Atom feeds load directly without CORS restrictions.",
      );
    }
    throw new Error(msg);
  }
}

export async function fetchFullArticleContent(
  articleUrl: string,
  articleTitle?: string,
  knownAuthor?: string,
): Promise<{ blocks: RssReaderBlock[]; heroImage: string; author: string }> {
  const safeUrl = safeExternalHttpUrl(articleUrl);
  if (!safeUrl) throw new Error("Invalid article URL.");

  let html = "";
  let finalUrl = safeUrl;

  if (isDesktopTauriRuntime()) {
    try {
      const res = await invoke<DesktopFetchedRssResponse>("fetch_rss_article", {
        url: safeUrl,
      });
      html = await decodeDesktopRssBody(res);
      finalUrl = res.finalUrl || safeUrl;
    } catch (err) {
      throw new Error(rssErrorMessage(err, "Couldn't load full article."));
    }
  } else {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 14000);
    try {
      const response = await fetch(safeUrl, {
        headers: { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      html = await response.text();
      finalUrl = response.url || safeUrl;
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  return extractReadableArticleFromHtml(html, finalUrl, articleTitle, knownAuthor);
}

export async function fetchProxiedRssImage(
  imageUrl: string,
  refererUrl?: string,
): Promise<string> {
  if (!isDesktopTauriRuntime()) return "";
  const safeImg = safeExternalHttpUrl(imageUrl);
  if (!safeImg) return "";
  try {
    return await invoke<string>("fetch_rss_image", {
      url: safeImg,
      referer: refererUrl ? safeExternalHttpUrl(refererUrl) || null : null,
    });
  } catch {
    return "";
  }
}

export function mergeFetchedArticles(
  feedId: string,
  existing: RssArticle[],
  incoming: Omit<RssArticle, "id" | "feedId">[],
  savedIds: Set<string>,
): RssArticle[] {
  const otherFeeds = existing.filter((a) => a.feedId !== feedId);
  const existingById = new Map(
    existing.filter((a) => a.feedId === feedId).map((a) => [a.id, a]),
  );

  for (const item of incoming) {
    const id = `${feedId}::${item.guid || item.url || item.title}`;
    const previous = existingById.get(id);
    const keepFull =
      previous?.fullBlocks &&
      previous.fullBlocks.length > 0 &&
      previous.extractorVersion === CURRENT_EXTRACTOR_VERSION;
    existingById.set(id, {
      ...item,
      id,
      feedId,
      author: item.author || previous?.author || "",
      ...(keepFull
        ? {
            fullBlocks: previous.fullBlocks,
            extractorVersion: CURRENT_EXTRACTOR_VERSION,
          }
        : {}),
      imageUrl: item.imageUrl || previous?.imageUrl || "",
    });
  }

  const combinedForFeed = [...existingById.values()].sort((a, b) =>
    compareArticleDates(b.publishedAt, a.publishedAt),
  );
  const keptForFeed: RssArticle[] = [];
  let regularCount = 0;
  for (const art of combinedForFeed) {
    if (savedIds.has(art.id)) {
      keptForFeed.push(art);
    } else if (regularCount < MAX_ITEMS_PER_FEED) {
      keptForFeed.push(art);
      regularCount += 1;
    }
  }

  return [...otherFeeds, ...keptForFeed].sort((a, b) =>
    compareArticleDates(b.publishedAt, a.publishedAt),
  );
}

export interface OpmlFeedEntry {
  name: string;
  url: string;
  siteUrl: string;
}

export function parseOpmlFeeds(opmlXml: string): OpmlFeedEntry[] {
  if (typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(opmlXml, "application/xml");
  if (doc.querySelector("parsererror")) return [];
  const seen = new Set<string>();
  const out: OpmlFeedEntry[] = [];
  for (const outline of [...doc.querySelectorAll("outline[xmlUrl], outline[xmlurl]")]) {
    const rawUrl = outline.getAttribute("xmlUrl") || outline.getAttribute("xmlurl") || "";
    const url = normalizeFeedUrl(rawUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const name = (
      outline.getAttribute("title") ||
      outline.getAttribute("text") ||
      hostnameLabel(url)
    )
      .trim()
      .slice(0, 120);
    const siteUrl = safeExternalHttpUrl(
      outline.getAttribute("htmlUrl") || outline.getAttribute("htmlurl") || "",
      url,
    );
    out.push({ name: name || hostnameLabel(url), url, siteUrl });
  }
  return out;
}

const escapeXml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export function exportOpmlFeeds(feeds: RssFeed[], workspaceName: string): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    `    <title>${escapeXml(`Comet RSS — ${workspaceName}`)}</title>`,
    "  </head>",
    "  <body>",
  ];
  for (const feed of feeds) {
    const attrs = [
      'type="rss"',
      `text="${escapeXml(feed.name)}"`,
      `title="${escapeXml(feed.name)}"`,
      `xmlUrl="${escapeXml(feed.url)}"`,
      ...(feed.siteUrl ? [`htmlUrl="${escapeXml(feed.siteUrl)}"`] : []),
    ];
    lines.push(`    <outline ${attrs.join(" ")} />`);
  }
  lines.push("  </body>", "</opml>");
  return lines.join("\n");
}

interface SavePickerWritable {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface SavePickerHandle {
  name?: string;
  createWritable: () => Promise<SavePickerWritable>;
}

export async function saveOpmlWithDialog(
  feeds: RssFeed[],
  workspaceName: string,
): Promise<string | null> {
  const xml = exportOpmlFeeds(feeds, workspaceName);
  const suggestedName = "comet-feeds.opml";

  if (isDesktopTauriRuntime()) {
    try {
      return await invoke<string | null>("export_rss_opml", {
        opml: xml,
        suggestedName,
      });
    } catch (err) {
      throw new Error(rssErrorMessage(err, "Couldn't export OPML file."));
    }
  }

  const winWithPicker = window as Window & {
    showSaveFilePicker?: (opts: unknown) => Promise<SavePickerHandle>;
  };
  if (typeof winWithPicker.showSaveFilePicker === "function") {
    try {
      const handle = await winWithPicker.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: "OPML feed list",
            accept: { "text/x-opml": [".opml", ".xml"] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(xml);
      await writable.close();
      return handle.name || suggestedName;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return null;
      }
      throw new Error(rssErrorMessage(err, "Couldn't export OPML file."));
    }
  }

  const url = URL.createObjectURL(new Blob([xml], { type: "text/x-opml;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = suggestedName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return suggestedName;
}

export async function resizeIconFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose a PNG, JPEG, WebP, or GIF image.");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Choose an image smaller than 8 MB.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Couldn't decode that image."));
      el.src = objectUrl;
    });
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    const scale = Math.max(
      size / Math.max(1, img.naturalWidth),
      size / Math.max(1, img.naturalHeight),
    );
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);
    const webp = canvas.toDataURL("image/webp", 0.86);
    if (isValidCustomIconImageUrl(webp)) return webp;
    const png = canvas.toDataURL("image/png");
    if (isValidCustomIconImageUrl(png)) return png;
    throw new Error("Icon image is too complex to store inline.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
