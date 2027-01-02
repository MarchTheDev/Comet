import { Extension, InputRule, textInputRule, wrappingInputRule, type Editor, type ExtendedRegExpMatchArray, type JSONContent, type MarkdownParseHelpers, type MarkdownParseResult, type MarkdownToken } from "@tiptap/core";
import type { StarterKitOptions } from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { BulletList, OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import { renderTableToMarkdown, Table, TableKit } from "@tiptap/extension-table";
import Paragraph from "@tiptap/extension-paragraph";
import Heading from "@tiptap/extension-heading";
import { MarkdownManager } from "@tiptap/markdown";
import { Fragment, type Mark, type Node as ProseMirrorNode, type NodeType } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Selection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { canJoin } from "@tiptap/pm/transform";
import { CometBlockHandle } from "./blockHandle";
import { CometPasteWhole } from "./copyBlocks";
import { calloutAttributes, calloutExtensions } from "./calloutBlocks";
import { CodeBlockPlugins, CodeBlockTools } from "./codeBlocks";
import { footnoteExtensions, readWithFootnotes, writeFootnoteList } from "./footnoteBlocks";
import { CometNoteNames, keepNames } from "./noteNames";
import { CometIndent, guardLines, readIndent, writeIndent } from "./noteIndent";
import { NOT_EQUAL } from "./notEqual";
import { CometNoteLines, isolateLines, lineMarker } from "./noteLines";

const CODE_FENCE_LINE = /^(?:```|~~~)([a-z0-9_+-]*)?[\s\n]$/i;
const CODE_FENCE_ENTER = /^(?:```|~~~)([a-z0-9_+-]*)?$/i;
const BULLET_LINE = /^([-+*])\s$/;
// Up to three digits: "1998. " at the start of a line is a year, not item 1998.
const ORDERED_LINE = /^(\d{1,3})[.)]\s$/;
const TASK_LINE = /^(?:[-+*]\s+)?\[([ xX]?)\]\s$/;
const TYPED_ORDERED_SEQUENCE =
  /^\s*(?:[a-zA-Z]|[ivxlcdmIVXLCDM]{1,6})[.)]\s+\S[^\n]*\n\s*(?:[a-zA-Z]|[ivxlcdmIVXLCDM]{1,6})[.)]\s+/;

function lineStartMatch(pattern: RegExp) {
  return (text: string) => {
    const breakIndex = text.length >= 2 ? text.lastIndexOf("\n", text.length - 2) : -1;
    const lineStart = breakIndex + 1;
    const line = text.slice(lineStart);
    const hit = pattern.exec(line);
    if (!hit) return null;
    return {
      index: lineStart,
      text: hit[0],
      data: { groups: hit.slice(1), afterBreak: breakIndex >= 0 },
    };
  };
}

function joinAdjacentLists(state: EditorState, pos: number, listType: NodeType): number {
  let cursor = pos;
  const $pos = state.tr.doc.resolve(cursor);
  const listDepth = $pos.depth - 2;
  if (listDepth < 1 || $pos.node(listDepth).type !== listType) return cursor;

  const beforePos = $pos.before(listDepth);
  if (beforePos > 0 && canJoin(state.tr.doc, beforePos)) {
    const $before = state.tr.doc.resolve(beforePos);
    if ($before.nodeBefore?.type === listType) {
      state.tr.join(beforePos);
      cursor = state.tr.mapping.map(pos, -1);
    }
  }

  const $afterCheck = state.tr.doc.resolve(cursor);
  const nextDepth = $afterCheck.depth - 2;
  if (nextDepth >= 1 && $afterCheck.node(nextDepth).type === listType) {
    const afterPos = $afterCheck.after(nextDepth);
    if (afterPos < state.tr.doc.content.size && canJoin(state.tr.doc, afterPos)) {
      const $after = state.tr.doc.resolve(afterPos);
      if ($after.nodeAfter?.type === listType) {
        state.tr.join(afterPos);
      }
    }
  }
  return cursor;
}

export function convertFenceRangeToCodeBlock(
  state: EditorState,
  tr: EditorState["tr"],
  fenceFrom: number,
  fenceTo: number,
  language: string | null,
  codeBlockType: NodeType,
): boolean {
  const $start = state.doc.resolve(fenceFrom);
  if (!$start.parent.isTextblock) return false;

  const tailText =
    fenceTo < $start.end() ? state.doc.textBetween(fenceTo, $start.end(), "\n", "\n") : "";
  const codeContent = tailText ? state.schema.text(tailText) : undefined;
  const createCodeNode = (): ProseMirrorNode => codeBlockType.create({ language }, codeContent);

  const onOwnLine = $start.nodeBefore?.type.name === "hardBreak";
  if (!onOwnLine && $start.parentOffset !== 0) return false;

  // Case 1: A line of its own. Only that line becomes code, not the ones under it.
  if ($start.depth >= 1 && $start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), codeBlockType)) {
    const { from } = isolateLines(tr.delete(fenceFrom, fenceTo), fenceFrom, fenceFrom);
    tr.setBlockType(from, from, codeBlockType, { language }).setSelection(TextSelection.create(tr.doc, from));
    return true;
  }

  // Case 2: A second line of a list item's first paragraph, which itself has to stay one.
  if (onOwnLine) {
    const insertIndex = $start.index(-1) + 1;
    if (!$start.node(-1).canReplaceWith(insertIndex, insertIndex, codeBlockType)) return false;
    tr.delete(fenceFrom - 1, $start.end());
    const insertPos = tr.mapping.map($start.after());
    tr.insert(insertPos, createCodeNode());
    tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
    return true;
  }

  // Case 3: First paragraph inside a `listItem` or `taskItem` (`paragraph block*`).
  const itemDepth = $start.depth - 1;
  const listDepth = $start.depth - 2;
  if (itemDepth < 1 || listDepth < 1) return false;
  const itemNode = $start.node(itemDepth);
  const listNode = $start.node(listDepth);
  if (
    (itemNode.type.name !== "listItem" && itemNode.type.name !== "taskItem") ||
    $start.index(itemDepth) !== 0
  ) {
    return false;
  }

  const itemIndex = $start.index(listDepth);
  const codeNode = createCodeNode();

  // 3a: Single-item list (either top-level or nested via Tab) -> replace the empty list wrapper.
  if (listNode.childCount === 1 && itemNode.childCount === 1) {
    const outerDepth = listDepth - 1;
    const listIndex = $start.index(outerDepth);
    if ($start.node(outerDepth).canReplaceWith(listIndex, listIndex + 1, codeBlockType)) {
      const listPos = $start.before(listDepth);
      tr.replaceWith(listPos, $start.after(listDepth), codeNode);
      tr.setSelection(TextSelection.create(tr.doc, listPos + 1));
      return true;
    }
  }

  // 3b: Newly split item after an existing list item -> attach the code block under the previous item.
  if (itemIndex > 0 && itemNode.childCount === 1) {
    const itemBefore = $start.before(itemDepth);
    const prevItemEnd = itemBefore - 1;
    const $prevEnd = state.doc.resolve(prevItemEnd);
    if (
      $prevEnd.parent.canReplaceWith(
        $prevEnd.parent.childCount,
        $prevEnd.parent.childCount,
        codeBlockType,
      )
    ) {
      tr.delete(itemBefore, $start.after(itemDepth));
      tr.insert(prevItemEnd, codeNode);
      tr.setSelection(TextSelection.create(tr.doc, prevItemEnd + 1));
      return true;
    }
  }

  // 3c: First item of a multi-item list -> place code block right above the remaining items.
  if (itemIndex === 0 && itemNode.childCount === 1) {
    const outerDepth = listDepth - 1;
    const listIndex = $start.index(outerDepth);
    if ($start.node(outerDepth).canReplaceWith(listIndex, listIndex, codeBlockType)) {
      const listPos = $start.before(listDepth);
      tr.delete($start.before(itemDepth), $start.after(itemDepth));
      tr.insert(listPos, codeNode);
      tr.setSelection(TextSelection.create(tr.doc, listPos + 1));
      return true;
    }
  }

  return false;
}

function createCodeFenceInputRule(codeBlockType: NodeType): InputRule {
  return new InputRule({
    find: lineStartMatch(CODE_FENCE_LINE),
    handler: ({ state, range, match }) => {
      const groups = (match.data?.groups as (string | undefined)[] | undefined) ?? [];
      const language = groups[0] || null;
      if (!convertFenceRangeToCodeBlock(state, state.tr, range.from, range.to, language, codeBlockType)) {
        return null;
      }
    },
  });
}

