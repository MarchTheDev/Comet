/**
 * The mind map block: an outline drawn as a map (`shared/ts/mindMap.ts` holds
 * the drawing; this file holds the block and its picture).
 *
 * It lives with the desktop app rather than in `shared/ts` because the
 * picture is built out of the page's own elements; the phone keeps the fence
 * as a code block, which is what the fence is.
 *
 * The words are the block's own text, so the map is written and corrected in
 * place — the outline under the picture is the same text the picture is drawn
 * from, and `+ Branch` / `+ Child` are presses that type for you. It is saved
 * as ` ```mindmap ` fence, which every other Markdown reader keeps as code.
 */
import { Node, type Editor } from "@tiptap/core";
import type { CommandProps, MarkdownParseHelpers, MarkdownRendererHelpers, NodeViewRendererProps } from "@tiptap/core";
import type { JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { addOutlineLine, layoutMindMap, mindMapWords, parseOutline, MIND_MAP_LANGUAGE, MIND_MAP_START } from "../../../shared/ts/mindMap";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The text of a mind map block, whichever way the editor hands it over. */
function wordsOf(node: { textContent: string }): string {
  return node.textContent ?? "";
}

/** Put a whole new set of words into the block the caret is in. */
function writeWords(editor: Editor, pos: number, words: string, caret: number): void {
  const { state } = editor.view;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "mindMap") return;
  const tr = state.tr.replaceWith(pos, pos + node.nodeSize, node.type.create(node.attrs, words ? state.schema.text(words) : null));
  const target = Math.max(pos + 1, Math.min(pos + 1 + words.length, pos + 1 + caret));
  tr.setSelection(TextSelection.create(tr.doc, target));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

/** The mind map's picture, drawn from the block's words, with the outline
 * under it where the words are actually kept. */
class MindMapView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private svg: SVGSVGElement;
  private cards: HTMLElement;
  private map: HTMLElement;
  private outline: HTMLElement;
  private pos: number;

  constructor(node: { textContent: string }, editor: Editor, getPos: () => number | undefined) {
    this.pos = getPos() ?? 0;
    this.dom = document.createElement("div");
    this.dom.className = "comet-mindmap";
    this.dom.setAttribute("data-mindmap", "");

    const head = document.createElement("div");
    head.className = "comet-mindmap-head";
    const title = document.createElement("span");
    title.className = "comet-mindmap-title";
    title.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 12h4"/><path d="M8 12c3 0 3-5 6-5h6"/><path d="M8 12c3 0 3 5 6 5h6"/><circle cx="3.4" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg> Mind map`;
    head.appendChild(title);
    const add = (label: string, asChild: boolean) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "comet-mindmap-add";
      button.textContent = label;
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => {
        const caret = editor.state.selection.head;
        const words = wordsOf(node);
        const next = addOutlineLine(words, caret, "New branch", asChild);
        writeWords(editor, this.pos, next.text, next.caret);
      });
      return button;
    };
    head.append(add("+ Branch", false), add("+ Child", true));
    this.dom.appendChild(head);

    this.map = document.createElement("div");
    this.map.className = "comet-mindmap-map";
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("class", "comet-mindmap-links");
    this.svg.setAttribute("aria-hidden", "true");
    this.cards = document.createElement("div");
    this.cards.className = "comet-mindmap-cards";
    this.map.append(this.svg, this.cards);
    this.dom.appendChild(this.map);

    // A press on the picture puts the caret in the outline, where the words are.
    this.map.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const view = editor.view;
      const at = this.pos + 1 + Math.max(0, wordsOf(node).length);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, Math.min(at, view.state.doc.content.size))));
      view.focus();
    });

    this.outline = document.createElement("pre");
    this.outline.className = "comet-mindmap-outline";
    const code = document.createElement("code");
    this.outline.appendChild(code);
    this.dom.appendChild(this.outline);
    this.contentDOM = code;

    this.draw(wordsOf(node));
  }

  private draw(words: string): void {
    const root = parseOutline(words);
    const layout = layoutMindMap(root);
    this.map.style.width = `${layout.width}px`;
    this.map.style.height = `${layout.height}px`;
    this.svg.setAttribute("viewBox", `0 0 ${Math.max(1, layout.width)} ${Math.max(1, layout.height)}`);
    this.svg.setAttribute("width", String(Math.max(1, layout.width)));
    this.svg.setAttribute("height", String(Math.max(1, layout.height)));
    this.svg.replaceChildren(...layout.links.map((link) => {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", link.path);
      return path;
    }));
    this.cards.replaceChildren(...layout.cards.map((card) => {
      const item = document.createElement("div");
      item.className = card.depth === 0 ? "comet-mindmap-card is-root" : "comet-mindmap-card";
      item.style.left = `${card.x}px`;
      item.style.top = `${card.y}px`;
      item.style.width = `${card.width}px`;
      item.textContent = card.text;
      item.dataset.depth = String(card.depth);
      return item;
    }));
    this.map.setAttribute("aria-label", `Mind map: ${mindMapWords(root)}`);
    this.outline.hidden = !words.trim();
  }

  update(node: { textContent: string; type: unknown }) {
    if ((node.type as { name: string }).name !== "mindMap") return false;
    this.draw(wordsOf(node));
    return true;
  }

  /** A press in the outline is the editor's; a press on the picture is ours. */
  stopEvent(event: Event): boolean {
    return event.type === "mousedown" && this.map.contains(event.target as globalThis.Node);
  }
}

