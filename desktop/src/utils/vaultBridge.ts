import { editableTextError } from "./textSafety";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { sampleVault, SAMPLE_ROOT } from "./sampleVault";
import { conflictCopyPath } from "../../../shared/ts/lanSync";
import { fileName, joinPath, type Entry, type SearchHit } from "./vault";

export const desktopAvailable = isTauri();
export const isSamplePath = (path: string) => path === SAMPLE_ROOT || path.startsWith(`${SAMPLE_ROOT}/`);

/** Comet's own folder at the top of a workspace (`.comet`): data that travels with the workspace but is not one of its files. */
export const APP_FOLDER = ".comet";
export function isAppData(vault: string, path: string): boolean {
  const root = vault.replace(/[\\/]+$/, "");
  if (!path.startsWith(root)) return false;
  const rest = path.slice(root.length).replace(/^[\\/]+/, "");
  return rest === APP_FOLDER || rest.startsWith(`${APP_FOLDER}/`) || rest.startsWith(`${APP_FOLDER}\\`);
}

export async function listVault(path: string): Promise<Entry[]> {
  const entries = isSamplePath(path) ? sampleVault.list() : await invoke<Entry[]>("list_vault", { path });
  return entries.filter((entry) => !isAppData(path, entry.path));
}

/** Read one of Comet's own files in a workspace. Null when it has not been made yet. */
export async function readAppFile(vault: string, name: string): Promise<string | null> {
  const path = joinPath(joinPath(vault, APP_FOLDER), name);
  const all = isSamplePath(vault) ? sampleVault.list() : await invoke<Entry[]>("list_vault", { path: vault });
  if (!all.some((entry) => entry.kind === "file" && entry.path === path)) return null;
  return readNote(vault, path);
}
/** Read several of Comet's own files in a workspace at once, looking at the folder only one time. Null for a file that has not been made yet. */
export async function readAppFiles(vault: string, names: readonly string[]): Promise<Record<string, string | null>> {
  const all = isSamplePath(vault) ? sampleVault.list() : await invoke<Entry[]>("list_vault", { path: vault });
  const present = new Set(all.filter((entry) => entry.kind === "file").map((entry) => entry.path));
  const result: Record<string, string | null> = {};
  for (const name of names) {
    const path = joinPath(joinPath(vault, APP_FOLDER), name);
    result[name] = present.has(path) ? await readNote(vault, path) : null;
  }
  return result;
}
/** Write one of Comet's own files in a workspace, making it the first time. */
export async function writeAppFile(vault: string, name: string, content: string, exists: boolean): Promise<void> {
  const path = joinPath(joinPath(vault, APP_FOLDER), name);
  if (exists) await writeNote(vault, path, content);
  else await createNote(vault, path, content);
}

export async function readNote(vault: string, path: string): Promise<string> {
  return isSamplePath(vault) ? sampleVault.read(path) : invoke<string>("read_note", { vault, path });
}

export async function writeNote(vault: string, path: string, content: string): Promise<void> {
  const error = editableTextError(content);
  if (error) throw new Error(error);
  if (isSamplePath(vault)) sampleVault.write(path, content);
  else await invoke("write_note", { vault, path, content });
  if (onDisk.has(path)) onDisk.set(path, content);
  writtenListeners.forEach((listener) => listener(path, content));
}

/** What the files open for writing held when Comet last read or wrote them. Two can be open; a few more, for the ones just left. */
const onDisk = new Map<string, string>();
export function noteOnDisk(path: string, content: string): void {
  onDisk.delete(path);
  onDisk.set(path, content);
  if (onDisk.size > 6) onDisk.delete(onDisk.keys().next().value!);
}

/**
 * Save an open file. When another program changed it since Comet read it, that
 * version is first kept beside it. Returns the place of that copy.
 */
export async function saveNote(vault: string, path: string, content: string): Promise<string | null> {
  const known = onDisk.get(path);
  let copy: string | null = null;
  if (known !== undefined) {
    const now = await readNote(vault, path).catch(() => known);
    if (now !== known && now !== content) {
      copy = conflictCopyPath(path, new Date(), "outside Comet");
      await createNote(vault, copy, now);
      noteOnDisk(path, now);
    }
  }
  await writeNote(vault, path, content);
  return copy;
}

/** Told after every file Comet saves, so that another place showing the same file, or the links to it, can follow. */
const writtenListeners = new Set<(path: string, content: string) => void>();
export function onNoteWritten(listener: (path: string, content: string) => void): () => void {
  writtenListeners.add(listener);
  return () => { writtenListeners.delete(listener); };
}

export async function createNote(vault: string, path: string, content: string): Promise<void> {
  if (isSamplePath(vault)) sampleVault.createNote(path, content);
  else await invoke("create_note", { vault, path, content });
}

export async function createFolder(vault: string, path: string): Promise<void> {
  if (isSamplePath(vault)) sampleVault.createFolder(path);
  else await invoke("create_dir", { vault, path });
}

export async function restoreVaultAccess(path: string): Promise<void> {
  if (!isSamplePath(path)) await invoke("restore_vault_access", { path });
}

export async function renameEntry(vault: string, path: string, destination: string): Promise<void> {
  if (isSamplePath(vault)) sampleVault.rename(path, destination);
  else await invoke("rename_entry", { vault, path, newName: fileName(destination) });
  const held = onDisk.get(path);
  if (held !== undefined) { onDisk.delete(path); onDisk.set(destination, held); }
}

export async function moveEntry(vault: string, path: string, folder: string): Promise<string> {
  return isSamplePath(vault) ? sampleVault.move(path, folder) : invoke<string>("move_entry", { vault, path, folder });
}

export async function importFile(vault: string, src: string, dest: string, name = fileName(src)): Promise<void> {
  if (isSamplePath(vault)) throw new Error("Use the browser file picker to add files to the sample.");
  await invoke("copy_asset", { vault, src, dest: joinPath(dest, name) });
}

export async function deleteEntry(vault: string, path: string): Promise<void> {
  if (isSamplePath(vault)) sampleVault.remove(path);
  else await invoke("delete_entry", { vault, path });
}

export async function searchVault(vault: string, query: string): Promise<SearchHit[]> {
  return isSamplePath(vault) ? sampleVault.search(query) : invoke<SearchHit[]>("search_vault", { vault, query });
}