function createListLineInputRule(options: {
  pattern: RegExp;
  listType: NodeType;
  itemName: "listItem" | "taskItem";
  getListAttrs?: (groups: (string | undefined)[]) => Record<string, unknown>;
  getItemAttrs?: (groups: (string | undefined)[]) => Record<string, unknown>;
  fallbackRule: InputRule;
}): InputRule {
  const { pattern, listType, itemName, getListAttrs, getItemAttrs, fallbackRule } = options;
  return new InputRule({
    find: lineStartMatch(pattern),
    handler: (props) => {
      const { state, range, match } = props;
      const groups = (match.data?.groups as (string | undefined)[] | undefined) ?? [];
      const $start = state.doc.resolve(range.from);
      const paragraphType = state.schema.nodes.paragraph;
      const itemType = state.schema.nodes[itemName];
      if (!$start.parent.isTextblock || !paragraphType || !itemType) return null;

      const listAttrs = getListAttrs ? getListAttrs(groups) : {};
      const itemAttrs = getItemAttrs ? getItemAttrs(groups) : {};
      const tailContent =
        range.to < $start.end() ? state.doc.slice(range.to, $start.end()).content : Fragment.empty;

      // One line among others: that line becomes the item, and the ones under it stay as they are.
      const under = range.to < $start.end() && state.doc.textBetween(range.to, $start.end(), "\n", (node) => (node.type.name === "hardBreak" ? "\n" : " ")).includes("\n");
      const around = $start.depth >= 1 ? $start.node(-1) : null;
      if (($start.nodeBefore?.type.name === "hardBreak" || under) && around?.canReplaceWith($start.index(-1), $start.indexAfter(-1), listType)) {
        const { tr } = state;
        const { from } = isolateLines(tr.delete(range.from, range.to), range.from, range.from);
        tr.setBlockType(from, from, paragraphType);
        tr.wrap(tr.doc.resolve(from).blockRange()!, [{ type: listType, attrs: listAttrs }, { type: itemType, attrs: itemAttrs }]);
        tr.setSelection(TextSelection.create(tr.doc, joinAdjacentLists(state, from + 2, listType)));
        return;
      }

      const createSingleList = (): ProseMirrorNode =>
        listType.create(listAttrs, itemType.create(itemAttrs, paragraphType.create(null, tailContent)));

      // Case 1: List marker typed directly below text after Shift+Enter (`hardBreak`).
      if ($start.nodeBefore?.type.name === "hardBreak" && $start.depth >= 1) {
        const parentDepth = $start.depth - 1;
        const insertIndex = $start.index(parentDepth) + 1;
        if (!$start.node(parentDepth).canReplaceWith(insertIndex, insertIndex, listType)) {
          return null;
        }
        state.tr.delete(range.from - 1, $start.end());
        const insertPos = state.tr.mapping.map($start.after());
        state.tr.insert(insertPos, createSingleList());
        const cursorPos = joinAdjacentLists(state, insertPos + 3, listType);
        state.tr.setSelection(TextSelection.create(state.tr.doc, cursorPos));
        return;
      }

      // Case 2: Inside an already-empty list/task item at offset 0.
      const itemDepth = $start.depth - 1;
      const listDepth = $start.depth - 2;
      if (
        $start.parentOffset === 0 &&
        itemDepth >= 1 &&
        listDepth >= 1 &&
        ($start.node(itemDepth).type.name === "listItem" ||
          $start.node(itemDepth).type.name === "taskItem") &&
        $start.index(itemDepth) === 0 &&
        $start.node(itemDepth).childCount === 1
      ) {
        // If already inside the SAME list type (e.g. `- first` -> Enter -> `- `),
        // absorb the redundant marker cleanly instead of writing `- - second`.
        if ($start.node(listDepth).type === listType) {
          state.tr.delete(range.from, range.to);
          return;
        }

        const currentList = $start.node(listDepth);
        const itemIndex = $start.index(listDepth);
        const outerDepth = listDepth - 1;
        const listIndex = $start.index(outerDepth);
        const newList = createSingleList();

        if (
          currentList.childCount === 1 &&
          $start.node(outerDepth).canReplaceWith(listIndex, listIndex + 1, listType)
        ) {
          const listPos = $start.before(listDepth);
          state.tr.replaceWith(listPos, $start.after(listDepth), newList);
          const cursorPos = joinAdjacentLists(state, listPos + 3, listType);
          state.tr.setSelection(TextSelection.create(state.tr.doc, cursorPos));
          return;
        }

        if (
          itemIndex === currentList.childCount - 1 &&
          $start.node(outerDepth).canReplaceWith(listIndex + 1, listIndex + 1, listType)
        ) {
          state.tr.delete($start.before(itemDepth), $start.after(itemDepth));
          const afterListPos = state.tr.mapping.map($start.after(listDepth));
          state.tr.insert(afterListPos, newList);
          const cursorPos = joinAdjacentLists(state, afterListPos + 3, listType);
          state.tr.setSelection(TextSelection.create(state.tr.doc, cursorPos));
          return;
        }

        if (
          itemIndex === 0 &&
          $start.node(outerDepth).canReplaceWith(listIndex, listIndex, listType)
        ) {
          const beforeListPos = $start.before(listDepth);
          state.tr.delete($start.before(itemDepth), $start.after(itemDepth));
          state.tr.insert(beforeListPos, newList);
          const cursorPos = joinAdjacentLists(state, beforeListPos + 3, listType);
          state.tr.setSelection(TextSelection.create(state.tr.doc, cursorPos));
          return;
        }
      }

      // Case 3: Standard top-level / blockquote paragraph wrapping.
      // A list item holds a paragraph, never a heading, so a marker typed in
      // front of a heading line did nothing at all. The line becomes ordinary
      // text first, and then a list item like any other line.
      if ($start.parent.type.name === "heading" && $start.depth >= 1) {
        state.tr.setNodeMarkup($start.before(), paragraphType);
      }
      const standardMatch = Object.assign([match[0], ...groups], {
        index: 0,
        input: match[0],
        data: match.data,
      }) as ExtendedRegExpMatchArray;
      return fallbackRule.handler({ ...props, match: standardMatch });
    },
  });
}

/** Split `hardBreak`s inside selected plain paragraphs before toggling a list from the toolbar. */
export function splitHardBreaksBeforeListToggle(
  editor: {
    isActive: (name: string) => boolean;
    state: EditorState;
    view: { dispatch: (tr: EditorState["tr"]) => void };
  },
  listName: "bulletList" | "orderedList" | "taskList",
): void {
  if (editor.isActive(listName)) return;
  const { state } = editor;
  const { from, to } = state.selection;
  const breakPositions: number[] = [];
  let blockStart = -1;
  let blockEnd = -1;

  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (
      node.type.name === "paragraph" &&
      parent?.type.name !== "listItem" &&
      parent?.type.name !== "taskItem"
    ) {
      let hasBreak = false;
      node.forEach((child, offset) => {
        if (child.type.name === "hardBreak") {
          hasBreak = true;
          breakPositions.push(pos + 1 + offset);
        }
      });
      if (hasBreak) {
        if (blockStart < 0) blockStart = pos + 1;
        blockEnd = pos + node.nodeSize - 1;
      }
      return false;
    }
    return true;
  });

  if (breakPositions.length === 0) return;
  const tr = state.tr;
  for (let i = breakPositions.length - 1; i >= 0; i -= 1) {
    const brPos = breakPositions[i];
    tr.delete(brPos, brPos + 1).split(brPos);
  }
  if (from === to) {
    const mappedCursor = tr.mapping.map(from, 1);
    tr.setSelection(TextSelection.create(tr.doc, mappedCursor));
  } else {
    const mappedStart = tr.mapping.map(Math.max(from, blockStart), 1);
    const mappedEnd = tr.mapping.map(Math.min(to, blockEnd), -1);
    tr.setSelection(TextSelection.create(tr.doc, mappedStart, Math.max(mappedStart, mappedEnd)));
  }
  editor.view.dispatch(tr);
}

function tryConvertFenceOnEnter(editor: { state: EditorState; view: { dispatch: (tr: EditorState["tr"]) => void } }, codeBlockType: NodeType): boolean {
  const { state } = editor;
  const { selection } = state;
  const { $from, empty } = selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type === codeBlockType) return false;

  // Walk back to the start of the current paragraph or the most recent `hardBreak`.
  let lineStartOffset = 0;
  $from.parent.forEach((child, offset) => {
    if (offset < $from.parentOffset && child.type.name === "hardBreak") {
      lineStartOffset = offset + child.nodeSize;
    }
  });
  const blockStart = $from.start();
  const fenceFrom = blockStart + lineStartOffset;
  const lineBeforeCursor = state.doc.textBetween(fenceFrom, $from.pos, "\n", "\n");
  const hit = CODE_FENCE_ENTER.exec(lineBeforeCursor);
  if (!hit) return false;

  const tr = state.tr;
  if (!convertFenceRangeToCodeBlock(state, tr, fenceFrom, $from.pos, hit[1] || null, codeBlockType)) {
    return false;
  }
  editor.view.dispatch(tr);
  return true;
}

