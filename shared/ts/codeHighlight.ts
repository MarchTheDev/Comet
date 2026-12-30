/** The words that code is coloured by. Its own piece of the app, loaded by codeBlocks.ts when a note first has code in a language. */
import type {} from "highlight.js";
import hljs from "highlight.js/lib/common";
import dart from "highlight.js/lib/languages/dart";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import haskell from "highlight.js/lib/languages/haskell";
import latex from "highlight.js/lib/languages/latex";
import powershell from "highlight.js/lib/languages/powershell";
import scala from "highlight.js/lib/languages/scala";

for (const [name, language] of Object.entries({ dart, dockerfile, haskell, latex, powershell, scala })) hljs.registerLanguage(name, language);

/** What a piece of code is, in the few colours there are. */
const KINDS: Record<string, string[]> = {
  keyword: ["keyword", "selector-tag", "template-tag", "literal", "operator"],
  string: ["string", "regexp", "symbol", "char", "link", "addition", "code"],
  number: ["number", "variable.constant_"],
  comment: ["comment", "quote"],
  title: ["title", "section", "name", "selector-class", "selector-id"],
  type: ["type", "built_in", "class", "title.class_", "selector-pseudo", "selector-attr"],
  attr: ["attr", "attribute", "property", "variable", "template-variable", "meta", "bullet"],
  deletion: ["deletion"],
};
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([kind, names]) => names.map((name) => [name, kind] as const)));

/** The coloured pieces of a text: from, to, and which colour. Empty for a language nobody taught it. */
export function colorCode(code: string, language: string): Array<[from: number, to: number, kind: string]> {
  const name = language === "math" ? "latex" : language;
  if (!hljs.getLanguage(name)) return [];
  const out: Array<[number, number, string]> = [], open: string[] = [];
  let at = 0;
  for (const [piece, names] of hljs.highlight(code, { language: name, ignoreIllegals: true }).value.matchAll(/<span class="([^"]*)">|<\/span>|&[#\w]+;|[^<&]+/g)) {
    if (names !== undefined) {
      const [first, second] = names.split(" "), scope = first.replace("hljs-", "");
      open.push((second && KIND_OF.get(`${scope}.${second}`)) || KIND_OF.get(scope) || "");
    } else if (piece === "</span>") open.pop();
    else {
      // A sign written as `&lt;` is one letter.
      const to = at + (piece[0] === "&" ? 1 : piece.length), kind = open[open.length - 1];
      if (kind) out.push([at, to, kind]);
      at = to;
    }
  }
  return out;
}