/**
 * The block itself. `mindMap` is a code block that knows its own name: the
 * fence keeps its language, so the words never leave the note's plain text.
 */
export const CometMindMap = Node.create({
  name: "mindMap",
  group: "block",
  content: "text*",
  code: true,
  defining: true,
  marks: "",
  // Above the code block (100), so a ` ```mindmap ` fence is read by this
  // node and every other fence is left to the code block — but below the
  // paragraph (900), because the first block kind in the schema is the one an
  // empty note is filled with, and an empty note is a paragraph, not a map.
  priority: 890,
  addAttributes() {
    return { language: { default: MIND_MAP_LANGUAGE } };
  },
  parseHTML() {
    return [{ tag: "pre[data-mindmap]" }];
  },
  renderHTML() {
    return ["pre", { "data-mindmap": "", class: "comet-mindmap-outline-only" }, ["code", 0]];
  },
  markdownTokenName: "code",
  parseMarkdown: (token: { lang?: string; text?: string }, helpers: MarkdownParseHelpers) => {
    if (token.lang !== MIND_MAP_LANGUAGE) return [];
    return [helpers.createNode("mindMap", {}, token.text ? [helpers.createTextNode(token.text)] : [])];
  },
  renderMarkdown: (node: JSONContent, helpers: MarkdownRendererHelpers) => {
    const body = node.content ? helpers.renderChildren(node.content) : "";
    return ["```" + MIND_MAP_LANGUAGE, body, "```"].join("\n");
  },
  addCommands() {
    return {
      // The block goes in as the block it is — the same words the fence would
      // hold — with a paragraph after it so the caret has somewhere to go.
      insertMindMap: () => ({ chain }: CommandProps) =>
        chain()
          .insertContent([
            { type: "mindMap", attrs: { language: MIND_MAP_LANGUAGE }, content: [{ type: "text", text: MIND_MAP_START }] },
            { type: "paragraph" },
          ])
          .run(),
    };
  },
  addNodeView() {
    return (props: NodeViewRendererProps) =>
      new MindMapView(props.node as { textContent: string }, props.editor, () => (typeof props.getPos === "function" ? props.getPos() : undefined) as number | undefined) as unknown as never;
  },
});

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mindMap: {
      /** Put a mind map where the caret is, with its first branches written. */
      insertMindMap: () => ReturnType;
    };
  }
}