const CometCodeBlock = CodeBlockTools.extend({
  addKeyboardShortcuts() {
    const parentShortcuts = this.parent?.() ?? {};
    return {
      ...parentShortcuts,
      Enter: ({ editor }) => {
        if (tryConvertFenceOnEnter(editor, this.type)) return true;
        return parentShortcuts.Enter ? parentShortcuts.Enter({ editor }) : false;
      },
      "Shift-Enter": ({ editor }) => {
        if (tryConvertFenceOnEnter(editor, this.type)) return true;
        return parentShortcuts["Shift-Enter"] ? parentShortcuts["Shift-Enter"]({ editor }) : false;
      },
    };
  },
  addInputRules() {
    return [createCodeFenceInputRule(this.type)];
  },
}).configure({
  // Tab is cometIndent's.
  enableTabIndentation: false,
});

const CometBulletList = BulletList.extend({
  addInputRules() {
    const fallbackRule = wrappingInputRule({
      find: BULLET_LINE,
      type: this.type,
    });
    return [
      createListLineInputRule({
        pattern: BULLET_LINE,
        listType: this.type,
        itemName: "listItem",
        fallbackRule,
      }),
    ];
  },
});

const baseOrderedTokenizer = OrderedList.config.markdownTokenizer;

const CometOrderedList = OrderedList.extend({
  // The words of an item come as a "text" with tokens of its own, which the base reads as bare text: bold, italics, code
  // and links in a numbered list then showed their Markdown signs. As a paragraph they are read like any other line.
  parseMarkdown(token, helpers) {
    return this.parent!({
      ...token,
      items: token.items?.map((item) => ({ ...item, tokens: item.tokens?.map((part) => (part.type === "text" && part.tokens ? { ...part, type: "paragraph" } : part)) })),
    }, helpers);
  },
  markdownTokenizer: baseOrderedTokenizer
    ? {
        ...baseOrderedTokenizer,
        tokenize: (src, tokens, lexer) => {
          // Delegate standard numeric lists (`1. `, `2) `) to Marked's CommonMark list tokenizer
          // so indented code fences and loose lists preserve exact indentation & continuous numbering,
          // and require >=2 items before treating letters (`a. `, `i. `) as typed lists.
          if (!TYPED_ORDERED_SEQUENCE.test(src)) return undefined;
          return baseOrderedTokenizer.tokenize(src, tokens, lexer);
        },
      }
    : undefined,
  addInputRules() {
    const fallbackRule = wrappingInputRule({
      find: ORDERED_LINE,
      type: this.type,
      getAttributes: (match) => ({ start: Number.parseInt(match[1] ?? "1", 10) || 1 }),
      joinPredicate: (_match, node) =>
        node.type === this.type && (!node.attrs.type || node.attrs.type === "1"),
    });
    return [
      createListLineInputRule({
        pattern: ORDERED_LINE,
        listType: this.type,
        itemName: "listItem",
        getListAttrs: (groups) => ({ start: Number.parseInt(groups[0] ?? "1", 10) || 1 }),
        fallbackRule,
      }),
    ];
  },
});

const CometTaskItem = TaskItem.extend({
  addInputRules() {
    const taskListType = this.editor.schema.nodes.taskList;
    const fallbackRule = wrappingInputRule({
      find: TASK_LINE,
      type: this.type,
      getAttributes: (match) => ({ checked: (match[1] ?? "").toLowerCase() === "x" }),
    });
    if (!taskListType) return [fallbackRule];
    return [
      createListLineInputRule({
        pattern: TASK_LINE,
        listType: taskListType,
        itemName: "taskItem",
        getItemAttrs: (groups) => ({ checked: (groups[0] ?? "").toLowerCase() === "x" }),
        fallbackRule,
      }),
    ];
  },
}).configure({ nested: true });

const NBSP_ONLY_PARAGRAPH = /^\s*(?:&(?:amp;)*nbsp;|&#160;|&#xa0;|\u00a0)\s*$/i;

interface InternalMarkdownManager {
  serialize: (docOrContent: JSONContent | JSONContent[]) => string;
  parse: (markdown: string) => JSONContent;
  parseToken: (token: unknown, parseImplicitEmptyParagraphs?: boolean) => JSONContent | JSONContent[] | null;
  renderNodeToMarkdown: (
    node: JSONContent,
    parentNode?: JSONContent,
    index?: number,
    level?: number,
  ) => string;
  escapeMarkdownSyntax: (text: string) => string;
  parseHTMLToken: (token: { raw?: string; text?: string; block?: boolean }) => JSONContent | JSONContent[] | null;
  encodeTextForMarkdown: (text: string, node: JSONContent, parentNode?: JSONContent) => string;
  isEmptyOutput: (markdown: string) => boolean;
  createImplicitEmptyParagraphsFromSpace: (
    token: { raw?: string },
    previousNonSpaceTokenIndex: number,
    nextNonSpaceTokenIndex: number,
  ) => JSONContent[];
  __cometBlankLinesPatched?: boolean;
  __cometRootParseActive?: boolean;
}

/**
 * Marked's GFM list rule (`([ \t][^\n]+|(?=\n|$))`) parses `"-"` on an empty line as a bullet
 * item, whereas `"- "` (dash + trailing space before EOL/EOF, emitted by TipTap's `ListItem`)
 * fails both branches and becomes a plain paragraph `"- "`. Strip trailing whitespace after
 * empty list markers outside code fences before Marked lexes the document.
 */
function normalizeEmptyListMarkersForParse(markdown: string): string {
  if (!markdown || !/[-+*0-9.)]/.test(markdown)) return markdown;
  const lines = markdown.split("\n");
  let fence: string | null = null;
  let changed = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceHit = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceHit) {
      const marker = fenceHit[1][0];
      if (!fence) fence = marker;
      else if (line.trimStart().startsWith(fence.repeat(3))) fence = null;
      continue;
    }
    if (!fence) {
      // An empty box is one only with a space behind it, which the file does not keep.
      if (/^[ \t]*[-+*][ \t]+\[[ xX]\]\r?$/.test(line)) {
        lines[i] = `${line.trimEnd()} `;
        changed = true;
        continue;
      }
      const bulletEmpty = /^([ \t]{0,12}[-+*])[ \t]+\r?$/.exec(line);
      if (bulletEmpty) {
        lines[i] = bulletEmpty[1];
        changed = true;
        continue;
      }
      const orderedEmpty = /^([ \t]{0,12}\d+[.)])[ \t]+\r?$/.exec(line);
      if (orderedEmpty) {
        lines[i] = orderedEmpty[1];
        changed = true;
      }
    }
  }
  return changed ? lines.join("\n") : markdown;
}

