/**
 * What a link in a note shows under it on the phone, as on the computer: a
 * YouTube or other video plays there, and a web page is a small card of its
 * title and picture. Drawn only: the note's text is not changed.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { boxPlace, embedGroups, EmbedLines, writeByBox } from "../../shared/ts/embedLines";
import { faviconUrl } from "../../shared/ts/siteIcons";
import { safeWebUrl, youtubeIds } from "../../shared/ts/webAddress";

export interface EmbedHost {
  /** Whose note this is: an embed that was closed stays closed for it. */
  scope: () => string;
  page: (url: string) => Promise<{ finalUrl: string; body: string }>;
  /** Where YouTube's player is asked from, or null when the window itself may ask. */
  player: () => Promise<string | null>;
  open: (url: string) => void;
  /** Whether the icons of websites may be asked for (a setting). */
  icons?: () => boolean;
}

const CLOSED = "comet-mobile:closed-embeds";
export const closed = (): string[] => { try { return JSON.parse(globalThis.localStorage.getItem(CLOSED) ?? "[]") as string[]; } catch { return []; } };
export const close = (mark: string) => { try { globalThis.localStorage.setItem(CLOSED, JSON.stringify([...closed(), mark].slice(-500))); } catch { /* it is back next time */ } };
const VIDEO = /\.(?:mp4|webm|m4v|mov|ogv)$/i;
const ADDRESS = /(?<!<)https?:\/\/[^\s<>()"\]]+/gi;
/** More than this in one note is a list of links, not things to look at. */
const MOST = 30;

export interface Card { site: string; title: string; text: string; picture: string }

/** What a page says about itself. */
export function cardOf(url: string, html: string, Parser: typeof DOMParser): Card {
  const page = new Parser().parseFromString(html, "text/html");
  const said = (...names: string[]) => { for (const name of names) { const found = page.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content")?.trim(); if (found) return found; } return ""; };
  const host = new URL(url).hostname.replace(/^www\./, "");
  const picture = said("og:image", "twitter:image");
  let shown = "";
  try { shown = picture ? safeWebUrl(new URL(picture, url).href) ?? "" : ""; } catch { /* a picture that names no place */ }
  return { site: said("og:site_name") || host, title: (said("og:title", "twitter:title") || page.querySelector("title")?.textContent?.trim() || host).slice(0, 200), text: said("og:description", "description", "twitter:description").slice(0, 280), picture: shown };
}

const cards = new Map<string, Promise<Card>>();

export function box(url: string, host: EmbedHost, doc: Document, away: () => void): HTMLElement {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name = "", words = "") => { const element = doc.createElement(tag); if (name) element.className = name; if (words) element.textContent = words; return element; };
  const wrap = make("div", "note-embed");
  wrap.contentEditable = "false";
  const id = youtubeIds(url)[0];
  if (id) {
    const frame = make("iframe");
    frame.title = "YouTube video";
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    void host.player().catch(() => null).then((from) => { frame.src = from ? `${from}/${id}` : `https://www.youtube-nocookie.com/embed/${id}?playsinline=1`; });
    wrap.append(frame);
  } else if (VIDEO.test(new URL(url).pathname)) {
    const video = make("video");
    video.controls = true; video.playsInline = true; video.preload = "metadata"; video.src = url;
    wrap.append(video);
  } else {
    const card = make("button", "note-embed-card"), words = make("span", "note-embed-words"), name = new URL(url).hostname.replace(/^www\./, "");
    card.type = "button";
    const small = make("small"), site = make("span", "", name), mark = host.icons?.() ? faviconUrl(url) : null, title = make("strong", "", url), text = make("span");
    if (mark) {
      const icon = make("img");
      icon.alt = ""; icon.referrerPolicy = "no-referrer"; icon.src = mark;
      icon.addEventListener("error", () => icon.remove());
      small.append(icon);
    }
    small.append(site);
    words.append(small, title, text); card.append(words);
    card.addEventListener("click", () => host.open(url));
    wrap.append(card);
    let found = cards.get(url);
    if (!found) { found = host.page(url).then((page) => cardOf(page.finalUrl || url, page.body, doc.defaultView!.DOMParser)); cards.set(url, found); found.catch(() => cards.delete(url)); }
    found.then((page) => {
      site.textContent = page.site; title.textContent = page.title; text.textContent = page.text;
      if (!page.picture) return;
      const picture = make("img");
      picture.alt = ""; picture.referrerPolicy = "no-referrer"; picture.src = page.picture;
      picture.addEventListener("error", () => picture.remove());
      card.append(picture);
    }, () => undefined);
  }
  const shut = make("button", "note-embed-close", "×");
  shut.type = "button";
  shut.setAttribute("aria-label", "Remove embed");
  shut.addEventListener("click", (event) => { event.stopPropagation(); away(); });
  wrap.append(shut);
  return wrap;
}

/** The links of a paragraph, each once: typed as they are, or behind other words. */
export function linksOf(block: ProseMirrorNode): string[] {
  const found = new Set<string>();
  block.forEach((child) => {
    const href = child.marks.find((mark) => mark.type.name === "link")?.attrs.href as string | undefined;
    for (const address of href ? [href] : child.text?.match(ADDRESS) ?? []) { const url = safeWebUrl(address.replace(/[.,;:!?]+$/, "")); if (url) found.add(url); }
  });
  return [...found];
}

const key = new PluginKey<DecorationSet>("cometPhoneEmbeds");

/** Whether a line has a box under it: it has a link whose box was not closed. */
const boxed = (scope: string) => { const gone = new Set(closed()); return (line: ProseMirrorNode) => linksOf(line).some((url) => !gone.has(`${scope} ${url}`)); };

export const PhoneEmbeds = Extension.create<{ host: EmbedHost }>({
  name: "cometPhoneEmbeds",
  // Enter at the end of a link goes on under its box, as on the computer.
  addExtensions() {
    return [EmbedLines.configure({ hasBox: (line) => boxed(this.options.host.scope())(line) })];
  },
  addProseMirrorPlugins() {
    const { host } = this.options, editor = this.editor;
    const draw = (doc: ProseMirrorNode) => {
      const gone = new Set(closed()), widgets: Decoration[] = [], seen = new Map<string, number>();
      doc.descendants((node, pos) => {
        if (node.type.spec.code) return false;
        // A footnote stays small: its links are links.
        if (/^(?:footnotes|mindMap|flowchart)$/.test(node.type.name)) return false;
        if (!node.isTextblock) return true;
        for (const { line, end } of embedGroups(node, boxed(host.scope()))) {
          const { at, side } = boxPlace(node, pos, end);
          for (const url of linksOf(line)) {
            const mark = `${host.scope()} ${url}`;
            if (gone.has(mark) || widgets.length >= MOST) continue;
            const nth = seen.get(url) ?? 0;
            seen.set(url, nth + 1);
            widgets.push(Decoration.widget(at, (view, getPos) => {
              const drawn = box(url, host, view.dom.ownerDocument, () => {
                close(mark);
                editor.view.dispatch(editor.state.tr.setMeta(key, true).setMeta("addToHistory", false));
              });
              // A phone's keyboard has no Shift+Enter: its edges are where one writes above the box and under it.
              for (const where of ["above", "below"] as const) {
                const spot = view.dom.ownerDocument.createElement("div");
                spot.className = `embed-spot is-${where}`;
                spot.addEventListener("click", () => {
                  const here = getPos(), tr = here === undefined || !view.editable ? null : writeByBox(view.state, view.state.tr, here, where);
                  if (!tr) return;
                  view.dispatch(tr);
                  view.focus();
                });
                drawn.append(spot);
              }
              return drawn;
            }, { key: `${url} ${nth}`, side, ignoreSelection: true, stopEvent: () => true }));
          }
        }
        return false;
      });
      return DecorationSet.create(doc, widgets);
    };
    return [new Plugin<DecorationSet>({
      key,
      state: { init: (_, state) => draw(state.doc), apply: (tr, old) => (tr.docChanged || tr.getMeta(key) ? draw(tr.doc) : old) },
      props: { decorations: (state) => key.getState(state) },
    })];
  },
});
