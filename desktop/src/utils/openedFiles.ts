import { normalizePath } from "./vault";

/**
 * Files opened from outside Comet: a double-click in the file manager on a
 * whiteboard or a to-do board, "Open with", or a path on the command line.
 */

/** Windows does not tell "Notes" from "notes"; paths there are compared without regard to case. */
const windowsPath = (path: string): boolean => /^[a-zA-Z]:[\\/]/.test(path) || /^[\\/]{2}[^\\/]/.test(path);

/** A path in the one form used for comparing: forward slashes, no trailing slash, lower case on Windows. */
export function comparablePath(path: string): string {
  const normal = normalizePath(path.trim());
  return windowsPath(path.trim()) ? normal.toLowerCase() : normal;
}

/** Whether two paths name the same file. */
export function samePath(a: string, b: string): boolean {
  return comparablePath(a) === comparablePath(b);
}

/**
 * The workspace a file belongs to: the one whose folder contains it. When one
 * workspace lies inside another, the innermost wins. "" when the file is in
 * none of them.
 */
export function workspaceOfFile(file: string, workspaces: readonly string[]): string {
  const target = comparablePath(file);
  let best = "";
  for (const workspace of workspaces) {
    const root = comparablePath(workspace);
    if (!root || root.includes("://")) continue;
    if (target.startsWith(`${root}/`) && root.length > comparablePath(best).length) best = workspace;
  }
  return best;
}

/** The folder a file is in, in the form it was given. */
export function folderOfFile(file: string): string {
  const at = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return at > 0 ? file.slice(0, at) : "";
}