function collapseRedundantAutolinks(markdown: string): string {
  if (!markdown.includes("](http")) return markdown;
  const lines = markdown.split("\n");
  let fence: string | null = null;
  let changed = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceHit = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceHit) {
      const marker = fenceHit[1][0];
      if (!fence) fence = marker;
      else if (line.trimStart().startsWith(fence.repeat(3))) fence = null;
      continue;
    }
    if (!fence && line.includes("](http")) {
      const replaced = line.replace(
        /\[((?:https?:\/\/)[^\]\n]+)\]\((https?:\/\/[^\s<>()]+)\)/gi,
        (full, label: string, href: string) => {
          const unescaped = label.replace(/\\([\\`*_[\]~])/g, "$1");
          return unescaped === href ? href : full;
        },
      );
      if (replaced !== line) {
        lines[i] = replaced;
        changed = true;
      }
    }
  }
  return changed ? lines.join("\n") : markdown;
}
/**
 * A picture is a block of its own, but Markdown writes it inside a paragraph.
 * Left there the note holds something its own rules forbid: it was drawn with
 * empty room around it, and undoing a change to it failed. The words before and
 * after it become paragraphs beside it.
 */
function liftPictures(node: JSONContent): JSONContent {
  if (!node.content?.length) return node;
  const content: JSONContent[] = [];
  for (const child of node.content) {
    if ((child.type !== "paragraph" && child.type !== "heading") || !child.content?.some((part) => part.type === "image")) { content.push(liftPictures(child)); continue; }
    let words: JSONContent[] = [];
    const flush = () => {
      const blank = (part?: JSONContent) => part?.type === "hardBreak" || (part?.type === "text" && !part.text?.trim());
      while (blank(words[0])) words.shift();
      while (blank(words[words.length - 1])) words.pop();
      const first = words[0], last = words[words.length - 1];
      if (first?.type === "text") words[0] = { ...first, text: first.text!.trimStart() };
      if (last?.type === "text") words[words.length - 1] = { ...last, text: (last === first ? words[0] : last).text!.trimEnd() };
      if (words.length) content.push({ ...child, content: words });
      words = [];
    };
    for (const part of child.content) {
      if (part.type !== "image") { words.push(part); continue; }
      flush();
      // A list item begins with a paragraph, even when all it holds is a picture.
      if (!content.length && (node.type === "listItem" || node.type === "taskItem")) content.push({ type: "paragraph" });
      content.push(part);
    }
    flush();
  }
  return { ...node, content };
}

/** The way back, for writing: a list item that is only a picture is `- ![…](…)`. On the line below its dash it would be read as words. */
function lowerPictures(node: JSONContent): JSONContent {
  if (!node.content?.length) return node;
  const [first, second, ...rest] = node.content;
  if ((node.type === "listItem" || node.type === "taskItem") && first.type === "paragraph" && !first.content?.length && second?.type === "image")
    return { ...node, content: [{ ...first, content: [second] }, ...rest.map(lowerPictures)] };
  return { ...node, content: node.content.map(lowerPictures) };
}

function installCometMarkdownBlankLineRules(): void {
  const proto = MarkdownManager.prototype as unknown as InternalMarkdownManager;
  if (proto.__cometBlankLinesPatched) return;
  proto.__cometBlankLinesPatched = true;

  const origSerialize = proto.serialize;
  const origParse = proto.parse;
  const origParseToken = proto.parseToken;
  const origRender = proto.renderNodeToMarkdown;
  const origEscape = proto.escapeMarkdownSyntax;
  const origParseHtml = proto.parseHTMLToken;
  const origEncode = proto.encodeTextForMarkdown;

  proto.renderNodeToMarkdown = function renderCometNode(this: InternalMarkdownManager, node, ...rest) {
    return writeIndent(node, origRender.call(this, node, ...rest));
  };
  // Coloured and highlighted words stand between tags, and there too `\_` is a written `_`. Read as
  // it stands, such words gained a backslash each time the note was opened.
  proto.parseHTMLToken = function parseCometHtml(this: InternalMarkdownManager, token) {
    if (token.block !== false || !/^<(?:span|mark)\b/i.test(token.raw ?? "")) return origParseHtml.call(this, token);
    const raw = token.raw!.replace(/<[^>]*>|\\([!-/:-@[-`{-~])/g, (hit, sign?: string) => sign ?? hit);
    return origParseHtml.call(this, { ...token, raw, text: raw });
  };
  // The words of a callout in a sentence stand between braces, so one of their own is written `\}`.
  proto.encodeTextForMarkdown = function encodeCometText(this: InternalMarkdownManager, text, node, parentNode) {
    const write = (part: string) => origEncode.call(this, part, node, parentNode);
    // `[[Name]]` is a link to a note, and only without backslashes.
    const written = node.marks?.some((mark) => mark.type === "link") ? write(text) : keepNames(text, write);
    return node.marks?.some((mark) => mark.type === "calloutWord") ? written.replace(/[{}]/g, "\\$&") : written;
  };
  // `a == b and c == d` is not a highlight.
  proto.escapeMarkdownSyntax = function escapeCometText(this: InternalMarkdownManager, text) {
    return origEscape.call(this, text).replace(/={2,}/g, (signs) => "\\=".repeat(signs.length));
  };

  proto.serialize = function serializeCometDoc(
    this: InternalMarkdownManager,
    docOrContent: JSONContent | JSONContent[],
  ): string {
    if (
      docOrContent &&
      !Array.isArray(docOrContent) &&
      docOrContent.type === "doc" &&
      Array.isArray(docOrContent.content)
    ) {
      const blocks = docOrContent.content.map(lowerPictures);
      // The footnotes are the end of the file, whatever the text ends with.
      const last = blocks[blocks.length - 1];
      if (last?.type === "footnotes") {
        const text = this.serialize({ ...docOrContent, content: blocks.slice(0, -1) });
        return `${text && `${text}\n\n`}${writeFootnoteList(last, (content) => this.serialize({ type: "doc", content }))}`;
      }
      const items = blocks.map((child, idx) => {
        const rendered = this.renderNodeToMarkdown(child, docOrContent, idx, 0);
        const isEmptyParagraph =
          child.type === "paragraph" && (rendered === "" || NBSP_ONLY_PARAGRAPH.test(rendered));
        return { empty: isEmptyParagraph, text: isEmptyParagraph ? "" : rendered };
      });
      const nonEmptyIndices: number[] = [];
      items.forEach((item, idx) => {
        if (!item.empty) nonEmptyIndices.push(idx);
      });
      if (nonEmptyIndices.length === 0) return "";

      let out = "\n".repeat(nonEmptyIndices[0]);
      for (let k = 0; k < nonEmptyIndices.length; k++) {
        const currentIdx = nonEmptyIndices[k];
        out += items[currentIdx].text;
        if (k < nonEmptyIndices.length - 1) {
          const emptyBetween = nonEmptyIndices[k + 1] - currentIdx - 1;
          out += "\n".repeat(2 + emptyBetween);
        }
      }
      const lastNonEmptyIdx = nonEmptyIndices[nonEmptyIndices.length - 1];
      const lastNonEmptyBlock = blocks[lastNonEmptyIdx];
      // StarterKit's TrailingNode automatically appends 1 empty paragraph after any
      // non-paragraph trailing block (bulletList, orderedList, taskList, codeBlock, etc.).
      const trailingNodeOffset = lastNonEmptyBlock && lastNonEmptyBlock.type !== "paragraph" ? 1 : 0;
      const trailingEmpty = Math.max(0, items.length - 1 - lastNonEmptyIdx - trailingNodeOffset);
      if (trailingEmpty > 0) out += "\n".repeat(trailingEmpty);
      const normalizedOut = collapseRedundantAutolinks(out);
      return this.isEmptyOutput(normalizedOut) ? "" : normalizedOut;
    }
    return origSerialize.call(this, docOrContent);
  };

  proto.parse = function parseCometDoc(this: InternalMarkdownManager, markdown: string): JSONContent {
    const prevRoot = this.__cometRootParseActive;
    this.__cometRootParseActive = true;
    try {
      return readWithFootnotes(markdown, (text) => liftPictures(origParse.call(this, normalizeEmptyListMarkersForParse(text))));
    } finally {
      this.__cometRootParseActive = prevRoot;
    }
  };

  proto.parseToken = function parseCometToken(
    this: InternalMarkdownManager,
    token: unknown,
    parseImplicitEmptyParagraphs?: boolean,
  ): JSONContent | JSONContent[] | null {
    const prevRoot = this.__cometRootParseActive;
    this.__cometRootParseActive = false;
    try {
      const made = origParseToken.call(this, token, parseImplicitEmptyParagraphs);
      const raw = (token as { raw?: string }).raw ?? "";
      return Array.isArray(made) ? made.map((node) => readIndent(node, raw)) : made && readIndent(made, raw);
    } finally {
      this.__cometRootParseActive = prevRoot;
    }
  };

  proto.createImplicitEmptyParagraphsFromSpace = function createCometEmptyParagraphs(
    this: InternalMarkdownManager,
    token: { raw?: string },
    previousNonSpaceTokenIndex: number,
    nextNonSpaceTokenIndex: number,
  ): JSONContent[] {
    if (!this.__cometRootParseActive) {
      return [];
    }
    const newlineCount = ((token.raw || "").replace(/\r\n?/g, "\n").match(/\n/g) || []).length;
    if (newlineCount === 0) return [];
    const emptyParagraphCount =
      previousNonSpaceTokenIndex === -1 || nextNonSpaceTokenIndex === -1
        ? newlineCount
        : Math.max(newlineCount - 2, 0);
    return Array.from({ length: emptyParagraphCount }, () => ({
      type: "paragraph",
      content: [],
    }));
  };
}

installCometMarkdownBlankLineRules();

/**
 * Custom Link extension that serializes plain autolinks (`text === href`) as bare URLs
 * (`https://example.com`) while serializing named hyperlinks (`text !== href`) as `[text](url)`.
 */
export const cometLinkExtension = Link.extend({
  renderMarkdown: (node, h, ctx) => {
    const href = typeof node.attrs?.href === "string" ? node.attrs.href : "";
    const title = typeof node.attrs?.title === "string" ? node.attrs.title : "";
    const text = h.renderChildren(node);
    const meta = ctx?.meta as { markText?: unknown } | undefined;
    const markText = typeof meta?.markText === "string" ? meta.markText : text;
    if (!title && markText === href && /^https?:\/\/[^\s<>[\]()\\`*_~&]+$/i.test(href)) {
      return text;
    }
    return title ? `[${text}](${href} "${title}")` : `[${text}](${href})`;
  },
}).configure({
  openOnClick: false,
  // besides the web: a folder or a file of this computer, written as it is typed (`C:\Users\…`, `%APPDATA%\…`, `~/Documents`, `/home/…`) or as a `file:` address
  isAllowedUri: (url, context) => context.defaultValidate(url) || /^file:\/\/\//i.test(url) || /^[A-Za-z]:[\\/]/.test(url) || /^%[^%\s]+%/.test(url) || url.startsWith("~/") || /^\/(?:Users|home|Volumes|Applications|Library|System|private|mnt|media|tmp|var|etc|opt|usr|srv|root)(?:\/|$)/.test(url),
  autolink: true,
  // "guide.md" and "main.rs" are names of files, though .md and .rs are countries' web addresses too.
  // The rest is the extension's own rule: no bare number addresses, no word without a dot.
  shouldAutoLink: (text) => /^[a-z][a-z0-9+.-]*:/i.test(text) || (text.includes(".") && !/^\d{1,3}(?:\.\d{1,3}){3}(?:[/?#:]|$)/.test(text) && !/^[^/@]+\.(?:md|rs|py|sh|pl|ps|zip|mov)$/i.test(text)),
  linkOnPaste: true,
  markdownLinks: true,
  HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null },
});

/** Text alignment of a block, written in the file as the one piece of HTML
 * every Markdown reader understands (`<p style="text-align:center">`); the
 * default (left) is written as plain Markdown, so aligned blocks are the
 * only ones carrying the tag. */
type TextAlignAttr = "left" | "center" | "right" | "justify";

function textAlignValue(value: unknown): TextAlignAttr | null {
  return value === "left" || value === "center" || value === "right" || value === "justify" ? value : null;
}

const SAFE_ALIGN_STYLE = /^(?:#[0-9a-f]{3,8}|[a-z]+|rgba?\([0-9.,%\s]+\))$/i;

/** What the Markdown writer hands a node: the node as plain JSON, not as a
 * ProseMirror node, so its marks are whatever the file format read. */
interface MarkdownChild {
  type: string;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A run of text with its marks written as the tags they are: `<strong>`,
 * `<a href>`, `<mark style>`. Says so when it meets a mark it cannot write. */
function inlineHtml(text: string, marks: MarkdownChild["marks"], unknown: { value: boolean }): string {
  let html = escapeHtml(text);
  const open: string[] = [];
  const close: string[] = [];
  for (const mark of marks ?? []) {
    const attrs = mark.attrs ?? {};
    switch (mark.type) {
      case "bold": open.push("<strong>"); close.unshift("</strong>"); break;
      case "italic": open.push("<em>"); close.unshift("</em>"); break;
      case "underline": open.push("<u>"); close.unshift("</u>"); break;
      case "strike": open.push("<s>"); close.unshift("</s>"); break;
      case "code": open.push("<code>"); close.unshift("</code>"); break;
      case "link": {
        const href = escapeHtml(String(attrs.href ?? "")).replace(/"/g, "&quot;");
        if (!href) break;
        open.push(`<a href="${href}">`);
        close.unshift("</a>");
        break;
      }
      case "highlight": {
        const colour = typeof attrs.color === "string" && SAFE_ALIGN_STYLE.test(attrs.color) ? attrs.color : "";
        open.push(colour ? `<mark style="background-color:${colour}">` : "<mark>");
        close.unshift("</mark>");
        break;
      }
      case "textStyle": {
        const colour = typeof attrs.color === "string" && SAFE_ALIGN_STYLE.test(attrs.color) ? attrs.color : "";
        const size = typeof attrs.fontSize === "string" && /^(?:\d{1,4}(?:\.\d{1,3})?|\.\d{1,3})(?:px|pt|em|rem|%)$/i.test(attrs.fontSize) ? attrs.fontSize : "";
        const style = [colour && `color: ${colour}`, size && `font-size: ${size}`].filter(Boolean).join("; ");
        if (!style) break;
        open.push(`<span style="${style}">`);
        close.unshift("</span>");
        break;
      }
      default:
        // A mark this file has no tag for: the block is written as ordinary
        // Markdown instead, marks and all.
        unknown.value = true;
        return html;
    }
  }
  return `${open.join("")}${html}${close.join("")}`;
}

/**
 * The content of a block that carries an alignment, written as HTML.
 *
 * Markdown has no way to align a block, so an aligned one is kept in the one
 * piece of HTML every reader understands — and inside an HTML block a reader
 * takes what is written literally: `**bold**` would come back as two stars and
 * a word. So the words of such a block are written as the tags they are, which
 * is also what makes them read correctly in anything else that opens the file.
 * A block holding a mark this does not know is left as ordinary Markdown: the
 * mark matters more than the alignment.
 */
function alignedHtml(node: { content?: unknown }, fallback: () => string): string | null {
  const content: MarkdownChild[] = Array.isArray(node.content) ? (node.content as MarkdownChild[]) : [];
  const unknown = { value: false };
  const parts: string[] = [];
  for (const child of content) {
    if (unknown.value) break;
    if (child.type === "hardBreak") { parts.push("<br>"); continue; }
    if (child.type === "footnoteRef") { parts.push(`<sup data-footnote="${escapeHtml(String((child as JSONContent).attrs?.id)).replace(/"/g, "&quot;")}"></sup>`); continue; }
    if (child.type !== "text" || typeof child.text !== "string") { unknown.value = true; break; }
    parts.push(inlineHtml(child.text, child.marks, unknown));
  }
  // A line break reaches this as a newline inside the words; inside the tag
  // it has to be written as one, or a reader of HTML runs the lines together.
  return unknown.value ? fallback() : parts.join("").replace(/\n/g, "<br>");
}

const textAlignAttribute = {
  default: null as TextAlignAttr | null,
  parseHTML: (element: HTMLElement): TextAlignAttr | null => {
    const match = /text-align\s*:\s*(left|center|right|justify)/i.exec(element.getAttribute("style") ?? "");
    return match ? (match[1].toLowerCase() as TextAlignAttr) : null;
  },
  renderHTML: (attributes: Record<string, unknown>) => {
    const align = textAlignValue(attributes.textAlign);
    return align && align !== "left" ? { style: `text-align: ${align}` } : {};
  },
};

const CometParagraph = Paragraph.extend({
  // Below the typing guards (1000) and the trigger menus (950): TipTap
  // gathers plugins from the reversed extension list, so at the paragraph's
  // inherited 1000 its Enter keymap ran before both — swallowing the echo
  // suppression and the slash menu's Enter. At 900 the guards see the press
  // first, the menus choose on theirs, and only then does this Enter write
  // its line break.
  priority: 900,
  addAttributes() {
    return { textAlign: textAlignAttribute };
  },
  // Enter writes the next line of the same block — a hard line break, the way
  // writing on paper does — instead of starting a new block. Lists keep
  // their own Enter (the next dot), headings theirs (text below), and code
  // blocks their new lines; making a new block is what the block handle's
  // `+` and the `/` menu are for.
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        const $from = selection.$from;
        if ($from.parent.type.name !== "paragraph") return false;
        // A fence typed on this line still becomes a code block on Enter
        // (CometCodeBlock's own Enter, which this one must not pre-empt).
        const lineText = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
        const currentLine = lineText.slice(lineText.lastIndexOf("\n") + 1);
        if (CODE_FENCE_ENTER.test(currentLine)) return false;
        for (let depth = $from.depth; depth >= 1; depth -= 1) {
          const ancestor = $from.node(depth).type.name;
          if (ancestor !== "listItem" && ancestor !== "taskItem") continue;
          // Under an item's first line the text goes on like any other; Enter on an empty line of it starts the next item.
          if (depth !== $from.depth - 1 || !$from.index(depth)) return false;
          const atEnd = selection.empty && $from.parentOffset === $from.parent.content.size && $from.indexAfter(depth) === $from.node(depth).childCount;
          if (!atEnd || ($from.parent.childCount && $from.nodeBefore?.type.name !== "hardBreak")) break;
          return editor.commands.command(({ tr }) => {
            if ($from.parent.childCount) tr.delete($from.pos - 1, $from.pos);
            else tr.delete($from.before(), $from.after());
            const after = tr.mapping.map($from.after(depth)), item = $from.node(depth).type.createAndFill();
            if (!item) return false;
            tr.insert(after, item).setSelection(TextSelection.create(tr.doc, after + 2)).scrollIntoView();
            return true;
          });
        }
        // Enter on an empty last line of a quote leaves the quote, as it leaves a list.
        if (selection.empty && $from.parentOffset === $from.parent.content.size && $from.node(-1).type.name === "blockquote"
          && $from.indexAfter(-1) === $from.node(-1).childCount && (!$from.parent.childCount || $from.nodeBefore?.type.name === "hardBreak")) {
          return editor.chain().command(({ tr }) => { isolateLines(tr, $from.pos, $from.pos); return true; }).lift("blockquote").run();
        }
        editor.chain().deleteSelection().insertContent({ type: "hardBreak" }).run();
        return true;
      },
    };
  },
  parseMarkdown: (token, helpers) => {
    const tokens = token.tokens ?? [];
    if (
      tokens.length === 1 &&
      tokens[0].type === "text" &&
      (NBSP_ONLY_PARAGRAPH.test(tokens[0].raw ?? "") || NBSP_ONLY_PARAGRAPH.test(tokens[0].text ?? ""))
    ) {
      return helpers.createNode("paragraph", undefined, []);
    }
    return helpers.createNode("paragraph", undefined, helpers.parseInline(tokens));
  },
  renderMarkdown: (node, h) => {
    if (!node) return "";
    const content = Array.isArray(node.content) ? node.content : [];
    if (content.length === 0) return "";
    // A paragraph holding only line breaks is an empty line: the blank line
    // between blocks already says that in the file.
    if (content.every((child) => child.type === "hardBreak")) return "";
    const rendered = h.renderChildren(content);
    if (NBSP_ONLY_PARAGRAPH.test(rendered)) return "";
    const align = textAlignValue(node.attrs?.textAlign);
    if (!align || align === "left") return guardLines(rendered);
    const inner = alignedHtml(node, () => rendered.replace(/ *\n/g, "<br>"));
    return `<p style="text-align:${align}">${inner ?? rendered}</p>`;
  },
});

