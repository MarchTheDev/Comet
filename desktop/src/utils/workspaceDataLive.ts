/**
 * The one keeper of travelling workspace data for the running app: it reads
 * and writes the files in `.comet` through the same door as every other file,
 * and listens to the stores for changes made here.
 */
import { dataBus } from "./dataBus";
import { readAppFiles, writeAppFile } from "./vaultBridge";
import { createWorkspaceData } from "./workspaceData";

let wrote: (vault: string) => void = () => undefined;
/** Who to tell when a file was written (the sync, so it is sent soon). */
export function onWorkspaceDataWritten(listener: (vault: string) => void): void { wrote = listener; }

export const workspaceData = createWorkspaceData({
  read: (vault, names) => readAppFiles(vault, names),
  write: (vault, name, text, exists) => writeAppFile(vault, name, text, exists),
  now: () => Date.now(),
  store: () => { try { return typeof window === "undefined" ? undefined : window.localStorage; } catch { return undefined; } },
}, {
  wrote: (vault) => wrote(vault),
  arrived: (kind, vault) => dataBus.arrived(kind, vault),
});
dataBus.onTouched((kind, vault) => workspaceData.touched(kind, vault));
