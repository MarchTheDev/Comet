/**
 * Pictures, PDFs, video and music in a note.
 *
 * All of them are written as an ordinary Markdown picture whose address is a
 * file of the workspace, so a note stays plain Markdown:
 *
 *   ![Trip|420](../Attachments/trip%201.jpg)      420 pixels wide
 *   ![Report](report.pdf#page=2-5,8)              only these pages
 *   ![Song](song.mp3#min)                         the player folded to one line
 *   ![Plan](Plan.flowchart)                       a document of the workspace, drawn in the note
 *
 * What is shown is decided by the ending of the file's name.
 */
export type NoteMediaKind = "image" | "pdf" | "video" | "audio";

export const MEDIA_EXTENSIONS: Record<NoteMediaKind, string[]> = {
  image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif"],
  pdf: ["pdf"],
  video: ["mp4", "webm", "m4v", "mov", "ogv"],
  audio: ["mp3", "wav", "ogg", "opus", "m4a", "aac", "flac", "weba"],
};

/** What a file is shown as inside a note, or null when it can only be linked to. */
export function mediaKind(path: string): NoteMediaKind | null {
  const extension = /\.([a-z0-9]+)$/i.exec(path.replace(/[?#].*$/, ""))?.[1].toLowerCase() ?? "";
  return (Object.keys(MEDIA_EXTENSIONS) as NoteMediaKind[]).find((kind) => MEDIA_EXTENSIONS[kind].includes(extension)) ?? null;
}

/**
 * The documents of a workspace a note can hold as it holds a picture, written
 * the same way (`![Plan](Plan.flowchart)`). They are shown for looking only
 * (documentView.ts); the file stays where it is.
 */
export type DocumentKind = "flowchart" | "mindmap" | "board" | "todo" | "sheet" | "note";
const DOCUMENT_EXTENSIONS: Record<string, DocumentKind> = {
  flowchart: "flowchart", mindmap: "mindmap", edgeless: "board", canva: "board", "comet-whiteboard": "board", "comet-todo": "todo",
  xlsx: "sheet", xlsm: "sheet", ods: "sheet", md: "note", markdown: "note",
};
export const documentKind = (path: string): DocumentKind | null => DOCUMENT_EXTENSIONS[/\.([a-z0-9-]+)$/i.exec(path.replace(/[?#].*$/, ""))?.[1].toLowerCase() ?? ""] ?? null;
/** What a file can be shown as in a note at all. */
export const shownKind = (path: string): NoteMediaKind | DocumentKind | null => mediaKind(path) ?? documentKind(path);

export interface NoteMedia {
  /** The address without what follows the `#`. */
  file: string;
  /** The pages as they are written ("2-5,8"), or "" for the whole document. */
  pages: string;
  folded: boolean;
  label: string;
  /** Null: as wide as it is, up to the width of the note. */
  width: number | null;
}

export function readMedia(src: string, alt: string): NoteMedia {
  // The pictures kept inside a note are long: nothing is looked for in them.
  const hash = src.startsWith("data:") ? -1 : src.indexOf("#");
  const parts = hash < 0 ? [] : src.slice(hash + 1).split("&");
  const sized = /^(.*)\|(\d{2,4})$/s.exec(alt);
  return {
    file: hash < 0 ? src : src.slice(0, hash),
    pages: parts.find((part) => part.startsWith("page="))?.slice(5) ?? "",
    folded: parts.includes("min"),
    label: sized ? sized[1] : alt,
    width: sized ? Number(sized[2]) : null,
  };
}

export function writeMedia(media: NoteMedia): { src: string; alt: string } {
  const after = [media.pages && `page=${media.pages}`, media.folded && "min"].filter(Boolean).join("&");
  return { src: media.file + (after ? `#${after}` : ""), alt: media.label + (media.width ? `|${Math.round(media.width)}` : "") };
}

/** The pages "2-5, 8" stands for, in order and inside the document; every page when nothing usable is written. */
export function pageNumbers(written: string, total: number): number[] {
  const wanted = new Set<number>();
  for (const part of written.split(",")) {
    const range = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(part);
    if (!range) continue;
    const from = Number(range[1]), to = Number(range[2] ?? range[1]);
    for (let page = Math.max(1, Math.min(from, to)); page <= Math.min(total, Math.max(from, to)); page++) wanted.add(page);
  }
  return wanted.size ? [...wanted].sort((a, b) => a - b) : Array.from({ length: total }, (_, index) => index + 1);
}

/** Pages written the short way: 2, 3, 4, 8 as "2-4,8". */
export function writePages(pages: number[]): string {
  const runs: number[][] = [];
  for (const page of pages) {
    const last = runs[runs.length - 1];
    if (last && last[1] === page - 1) last[1] = page; else runs.push([page, page]);
  }
  return runs.map(([from, to]) => from === to ? `${from}` : `${from}-${to}`).join(",");
}

/**
 * What is put in a note from elsewhere belongs to the note, not to the lists of
 * the workspace: it is kept in Comet's own folder, which no list shows and the
 * sync carries. Each file has a folder of its own, so two devices that both add
 * an `image.png` never write the same file.
 */
const NOTE_FILES = ".comet/files";
export const newNoteFileFolder = (): string => `${NOTE_FILES}/${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;
/** The place of such a file in the workspace, from any path or decoded address to it; null for every other file. An address holds also after its note was moved, however many `../` it starts with. */
export const noteFilePlace = (path: string): string | null => /(?:^|[\\/])(\.comet[\\/]files[\\/][^\\/]+[\\/][^\\/]+)$/.exec(path)?.[1].replace(/\\/g, "/") ?? null;