const CometHeading = Heading.extend({
  // `# ` makes a heading of the line it is typed on, wherever that line stands in its block.
  addInputRules() {
    return [new InputRule({
      find: lineMarker(/^(#{1,6})\s$/),
      handler: ({ state: { tr }, range, match }) => {
        const $at = tr.doc.resolve(range.from);
        if ($at.depth < 1 || !$at.node(-1).canReplaceWith($at.index(-1), $at.indexAfter(-1), this.type)) return null;
        const { from } = isolateLines(tr.delete(range.from, range.to), range.from, range.from);
        tr.setBlockType(from, from, this.type, { level: match.data?.marker.length });
      },
    })];
  },
  // Below the typing guards and the trigger menus, like the paragraph:
  // an Enter the menus are answering is theirs, not this heading's.
  priority: 900,
  // Enter on an empty heading (just made with `# `, its words deleted, or
  // left empty by the `/` menu) gives up the heading and writes on as text
  // instead of splitting: splitting left the empty heading standing there
  // with a fresh empty line — another "Start writing…" — under it.
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        const $from = selection.$from;
        if ($from.parent.type.name !== "heading") return false;
        if ($from.parent.content.size === 0 || onlyLineBreaks($from.parent)) {
          editor.chain().setParagraph().run();
          return true;
        }
        return false;
      },
    };
  },
  addAttributes() {
    return {
      level: { default: 1, rendered: false },
      textAlign: textAlignAttribute,
      // `## [!idea] Title`: a heading that is a callout (calloutBlocks.ts).
      callout: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-callout-kind"),
        renderHTML: ({ callout }: Record<string, unknown>) => (callout ? { ...calloutAttributes(String(callout)), class: "comet-callout-heading" } : {}),
      },
    };
  },
  parseMarkdown: (token, helpers) => {
    const callout = /^\\?\[!([^\]\\\n[]+)\\?\](?:[ \t]+(.*))?$/.exec(token.text ?? "");
    const words = callout ? helpers.tokenizeInline!(callout[2] ?? "") : token.tokens ?? [];
    return helpers.createNode("heading", { level: token.depth || 1, ...(callout ? { callout: callout[1].trim() } : {}) }, helpers.parseInline(words));
  },
  renderMarkdown: (node, h) => {
    if (!node) return "";
    const level = typeof node.attrs?.level === "number" && node.attrs.level >= 1 && node.attrs.level <= 6 ? node.attrs.level : 1;
    const content = Array.isArray(node.content) ? node.content : [];
    const callout = typeof node.attrs?.callout === "string" ? node.attrs.callout : "";
    if (!content.length && !callout) return "";
    const rendered = h.renderChildren(content);
    const align = textAlignValue(node.attrs?.textAlign);
    if (!align || align === "left") return callout ? `${"#".repeat(level)} [!${callout}] ${rendered}`.trimEnd() : `${"#".repeat(level)} ${rendered}`;
    const inner = alignedHtml(node, () => rendered.replace(/ *\n/g, "<br>"));
    return `<h${level} style="text-align:${align}"${callout && ` data-callout-kind="${escapeHtml(callout).replace(/"/g, "&quot;")}"`}>${inner ?? rendered}</h${level}>`;
  },
});

