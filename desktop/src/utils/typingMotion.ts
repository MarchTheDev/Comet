/**
 * Writing that settles into place.
 *
 * A character arrives a touch faint and comes to full strength in about a
 * tenth of a second, so fast typing reads as one smooth flow of words rather
 * than a row of hard blinks. It is a decoration on the last thing typed —
 * never part of the note, never in the file — and it is dropped for a paste,
 * a composed character, a code block, a reduced-motion preference, or the
 * Soft typing switch in Settings.
 */
import { Extension } from "@tiptap/core";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";

interface TypedRange {
  from: number;
  to: number;
}

const typingKey = new PluginKey<TypedRange | null>("cometTypingMotion");

/** Whether the animation is wanted at all; the host sets it from Settings. */
let enabled = true;

export function setTypingMotion(on: boolean): void {
  enabled = on;
}

/** How many characters one keystroke may bring for the animation to follow it.
 * A paste, a template or an undo of a whole paragraph is not typing. */
const MOST_PER_KEYSTROKE = 3;

export const CometTypingMotion = Extension.create({
  name: "cometTypingMotion",
  addProseMirrorPlugins() {
    // A composition (an IME building a character for several keypresses) must
    // be left alone: pulling the text it is building into a decoration of its
    // own is how a composed word loses its place.
    let composing = false;
    const plugin: Plugin<TypedRange | null> = new Plugin<TypedRange | null>({
      key: typingKey,
      state: {
        init: () => null,
        apply(tr: Transaction, previous: TypedRange | null, oldState: EditorState, newState: EditorState) {
          if (!tr.docChanged || composing || !enabled) return null;
          const grown = newState.doc.content.size - oldState.doc.content.size;
          if (grown <= 0 || grown > MOST_PER_KEYSTROKE) return null;
          const { selection } = newState;
          if (!selection.empty) return null;
          const to = selection.head;
          const from = to - grown;
          if (from < 1) return null;
          try {
            const $pos = newState.doc.resolve(from);
            // Code is written as it is, and an empty block has nothing to set.
            if ($pos.parent.type.spec.code) return null;
          } catch {
            return null;
          }
          if (newState.doc.textBetween(from, to, "\n", "\ufffc").length !== grown) return null;
          // The same range with nothing new to say: keep the old decoration,
          // so a scroll or a click does not restart the fade.
          if (previous && previous.from === from && previous.to === to) return previous;
          return { from, to };
        },
      },
      props: {
        decorations(state) {
          const range = typingKey.getState(state);
          if (!range) return null;
          if (range.to > state.doc.content.size) return null;
          return DecorationSet.create(state.doc, [
            Decoration.inline(range.from, range.to, { class: "comet-typed" }),
          ]);
        },
      },
      view(view) {
        const start = () => { composing = true; };
        const end = () => { composing = false; };
        view.dom.addEventListener("compositionstart", start);
        view.dom.addEventListener("compositionend", end);
        return {
          destroy: () => {
            view.dom.removeEventListener("compositionstart", start);
            view.dom.removeEventListener("compositionend", end);
          },
        };
      },
    });
    return [plugin];
  },
});
