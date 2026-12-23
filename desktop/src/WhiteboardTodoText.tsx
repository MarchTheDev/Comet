import {
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  hasStruckText,
  insertInlineLink,
  isStrikeShortcut,
  parseInlineLinks,
  splitStruckLive,
  splitStruckText,
  toggleStruck,
} from "./utils/inlineLinks";
import { openExternalWebUrl, showSystemPath } from "./utils/linkEmbeds";
import { findSystemPaths, findWorkspacePathCandidates, pathToFileUrl, systemPath } from "./utils/systemPaths";
import { safeWebUrl } from "./utils/links";

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

/** Which character of the saved text a click on the shown text lands on. */
function textOffsetAt(shown: HTMLElement, x: number, y: number, fallback: number): number {
  const doc = document as CaretDocument;
  let node: Node | null = null;
  let offset = 0;
  try {
    if (typeof doc.caretPositionFromPoint === "function") {
      const position = doc.caretPositionFromPoint(x, y);
      if (position) {
        node = position.offsetNode;
        offset = position.offset;
      }
    } else if (typeof doc.caretRangeFromPoint === "function") {
      const range = doc.caretRangeFromPoint(x, y);
      if (range) {
        node = range.startContainer;
        offset = range.startOffset;
      }
    }
  } catch {
    return fallback;
  }
  if (!node || !shown.contains(node)) return fallback;
  const isText = node.nodeType === 3;
  const element = isText ? node.parentElement : (node as Element);
  const piece = element?.closest<HTMLElement>("[data-text-start]");
  if (!piece || !shown.contains(piece)) return fallback;
  const start = Number(piece.dataset.textStart);
  if (!Number.isFinite(start)) return fallback;
  const length = piece.textContent?.length ?? 0;
  // A link's label is shorter than what is saved for it, so stay inside the label.
  return start + (isText ? Math.min(offset, length) : offset > 0 ? length : 0);
}

export interface TodoWorkspace {
  resolve: (place: string) => string | null;
  open: (absolute: string) => void;
}

interface DressedPiece {
  text: string;
  start: number;
  workspacePath?: string;
  /** A whole path of this computer as typed (`C:\…`, `~/…`): shown in the file manager when clicked. */
  systemPath?: string;
}

/** A plain run of to-do text with any typed computer paths (`C:\Users\…`,
 * `~/Documents`) lifted out as links, as they are in a note. Bare paths are
 * dressed first, so a place inside the workspace never swallows part of one. */
function dressSystemPlaces(text: string, start: number): DressedPiece[] {
  const found = findSystemPaths(text);
  if (!found.length) return [{ text, start }];
  const pieces: DressedPiece[] = [];
  let cursor = 0;
  for (const hit of found) {
    if (hit.start < cursor) continue;
    if (hit.start > cursor) pieces.push({ text: text.slice(cursor, hit.start), start: start + cursor });
    pieces.push({ text: text.slice(hit.start, hit.end), start: start + hit.start, systemPath: hit.path });
    cursor = hit.end;
  }
  if (cursor < text.length) pieces.push({ text: text.slice(cursor), start: start + cursor });
  return pieces;
}

/** A plain run of to-do text with any typed workspace places (`folder/note.md`
 * naming a real file) lifted out as links, as they are in a note. */
function dressWorkspacePlaces(text: string, start: number, workspace: TodoWorkspace | null): DressedPiece[] {
  if (!workspace) return [{ text, start }];
  const found = findWorkspacePathCandidates(text).flatMap((candidate) => {
    const absolute = workspace.resolve(candidate.place);
    return absolute ? [{ start: candidate.start, end: candidate.end, absolute }] : [];
  });
  if (!found.length) return [{ text, start }];
  const pieces: DressedPiece[] = [];
  let cursor = 0;
  for (const hit of found) {
    if (hit.start < cursor) continue;
    if (hit.start > cursor) pieces.push({ text: text.slice(cursor, hit.start), start: start + cursor });
    pieces.push({ text: text.slice(hit.start, hit.end), start: start + hit.start, workspacePath: hit.absolute });
    cursor = hit.end;
  }
  if (cursor < text.length) pieces.push({ text: text.slice(cursor), start: start + cursor });
  return pieces;
}