export interface LinkMarkTarget {
  from: number;
  to: number;
  href: string;
  text: string;
  /** The range is a typed system path (`C:\…`, `~/…`) dressed as an anchor, not a link mark yet. Turning it into a hyperlink gives it one. */
  systemPath?: boolean;
  /** The range is a typed place inside the workspace (`folder/note.md`): a hyperlink in waiting whose address is the relative Markdown address of that file. */
  workspacePath?: boolean;
}

/** Locate the full contiguous `{ from, to, href, text }` span of a link mark at `pos`. */
export function findLinkMarkRange(doc: ProseMirrorNode, pos: number): LinkMarkTarget | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (!parent.isTextblock) return null;
  const blockStart = $pos.start();

  // Check child at or immediately adjacent to `parentOffset`.
  let targetHref = "";
  parent.forEach((child, offset) => {
    if (targetHref || !child.isText) return;
    const start = offset;
    const end = offset + child.nodeSize;
    if ($pos.parentOffset >= start && $pos.parentOffset <= end) {
      const mark = child.marks.find((m) => m.type.name === "link" && typeof m.attrs.href === "string");
      if (mark) targetHref = String(mark.attrs.href);
    }
  });
  if (!targetHref) return null;

  let spanFrom = -1;
  let spanTo = -1;
  let done = false;
  parent.forEach((child, offset) => {
    if (done) return;
    if (!child.isText) {
      if (spanFrom !== -1 && blockStart + offset >= pos) {
        done = true;
        return;
      }
      if (offset + child.nodeSize <= $pos.parentOffset) {
        spanFrom = -1;
        spanTo = -1;
      }
      return;
    }
    const hasSameLink = child.marks.some(
      (m) => m.type.name === "link" && String(m.attrs.href) === targetHref,
    );
    if (hasSameLink) {
      if (spanFrom === -1) spanFrom = blockStart + offset;
      spanTo = blockStart + offset + child.nodeSize;
    } else if (spanFrom !== -1) {
      if (blockStart + offset >= pos) {
        done = true;
        return;
      }
      spanFrom = -1;
      spanTo = -1;
    }
  });

  if (spanFrom === -1 || spanTo <= spanFrom) return null;
  return {
    from: spanFrom,
    to: spanTo,
    href: targetHref,
    text: doc.textBetween(spanFrom, spanTo, "", ""),
  };
}

/**
 * Replace the visible display label of a link mark while preserving its `href`
 * and any surrounding inline formatting marks (bold, italic, color, etc.).
 */
