import { Extension, type CommandProps } from "@tiptap/core";
import { TextStyle, Color, FontSize } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";

/** Markdown has no standard text color or font-size syntax. Keep those styles
 * in safe inline HTML spans so reopening a Markdown file doesn't lose them. */
export const StyledText = TextStyle.extend({
  // Keep Markdown marks outside the HTML span: Markdown syntax inside an HTML
  // element is treated as literal text by the parser on reopening.
  priority: 90,
  renderMarkdown(node, helpers) {
    const color = typeof node.attrs?.color === "string" && /^(?:#[0-9a-f]{3,8}|[a-z]+|rgba?\([0-9.,%\s]+\))$/i.test(node.attrs.color) ? node.attrs.color : "";
    const size = typeof node.attrs?.fontSize === "string" && /^(?:\d{1,4}(?:\.\d{1,3})?|\.\d{1,3})(?:px|pt|em|rem|%)$/i.test(node.attrs.fontSize) ? node.attrs.fontSize : "";
    const style = [color && `color: ${color}`, size && `font-size: ${size}`].filter(Boolean).join("; ");
    const content = helpers.renderChildren(node);
    return style ? `<span style="${style}">${content}</span>` : content;
  },
});

const SAFE_COLOUR = /^(?:#[0-9a-f]{3,8}|[a-z]+|rgba?\([0-9.,%\s]+\))$/i;

/** The background colour written in an element's style, read from the words as
 * written (a browser may rewrite them as `rgb(...)`, which becomes hex here). */
function highlightColourFromStyle(style: string): string | null {
  const match = /(?:^|;)\s*(?:background-color|background)\s*:\s*([^;]+)/i.exec(style);
  if (!match) return null;
  const raw = match[1].trim();
  const rgb = /^rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})/i.exec(raw);
  if (rgb) return `#${[rgb[1], rgb[2], rgb[3]].map((part) => Math.min(255, Number(part)).toString(16).padStart(2, "0")).join("")}`;
  return SAFE_COLOUR.test(raw) ? raw : null;
}

// Tiptap's ==highlight== syntax inside a Markdown link is parsed literally.
// Inline HTML is understood both inside and outside link labels. Keep other
// Markdown marks outside this tag, and the styled span inside it. A chosen
// colour travels with the tag as an inline style, so it is still there when
// the note is reopened.
export const SafeHighlight = Highlight.extend({
  priority: 95,
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) => highlightColourFromStyle(element.getAttribute("style") ?? ""),
        renderHTML: (attributes: Record<string, unknown>) => {
          const color = typeof attributes.color === "string" && SAFE_COLOUR.test(attributes.color) ? attributes.color : "";
          return color ? { style: `background-color: ${color}` } : {};
        },
      },
    };
  },
  renderMarkdown(node, helpers) {
    const content = helpers.renderChildren(node);
    const color = typeof node.attrs?.color === "string" && SAFE_COLOUR.test(node.attrs.color) ? node.attrs.color : "";
    return color ? `<mark style="background-color:${color}">${content}</mark>` : `<mark>${content}</mark>`;
  },
}).configure({ multicolor: true });

export type TextAlignValue = "left" | "center" | "right" | "justify";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    cometTextAlign: {
      /** Align the paragraphs and headings the selection touches (top-level blocks only). */
      setTextAlign: (align: TextAlignValue) => ReturnType;
    };
  }
}

const TEXT_ALIGN_VALUES: TextAlignValue[] = ["left", "center", "right", "justify"];

/** Alignment for the block(s) touched by a selection: paragraphs and headings
 * at the top level of the note. Inside lists, quotes and table cells there is
 * no honest Markdown form for it, so those blocks keep the default. */
export const CometTextAlign = Extension.create({
  name: "cometTextAlign",
  addCommands() {
    const setTextAlign =
      (align: TextAlignValue) =>
      ({ state, tr, dispatch }: CommandProps) => {
        if (!TEXT_ALIGN_VALUES.includes(align)) return false;
        const wanted = align === "left" ? null : align;
        let changed = false;
        state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos, parent) => {
          if (parent?.type.name !== "doc") return;
          if (node.type.name !== "paragraph" && node.type.name !== "heading") return;
          if ((node.attrs?.textAlign ?? null) === wanted) return;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, textAlign: wanted });
          changed = true;
        });
        if (changed && dispatch) dispatch(tr);
        return changed;
      };
    return { setTextAlign };
  },
});

export const richTextExtensions = [StyledText, Color, FontSize, SafeHighlight, CometTextAlign];
