import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as DocNode } from "@tiptap/pm/model";

/** Find and replace inside one note: the matches are marked in the editor, never written to the file. */
export interface Match { from: number; to: number }
interface FindState { query: string; matchCase: boolean; matches: Match[]; at: number; marks: DecorationSet }
interface FindRequest { query?: string; matchCase?: boolean; at?: number; after?: number }

const key = new PluginKey<FindState>("cometFind");
const NOTHING: FindState = { query: "", matchCase: false, matches: [], at: 0, marks: DecorationSet.empty };

/** Every place the words stand in, also where part of them is bold or a link. A match never runs over two blocks. */
export function findMatches(doc: DocNode, query: string, matchCase = false): Match[] {
  if (!query) return [];
  // A pattern rather than lower-cased text: lower case can be longer than what it came from, which would shift every match after it.
  const pattern = new RegExp(query.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), matchCase ? "gu" : "giu");
  const matches: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    node.forEach((child) => { text += child.isText ? child.text : "\ufffc".repeat(child.nodeSize); });
    for (const found of text.matchAll(pattern)) matches.push({ from: pos + 1 + found.index, to: pos + 1 + found.index + found[0].length });
    return false;
  });
  return matches;
}

export const FindInNote = Extension.create({
  name: "cometFind",
  addProseMirrorPlugins() {
    return [new Plugin<FindState>({
      key,
      state: {
        init: () => NOTHING,
        apply(tr, state) {
          const request = tr.getMeta(key) as FindRequest | undefined;
          if (!request && (!tr.docChanged || !state.query)) return state;
          const query = request?.query ?? state.query, matchCase = request?.matchCase ?? state.matchCase;
          if (!query) return NOTHING;
          const same = !tr.docChanged && query === state.query && matchCase === state.matchCase;
          const matches = same ? state.matches : findMatches(tr.doc, query, matchCase);
          let at = request?.at ?? state.at;
          if (request?.after !== undefined) at = Math.max(0, matches.findIndex((match) => match.from >= request.after!));
          at = Math.max(0, Math.min(at, matches.length - 1));
          const marks = DecorationSet.create(tr.doc, matches.map((match, index) => Decoration.inline(match.from, match.to, { class: index === at ? "find-match is-current" : "find-match" })));
          return { query, matchCase, matches, at, marks };
        },
      },
      props: { decorations: (state) => key.getState(state)?.marks },
    })];
  },
});

export const findState = (editor: Editor): FindState => key.getState(editor.state) ?? NOTHING;

/** Look for these words, starting from where the caret is. */
export function setFind(editor: Editor, query: string, matchCase = false): void {
  editor.view.dispatch(editor.state.tr.setMeta(key, { query, matchCase, after: editor.state.selection.from } satisfies FindRequest));
}

export function stepFind(editor: Editor, by: 1 | -1): void {
  const { matches, at } = findState(editor);
  if (matches.length) editor.view.dispatch(editor.state.tr.setMeta(key, { at: (at + by + matches.length) % matches.length } satisfies FindRequest));
}

/** Replace the current match and go to the next one after it, past what was just written. */
export function replaceMatch(editor: Editor, text: string): void {
  const { matches, at } = findState(editor), match = matches[at];
  if (!match || !editor.isEditable) return;
  const tr = editor.state.tr;
  if (text) tr.insertText(text, match.from, match.to); else tr.delete(match.from, match.to);
  editor.view.dispatch(tr.setMeta(key, { after: match.from + text.length } satisfies FindRequest));
}

/** Replace every match as one step, so one undo takes it all back. Says how many there were. */
export function replaceAllMatches(editor: Editor, text: string): number {
  const { matches } = findState(editor);
  if (!matches.length || !editor.isEditable) return 0;
  const tr = editor.state.tr;
  for (const match of [...matches].reverse()) { if (text) tr.insertText(text, match.from, match.to); else tr.delete(match.from, match.to); }
  editor.view.dispatch(tr);
  return matches.length;
}

/** Take the marks away and leave the caret at the match that was being looked at. */
export function endFind(editor: Editor, focus: boolean): void {
  const { matches, at } = findState(editor), tr = editor.state.tr.setMeta(key, { query: "" } satisfies FindRequest);
  if (focus && matches[at]) tr.setSelection(TextSelection.create(tr.doc, matches[at].to));
  editor.view.dispatch(tr);
  if (focus) editor.view.focus();
}
