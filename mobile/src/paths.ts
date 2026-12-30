/**
 * Names and places of files, as Comet Mobile shows them.
 *
 * In the app a workspace is known by its folder's name, and a file by its
 * place inside the workspace ("" for the workspace itself, "Trips/Rome.md").
 * Where the workspace is on the device is the system's business (and on an
 * iPhone it can change), so it is joined on only when the device is asked.
 */

export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const extensionOf = (path: string) => { const name = nameOf(path), dot = name.lastIndexOf("."); return dot > 0 ? name.slice(dot + 1).toLowerCase() : ""; };
/** The name without its ending, which is how a note is titled. */
export const titleOf = (path: string) => { const name = nameOf(path), dot = name.lastIndexOf("."); return dot > 0 ? name.slice(0, dot) : name; };
/**
 * The address of one workspace file from inside another ("../Trips/Rome.md"
 * from a sibling folder, "Next.md" beside it), for a Markdown link in a note.
 */
export function noteRelativeHref(fromPath: string, toPath: string): string {
  const fromFolder = parentOf(fromPath).split("/").filter(Boolean);
  const target = toPath.split("/").filter(Boolean);
  let common = 0;
  while (common < fromFolder.length && common < target.length && fromFolder[common].toLowerCase() === target[common].toLowerCase()) common += 1;
  const parts = [...Array.from({ length: fromFolder.length - common }, () => ".."), ...target.slice(common)];
  return parts.map((part) => encodeURIComponent(part)).join("/");
}

/** Is `path` this folder or something in it? */
export const isWithin = (path: string, folder: string) => folder === "" || path === folder || path.startsWith(`${folder}/`);

/**
 * Templates are ordinary notes in the workspace's own folder of this name, so they sync and are written like any note.
 * As in the desktop app they have a place of their own, and are not among the files anywhere else.
 */
export const TEMPLATES = "Templates";
export const isTemplate = (path: string) => isWithin(path, TEMPLATES);

export type FileKind = "note" | "text" | "image" | "todo" | "whiteboard" | "spreadsheet" | "pdf" | "video" | "audio" | "mindmap" | "flowchart" | "other";
const SPREADSHEETS = new Set(["xlsx", "xlsm", "ods", "xls"]);
const TEXT = new Set(["txt", "text", "log", "csv", "tsv", "json", "xml", "yaml", "yml", "toml", "ini", "html", "htm", "css", "js", "ts", "py", "rs", "sh", "sql", "tex"]);
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "heic", "heif", "svg"]);
const VIDEOS = new Set(["mp4", "m4v", "mov", "webm", "mkv", "avi", "3gp", "ogv", "mpg", "mpeg"]);
const SOUNDS = new Set(["mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "aif", "aiff"]);
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif", svg: "image/svg+xml", heic: "image/heic", heif: "image/heif",
  pdf: "application/pdf", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", ogv: "video/ogg", "3gp": "video/3gpp", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg" };

export function fileKind(path: string): FileKind {
  const extension = extensionOf(path);
  if (extension === "md" || extension === "markdown") return "note";
  if (TEXT.has(extension)) return "text";
  if (IMAGES.has(extension)) return "image";
  if (extension === "comet-todo") return "todo";
  if (extension === "edgeless" || extension === "canva" || extension === "comet-whiteboard") return "whiteboard";
  if (SPREADSHEETS.has(extension)) return "spreadsheet";
  if (extension === "pdf") return "pdf";
  if (extension === "mindmap") return "mindmap";
  if (extension === "flowchart") return "flowchart";
  if (VIDEOS.has(extension)) return "video";
  if (SOUNDS.has(extension)) return "audio";
  return "other";
}
/** The name a file is shown under. Comet's own kinds are told apart by their icon and the line below the name, so their ending is left out; every other file keeps it. */
export const shownTitle = (path: string) => { const kind = fileKind(path); return kind === "note" || kind === "todo" || kind === "whiteboard" || kind === "mindmap" || kind === "flowchart" ? titleOf(path) : nameOf(path); };
export const mediaType = (path: string) => TYPES[extensionOf(path)] ?? "application/octet-stream";
/** What kind of file this is, in words. */
export function kindLabel(path: string): string {
  const kind = fileKind(path), extension = extensionOf(path);
  if (kind === "note") return "Note";
  if (kind === "text") return "Text file";
  if (kind === "image") return "Image";
  if (kind === "todo") return "To-do board";
  if (kind === "whiteboard") return "Edgeless";
  if (kind === "spreadsheet") return "Spreadsheet";
  if (kind === "pdf") return "PDF document";
  if (kind === "mindmap") return "Mind map";
  if (kind === "flowchart") return "Flowchart";
  if (kind === "video") return "Video";
  if (kind === "audio") return "Audio";
  return extension ? `${extension.toUpperCase()} file` : "File";
}

/**
 * Why a name can't be used, or "" when it can. A name has to be one that can
 * exist on Windows, Linux and macOS alike, or the file could not be synced to
 * a computer. The device checks the same again (files.rs).
 */
export function nameProblem(name: string): string {
  if (!name.trim()) return "Give it a name.";
  if (name.length > 200) return "That name is too long.";
  if (name.startsWith(".")) return "A name can't start with a dot.";
  if (name !== name.trim() || name.endsWith(".")) return "A name can't start with a space, or end with a space or a dot.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f/\\:*?"<>|]/.test(name)) return "A name can't contain any of these: / \\ : * ? \" < > |";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name.split(".")[0])) return "Windows keeps that name for itself. Choose another.";
  return "";
}

/** A size in words: "3 KB". */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** When a file was changed, briefly: the time today, the weekday this week, else the date. */
export function whenText(then: number, now: number): string {
  if (!then) return "";
  const date = new Date(then), today = new Date(now);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000);
  if (days <= 0) return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: "long" });
  return date.toLocaleDateString(undefined, date.getFullYear() === today.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

/** A name nothing here has yet: "Untitled", then "Untitled 2", "Untitled 3". */
export function freeName(taken: readonly string[], stem: string, ending = ""): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  for (let count = 1; ; count += 1) {
    const name = `${count === 1 ? stem : `${stem} ${count}`}${ending}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}