export function replaceLinkDisplayText(
  editor: Editor,
  target: LinkMarkTarget,
  displayText: string,
): boolean {
  const label = displayText.trim();
  if (!label || editor.isDestroyed) return false;
  const { state } = editor;
  const linkType = state.schema.marks.link;
  if (!linkType) return false;
  if (target.from < 0 || target.to > state.doc.content.size || target.from >= target.to) {
    return false;
  }

  let preservedMarks: readonly Mark[] = [linkType.create({ href: target.href })];
  state.doc.nodesBetween(target.from, target.to, (node) => {
    if (node.isText && node.marks.some((m) => m.type === linkType)) {
      const nonLink = node.marks.filter((m) => m.type !== linkType);
      preservedMarks = [...nonLink, linkType.create({ href: target.href })];
      return false;
    }
    return true;
  });

  const tr = state.tr
    .replaceWith(target.from, target.to, state.schema.text(label, preservedMarks))
    .setMeta("preventAutolink", true);
  tr.setSelection(TextSelection.create(tr.doc, target.from + label.length));
  editor.view.dispatch(tr);
  return true;
}

function selectionSingleLinkMark(state: EditorState, from: number, to: number): Mark | null {
  if (from >= to) return null;
  const linkType = state.schema.marks.link;
  if (!linkType) return null;
  let found: Mark | null = null;
  let valid = true;
  state.doc.nodesBetween(from, to, (node) => {
    if (!valid) return false;
    if (!node.isText) return true;
    const mark = node.marks.find((m) => m.type === linkType);
    if (!mark) {
      valid = false;
      return false;
    }
    if (!found) found = mark;
    else if (found.attrs.href !== mark.attrs.href) {
      valid = false;
      return false;
    }
    return true;
  });
  return valid ? found : null;
}

const linkEditGuardKey = new PluginKey<string | null>("cometLinkEditGuard");

/**
 * When a user selects the text of an existing link (e.g. a YouTube URL) to type a custom
 * title, ProseMirror normally drops the `link` mark (`inclusive: false`), breaking both the
 * hyperlink and its video/link embed. Keep `href` active for the entire overtyped title!
 */
const CometLinkEditGuard = Extension.create({
  name: "cometLinkEditGuard",
  addProseMirrorPlugins() {
    return [
      new Plugin<string | null>({
        key: linkEditGuardKey,
        state: {
          init: () => null,
          apply(tr, prev) {
            const meta = tr.getMeta(linkEditGuardKey);
            if (meta !== undefined) return meta;
            if (!tr.docChanged && tr.selectionSet) return null;
            return prev;
          },
        },
        props: {
          handleKeyDown(view, event) {
            if (
              linkEditGuardKey.getState(view.state) &&
              (event.key === "Escape" || event.key === "Enter" || event.key === "ArrowRight" || event.key === "ArrowLeft")
            ) {
              view.dispatch(view.state.tr.setMeta(linkEditGuardKey, null));
            }
            return false;
          },
          handleTextInput(view, from, to, text) {
            if (!text || /^https?:\/\//i.test(text)) return false;
            const { state } = view;
            const linkType = state.schema.marks.link;
            if (!linkType) return false;

            if (from < to) {
              const linkMark = selectionSingleLinkMark(state, from, to);
              if (!linkMark) return false;
              let marks: readonly Mark[] = [linkMark];
              state.doc.nodesBetween(from, to, (node) => {
                if (node.isText) {
                  marks = [...node.marks.filter((m) => m.type !== linkType), linkMark];
                  return false;
                }
                return true;
              });
              const tr = state.tr
                .replaceWith(from, to, state.schema.text(text, marks))
                .setMeta("preventAutolink", true)
                .setMeta(linkEditGuardKey, String(linkMark.attrs.href));
              tr.setSelection(TextSelection.create(tr.doc, from + text.length));
              view.dispatch(tr);
              return true;
            }

            const activeHref = linkEditGuardKey.getState(state);
            if (!activeHref) return false;
            const $from = state.doc.resolve(from);
            const before = $from.nodeBefore;
            const prevLink = before?.isText
              ? before.marks.find((m) => m.type === linkType && String(m.attrs.href) === activeHref)
              : null;
            if (!prevLink || !before) return false;

            const marks: readonly Mark[] = [
              ...before.marks.filter((m) => m.type !== linkType),
              prevLink,
            ];
            const tr = state.tr
              .insertText(text, from, to)
              .addMark(from, from + text.length, prevLink)
              .setMeta("preventAutolink", true)
              .setMeta(linkEditGuardKey, activeHref);
            for (const m of marks) {
              if (m.type !== linkType) tr.addMark(from, from + text.length, m);
            }
            tr.setSelection(TextSelection.create(tr.doc, from + text.length));
            view.dispatch(tr);
            return true;
          },
        },
      }),
    ];
  },
});

/**
 * Finished "~~words~~" in the block the cursor is in become struck text.
 *
 * Typing the second "~~" already does this through the editor's own rule, but
 * that rule only watches typing. On a keyboard without a "~" key the marks are
 * pasted, so the same change is made here after a paste.
 */
export function strikePastedMarks(state: EditorState): EditorState["tr"] | null {
  const strike = state.schema.marks.strike;
  if (!strike) return null;
  const { $head } = state.selection;
  const block = $head.parent;
  if (!block.isTextblock || block.type.spec.code) return null;
  const text = block.textBetween(0, block.content.size, undefined, "\ufffc");
  if (!text.includes("~~")) return null;
  const start = $head.start();
  const code = state.schema.marks.code;
  const hits = [...text.matchAll(/~~(?=\S)([^~\n\ufffc]*?\S)~~/g)];
  let tr: EditorState["tr"] | null = null;
  for (const hit of hits.reverse()) {
    const from = start + (hit.index ?? 0);
    const to = from + hit[0].length;
    if (code && state.doc.rangeHasMark(from, to, code)) continue;
    tr = tr ?? state.tr;
    tr.delete(to - 2, to).delete(from, from + 2).addMark(from, to - 4, strike.create());
  }
  if (tr) tr.removeStoredMark(strike);
  return tr;
}

/**
 * Small guards around typing that every Comet text editor shares.
 *
 * - One press of Enter makes one new line. Some systems deliver the press a
 *   second time: as a second key event, as a request to "insert a paragraph",
 *   or as a line the browser itself adds and the editor then reads back as an
 *   Enter. Each of those is told apart from a second real press and dropped.
 * - Pasted "~~" marks strike text the way typed ones do.
 */
/** No one presses Enter twice this fast; a second one inside it is the first one again. */
export const DOUBLE_ENTER_MS = 70;
/** How long after a handled press an echo of it (not a key press of its own) is still dropped. */
export const ENTER_ECHO_MS = 500;

const CometTypingGuards = Extension.create({
  name: "cometTypingGuards",
  priority: 1000,
  // `!=` and `=/=` are written as ≠, outside code; Backspace right after gives back what was typed.
  addInputRules() {
    return [textInputRule({ find: NOT_EQUAL, replace: "≠" })];
  },
  // A line break counts as one character of the text around it. Counted as
  // nothing, every typed mark (`**bold**`, `*so*`, `` `this` ``) that followed
  // one was refused: the words and their places no longer agreed.
  extendNodeSchema(extension) {
    return extension.name === "hardBreak" ? { leafText: () => "\n" } : {};
  },
  addProseMirrorPlugins() {
    // The last Enter that was let through: when it was pressed (the system's
    // own clock for a real key, so a busy app cannot blur two presses into
    // one), when it was seen here, whether it was a real key, and the text
    // before it, to know afterwards whether it did anything.
    let pressedAt = -Infinity;
    let seenAt = -Infinity;
    let wasRealKey = false;
    let textBefore: unknown = null;
    const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    return [
      new Plugin({
        key: new PluginKey("cometTypingGuards"),
        props: {
          handleKeyDown(view, event) {
            if (event.key !== "Enter" && event.keyCode !== 13) {
              // Any other key ends the watch: what follows is new typing.
              if (event.key !== "Shift" && event.keyCode !== 229) seenAt = -Infinity;
              return false;
            }
            if (event.ctrlKey || event.metaKey || event.altKey) return false;
            const now = clock();
            const real = event.isTrusted === true;
            const pressed = real && typeof event.timeStamp === "number" && event.timeStamp > 0 ? event.timeStamp : now;
            const acted = view.state.doc !== textBefore;
            let again = false;
            if (!event.repeat) {
              // The same press delivered twice as a key.
              if (Math.abs(pressed - pressedAt) < DOUBLE_ENTER_MS) again = true;
              // A real press that was acted on, read back from the page as another Enter.
              else if (!real && wasRealKey && acted && now - seenAt < ENTER_ECHO_MS) again = true;
            }
            if (again) return true;
            pressedAt = pressed;
            seenAt = now;
            wasRealKey = real;
            textBefore = view.state.doc;
            return false;
          },
          handleDOMEvents: {
            // The same press arriving again as an "insert a paragraph" request.
            // A press the editor acted on never sends one, so this is an echo.
            beforeinput(view, event) {
              const input = event as InputEvent;
              const kind = input.inputType;
              const newline = kind === "insertParagraph" || kind === "insertLineBreak" || (kind === "insertText" && (input.data === "\n" || input.data === "\r" || input.data === "\r\n"));
              if (!newline) return false;
              if (clock() - seenAt >= ENTER_ECHO_MS) return false;
              // Only when the key press already made its new line. If it did
              // nothing, this request is the one real Enter and must go through.
              if (view.state.doc === textBefore) return false;
              event.preventDefault();
              return true;
            },
          },
        },
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged && (tr.getMeta("paste") || tr.getMeta("uiEvent") === "paste"))) return null;
          return strikePastedMarks(newState);
        },
      }),
    ];
  },
});

