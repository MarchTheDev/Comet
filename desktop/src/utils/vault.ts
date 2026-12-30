import { noteFilePlace } from "../../../shared/ts/noteMedia";

export interface Entry {
  name: string;
  path: string;
  kind: "folder" | "file";
  /** When it last changed on disk, in milliseconds. Missing where it is not known. */
  modified?: number;
}

export interface TreeNode extends Entry {
  children: TreeNode[];
}

export interface SearchHit {
  path: string;
  name: string;
  snippet: string;
}

/** Paths from Tauri can use either separator, depending on the OS. */
export function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

export function fileName(path: string): string {
  return normalizePath(path).split("/").pop() || path;
}

export function parentPath(path: string): string {
  const normalized = normalizePath(path);
  const parent = normalized.slice(0, Math.max(0, normalized.lastIndexOf("/")));
  return path.includes("\\") && !path.includes("/") ? parent.replace(/\//g, "\\") : parent;
}

export function joinPath(folder: string, name: string): string {
  const separator = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return `${folder.replace(/[\\/]+$/, "")}${separator}${name}`;
}

export function relativePath(path: string, vault: string): string {
  const normalized = normalizePath(path);
  const root = normalizePath(vault);
  return normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : fileName(path);
}

export function isMarkdown(path: string): boolean {
  return /\.(?:md|markdown)$/i.test(path);
}

/** A friendly label while the actual filename remains unchanged on disk. */
export function noteTitle(name: string): string {
  return name.replace(/\.(?:md|markdown)$/i, "");
}

/** Special Comet document & web shortcut extensions remain on disk, but are not useful labels. */
export function displayEntryName(name: string): string {
  return name.replace(/\.(?:comet-todo|comet-whiteboard|canva|edgeless|mindmap|flowchart|url)$/i, "");
}

/**
 * Keep special document/shortcut extensions (`.url`, `.comet-todo`, `.edgeless`)
 * intact when renaming titles so editing a saved video/board title never breaks its format,
 * and keep an existing file's extension when no new extension was typed.
 */
export function preserveRenamedExtension(originalName: string, nextInput: string): string {
  const trimmed = nextInput.trim();
  if (!trimmed) return trimmed;
  const specialMatch = /\.(?:comet-todo|comet-whiteboard|canva|edgeless|mindmap|flowchart|url)$/i.exec(originalName);
  if (specialMatch) {
    // An edgeless file keeps its own ending — including the older `.canva`
    // and `.comet-whiteboard` names, which a rename finishes converting.
    const suffix = /\.(?:comet-whiteboard|canva)$/i.test(specialMatch[0]) ? ".edgeless" : specialMatch[0];
    if (trimmed.toLowerCase().endsWith(suffix.toLowerCase())) return trimmed;
    return `${trimmed}${suffix}`;
  }
  const dot = originalName.lastIndexOf(".");
  if (dot > 0) {
    const origExt = originalName.slice(dot);
    if (!/\.[a-zA-Z0-9]{1,16}$/.test(trimmed)) {
      return `${trimmed}${origExt}`;
    }
  }
  return trimmed;
}

export function isPathInside(path: string, parent: string): boolean {
  if (!path || !parent) return false;
  const normalized = normalizePath(path);
  const root = normalizePath(parent);
  if (normalized.split("/").includes("..") || root.split("/").includes("..")) return false;
  return normalized === root || normalized.startsWith(`${root}/`);
}

/** Update an open note's path when its containing folder is renamed. */
export function remapPath(path: string, from: string, to: string): string {
  if (!isPathInside(path, from)) return path;
  const suffix = normalizePath(path).slice(normalizePath(from).length);
  const next = `${normalizePath(to)}${suffix}`;
  return path.includes("\\") && !path.includes("/") ? next.replace(/\//g, "\\") : next;
}

/** Resolve a relative Markdown image without allowing it to escape the vault. */
export function resolveVaultAsset(vault: string, notePath: string, source: string): string | null {
  const root = normalizePath(vault);
  const note = normalizePath(notePath);
  if (!note.startsWith(`${root}/`) || !source || /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(source)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(source).replace(/\\/g, "/");
  } catch {
    return null;
  }
  if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(decoded)) return null;
  const rootDepth = root.split("/").length, own = noteFilePlace(decoded);
  const parts = (own ? root : parentPath(note)).split("/");
  for (const part of (own ?? decoded).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length <= rootDepth) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  const resolved = parts.join("/");
  if (!resolved.startsWith(`${root}/`)) return null;
  return notePath.includes("\\") && !notePath.includes("/") ? resolved.replace(/\//g, "\\") : resolved;
}

/** Build the tree in two passes so it doesn't depend on the order returned by the OS. */
export function buildTree(entries: Entry[], vault: string): TreeNode[] {
  const root = normalizePath(vault);
  const nodes = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];

  for (const entry of entries) {
    const path = normalizePath(entry.path);
    if (!path.startsWith(`${root}/`)) continue;
    nodes.set(path, { ...entry, children: [] });
  }

  for (const [path, node] of nodes) {
    const parent = path.slice(0, path.lastIndexOf("/"));
    const parentNode = nodes.get(parent);
    if (parentNode?.kind === "folder") parentNode.children.push(node);
    else roots.push(node);
  }

  const sort = (items: TreeNode[]) => {
    items.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });
    items.forEach((item) => sort(item.children));
  };
  sort(roots);
  return roots;
}

const UNTITLED = /(?:^|[\\/])Untitled(?: \d+)?\.md$/;
/** A note that was made without being asked for a name, and has not been given one yet. */
export const isUntitled = (path: string): boolean => UNTITLED.test(path);

/** A file name (without its ending) from words someone wrote, or "" when nothing usable is left. */
export function nameFromText(text: string): string {
  const line = text.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").replace(/^[\s.]+/, "");
  const name = [...line].slice(0, 60).join("").replace(/[\s.]+$/, "");
  // Windows keeps these names for devices.
  return /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `${name} note` : name;
}

/** `folder/stem.md`, or `folder/stem 2.md` and on when that is taken. Case is ignored, as it is on Windows and macOS. */
export function freePath(folder: string, stem: string, extension: string, entries: Entry[]): string {
  const taken = new Set(entries.map((entry) => normalizePath(entry.path).toLowerCase()));
  for (let n = 1; ; n++) {
    const path = joinPath(folder, `${stem}${n > 1 ? ` ${n}` : ""}${extension}`);
    if (!taken.has(normalizePath(path).toLowerCase())) return path;
  }
}

/** The same for a file of any kind: `photo.jpg`, or `photo 2.jpg`. */
export function freeFilePath(folder: string, name: string, entries: Entry[]): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? freePath(folder, name.slice(0, dot), name.slice(dot), entries) : freePath(folder, name, "", entries);
}

export function validEntryName(value: string, kind: "note" | "folder" | "file"): { name: string; error: string } {
  const name = value.trim();
  if (!name) return { name: "", error: `Enter a ${kind} name.` };
  if (name === "." || name === ".." || /[\\/:*?"<>|\u0000-\u001f]/.test(name)) {
    return { name: "", error: "Use a name without slashes or special file characters." };
  }
  // A name without an extension defaults to Markdown; an explicit extension is preserved.
  return { name: kind === "note" && !/\.[^.]+$/.test(name) ? `${name}.md` : name, error: "" };
}
