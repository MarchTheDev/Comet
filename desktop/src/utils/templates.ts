import { readNote } from "./vaultBridge";
import { isMarkdown, noteTitle, relativePath, type Entry } from "./vault";

export const TEMPLATE_FOLDER = "Templates";

/** Templates are ordinary notes in the workspace's Templates folder, so they sync and edit like any note. */
export function templateItems(vault: string, entries: readonly Entry[]) {
  return entries
    .filter((entry) => isMarkdown(entry.path) && relativePath(entry.path, vault).startsWith(`${TEMPLATE_FOLDER}/`))
    .map((entry) => ({ label: noteTitle(entry.name), load: () => readNote(vault, entry.path) }));
}