/**
 * The text of one whiteboard to-do.
 *
 * It wraps to the width of its card and grows downwards, and any link in it
 * can be opened. While it is being edited it is a plain text area showing
 * exactly what is saved; otherwise the same space shows the text with its
 * links live.
 *
 * Both are stacked in one grid cell. Whichever is taller sets the height, so
 * the text area needs no measuring to fit its contents.
 */
export function WhiteboardTodoText({
  value,
  done,
  entryId,
  ariaLabel,
  placeholder,
  maxLength,
  onChange,
  onKeyDown,
  workspace,
}: {
  value: string;
  done: boolean;
  /** Empty for a card's first to-do, which is saved on the card itself. */
  entryId: string;
  ariaLabel: string;
  placeholder: string;
  maxLength: number;
  onChange: (text: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** The canvas's workspace, so typed places in the shown text are links. */
  workspace?: TodoWorkspace | null;
}) {
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const shown = useRef<HTMLDivElement>(null);
  const caretAfterChange = useRef<number | [number, number] | null>(null);
  // While typing, finished "~~words~~" are struck at once: the same text is
  // drawn under the field with the marks dimmed, and the field's own letters
  // are made see-through so only that drawing and the caret show.
  const live = editing && hasStruckText(value);

  useLayoutEffect(() => {
    const caret = caretAfterChange.current;
    if (caret === null) return;
    caretAfterChange.current = null;
    if (typeof caret === "number") input.current?.setSelectionRange(caret, caret);
    else input.current?.setSelectionRange(caret[0], caret[1]);
  }, [value]);

  const startEditing = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("a")) return;
    const field = input.current;
    if (!field) return;
    // Otherwise the press would move focus to the page and straight back out.
    event.preventDefault();
    const caret = shown.current
      ? textOffsetAt(shown.current, event.clientX, event.clientY, value.length)
      : value.length;
    field.focus({ preventScroll: true });
    field.setSelectionRange(caret, caret);
  };

  // Pasting an address over selected words links those words, as it does in a text box.
  const linkSelection = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const from = field.selectionStart;
    const to = field.selectionEnd;
    if (from === to) return;
    const pasted = event.clipboardData.getData("text/plain").trim();
    if (!/^https?:\/\/\S+$/i.test(pasted)) return;
    const href = safeWebUrl(pasted);
    const selected = value.slice(from, to);
    if (!href || !selected.trim() || /[[\]]|https?:\/\/|www\./i.test(selected)) return;
    const next = insertInlineLink(value, from, to, selected, href);
    if (next.text.length > maxLength) return;
    event.preventDefault();
    caretAfterChange.current = next.caret;
    onChange(next.text);
  };

  const open = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    event.preventDefault();
    event.stopPropagation();
    const workspacePath = event.currentTarget.getAttribute("data-workspace-path") ?? "";
    if (workspacePath && workspace) { workspace.open(workspacePath); return; }
    // A path of this computer, dressed or linked: show it in the file
    // manager, as in a note. A web address opens outside, as before.
    const typed = systemPath(href);
    if (typed) { showSystemPath(typed); return; }
    openExternalWebUrl(href);
  };

  return (
    <div
      className={`whiteboard-todo-field${editing ? " is-editing" : ""}${live ? " is-live" : ""}${done ? " is-done" : ""}`}
    >
      <div
        ref={shown}
        className={`whiteboard-todo-shown${!editing && !value ? " is-empty" : ""}`}
        onMouseDown={startEditing}
      >
        {live
          ? [
              ...splitStruckLive(value).map((piece, index) =>
                piece.kind === "struck" ? (
                  <s key={index}>{piece.text}</s>
                ) : piece.kind === "mark" ? (
                  <span key={index} className="whiteboard-todo-mark">
                    {piece.text}
                  </span>
                ) : (
                  piece.text
                ),
              ),
              "\u200b",
            ]
          : editing
          ? // Sized by the saved text while editing. The zero-width space keeps an empty line open.
            `${value}\u200b`
          : value
            ? parseInlineLinks(value).map((segment) => {
                if (segment.kind === "link") {
                  const typed = systemPath(segment.href);
                  return (
                    <a
                      key={segment.start}
                      href={segment.href}
                      rel="noreferrer noopener"
                      title={typed ? "Show in the file manager" : `Open ${segment.href}`}
                      draggable={false}
                      className={typed ? "system-path" : undefined}
                      data-system-path={typed ?? undefined}
                      data-text-start={segment.labelStart}
                      onClick={(event) => open(event, segment.href)}
                      onAuxClick={(event) => {
                        if (event.button === 1) open(event, segment.href);
                      }}
                    >
                      {segment.text}
                    </a>
                  );
                }
                // Typed computer paths and workspace places are links too,
                // as in a note; the rest keeps its strike-through dressing.
                return dressSystemPlaces(segment.text, segment.start).flatMap((piece) =>
                  piece.systemPath
                    ? [
                        <a
                          key={piece.start}
                          href={pathToFileUrl(piece.systemPath)}
                          rel="noreferrer noopener"
                          title="Show in the file manager"
                          draggable={false}
                          className="system-path"
                          data-system-path={piece.systemPath}
                          data-text-start={piece.start}
                          onClick={(event) => open(event, piece.systemPath ?? "")}
                          onAuxClick={(event) => {
                            if (event.button === 1) open(event, piece.systemPath ?? "");
                          }}
                        >
                          {piece.text}
                        </a>,
                      ]
                    : dressWorkspacePlaces(piece.text, piece.start, workspace ?? null).flatMap((piece) =>
                  piece.workspacePath
                    ? [
                        <a
                          key={piece.start}
                          href={pathToFileUrl(piece.workspacePath)}
                          rel="noreferrer noopener"
                          title="Open in Comet"
                          draggable={false}
                          className="system-path workspace-path"
                          data-workspace-path={piece.workspacePath}
                          data-text-start={piece.start}
                          onClick={(event) => open(event, pathToFileUrl(piece.workspacePath ?? ""))}
                          onAuxClick={(event) => {
                            if (event.button === 1) open(event, pathToFileUrl(piece.workspacePath ?? ""));
                          }}
                        >
                          {piece.text}
                        </a>,
                      ]
                    : splitStruckText(piece.text, piece.start).map((chunk) =>
                        chunk.struck ? (
                          <s key={chunk.start} data-text-start={chunk.start}>
                            {chunk.text}
                          </s>
                        ) : (
                          <span key={chunk.start} data-text-start={chunk.start}>
                            {chunk.text}
                          </span>
                        ),
                      ),
                    ),
                );
              })
            : placeholder}
      </div>
      <textarea
        ref={input}
        rows={1}
        className={`whiteboard-todo-input${done ? " is-done" : ""}`}
        data-todo-entry={entryId}
        aria-label={ariaLabel}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        // A to-do is one line of thought: Enter starts the next one instead.
        onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
        onKeyDown={(event) => {
          // Enter also confirms a word in an input method; that is not a new to-do.
          if (event.nativeEvent.isComposing) return;
          if (isStrikeShortcut(event)) {
            event.preventDefault();
            const field = event.currentTarget;
            const next = toggleStruck(value, field.selectionStart, field.selectionEnd);
            if (next.text !== value && next.text.length <= maxLength) {
              caretAfterChange.current = [next.from, next.to];
              onChange(next.text);
            }
            return;
          }
          onKeyDown?.(event);
        }}
        onPaste={linkSelection}
      />
    </div>
  );
}
