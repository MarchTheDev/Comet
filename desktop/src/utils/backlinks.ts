import { graphEdges } from "./graph";
import { fileName, isMarkdown, normalizePath, noteTitle, type Entry } from "./vault";
import { readNote, searchVault } from "./vaultBridge";

export interface Backlink { path: string; line: string }

/** What the link stands in, without its Markdown marks. */
const plain = (line: string) => line.replace(/\\([[\]])/g, "$1")
  .replace(/!?\[([^\]]*)]\((?:[^()]|\([^()]*\))*\)/g, "$1").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)]]/g, "$1")
  .replace(/<[^>]+>/g, "").replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]]\s+)?/, "").replace(/[*_~`]+/g, "").trim();

/**
 * The notes that link to this one. The workspace search narrows it down to the
 * notes that name it, so only those are read, however large the workspace is.
 */
export async function findBacklinks(vault: string, path: string, entries: Entry[]): Promise<Backlink[]> {
  const title = noteTitle(fileName(path)), names = [...new Set([title, encodeURIComponent(title), encodeURIComponent(title).replace(/\(/g, "%28").replace(/\)/g, "%29")])];
  const hits = new Set((await Promise.all(names.map((name) => searchVault(vault, name)))).flat().map((hit) => normalizePath(hit.path)));
  const named = entries.filter((entry) => entry.kind === "file" && isMarkdown(entry.path) && entry.path !== path && hits.has(normalizePath(entry.path)));
  const contents: Record<string, string> = {};
  await Promise.all(named.map(async (entry) => { try { contents[entry.path] = await readNote(vault, entry.path); } catch { /* gone or unreadable: it links to nothing */ } }));
  return graphEdges(vault, entries, contents)
    .filter((edge) => edge.kind === "link" && edge.to === path)
    .map(({ from }) => ({ path: from, line: plain(contents[from].split("\n").find((line) => /\]\(|\[\\?\[/.test(line) && names.some((name) => line.toLowerCase().includes(name.toLowerCase()))) ?? "").slice(0, 240) }))
    .sort((a, b) => fileName(a.path).localeCompare(fileName(b.path), undefined, { numeric: true }));
}
