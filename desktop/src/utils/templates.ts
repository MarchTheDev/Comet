import { readNote } from "./vaultBridge";
import { isMarkdown, noteTitle, relativePath, type Entry } from "./vault";

export const TEMPLATE_FOLDER = "Templates";

/**
 * Whether a place is a template.
 *
 * Templates are ordinary notes, saved in the workspace's own `Templates`
 * folder so they sync and edit like any note — but they are the Templates
 * box's notes, not files on the shelf: the workspace lists them nowhere else,
 * which is what keeps a folder of starting points out of the way of the work.
 */
export function isTemplatePath(vault: string, path: string): boolean {
  const place = relativePath(path, vault);
  return place === TEMPLATE_FOLDER || place.startsWith(`${TEMPLATE_FOLDER}/`);
}

/** Templates are ordinary notes in the workspace's Templates folder, so they sync and edit like any note. */
export function templateItems(vault: string, entries: readonly Entry[]) {
  return entries
    .filter((entry) => isMarkdown(entry.path) && relativePath(entry.path, vault).startsWith(`${TEMPLATE_FOLDER}/`))
    .map((entry) => ({ label: noteTitle(entry.name), load: () => readNote(vault, entry.path) }));
}