/**
 * Enter on an empty dot of a list that is only being set up adds another dot.
 *
 * The usual rule is that Enter on an empty dot ends the list. That is right
 * after a written line (write, Enter, Enter: out of the list), but it also
 * meant that a dot just made, with nothing written yet, vanished on Enter. So:
 * when the empty dot is the first of its list, or the dot above it is empty
 * too, Enter adds a dot below; after a written line it still ends the list.
 * Backspace on an empty dot takes it away, as before. Lists inside lists keep
 * the usual rule, where Enter on an empty dot steps back out one level.
 */
export function addDotBelowEmptyDot(state: EditorState, dispatch?: (tr: EditorState["tr"]) => void): boolean {
  const { selection } = state;
  if (!selection.empty) return false;
  const { $from } = selection;
  if ($from.depth < 3 || $from.parent.type.name !== "paragraph" || $from.parent.content.size !== 0) return false;
  const item = $from.node(-1);
  if ((item.type.name !== "listItem" && item.type.name !== "taskItem") || item.childCount !== 1) return false;
  const list = $from.node(-2);
  const around = $from.node(-3);
  if (around.type.name === "listItem" || around.type.name === "taskItem") return false;
  const index = $from.index(-2);
  if (index > 0 && list.child(index - 1).textContent !== "") return false;
  const fresh = item.type.createAndFill(item.type.name === "taskItem" ? { checked: false } : null);
  if (!fresh) return false;
  if (dispatch) {
    const at = $from.after(-1);
    const tr = state.tr.insert(at, fresh);
    tr.setSelection(TextSelection.create(tr.doc, at + 2));
    dispatch(tr.scrollIntoView());
  }
  return true;
}

const CometListSetup = Extension.create({
  name: "cometListSetup",
  // After the typing guards (a press delivered twice is dropped first), before the lists' own Enter.
  priority: 900,
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => addDotBelowEmptyDot(editor.state, editor.view.dispatch) };
  },
});

/**
 * Ghost text in empty blocks, the way AFFiNE shows it: an empty heading says
 * "Heading 1" in grey at its own size, wherever it stands. An empty dot,
 * to-do or quote says what it is while the caret is in it, and a blank page
 * says "Start writing…". It is only ever drawn — a decoration, never part of
 * the document — and it is hidden whenever the editor is not editable, so a
 * note being read shows no ghosts.
 */
const ghostKey = new PluginKey<DecorationSet>("cometGhostText");
const GHOSTS: Record<string, string> = { taskItem: "To-do", listItem: "List", blockquote: "Quote" };

function ghostTextFor(node: ProseMirrorNode, parent: ProseMirrorNode | null, index: number, written: boolean, blank: boolean): string | null {
  // A callout says its own name, where the ghost would draw over its icon.
  if (node.type.name === "heading") return node.attrs.callout ? null : `Heading ${typeof node.attrs.level === "number" ? node.attrs.level : 1}`;
  if (node.type.name !== "paragraph") return null;
  if (parent?.type.name === "doc") return blank ? "Start writing…" : null;
  return written && !index ? GHOSTS[parent?.type.name ?? ""] ?? null : null;
}

/** A block holding only hard line breaks: Enter pressed on an empty line. */
function onlyLineBreaks(node: ProseMirrorNode): boolean {
  let only = true;
  node.forEach((child) => {
    if (child.type.name !== "hardBreak") only = false;
  });
  return only;
}

function ghostDecorations({ doc, selection }: { doc: ProseMirrorNode; selection: Selection }): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos, parent, index) => {
    if (!node.isTextblock) return undefined;
    // Enter starts a line inside the same block, and that is writing too: the
    // words go with the first press, and are back when the line is taken away.
    if (node.content.size || node.type.spec.code) return undefined;
    // "Start writing…" belongs to a blank page: once a second block exists the note has been started.
    const text = ghostTextFor(node, parent, index, selection.empty && selection.from === pos + 1, doc.childCount === 1);
    if (!text) return undefined;
    // The words are drawn by the block itself (`::before` in the app's
    // stylesheet), not put in the line: a widget in the line has to take up
    // no room, and the ways of doing that left the words breaking one letter
    // per line in a narrow box or sitting to the side of the caret. Drawn on
    // the block, they take no room at all, they keep the block's own size and
    // alignment, and the caret waits at the start of the line as it should.
    decorations.push(Decoration.node(pos, pos + node.nodeSize, {
      class: "comet-ghost-block",
      "data-ghost": text,
    }));
    return undefined;
  });
  return DecorationSet.create(doc, decorations);
}

const CometGhostText = Extension.create({
  name: "cometGhostText",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: ghostKey,
        state: {
          init: (_config, state) => ghostDecorations(state),
          apply: (transaction, old) => (transaction.docChanged || transaction.selectionSet ? ghostDecorations(transaction) : old),
        },
        props: {
          decorations: (state) => ghostKey.getState(state),
        },
        view(view) {
          const sync = () => view.dom.classList.toggle("comet-ghost-off", !view.editable);
          sync();
          return {
            update: sync,
            destroy: () => view.dom.classList.remove("comet-ghost-off"),
          };
        },
      }),
    ];
  },
});

/**
 * Markdown cannot leave out a table's header row, so a table without one is
 * saved with an empty row in its place. Read back, that row is no header:
 * kept, it would come back as a blank line each time the header is turned off.
 * A table with nothing in it at all keeps every row it was made with.
 */
const parseTable = Table.config.parseMarkdown as unknown as (token: MarkdownToken, helpers: MarkdownParseHelpers) => MarkdownParseResult;
const CometTable = Table.extend({
  // Tiptap writes a line break before and after a table. With the gap between blocks that read back as
  // an empty line more on both sides, each time a note was opened and changed.
  renderMarkdown: (node, helpers) => renderTableToMarkdown(node, helpers).replace(/^\n+|\n+$/g, ""),
  parseMarkdown: (token, helpers) => {
    const written = (cells?: Array<{ text?: string }>) => cells?.some((cell) => cell.text?.trim()) ?? false;
    const headless = !written(token.header) && token.rows?.some(written);
    return parseTable(headless ? { ...token, header: undefined } : token, helpers);
  },
});

/** Tables, written to the file as ordinary GitHub-flavoured Markdown (`| a | b |`), so a table made here reads everywhere Markdown tables do. */
export const noteTableExtensions = [
  // Columns can be dragged wider or narrower, which is what "changing the
  // table's sizes" means at a desk; the rest of the table's own controls live
  // in the strip the note shows while the caret is in one.
  // A table keeps its own widths while the note is written. Asking the
  // editor to lay columns out by a stored width left a table that had just
  // been made with no width at all to measure from: a table on screen and
  // nothing in it. It is an ordinary table again, sized by its cells.
  TableKit.configure({ table: false }),
  CometTable.configure({ cellMinWidth: 48, HTMLAttributes: { class: "comet-table" } }),
];

/** What of the starter kit a note replaces with its own. After the footnotes nothing is added: they are the end of a note. */
export const NOTE_KIT = { document: false, paragraph: false, heading: false, codeBlock: false, bulletList: false, orderedList: false, link: false, trailingNode: { notAfter: ["footnotes"] } } satisfies Partial<StarterKitOptions>;

export const noteBlockExtensions = [
  CometTypingGuards,
  CometIndent,
  CometListSetup,
  CometParagraph,
  CometHeading,
  CometCodeBlock,
  CodeBlockPlugins,
  CometBulletList,
  CometOrderedList,
  TaskList,
  CometTaskItem,
  ...noteTableExtensions,
  CometLinkEditGuard,
  CometGhostText,
  CometBlockHandle,
  CometPasteWhole,
  CometNoteLines,
  CometNoteNames,
  ...calloutExtensions,
  ...footnoteExtensions,
];
