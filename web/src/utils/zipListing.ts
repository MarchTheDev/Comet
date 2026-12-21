/** One thing inside a compressed folder. */
export interface ArchiveEntry {
  /** Its place inside the archive, with forward slashes: "Photos/2024/a.jpg". */
  path: string;
  folder: boolean;
  /** Size once unpacked, in bytes. */
  size: number;
}

export interface ArchiveListing {
  entries: ArchiveEntry[];
  /** How many things the archive says it holds; more than `entries` when the list was cut short. */
  total: number;
  /** Size of everything once unpacked, in bytes. */
  unpacked: number;
}

/** Reads bytes `start` (included) to `end` (not included) of the archive. */
export type ByteReader = (start: number, end: number) => Promise<Uint8Array>;

const END_RECORD = 0x06054b50;
const FILE_RECORD = 0x02014b50;
const LISTED_AT_MOST = 5000;
const DIRECTORY_AT_MOST = 16 * 1024 * 1024;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Names in old ZIP files are not UTF-8; each byte is shown as the character with that number. */
function decodeName(bytes: Uint8Array, utf8: boolean): string {
  if (utf8) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      /* fall through: the flag was wrong */
    }
  } else {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      /* not UTF-8 after all */
    }
  }
  let name = "";
  for (const byte of bytes) name += String.fromCharCode(byte);
  return name;
}

/**
 * The list of what is inside a ZIP file, read from the index at its end.
 * Nothing is unpacked and no file contents are read.
 *
 * Throws an Error with a message fit to show when the file is not a ZIP file
 * that can be listed.
 */
export async function listZip(read: ByteReader, size: number): Promise<ArchiveListing> {
  if (size < 22) throw new Error("This is not a ZIP file.");
  // The closing record sits at the very end, after an optional comment of up to 65,535 bytes.
  const tailStart = Math.max(0, size - (22 + 65535));
  const tail = await read(tailStart, size);
  const tailView = view(tail);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (tailView.getUint32(i, true) === END_RECORD) { at = i; break; }
  }
  if (at < 0) throw new Error("This is not a ZIP file, or it is damaged.");
  const count = tailView.getUint16(at + 10, true);
  const directorySize = tailView.getUint32(at + 12, true);
  const directoryStart = tailView.getUint32(at + 16, true);
  if (count === 0xffff || directorySize === 0xffffffff || directoryStart === 0xffffffff) {
    throw new Error("This ZIP file is in the large (ZIP64) format, which Comet cannot list yet.");
  }
  if (directoryStart + directorySize > size) throw new Error("This ZIP file is damaged: its index points outside the file.");
  if (directorySize > DIRECTORY_AT_MOST) throw new Error("This ZIP file holds too many things to list here.");

  const directory = directoryStart >= tailStart
    ? tail.subarray(directoryStart - tailStart, directoryStart - tailStart + directorySize)
    : await read(directoryStart, directoryStart + directorySize);
  const data = view(directory);
  const entries: ArchiveEntry[] = [];
  let unpacked = 0;
  let offset = 0;
  let seen = 0;
  while (offset + 46 <= directory.length && seen < count) {
    if (data.getUint32(offset, true) !== FILE_RECORD) break;
    const flags = data.getUint16(offset + 8, true);
    const fileSize = data.getUint32(offset + 24, true);
    const nameLength = data.getUint16(offset + 28, true);
    const extraLength = data.getUint16(offset + 30, true);
    const commentLength = data.getUint16(offset + 32, true);
    if (offset + 46 + nameLength > directory.length) break;
    const raw = decodeName(directory.subarray(offset + 46, offset + 46 + nameLength), (flags & 0x800) !== 0);
    const folder = raw.endsWith("/") || raw.endsWith("\\");
    const path = raw.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    seen += 1;
    if (!folder && fileSize !== 0xffffffff) unpacked += fileSize;
    if (path && entries.length < LISTED_AT_MOST) entries.push({ path, folder, size: folder || fileSize === 0xffffffff ? 0 : fileSize });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return { entries, total: Math.max(count, seen), unpacked };
}

export interface ArchiveRow extends ArchiveEntry {
  name: string;
  depth: number;
}

/**
 * The entries as rows of a folder tree: folders first, then files, by name,
 * each under its folder. Folders the archive only implies ("a/b.txt" with no
 * "a/" of its own) are added.
 */
export function archiveRows(entries: readonly ArchiveEntry[]): ArchiveRow[] {
  const known = new Map<string, ArchiveEntry>();
  for (const entry of entries) {
    const parts = entry.path.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      const folder = parts.slice(0, i).join("/");
      if (!known.has(folder)) known.set(folder, { path: folder, folder: true, size: 0 });
    }
    if (!known.has(entry.path) || !entry.folder) known.set(entry.path, entry);
  }
  const children = new Map<string, ArchiveEntry[]>();
  for (const entry of known.values()) {
    const parent = entry.path.includes("/") ? entry.path.slice(0, entry.path.lastIndexOf("/")) : "";
    const list = children.get(parent);
    if (list) list.push(entry);
    else children.set(parent, [entry]);
  }
  const rows: ArchiveRow[] = [];
  const walk = (parent: string, depth: number) => {
    const list = (children.get(parent) ?? []).sort((a, b) => Number(b.folder) - Number(a.folder) || a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" }));
    for (const entry of list) {
      rows.push({ ...entry, name: entry.path.slice(entry.path.lastIndexOf("/") + 1), depth });
      if (entry.folder) walk(entry.path, depth + 1);
    }
  };
  walk("", 0);
  return rows;
}

/** "3.4 MB", "812 KB", "5 bytes". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")} ${units[unit]}`;
}
