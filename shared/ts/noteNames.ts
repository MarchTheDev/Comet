/**
 * `[[Name]]`, as Obsidian and other apps write a link to a note: by its name
 * alone, without its place. It stays in the file exactly as it is written
 * (`[[Name|other words]]` and `[[Name#Heading]]` too), and leads to the one
 * note of that name. Both apps.
 */
import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/** In the words of a note. `[[^1]]` is a footnote in brackets, `[[1]](address)` an ordinary link. */
export const NOTE_NAME = /\[\[(?!\^)([^[\]\n]+)\]\](?!\()/g;
/** In a file. An older Comet wrote a backslash before each bracket. */
const WRITTEN = /\\?\[\\?\[(?!\^)((?:\\.|[^[\]\\\n])+?)\\?\]\\?\](?!\()/g;

/** What a name is looked up by. */
export const nameKey = (name: string) => name.trim().replace(/\.(?:md|markdown)$/i, "").normalize("NFC").toLowerCase();

/** The notes of each name, out of their places. */
export function notesByName(places: Iterable<string>): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const place of places) {
    if (!/\.(?:md|markdown)$/i.test(place)) continue;
    const name = nameKey(place.slice(Math.max(place.lastIndexOf("/"), place.lastIndexOf("\\")) + 1));
    found.set(name, [...(found.get(name) ?? []), place]);
  }
  return found;
}

/** The note that what stands between the brackets leads to. A name two notes share must not quietly point at the wrong one. */
export function noteNamed<T>(inside: string, byName: ReadonlyMap<string, T[]>): T | null {
  const name = inside.split("|")[0];
  // A name may hold a `#` itself ("C# basics"); otherwise it begins the name of a heading.
  const found = byName.get(nameKey(name)) ?? byName.get(nameKey(name.split("#")[0]));
  return found?.length === 1 ? found[0] : null;
}

/** The notes a text leads to by name. */
export const notesNamedIn = <T>(text: string, byName: ReadonlyMap<string, T[]>): T[] =>
  [...text.matchAll(WRITTEN)].flatMap((match) => noteNamed(match[1].replace(/\\(.)/g, "$1"), byName) ?? []);

/** A text in which the note called `from` is now called `to`. */
export const renameInText = (text: string, from: string, to: string): string =>
  text.replace(WRITTEN, (whole, inside: string) => {
    const [, name, rest] = /^([^|]*?)(\\?\|[\s\S]*)?$/.exec(inside)!, plain = name.replace(/\\(.)/g, "$1"), at = plain.indexOf("#");
    const heading = at < 0 || nameKey(plain) === nameKey(from) ? "" : plain.slice(at);
    return nameKey(plain.slice(0, plain.length - heading.length)) === nameKey(from) ? `[[${to}${heading}${rest ?? ""}]]` : whole;
  });

/** The words of a text as they are written in the file, with everything but the names in brackets handed to `write`. */
export function keepNames(text: string, write: (part: string) => string): string {
  let done = 0, made = "";
  for (const match of text.matchAll(NOTE_NAME)) { made += write(text.slice(done, match.index)) + match[0]; done = match.index + match[0].length; }
  return done ? made + write(text.slice(done)) : write(text);
}

/** Reads `[[a_b_]]` as the words they are: no sign between the brackets is Markdown. */
export const CometNoteNames = Extension.create({
  name: "cometNoteNames",
  markdownTokenName: "noteName",
  markdownTokenizer: {
    name: "noteName", level: "inline",
    start: (src: string) => src.search(NOTE_NAME),
    tokenize(src: string) {
      const hit = new RegExp(`^${NOTE_NAME.source}`).exec(src);
      return hit ? { type: "noteName", raw: hit[0], text: hit[0] } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createTextNode(token.raw ?? ""),
});

/** Draws the names that lead to a note as links. `find` gives the address of the note, or null when there is none. */
export const noteNameLinks = (find: () => (inside: string) => string | null) => Extension.create({
  name: "cometNoteNameLinks",
  addProseMirrorPlugins() {
    let drawn: { doc: ProseMirrorNode; by: unknown; set: DecorationSet } | null = null;
    return [new Plugin({ props: { decorations: ({ doc }) => {
      const by = find();
      if (drawn?.doc === doc && drawn.by === by) return drawn.set;
      const links: Decoration[] = [];
      doc.descendants((node, pos, parent) => {
        if (!node.isText || parent?.type.spec.code || !node.text!.includes("[[") || node.marks.some((mark) => mark.type.name === "code" || mark.type.name === "link")) return;
        for (const match of node.text!.matchAll(NOTE_NAME)) {
          const href = by(match[1]);
          if (href) links.push(Decoration.inline(pos + match.index, pos + match.index + match[0].length, { nodeName: "a", href }));
        }
      });
      drawn = { doc, by, set: DecorationSet.create(doc, links) };
      return drawn.set;
    } } })];
  },
});
