import type { MentionItem } from "../../../shared/ts/triggerMenus";
import { displayEntryName, isMarkdown, normalizePath, noteTitle, parentPath, type Entry } from "./vault";
import type { WorkspaceMeta } from "./workspaceMeta";

/**
 * The address of one workspace file from inside another: `../Trips/Rome.md`
 * from a note in a sibling folder, `Next.md` beside it. Segments are encoded
 * so a name with a space still makes a whole Markdown link.
 */
export function noteRelativeHref(fromAbsolute: string, toAbsolute: string): string {
  const fromFolder = parentPath(normalizePath(fromAbsolute)).split("/").filter(Boolean);
  const target = normalizePath(toAbsolute).split("/").filter(Boolean);
  let common = 0;
  while (
    common < fromFolder.length && common < target.length &&
    fromFolder[common].toLowerCase() === target[common].toLowerCase()
  ) common += 1;
  const parts = [
    ...Array.from({ length: fromFolder.length - common }, () => ".."),
    ...target.slice(common),
  ];
  return parts.map((part) => encodeURIComponent(part)).join("/");
}

/**
 * What `@` offers on the desktop beyond the dates every Comet offers: the
 * workspace's own notes and other files (inserted as a Markdown link) and its
 * tags (inserted as `#tag`). A note already being written is left out.
 */
export function workspaceMentionItems(
  entries: readonly Entry[],
  metadata: WorkspaceMeta | null,
  currentPath: string,
  vault: string,
): MentionItem[] {
  const here = normalizePath(currentPath);
  const notes: MentionItem[] = [];
  // Notes first: they are what is mentioned most.
  for (const entry of [...entries].sort((a, b) => Number(isMarkdown(b.path)) - Number(isMarkdown(a.path)))) {
    if (entry.kind !== "file") continue;
    if (normalizePath(entry.path) === here) continue;
    const placed = relativeInside(entry.path, vault);
    notes.push({
      id: `doc:${entry.path}`,
      label: noteTitle(displayEntryName(entry.name)),
      hint: placed && placed.includes("/") ? placed.slice(0, placed.lastIndexOf("/")) : "In this workspace",
      href: noteRelativeHref(currentPath || `${normalizePath(vault)}/note.md`, entry.path),
    });
    if (notes.length >= 5000) break;
  }
  const tags: MentionItem[] = (metadata?.tags ?? []).map((tag) => ({
    id: `tag:${tag.id}`,
    label: `#${tag.name}`,
    hint: "Tag",
    text: `#${tag.name}`,
  }));
  return [...notes, ...tags];
}

function relativeInside(path: string, vault: string): string {
  const clean = normalizePath(path);
  const root = normalizePath(vault);
  return clean.startsWith(`${root}/`) ? clean.slice(root.length + 1) : clean;
}
