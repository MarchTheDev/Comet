import { ColorMenu, HIGHLIGHT_PALETTE, PALETTE } from "./ColorMenu";
import { arranging, cancelLift, clearArrangement, dropZone, liftForDrag, nearestRestingRow, restRect, restingRow, settleArrangement, showArrangement, hideDragGhost } from "./utils/arrange";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type MouseEvent } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { flushSync } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WindowControls } from "./WindowControls";
import { hasCustomTitleBar } from "./utils/windowChrome";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  AlertCircle, ArrowLeft, ArrowRight, Bold, BookOpen, CalendarDays, CheckCircle2,
  ChevronDown, ChevronRight, Code2, Copy, Eraser, Eye, FilePlus2, FileText,
  FolderOpen, FolderPlus, GitBranch, GripVertical, Network, Image as ImageIcon, Italic, Link2,
  ListChecks, LoaderCircle, Maximize2, Minimize2,
  MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Rss,
  Search, Settings2, Sparkles, Square, Star, Pin, Tag, Upload, WalletCards, Wrench, Underline, Strikethrough, Highlighter, Trash2, Undo2, Redo2, X, AlignLeft, AlignCenter, AlignRight, AlignJustify, type LucideIcon,
  RemoveFormatting,
} from "lucide-react";
import type { EditorProps } from "@tiptap/pm/view";
import Image from "@tiptap/extension-image";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { fromLineView, toLineView } from "./utils/lineView";
import { APP_VERSION } from "virtual:comet-version";
import {
  checkUpdates,
  readUpdatePreferences,
  RELEASES_URL,
  saveUpdatePreferences,
  type UpdateInfo,
  type UpdateInstallStep,
  type UpdatePreferences,
} from "./utils/updates";
import { TodoBoard } from "./TodoBoard";
import { Whiteboard } from "./Whiteboard";
import { FILE_PREVIEW_SIZE, isWorkspaceFilePath, newWhiteboard, newWhiteboardItem, parseWhiteboard, serializeWhiteboard, type WhiteboardDocument } from "./utils/whiteboard";
import { CalendarView } from "./CalendarView";
import { RssView } from "./RssView";
import { ToolsView, type ToolId } from "./ToolsView";
import { SubscriptionsView } from "./SubscriptionsTool";
import { parseTodo, newTodoDocument, serializeTodo, type TodoDocument } from "./utils/todo";
import { editableTextError } from "./utils/textSafety";
import { useAutosizeTextarea } from "./utils/useAutosizeTextarea";
import { deleteShortcutPaths } from "./utils/deleteShortcut";
import { BrainExplore, TreeExplore } from "./ExploreViews";
import { SettingsPage, type SettingsSection } from "./SettingsPage";
import { conflictCopyPath, sameSyncPath, timeZoneMinutes, touchedBy } from "../../shared/ts/lanSync";
import { WorkspacePanel, workspacePlacement, type WorkspaceDropIndicator, type WorkspaceLayout } from "./WorkspacePanel";
import { FileIcon } from "./FileIcon";
import { FolderTreePicker, MovePicker } from "./MovePicker";
import { UploadProgress, type UploadInfo } from "./UploadProgress";
import { ensureSampleStorageCapacity, streamDroppedFile } from "./utils/droppedUpload";
import { MediaView } from "./MediaView";
import { VideoEmbeds } from "./utils/videoEmbeds";
import { isEmbedDismissed, LinkEmbeds, openExternalWebUrl, setEmbedDismissed, showSystemPath, SystemPaths, type SystemPathWorkspace } from "./utils/linkEmbeds";
import { fileUrlToPath, systemPath } from "./utils/systemPaths";
import { SearchDialog } from "./SearchDialog";
import { TagDialog } from "./TagDialog";
import { fileKind, isTextFile } from "./utils/fileTypes";
import { droppedBrowserLink, firstDroppedUrl, parseDroppedShortcutFile, serializeShortcut, videoLink } from "./utils/links";
import {
  cometLinkExtension,
  findLinkMarkRange,
  noteBlockExtensions,
  replaceLinkDisplayText,
  type LinkMarkTarget,
} from "./utils/noteExtensions";
import { richTextExtensions } from "./utils/richText";
import { CometTriggerMenus } from "../../shared/ts/triggerMenus";
import { TEMPLATE_FOLDER, templateItems } from "./utils/templates";
import { noteRelativeHref, workspaceMentionItems } from "./utils/triggerItems";
import { isStandaloneTextInput, UndoHistory, undoRedoKey } from "./utils/undoHistory";
import { itemMeta, orderItems as sortWorkspaceItems, readWorkspaceMeta, saveWorkspaceMeta, updateItem, renameMeta, removeMeta, reorderChildren, reorderChildrenGroup, type WorkspaceMeta } from "./utils/workspaceMeta";
import { identityFor, readWorkspaceIdentities, saveWorkspaceIdentities } from "./utils/workspaceIdentity";
import { readVaultList, reorderVaults, saveVaultList, vaultLabel } from "./utils/vaultList";
import { folderOfFile, samePath, workspaceOfFile } from "./utils/openedFiles";
import { cleanNoteMarkdown, countWords } from "../../shared/ts/markdown";
import { displayWorkspacePath, planWorkspacePath, type PathPlan } from "./utils/pathNavigation";
import { selectRange, selectionRoots } from "./utils/selection";
import { keyboardShortcut, shortcutLabel } from "./utils/shortcuts";
import { readSettings, saveSettings, type Settings } from "./utils/settings";
import { dataBus } from "./utils/dataBus";
import { kindsOfPaths } from "./utils/workspaceData";
import { onWorkspaceDataWritten, workspaceData } from "./utils/workspaceDataLive";
import { loadMarkdownNote } from "./utils/editor";
import { SAMPLE_ROOT, SAMPLE_WELCOME, sampleVault } from "./utils/sampleVault";
import { SaveQueue, type SaveState } from "./utils/saveQueue";
import { clearSession, readSampleSelection, readSession, saveSampleSelection, saveSession } from "./utils/session";
import {
  buildTree,
  fileName,
  isMarkdown,
  isPathInside,
  joinPath,
  normalizePath,
  noteTitle, displayEntryName, preserveRenamedExtension,
  parentPath,
  relativePath,
  remapPath,
  resolveVaultAsset,
  validEntryName,
  type Entry,
  type SearchHit,
  type TreeNode,
} from "./utils/vault";
import {
  createFolder,
  createNote,
  deleteEntry,
  desktopAvailable,
  isSamplePath,
  listVault,
  importFile,
  moveEntry,
  readNote,
  renameEntry,
  restoreVaultAccess,
  searchVault,
  writeNote,
} from "./utils/vaultBridge";

type ViewMode = "write" | "source" | "read";
type WorkspaceView = "note" | "file" | "todo" | "whiteboard" | "all" | "folders" | "folder" | "pinned" | "favorites" | "tree" | "brain" | "calendar" | "subscriptions" | "rss" | "tools" | "settings";
type NavigationPoint = { vault: string; view: WorkspaceView; path: string; tool?: ToolId | null };
type NavigationHistory = { items: NavigationPoint[]; index: number };
type CaptureType = "text" | "link" | "image" | "file";
type CreateDialog = { kind: "note" | "folder" | "todo" | "whiteboard"; folder: string };
type PathCreateDialog = Extract<PathPlan, { kind: "create" }> & { vault: string };
type DropIndicator = { path: string; position: "before" | "after" | "into"; surface: "sidebar" | "workspace" | "map"; source?: string };
type ContextMenu = { x: number; y: number; node?: TreeNode; folder: string };

function initialSample() {
  const entries = sampleVault.list();
  const previous = readSampleSelection();
  const selected = entries.find((entry) => entry.path === previous && entry.kind === "file")
    ?? entries.find((entry) => entry.path === SAMPLE_WELCOME)
    ?? entries.find((entry) => entry.kind === "file" && isTextFile(entry.path));
  const path = selected?.path ?? "";
  const raw = path ? sampleVault.read(path) : "";
  const editable = Boolean(path && isTextFile(path) && !isSampleDataUrl(raw) && !raw.includes("\0"));
  const specialText = path && ["link", "todo", "whiteboard"].includes(fileKind(path)) && !isSampleDataUrl(raw) && !raw.includes("\0");
  const view: WorkspaceView = path ? (fileKind(path) === "todo" && specialText && parseTodo(raw) ? "todo" : fileKind(path) === "whiteboard" && specialText && parseWhiteboard(raw) ? "whiteboard" : editable ? "note" : "file") : "all";
  return { entries, path, editable, view, content: editable || specialText ? raw : "", mediaUrl: isSampleDataUrl(raw) ? raw : "" };
}

function isSampleDataUrl(value: string): boolean { return /^data:[^,\s]*;base64,/i.test(value); }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


/** A file of this workspace changed here: have it synced soon, if the workspace is synced. */
function pokeSync(vault: string) {
  if (!desktopAvailable || !vault || isSamplePath(vault)) return;
  void invoke("lan_sync_poke", { path: vault }).catch(() => undefined);
}

// Tags, calendar, feeds and the like are written to files in the workspace; a sync should send them soon, like any other file.
onWorkspaceDataWritten(pokeSync);

function App() {
  const [settings, setSettings] = useState(readSettings);
  const [settingsPersisted, setSettingsPersisted] = useState(true);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);
  const [updateNotice, setUpdateNotice] = useState(false), [updateStatus, setUpdateStatus] = useState("");
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInstallStep, setUpdateInstallStep] = useState<UpdateInstallStep>("idle");
  const [updatePreferences, setUpdatePreferences] = useState<UpdatePreferences>(() => readUpdatePreferences());
  const [trayAvailable, setTrayAvailable] = useState(false);
  const [sampleStart] = useState(initialSample);
  const [lastSession] = useState(() => desktopAvailable && settings.reopenWorkspace ? readSession() : null);
  const [restoring, setRestoring] = useState(Boolean(lastSession));
  const [vaultPath, setVaultPath] = useState(SAMPLE_ROOT);
  const [entries, setEntries] = useState<Entry[]>(sampleStart.entries);
  const [selectedPath, setSelectedPath] = useState(sampleStart.path);
  const [content, setContent] = useState(sampleStart.content);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>(sampleStart.view);
  const [folderPath, setFolderPath] = useState("");
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);
  const [history, setHistory] = useState<NavigationHistory>(() => ({ items: [{ vault: SAMPLE_ROOT, view: sampleStart.view, path: sampleStart.path }], index: 0 }));
  const historyRef = useRef(history); historyRef.current = history;
  const navigatingHistory = useRef(false);
  const [mediaUrl, setMediaUrl] = useState(sampleStart.mediaUrl);
  const [layout, setLayout] = useState<WorkspaceLayout>(() => { try { return localStorage.getItem("comet:workspace-layout") === "gallery" ? "gallery" : "list"; } catch { return "list"; } });
  const [sidebarWidth, setSidebarWidth] = useState(() => { try { const n = Number(localStorage.getItem("comet:sidebar-width:v1")); return n >= 200 && n <= 500 ? n : 260; } catch { return 260; } });
  const persistSidebarWidth = (value: number) => { const n = Math.max(200, Math.min(500, Math.round(value))); setSidebarWidth(n); try { localStorage.setItem("comet:sidebar-width:v1", String(n)); } catch {} };
  const resizeSidebar = (event: React.PointerEvent) => {
    if (event.button !== 0) return; event.preventDefault(); const pointer = event.pointerId, start = event.clientX, width = sidebarWidth, scale = Number(document.documentElement.style.zoom) || 1;
    let last = width;
    const move = (next: PointerEvent) => { if (next.pointerId !== pointer) return; last = Math.max(200, Math.min(500, width + (next.clientX - start) / scale)); setSidebarWidth(last); };
    const end = (next: PointerEvent) => { if (next.pointerId !== pointer) return; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end); persistSidebarWidth(last); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
  };
  const [iconSize, setIconSize] = useState(() => { try { const size = Number(localStorage.getItem("comet:workspace-icon-size")); return size >= 24 && size <= 72 ? size : 32; } catch { return 32; } });
  const [metadata, setMetadata] = useState<WorkspaceMeta>(() => readWorkspaceMeta(SAMPLE_ROOT));
  const [vaults, setVaults] = useState(readVaultList);
  const [identities, setIdentities] = useState(readWorkspaceIdentities);
  const [workspaceCustomize, setWorkspaceCustomize] = useState(false);
  const [workspaceNameDraft, setWorkspaceNameDraft] = useState("");
  const [workspaceIconDraft, setWorkspaceIconDraft] = useState("");
  const [vaultMenuOpen, setVaultMenuOpen] = useState(false);
  const [vaultDrop, setVaultDrop] = useState<{ path: string; after: boolean } | null>(null);
  const vaultDropRef = useRef<{ path: string; after: boolean } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [tagDialogOpen, setTagDialogOpen] = useState(false);
  const [tagTarget, setTagTarget] = useState<string | null>(null);
  const [moveDialog, setMoveDialog] = useState<TreeNode | null>(null);
  const [moveFolder, setMoveFolder] = useState(SAMPLE_ROOT);
  const [uploadFolder, setUploadFolder] = useState(SAMPLE_ROOT);
  const [captureFolder, setCaptureFolder] = useState(SAMPLE_ROOT);
  const [pathDraft, setPathDraft] = useState("");
  const [pathEditing, setPathEditing] = useState(false);
  const [pathCreateDialog, setPathCreateDialog] = useState<PathCreateDialog | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(sampleStart.path && !isMarkdown(sampleStart.path) ? "source" : "write");
  const [focusMode, setFocusMode] = useState(false);
  // On Windows the window has no frame: the top bar is the title bar.
  const customTitleBar = useMemo(() => hasCustomTitleBar(), []);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [loading, setLoading] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(() => typeof window === "undefined" || window.innerWidth > 760);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([
    parentPath(sampleStart.path),
    joinPath(SAMPLE_ROOT, "Notes"),
    joinPath(SAMPLE_ROOT, "01 - Notes"), // Keep previously saved samples easy to navigate.
  ]));
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [createDialog, setCreateDialog] = useState<CreateDialog | null>(null);
  const [renameNode, setRenameNode] = useState<TreeNode | null>(null);
  const [deleteNode, setDeleteNode] = useState<TreeNode | null>(null);
  const [bulkDelete, setBulkDelete] = useState<Entry[] | null>(null);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const selectionRef = useRef(selection); selectionRef.current = selection;
  const selectionAnchorOpened = useRef(false);
  const deleteShortcutArmed = useRef(false);
  const selectionAnchor = useRef("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [entryName, setEntryName] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [quitPending, setQuitPending] = useState(false);
  const quitting = useRef(false), quitStatus = useRef<HTMLDivElement>(null);
  const [captureType, setCaptureType] = useState<CaptureType>("text");
  const [captureText, setCaptureText] = useState("");
  const [captureImage, setCaptureImage] = useState("");
  const [captureFiles, setCaptureFiles] = useState<File[]>([]), [capturePaths, setCapturePaths] = useState<string[]>([]), [captureDragOver, setCaptureDragOver] = useState(false);
  const [uploads, setUploads] = useState<UploadInfo[]>([]);
  const captureInputRef = useRef<HTMLInputElement>(null);
  const activeUploads = useRef(0);
  const beginUpload = useCallback((total: number): string | null => {
    activeUploads.current++;
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    setUploads((previous) => [...previous, { id, total, completed: 0, current: "", phase: "preparing" }]);
    return id;
  }, []);
  const updateUpload = useCallback((id: string, patch: Partial<UploadInfo>) => setUploads((previous) => previous.map((item) => item.id === id ? { ...item, ...patch } : item)), []);
  const finishUpload = useCallback((id: string, completed: number, errors: string[]) => {
    activeUploads.current = Math.max(0, activeUploads.current - 1);
    updateUpload(id, { completed, errors, phase: errors.length ? "failed" : "done", current: "" });
  }, [updateUpload]);
  const [desktopInfoOpen, setDesktopInfoOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [linkContextMenu, setLinkContextMenu] = useState<{
    x: number;
    y: number;
    target: LinkMarkTarget;
    scope: string;
    dismissed: boolean;
  } | null>(null);
  const linkContextMenuRef = useRef<HTMLDivElement>(null);
  const [hyperlinkDialog, setHyperlinkDialog] = useState<{
    target: LinkMarkTarget;
    labelDraft: string;
  } | null>(null);
  useLayoutEffect(() => {
    const menu = contextMenuRef.current; if (!menu || !contextMenu) return;
    const scale = Number(document.documentElement.style.zoom) || 1;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)) / scale}px`;
    menu.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - rect.height - 8)) / scale}px`;
  }, [contextMenu]);
  useLayoutEffect(() => {
    const menu = linkContextMenuRef.current; if (!menu || !linkContextMenu) return;
    const scale = Number(document.documentElement.style.zoom) || 1;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)) / scale}px`;
    menu.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - rect.height - 8)) / scale}px`;
  }, [linkContextMenu]);
  const [notice, setNotice] = useState("");
  // A part of the app that has no notice of its own (a clicked path that isn't there, say) asks for this one.
  useEffect(() => {
    const onNotice = (event: Event) => { const message = (event as CustomEvent<unknown>).detail; if (typeof message === "string" && message) setNotice(message.slice(0, 300)); };
    window.addEventListener("comet:notice", onNotice);
    return () => window.removeEventListener("comet:notice", onNotice);
  }, []);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const dropIndicatorRef = useRef<DropIndicator | null>(null);
  const dragSourceRef = useRef("");
  // Called on every movement of a drag; the screen is only redrawn when the answer changes.
  const showDropIndicator = (value: DropIndicator | null) => {
    const before = dropIndicatorRef.current;
    if (before === value || (before && value && before.path === value.path && before.position === value.position && before.surface === value.surface && before.source === value.source)) return;
    dropIndicatorRef.current = value; setDropIndicator(value);
  };
  // Reordering among neighbours is shown live: they slide aside and the dragged
  // item sits in the gap. Moves into another folder keep the line and outline.
  useEffect(() => {
    const indicator = dropIndicator;
    if (!indicator || !indicator.source) { clearArrangement(); return; }
    const find = (attribute: string, path: string) => [...document.querySelectorAll<HTMLElement>(`[${attribute}]`)].find((element) => element.getAttribute(attribute) === path) ?? null;
    const [attribute, slotOf, isSlot]: [string, (element: HTMLElement | null) => HTMLElement | null, (element: Element) => boolean] =
      indicator.surface === "workspace" ? ["data-workspace-path", (element) => element, (element) => element.hasAttribute("data-workspace-path")]
      : indicator.surface === "map" ? ["data-map-path", (element) => element?.closest<HTMLElement>(".tree-map-branch") ?? null, (element) => element.classList.contains("tree-map-branch")]
      : ["data-tree-path", (element) => element?.closest<HTMLElement>(".tree-branch") ?? null, (element) => element.classList.contains("tree-branch")];
    const scope = indicator.surface === "sidebar" ? ".tree-list " : "";
    const pick = (path: string) => scope ? [...document.querySelectorAll<HTMLElement>(`${scope}[${attribute}]`)].find((element) => element.getAttribute(attribute) === path) ?? null : find(attribute, path);
    const from = slotOf(pick(indicator.source));
    const to = slotOf(pick(indicator.path));
    if (indicator.position === "into") {
      // Over the middle of a folder next to the dragged item: the neighbours
      // stay as they are (the folder is outlined), so passing a folder moves
      // the list once, like passing a file, not closed and opened again.
      if (!(arranging() && from && to && from !== to && from.parentElement === to.parentElement)) clearArrangement();
      return;
    }
    showArrangement(from, to, indicator.position === "after", isSlot);
  }, [dropIndicator]);
  const dropGroup = dropIndicator?.position === "into" ? dropIndicator.path
    : dropIndicator?.source && normalizePath(parentPath(dropIndicator.source)) !== normalizePath(parentPath(dropIndicator.path)) ? parentPath(dropIndicator.path) : "";

  const metaRef = useRef(metadata);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const metaCache = useRef<Record<string, WorkspaceMeta>>({ [SAMPLE_ROOT]: metadata });
  metaRef.current = metadata;
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const workspaceViewRef = useRef(workspaceView); workspaceViewRef.current = workspaceView;
  const selectedRef = useRef(selectedPath);
  const vaultRef = useRef(vaultPath);
  const contentRef = useRef(content);
  const initialEditorContent = useRef(content);
  const modeRef = useRef(viewMode);
  const loadingRef = useRef(false);
  const pathInputRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const workspaceScrollRef = useRef<HTMLDivElement>(null);
  useAutosizeTextarea(sourceRef, content, workspaceView === "note" && viewMode === "source" && !loading, settings.editorFontSize);
  const previousExplorerOpen = useRef(explorerOpen);
  const previousWorkspaceView = useRef<WorkspaceView>(workspaceView);
  const saveQueue = useRef<SaveQueue | null>(null);
  if (!saveQueue.current) {
    saveQueue.current = new SaveQueue(async (path, value) => { const vault = vaultRef.current; await writeNote(vault, path, value); pokeSync(vault); }, setSaveState, (error) => setNotice(`Couldn't save (${errorMessage(error)}). Your changes are still here; use Retry to try again.`));
  }
  const loadRequest = useRef(0);
  const queueSaveRef = useRef<(path: string, value: string) => void>(() => {});
  const selectNoteRef = useRef<(path: string) => void>(() => {});
  const showFolderRef = useRef<(path: string) => void>(() => {});
  /**
   * Typed places inside the workspace (`folder/note.md`, `../trips/rome.md`)
   * become hyperlinks in the note: resolved first against the workspace
   * root, then against the folder of the note they stand in, and only ever
   * to a file or folder that is really there. Opened the way the host opens
   * things — a note in the editor, a folder as a folder.
   */
  const workspaceFileMapRef = useRef<{ vault: string; entries: Entry[]; map: Map<string, string> } | null>(null);
  const pathWorkspaceRef = useRef<SystemPathWorkspace | null>({
    resolve: (place) => {
      const vault = vaultRef.current;
      if (!vault) return null;
      const list = entriesRef.current;
      const cached = workspaceFileMapRef.current;
      let map = cached && cached.vault === vault && cached.entries === list ? cached.map : null;
      if (!map) {
        map = new Map<string, string>();
        for (const entry of list) {
          const rel = relativePath(entry.path, vault);
          if (rel && rel !== ".") map.set(rel, entry.path);
        }
        workspaceFileMapRef.current = { vault, entries: list, map };
      }
      const inside = (value: string): string | null => {
        const parts: string[] = [];
        for (const part of value.split("/")) {
          if (!part || part === ".") continue;
          if (part === "..") { if (!parts.length) return null; parts.pop(); continue; }
          parts.push(part);
        }
        return parts.length ? parts.join("/") : null;
      };
      const fromRoot = inside(place);
      if (fromRoot && map.has(fromRoot)) return map.get(fromRoot) ?? null;
      const current = selectedRef.current;
      if (current) {
        const dirRel = relativePath(parentPath(current), vault);
        const joined = inside(`${dirRel === "." ? "" : dirRel}/${place}`);
        if (joined && map.has(joined)) return map.get(joined) ?? null;
      }
      return null;
    },
    open: (absolute) => {
      const entry = entriesRef.current.find((item) => normalizePath(item.path) === normalizePath(absolute));
      if (entry?.kind === "folder") { showFolderRef.current(absolute); return; }
      selectNoteRef.current(absolute);
    },
  });

  const orderItems = useCallback(<T extends Entry>(items: T[], parent: string) => sortWorkspaceItems(items, metadata, parent), [metadata]);
  const tree = useMemo(() => {
    const sort = (items: TreeNode[], parent: string): TreeNode[] => orderItems(items, parent).map((item) => ({ ...item, children: sort(item.children, item.path) }));
    return sort(buildTree(entries, vaultPath), vaultPath);
  }, [entries, vaultPath, orderItems]);
  const notes = useMemo(() => entries.filter((entry) => entry.kind === "file"), [entries]);
  const noteCount = notes.length;
  const words = useMemo(() => countWords(content), [content]);
  const isSample = isSamplePath(vaultPath);
  const vaultFallback = isSample ? "Sample workspace" : fileName(vaultPath);
  const workspaceIdentity = identityFor(identities, vaultPath, vaultFallback);
  const vaultName = workspaceIdentity.name;
  const selectedName = selectedPath ? fileName(selectedPath) : "";
  const modifier = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.userAgent) ? "⌘" : "Ctrl";
  const currentLocation = workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard" ? selectedPath : workspaceView === "folder" ? folderPath : vaultPath;
  const displayedPath = displayWorkspacePath(currentLocation, vaultPath);
  const pathPlan = useMemo(() => planWorkspacePath(pathDraft, vaultPath, entries), [pathDraft, vaultPath, entries]);
  const folderEntries = useMemo(() => orderItems(entries.filter((entry) => parentPath(entry.path) === folderPath), folderPath), [entries, folderPath, orderItems]);
  const folderParent = parentPath(folderPath);
  const folderParentIsRoot = normalizePath(folderParent) === normalizePath(vaultPath);
  const workspaceDestination = workspaceView === "folder" ? folderPath : (workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard") && selectedPath ? parentPath(selectedPath) || vaultPath : vaultPath;
  const workspaceEntries =
    workspaceView === "folder"
      ? folderEntries
      : workspaceView === "folders"
        ? orderItems(entries.filter((entry) => entry.kind === "folder"), vaultPath)
        : workspaceView === "pinned"
          ? orderItems(entries.filter((entry) => itemMeta(metadata, entry.path).pinned), vaultPath)
          : workspaceView === "favorites"
            ? orderItems(entries.filter((entry) => itemMeta(metadata, entry.path).favorite), vaultPath)
            : orderItems(entries, vaultPath);

  type AppHistoryEntry = { undo: () => Promise<void> | void; redo: () => Promise<void> | void };
  const appUndoRef = useRef<AppHistoryEntry[]>([]);
  const appRedoRef = useRef<AppHistoryEntry[]>([]);
  const undoingAppRef = useRef(false);
  const skipMetaUndoRef = useRef(0);
  const sourceHistoryRef = useRef(new UndoHistory<string>(100, 500));
  const recordAppAction = useCallback((entry: AppHistoryEntry) => {
    if (undoingAppRef.current) return;
    appRedoRef.current = [];
    appUndoRef.current.push(entry);
    if (appUndoRef.current.length > 80) appUndoRef.current.splice(0, appUndoRef.current.length - 80);
  }, []);
  const applyMetaSnapshot = useCallback((targetVault: string, snap: WorkspaceMeta) => {
    metaCache.current[targetVault] = snap;
    if (vaultRef.current === targetVault) {
      metaRef.current = snap;
      setMetadata(snap);
    }
    saveWorkspaceMeta(targetVault, snap);
  }, []);

  useEffect(() => {
    if (!desktopAvailable) return;
    const controller = new AbortController(), timer = window.setTimeout(() => controller.abort(), 12_000);
    void checkUpdates(APP_VERSION, controller.signal).then((result) => { if (result && !controller.signal.aborted) { setAvailableUpdate(result); setUpdateNotice(true); } }).catch(() => undefined).finally(() => window.clearTimeout(timer));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);

  useEffect(() => { const next = new Set<string>(); selectionRef.current = next; setSelection(next); selectionAnchor.current = ""; selectionAnchorOpened.current = false; }, [vaultPath]);
  useEffect(() => {
    const next = metaCache.current[vaultPath] ?? readWorkspaceMeta(vaultPath);
    metaCache.current[vaultPath] = next;
    metaRef.current = next;
    setMetadata(next);
    appUndoRef.current = [];
    appRedoRef.current = [];
  }, [vaultPath]);
  useEffect(() => { sourceHistoryRef.current.clear(); }, [selectedPath]);
  // Workspace data that travels with the workspace (tags and pins, calendar, feeds, brain view positions, shortcuts):
  // its files in the workspace are read when the workspace is opened, and what this device has is written to them.
  useEffect(() => { void workspaceData.open(vaultPath); }, [vaultPath]);
  useEffect(() => dataBus.onArrived((kind, vault) => {
    // Another device's changes were just put into this device's storage. What the window holds is replaced at
    // once, before anything else can save the older picture over them. (The calendar, the feeds and the brain
    // view listen for themselves.)
    if (kind === "shortcuts") setSettings((previous) => ({ ...previous, shortcuts: readSettings().shortcuts }));
    if (kind !== "organization") return;
    const next = readWorkspaceMeta(vault);
    metaCache.current[vault] = next;
    if (vaultRef.current !== vault) return;
    metaRef.current = next; setMetadata(next);
    // Undo steps remember the whole of the tags and pins as they were: taking one now would undo the other device's changes too.
    appUndoRef.current = []; appRedoRef.current = [];
  }), []);
  useEffect(() => { try { localStorage.setItem("comet:workspace-layout", layout); localStorage.setItem("comet:workspace-icon-size", String(iconSize)); } catch {} }, [layout, iconSize]);
  const commitMeta = useCallback((change: (current: WorkspaceMeta) => WorkspaceMeta) => {
    const prev = metaRef.current;
    const targetVault = vaultRef.current;
    const next = change(prev);
    metaRef.current = next;
    metaCache.current[targetVault] = next;
    setMetadata(next);
    if (!saveWorkspaceMeta(targetVault, next)) setNotice("Organization changes will last for this session only.");
    if (!undoingAppRef.current && skipMetaUndoRef.current === 0 && JSON.stringify(prev) !== JSON.stringify(next)) {
      recordAppAction({
        undo: () => applyMetaSnapshot(targetVault, prev),
        redo: () => applyMetaSnapshot(targetVault, next),
      });
    }
  }, [applyMetaSnapshot, recordAppAction]);
  const resetNavigation = useCallback((point: NavigationPoint) => {
    const next = { items: [point], index: 0 }; historyRef.current = next; setHistory(next);
  }, []);
  const recordNavigation = useCallback((view: WorkspaceView, path = "", tool: ToolId | null = null) => {
    const point: NavigationPoint = { vault: vaultRef.current, view, path, ...(view === "tools" ? { tool } : {}) };
    const current = historyRef.current;
    const at = current.items[current.index];
    if (at && at.vault === point.vault && at.view === point.view && at.path === point.path && (at.tool ?? null) === (point.tool ?? null)) return;
    const items = [...current.items.slice(0, current.index + 1), point].slice(-100);
    const next = { items, index: items.length - 1 }; historyRef.current = next; setHistory(next);
  }, []);
  const remapNavigation = useCallback((from: string, to: string) => {
    const current = historyRef.current;
    const next = { ...current, items: current.items.map((point) => point.vault === vaultRef.current && point.path ? { ...point, path: remapPath(point.path, from, to) } : point) };
    historyRef.current = next; setHistory(next);
  }, []);
  const rememberVault = useCallback((path: string) => {
    setVaults((previous) => {
      if (previous.includes(path)) return previous;
      // Keep the new workspace visible even when the remembered list is full.
      const next = [...previous.slice(0, 20), path];
      saveVaultList(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (workspaceScrollRef.current) workspaceScrollRef.current.scrollTop = 0;
  }, [workspaceView, selectedPath, folderPath, vaultPath]);

  useEffect(() => {
    setSettingsPersisted(saveSettings(settings));
  }, [settings]);

  useEffect(() => {
    document.documentElement.style.setProperty("--interface-text-scale", String(settings.textScale * 1.2 / 100));
    document.documentElement.style.zoom = String(settings.interfaceScale / 100);
    return () => { document.documentElement.style.removeProperty("--interface-text-scale"); document.documentElement.style.removeProperty("zoom"); };
  }, [settings.textScale, settings.interfaceScale]);

  // Modifier-only presses should not turn a mouse-opened sidebar item into a
  // rectangular keyboard focus overlay. Tab and other keys still show focus.
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => { if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) document.documentElement.dataset.keyboardNavigation = "true"; };
    const pointer = () => { delete document.documentElement.dataset.keyboardNavigation; };
    window.addEventListener("keydown", keyboard, true); window.addEventListener("pointerdown", pointer, true);
    return () => { window.removeEventListener("keydown", keyboard, true); window.removeEventListener("pointerdown", pointer, true); delete document.documentElement.dataset.keyboardNavigation; };
  }, []);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolved = settings.theme === "system" ? (!media || media.matches ? "dark" : "light") : ["light", "0807-light", "sakura", "matcha"].includes(settings.theme) ? "light" : "dark";
      document.documentElement.dataset.theme = resolved;
      document.documentElement.dataset.palette = ["emerald", "rubellite", "navy", "0807-light", "0807-dark", "sakura", "matcha", "ember", "gothic", "frog", "nightjar", "onyx"].includes(settings.theme) ? settings.theme : "";
      document.documentElement.style.colorScheme = resolved;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#11171d" : "#f5f7f8");
    };
    applyTheme();
    if (settings.theme === "system") media?.addEventListener?.("change", applyTheme);
    return () => media?.removeEventListener?.("change", applyTheme);
  }, [settings.theme]);

  useEffect(() => {
    if (!settings.reopenWorkspace) clearSession();
    else if (desktopAvailable && !isSamplePath(vaultRef.current)) saveSession({ vault: vaultRef.current, note: selectedRef.current });
  }, [settings.reopenWorkspace]);

  const persistSession = useCallback((vault: string, note: string) => {
    if (settingsRef.current.reopenWorkspace) saveSession({ vault, note });
  }, []);
  const updateSettings = useCallback((patch: Partial<Settings>) => setSettings((previous) => ({ ...previous, ...patch })), []);

  // Markdown keeps relative image paths portable. Only the rendered image is
  // converted to a Tauri asset URL, and only when it resolves inside the vault.
  const localImage = useMemo(() => Image.extend({
    addNodeView() {
      return ({ node }) => {
        const image = document.createElement("img");
        const updateImage = (current: typeof node) => {
          const source = String(current.attrs.src || "");
          image.alt = String(current.attrs.alt || "");
          image.title = String(current.attrs.title || "");
          if (/^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(source)) {
            image.src = source;
          } else {
            const path = resolveVaultAsset(vaultRef.current, selectedRef.current, source);
            if (path && desktopAvailable && !isSamplePath(vaultRef.current)) image.src = convertFileSrc(path);
            else image.removeAttribute("src");
          }
        };
        updateImage(node);
        return {
          dom: image,
          update: (next) => {
            if (next.type !== node.type) return false;
            updateImage(next);
            return true;
          },
        };
      };
    },
  }).configure({ allowBase64: true }), []);

  const extensions = useMemo(() => [
    StarterKit.configure({
      paragraph: false,
      heading: false,
      codeBlock: false,
      bulletList: false,
      orderedList: false,
      link: false,
    }),
    cometLinkExtension,
    ...noteBlockExtensions,
    // `/` blocks and `@` notes/tags/dates, in the note and (through the shared
    // extensions) in whiteboard cards too.
    CometTriggerMenus.configure({
      getMentions: () => workspaceMentionItems(entriesRef.current, metaRef.current, selectedRef.current, vaultRef.current),
      getTemplates: () => templateItems(vaultRef.current, entriesRef.current),
    }),
    ...richTextExtensions,
    VideoEmbeds.configure({
      getScope: () => selectedRef.current || "__note__",
    }),
    LinkEmbeds.configure({
      getScope: () => selectedRef.current || "__note__",
      onOpenUrl: (href) => openExternalWebUrl(href),
    }),
    SystemPaths.configure({ getWorkspace: () => pathWorkspaceRef.current }),
    localImage,
    Markdown,
  ], [localImage]);
  const editorProps = useMemo<EditorProps>(() => ({
      attributes: {
        class: "comet-editor-prose",
        role: "textbox",
        "aria-label": "Note editor",
        "aria-multiline": "true",
        "aria-readonly": String(viewMode !== "write"),
        spellcheck: String(settings.spellcheck),
      },
  }), [settings.spellcheck, viewMode]);

  const handleNoteRichClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl || targetEl.closest(".comet-link-embed, .inline-video")) return;
    // A typed workspace place is opened by its own plugin handler (in Comet,
    // the way the host opens files there); opening it here too would record
    // the same arrival twice.
    if (targetEl.closest("[data-workspace-path]")) return;
    const link = targetEl.closest("a");
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const selection = window.getSelection?.();
    if (selection && !selection.isCollapsed) return;
    const href = link.getAttribute("href") || "";
    const notePath = resolveVaultAsset(vaultRef.current, selectedRef.current, href);
    if (notePath && isMarkdown(notePath)) {
      selectNoteRef.current(notePath);
      return;
    }
    const typedPath = systemPath(href);
    if (typedPath) { showSystemPath(typedPath); return; }
    try {
      const url = new URL(href);
      if (url.protocol === "mailto:") {
        if (desktopAvailable) void openUrl(url.href).catch(() => setNotice("Couldn't open that link."));
        else window.location.href = url.href;
        return;
      }
      if (url.protocol === "https:" || url.protocol === "http:" || url.protocol === "file:") {
        openExternalWebUrl(url.href);
        return;
      }
    } catch {
      setNotice("This link can't be opened from the current note.");
    }
  }, []);

  const handleNoteRichContextMenu = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const targetEl = event.target instanceof Element ? event.target : null;
    if (!targetEl || targetEl.closest(".comet-link-embed, .inline-video")) return;
    const anchor = targetEl.closest("a");
    const ed = editorRef.current;
    if (!anchor || !ed || ed.isDestroyed) return;
    let linkTarget: LinkMarkTarget | null = null;
    try {
      const domPos = ed.view.posAtDOM(anchor, 0);
      linkTarget = findLinkMarkRange(ed.state.doc, domPos);
    } catch {
      linkTarget = null;
    }
    if (!linkTarget) {
      const coords = ed.view.posAtCoords({ left: event.clientX, top: event.clientY });
      if (coords) linkTarget = findLinkMarkRange(ed.state.doc, coords.pos);
    }
    if (!linkTarget) {
      const href = anchor.getAttribute("href") ?? "";
      if (!href) return;
      ed.state.doc.descendants((node, pos) => {
        if (linkTarget || !node.isText) return;
        if (node.marks.some((m) => m.type.name === "link" && String(m.attrs.href) === href) && node.text === anchor.textContent) {
          linkTarget = findLinkMarkRange(ed.state.doc, pos + 1);
        }
      });
    }
    if (!linkTarget) {
      // A typed place inside the workspace: dressed as an anchor, no link
      // mark yet. Its address is the relative Markdown address of the file,
      // so "Turn into hyperlink…" saves a link that travels with the folder.
      const workspacePlace = anchor.getAttribute("data-workspace-path");
      const typed = anchor.textContent ?? "";
      const wCoords = workspacePlace && typed ? ed.view.posAtCoords({ left: event.clientX, top: event.clientY }) : null;
      if (workspacePlace && typed && wCoords) {
        const $pos = ed.state.doc.resolve(wCoords.pos);
        if ($pos.parent.isTextblock) {
          const blockText = $pos.parent.textBetween(0, $pos.parent.content.size, undefined, "");
          const at = $pos.parentOffset;
          const start = Math.max(0, Math.min(at, blockText.length - typed.length));
          const foundAt = blockText.slice(start, start + typed.length) === typed ? start : blockText.indexOf(typed);
          if (foundAt >= 0) {
            linkTarget = { from: $pos.start() + foundAt, to: $pos.start() + foundAt + typed.length, href: noteRelativeHref(selectedRef.current, workspacePlace), text: typed, systemPath: true, workspacePath: true };
          }
        }
      }
    }
    if (!linkTarget) {
      // A typed system path: it is dressed as an anchor with a `file:` address
      // but carries no link mark yet. It gets the same menu as a link, and
      // "Turn into hyperlink…" is what gives it the mark with a chosen label.
      const path = anchor.getAttribute("data-system-path");
      const coords = path ? ed.view.posAtCoords({ left: event.clientX, top: event.clientY }) : null;
      if (path && coords) {
        const $pos = ed.state.doc.resolve(coords.pos);
        if ($pos.parent.isTextblock) {
          const blockText = $pos.parent.textBetween(0, $pos.parent.content.size, undefined, "");
          const at = blockText.indexOf(path);
          if (at >= 0) {
            linkTarget = { from: $pos.start() + at, to: $pos.start() + at + path.length, href: path, text: path, systemPath: true };
          }
        }
      }
    }
    if (!linkTarget) return;
    event.preventDefault();
    event.stopPropagation();
    setContextMenu(null);
    const scale = Number(document.documentElement.style.zoom) || 1;
    const scope = selectedRef.current || "__note__";
    setLinkContextMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 240 * scale)) / scale,
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 140 * scale)) / scale,
      target: linkTarget,
      scope,
      dismissed: isEmbedDismissed(scope, linkTarget.href),
    });
  }, []);

  const editor = useEditor({
    extensions,
    content: cleanNoteMarkdown(initialEditorContent.current),
    contentType: "markdown",
    editorProps,
    onUpdate: ({ editor: currentEditor }) => {
      if (loadingRef.current || !selectedRef.current || modeRef.current !== "write" || !isMarkdown(selectedRef.current)) return;
      const next = cleanNoteMarkdown(currentEditor.getMarkdown());
      contentRef.current = next;
      setContent(next);
      queueSaveRef.current(selectedRef.current, next);
    },
  });
  const editorRef = useRef(editor);
  editorRef.current = editor;
  useEffect(() => {
    if (!editor) return;
    if (isMarkdown(selectedRef.current)) loadMarkdownNote(editor, contentRef.current);
    editor.setEditable(modeRef.current === "write" && isMarkdown(selectedRef.current), false);
  }, [editor]);
  const formatting = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive("bold") ?? false,
      italic: current?.isActive("italic") ?? false,
      headingLevel: [1, 2, 3, 4].find((level) => current?.isActive("heading", { level })) ?? 0,
      code: current?.isActive("code") ?? false,
      codeBlock: current?.isActive("codeBlock") ?? false,
      underline: current?.isActive("underline") ?? false,
      strike: current?.isActive("strike") ?? false,
      highlight: current?.isActive("highlight") ?? false,
      highlightColor: String(current?.getAttributes("highlight").color || ""),
      textAlign: String(current?.getAttributes("paragraph").textAlign || current?.getAttributes("heading").textAlign || "left"),
      orderedList: current?.isActive("orderedList") ?? false,
      fontSize: String(current?.getAttributes("textStyle").fontSize || ""),
      textColor: String(current?.getAttributes("textStyle").color || "#e6a17f"),
      bulletList: current?.isActive("bulletList") ?? false,
      taskList: current?.isActive("taskList") ?? false,
      quote: current?.isActive("blockquote") ?? false,
      link: current?.isActive("link") ?? false,
      undo: current?.can().undo() ?? false,
      redo: current?.can().redo() ?? false,
    }),
  });

  // The floating bar that follows a selection, the way AFFiNE puts its
  // formatting where the words are instead of only at the top of the note.
  const [bubble, setBubble] = useState<{ x: number; y: number; below: boolean } | null>(null);
  useEffect(() => {
    if (!editor) return;
    let dragging = false;
    let timer: number | undefined;
    const show = () => {
      if (editor.isDestroyed || !editor.isEditable || loadingRef.current) { setBubble(null); return; }
      const { from, to, empty } = editor.state.selection;
      if (empty || "node" in editor.state.selection) { setBubble(null); return; }
      try {
        const scale = Number(document.documentElement.style.zoom) || 1;
        // Centred over the selection's own box, middle-top of the words —
        // not over the join of its two ends. `coordsAtPos(to).right` is
        // where the selection *stops* (the start of the next line when a
        // selection wraps), which dragged the bar toward wherever the
        // mouse happened to be dropped. The live DOM range's box is the
        // words themselves, first line top included.
        const domSelection = editor.view.dom.ownerDocument.getSelection();
        const rect = domSelection && domSelection.rangeCount ? domSelection.getRangeAt(0).getBoundingClientRect() : null;
        if (rect && (rect.width > 0 || rect.height > 0)) {
          setBubble({
            x: (rect.left + rect.width / 2) / scale,
            y: rect.top / scale,
            below: rect.top < 140 * scale,
          });
          return;
        }
        const start = editor.view.coordsAtPos(from);
        const end = editor.view.coordsAtPos(to);
        setBubble({
          x: (Math.min(start.left, end.left) + Math.max(start.right, end.right)) / 2 / scale,
          y: Math.min(start.top, end.top) / scale,
          below: start.top < 140 * scale,
        });
      } catch {
        setBubble(null);
      }
    };
    // While a selection is being dragged the bar stays away entirely; it
    // arrives shortly after the selection comes to rest — the mouse button
    // released, or a keyboard selection paused. Chasing the drag with a
    // moving toolbar is exactly the jitter this avoids.
    const update = () => {
      if (dragging) { setBubble(null); return; }
      window.clearTimeout(timer);
      timer = window.setTimeout(show, 110);
    };
    const down = (event: { button: number }) => {
      if (event.button !== 0) return;
      dragging = true;
      window.clearTimeout(timer);
      setBubble(null);
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      update();
    };
    const hide = () => setBubble(null);
    editor.on("selectionUpdate", update);
    editor.on("blur", hide);
    editor.view.dom.addEventListener("mousedown", down);
    window.addEventListener("mouseup", up, true);
    return () => {
      window.clearTimeout(timer);
      editor.off("selectionUpdate", update);
      editor.off("blur", hide);
      editor.view.dom.removeEventListener("mousedown", down);
      window.removeEventListener("mouseup", up, true);
    };
  }, [editor]);
  useEffect(() => { setBubble(null); }, [selectedPath, viewMode]);
  // The bubble is centred on the selection by measuring it: guessing its
  // width (as the bar once did, at 600px) pushed it visibly off the words
  // whenever the selection sat left of centre.
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [bubbleHalf, setBubbleHalf] = useState(200);
  // The bubble's "Turn into" menu and its font-size steps, the way AFFiNE's
  // text bar carries both: the block kind the selection sits in, and text
  // a step larger or smaller than the size it has.
  const [bubbleTurnOpen, setBubbleTurnOpen] = useState(false);
  useEffect(() => { if (!bubble) setBubbleTurnOpen(false); }, [bubble]);
  const FONT_STEPS = ["10px", "12px", "14px", "16px", "18px", "20px", "24px", "28px", "32px"];
  const stepBubbleFont = (dir: 1 | -1) => {
    const current = formatting?.fontSize ?? "";
    const at = FONT_STEPS.indexOf(current);
    const next = at < 0 ? (dir > 0 ? "16px" : "12px") : FONT_STEPS[Math.min(FONT_STEPS.length - 1, Math.max(0, at + dir))];
    if (next === current) return;
    editor?.chain().focus().setFontSize(next).run();
  };
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el || !bubble) return;
    const scale = Number(document.documentElement.style.zoom) || 1;
    setBubbleHalf(Math.ceil(el.getBoundingClientRect().width / scale / 2));
  }, [bubble]);

  const flushPending = useCallback(() => saveQueue.current!.flush(), []);
  const flushAll = useCallback(() => saveQueue.current!.flushAll(), []);
  const queueSave = useCallback((path: string, value: string) => saveQueue.current!.queue(path, value), []);
  queueSaveRef.current = queueSave;

  const refresh = useCallback(async (path: string) => {
    const next = await listVault(path);
    if (vaultRef.current === path) setEntries(next);
    // whatever made the list worth reading again is worth sending to the other computers
    pokeSync(path);
  }, []);

  const expandParents = useCallback((path: string, root: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      let parent = parentPath(path);
      while (parent && parent !== root && parent.length > root.length) {
        next.add(parent);
        parent = parentPath(parent);
      }
      return next;
    });
  }, []);


  const selectNote = useCallback(async (path: string, record = true): Promise<boolean> => {
    if (!isPathInside(path, vaultRef.current) || normalizePath(path) === normalizePath(vaultRef.current)) {
      setNotice("Choose a file inside the current workspace.");
      return false;
    }
    const request = ++loadRequest.current;
    try {
      await flushAll();
      if (request !== loadRequest.current) return false;
      if (/\.comet-whiteboard$/i.test(path) && !isSamplePath(vaultRef.current)) {
        // A canvas from before the `.canva` name: opening it finishes the
        // conversion by renaming the file. If that name is already taken,
        // the board simply opens under its old name, as a canvas still.
        const migrated = `${path.slice(0, -".comet-whiteboard".length)}.canva`;
        try {
          await renameEntry(vaultRef.current, path, migrated);
          path = migrated;
          const vaultHere = vaultRef.current;
          void listVault(vaultHere).then((next) => { if (vaultRef.current === vaultHere) setEntries(next); }).catch(() => undefined);
        } catch { /* the old name stays; the canvas opens either way */ }
      }
      loadingRef.current = true;
      setLoading(true);
      const text = isTextFile(path);
      const specialText = ["link", "todo", "whiteboard"].includes(fileKind(path));
      const next = text || specialText ? await readNote(vaultRef.current, path) : "";
      if ((text || specialText) && ((isSamplePath(vaultRef.current) && isSampleDataUrl(next)) || next.includes("\0"))) throw new Error("This file contains binary data, not editable text.");
      const asset = text || specialText ? "" : isSamplePath(vaultRef.current) ? sampleVault.read(path) : convertFileSrc(path);
      if (request !== loadRequest.current) return false;
      const previousWasMarkdown = isMarkdown(selectedRef.current);
      selectedRef.current = path;
      contentRef.current = next;
      setSelectedPath(path);
      setContent(next);
      setMediaUrl(asset);
      const nextView: WorkspaceView = fileKind(path) === "todo" && parseTodo(next) ? "todo" : fileKind(path) === "whiteboard" && parseWhiteboard(next) ? "whiteboard" : text ? "note" : "file";
      setWorkspaceView(nextView);
      if (text) {
        const mode: ViewMode = isMarkdown(path) ? (previousWasMarkdown ? modeRef.current : "write") : "source";
        modeRef.current = mode;
        setViewMode(mode);
        if (isMarkdown(path)) loadMarkdownNote(editorRef.current, next);
        editorRef.current?.setEditable(mode === "write" && isMarkdown(path), false);
      }
      if (isSamplePath(vaultRef.current)) saveSampleSelection(path);
      else persistSession(vaultRef.current, path);
      setSaveState("saved");
      expandParents(path, vaultRef.current);
      if (record) recordNavigation(nextView, path);
      if (window.innerWidth <= 760) setExplorerOpen(false);
      return true;
    } catch (error) {
      if (request === loadRequest.current) setNotice(`Couldn't open file: ${errorMessage(error)}`);
      return false;
    } finally {
      if (request === loadRequest.current) { loadingRef.current = false; setLoading(false); }
    }
  }, [expandParents, flushAll, persistSession, recordNavigation]);
  selectNoteRef.current = (path) => { void selectNote(path); };

  useEffect(() => {
    if (!lastSession) return;
    let active = true;
    const request = ++loadRequest.current;
    loadingRef.current = true;
    setLoading(true);
    void (async () => {
      try {
        await restoreVaultAccess(lastSession.vault);
        const nextEntries = await listVault(lastSession.vault);
        let nextPath = nextEntries.some((entry) => entry.path === lastSession.note && entry.kind === "file")
          ? lastSession.note : "";
        let nextContent = "";
        if (nextPath && (isTextFile(nextPath) || ["link", "todo", "whiteboard"].includes(fileKind(nextPath)))) {
          try { nextContent = await readNote(lastSession.vault, nextPath); } catch { nextPath = ""; }
        }
        if (!active || request !== loadRequest.current) return;
        vaultRef.current = lastSession.vault;
        selectedRef.current = nextPath;
        contentRef.current = nextContent;
        setVaultPath(lastSession.vault);
        setEntries(nextEntries);
        setSelectedPath(nextPath);
        setContent(nextContent);
        setMediaUrl(nextPath && !isTextFile(nextPath) && !["link", "todo", "whiteboard"].includes(fileKind(nextPath)) ? convertFileSrc(nextPath) : "");
        const restoredView: WorkspaceView = nextPath ? (fileKind(nextPath) === "todo" && parseTodo(nextContent) ? "todo" : fileKind(nextPath) === "whiteboard" && parseWhiteboard(nextContent) ? "whiteboard" : isTextFile(nextPath) ? "note" : "file") : "all";
        setWorkspaceView(restoredView);
        modeRef.current = nextPath && !isMarkdown(nextPath) ? "source" : "write";
        setViewMode(modeRef.current);
        setExpanded(new Set());
        if (nextPath) expandParents(nextPath, lastSession.vault);
        loadMarkdownNote(editorRef.current, isMarkdown(nextPath) ? nextContent : "");
        persistSession(lastSession.vault, nextPath);
        // Reopening the active session should not undo a deliberate removal
        // of that workspace from the switcher.
        resetNavigation({ vault: lastSession.vault, view: restoredView, path: nextPath });
      } catch {
        if (!active || request !== loadRequest.current) return;
        clearSession();
        setNotice("Couldn't reopen your last workspace. Open its folder again to continue.");
      } finally {
        if (active && request === loadRequest.current) {
          loadingRef.current = false;
          setLoading(false);
          setRestoring(false);
        }
      }
    })();
    return () => { active = false; };
  }, [lastSession, expandParents, persistSession, resetNavigation]);

  const changeMode = useCallback((mode: ViewMode) => {
    if (modeRef.current === "source" && mode !== "source") {
      editorRef.current?.commands.setContent(cleanNoteMarkdown(contentRef.current), { contentType: "markdown", emitUpdate: false });
    }
    modeRef.current = mode;
    setViewMode(mode);
    editorRef.current?.setEditable(mode === "write", false);
    editorRef.current?.view.dom.setAttribute("aria-readonly", String(mode !== "write"));
    if (mode === "source") window.setTimeout(() => sourceRef.current?.focus(), 0);
    if (mode === "write") window.setTimeout(() => editorRef.current?.commands.focus(), 0);
  }, []);

  const activateVault = useCallback(async (path: string, restore: boolean) => {
    const request = ++loadRequest.current;
    try {
      await flushAll();
      if (request !== loadRequest.current) return;
      loadingRef.current = true;
      setLoading(true);
      if (restore) await restoreVaultAccess(path);
      const next = await listVault(path);
      if (request !== loadRequest.current) return;
      vaultRef.current = path;
      selectedRef.current = "";
      contentRef.current = "";
      setVaultPath(path);
      setEntries(next);
      setSelectedPath("");
      setContent("");
      setMediaUrl("");
      setWorkspaceView("all");
      setFolderPath("");
      setExpanded(new Set());
      setSearchQuery("");
      setSaveState("saved");
      loadMarkdownNote(editorRef.current, "");
      persistSession(path, "");
      rememberVault(path);
      setVaultMenuOpen(false);
      resetNavigation({ vault: path, view: "all", path: "" });
      setNotice("Workspace opened.");
    } catch (error) {
      if (request === loadRequest.current) setNotice(`Couldn't open workspace: ${errorMessage(error)}`);
    } finally {
      if (request === loadRequest.current) { loadingRef.current = false; setLoading(false); }
    }
  }, [flushAll, persistSession, rememberVault, resetNavigation]);

  // A file opened from outside Comet (a double-click on a board in the file
  // manager, "Open with"): go to its workspace and open it there. A file that
  // is in no workspace is not opened behind the user's back; Comet asks first,
  // because opening it means adding its folder as a workspace.
  const [outsideFile, setOutsideFile] = useState("");
  const openFileInWorkspace = useCallback(async (file: string, workspace: string) => {
    if (!samePath(vaultRef.current, workspace)) await activateVault(workspace, true);
    if (!samePath(vaultRef.current, workspace)) return;
    // The path is matched against what the workspace lists, so that its exact spelling is the workspace's own.
    const listed = (await listVault(workspace).catch(() => [])).find((entry) => entry.kind === "file" && samePath(entry.path, file));
    if (!listed) { setNotice("Comet could not find that file in its workspace."); return; }
    await selectNote(listed.path);
  }, [activateVault, selectNote]);
  const openOutsideFiles = useCallback(async () => {
    if (!desktopAvailable) return;
    const files = await invoke<string[]>("take_opened_files").catch(() => [] as string[]);
    const file = files[files.length - 1];
    if (!file) return;
    // Wait for a workspace that is still loading, so that it does not replace what is opened here.
    for (let waited = 0; loadingRef.current && waited < 50; waited += 1) await new Promise((done) => window.setTimeout(done, 100));
    const workspace = workspaceOfFile(file, readVaultList());
    if (workspace) await openFileInWorkspace(file, workspace);
    else if (folderOfFile(file)) setOutsideFile(file);
  }, [openFileInWorkspace]);
  const openOutsideFilesRef = useRef(openOutsideFiles);
  openOutsideFilesRef.current = openOutsideFiles;
  useEffect(() => {
    if (!desktopAvailable) return;
    let active = true;
    let stop: (() => void) | undefined;
    void listen("comet-open-files", () => { void openOutsideFilesRef.current(); }).then((unlisten) => { if (active) stop = unlisten; else unlisten(); }, () => undefined);
    // A file given at launch: after the last workspace has had its moment to start loading.
    const timer = window.setTimeout(() => { void openOutsideFilesRef.current(); }, 500);
    return () => { active = false; window.clearTimeout(timer); stop?.(); };
  }, []);

  // Sync between computers. The desktop app says which files a sync changed here;
  // the list is read again, and the open file is shown as it now is.
  const syncChanged = useCallback(async (vault: string, paths: string[]) => {
    if (!vault || !vaultRef.current || !sameSyncPath(vaultRef.current, vault)) return;
    vault = vaultRef.current;
    // Tags, calendar, feeds and the like that arrived are put together with what is here.
    void workspaceData.filesChanged(vault, kindsOfPaths(paths));
    let next: Entry[];
    try { next = await listVault(vault); } catch { return; }
    if (vaultRef.current !== vault) return;
    setEntries(next);
    const open = selectedRef.current;
    if (!open || !touchedBy(paths, open)) return;
    const kind = fileKind(open);
    const editable = isTextFile(open) || ["link", "todo", "whiteboard"].includes(kind);
    const present = next.some((entry) => entry.path === open);
    if (saveQueue.current!.unsaved === open) {
      // Typed since Comet last saved: what was typed stays and is saved as usual.
      // The version that arrived is kept beside it instead of being written over.
      if (!present || !editable) return;
      try {
        const incoming = await readNote(vault, open);
        if (selectedRef.current !== open || incoming === contentRef.current) return;
        const copy = conflictCopyPath(open, new Date());
        await createNote(vault, copy, incoming);
        setNotice(`"${fileName(open)}" changed on another computer while you were typing. Your version is kept; the other one is saved next to it as "${fileName(copy)}".`);
        if (vaultRef.current === vault) setEntries(await listVault(vault));
      } catch { /* the other computer still has its version, put aside when ours arrives */ }
      return;
    }
    try { await flushAll(); } catch { return; }
    if (selectedRef.current !== open || vaultRef.current !== vault) return;
    if (!present) {
      // removed on another computer (the file itself was put aside, not destroyed)
      selectedRef.current = ""; contentRef.current = "";
      setSelectedPath(""); setContent("");
      setWorkspaceView((view) => (view === "note" || view === "file" || view === "todo" || view === "whiteboard" ? "all" : view));
      loadMarkdownNote(editorRef.current, "");
      persistSession(vault, "");
      setNotice(`"${fileName(open)}" was removed on another computer.`);
      return;
    }
    if (!editable) return;
    try {
      const disk = await readNote(vault, open);
      if (selectedRef.current !== open || saveQueue.current!.unsaved || disk === contentRef.current) return;
      if ((kind === "todo" && !parseTodo(disk)) || (kind === "whiteboard" && !parseWhiteboard(disk))) { selectNoteRef.current(open); return; }
      contentRef.current = disk;
      setContent(disk);
      if (isMarkdown(open)) loadMarkdownNote(editorRef.current, disk);
      setSaveState("saved");
    } catch { /* it is read again the next time the file is opened */ }
  }, [flushAll, persistSession]);
  const syncChangedRef = useRef(syncChanged);
  syncChangedRef.current = syncChanged;
  useEffect(() => {
    if (!desktopAvailable) return;
    let active = true;
    const stops: (() => void)[] = [];
    const keep = (unlisten: () => void) => { if (active) stops.push(unlisten); else unlisten(); };
    // Before a sync reads the folder it asks for what is still being typed to be saved.
    void listen<{ id?: number }>("lan-sync-flush", async (event) => {
      try { await saveQueue.current?.flushAll(); } catch { /* an edit that can't be saved stays in the editor */ }
      try { await workspaceData.flush(); } catch { /* written with the next change */ }
      void invoke("lan_sync_flushed", { id: event.payload?.id ?? 0 }).catch(() => undefined);
    }).then(keep, () => undefined);
    void listen<{ vault?: string; paths?: string[] }>("lan-sync-changed", (event) => {
      const paths = Array.isArray(event.payload?.paths) ? event.payload.paths.filter((path): path is string => typeof path === "string") : [];
      void syncChangedRef.current(typeof event.payload?.vault === "string" ? event.payload.vault : "", paths);
    }).then(keep, () => undefined);
    // kept copies are named with this computer's local time
    void invoke("lan_sync_status", { zone: timeZoneMinutes() }).catch(() => undefined);
    return () => { active = false; stops.forEach((stop) => stop()); };
  }, []);

  const openVault = useCallback(async () => {
    if (!desktopAvailable) { setDesktopInfoOpen(true); setVaultMenuOpen(false); return; }
    try {
      const path = await open({ directory: true, multiple: false, title: "Open your Comet vault" });
      if (path && !Array.isArray(path)) await activateVault(path, false);
    } catch (error) { setNotice(`Couldn't open workspace: ${errorMessage(error)}`); }
  }, [activateVault]);

  const activateSample = useCallback(async () => {
    const request = ++loadRequest.current;
    try {
      await flushAll();
      if (request !== loadRequest.current) return;
      const sample = initialSample();
      vaultRef.current = SAMPLE_ROOT; selectedRef.current = sample.path; contentRef.current = sample.content;
      setVaultPath(SAMPLE_ROOT); setEntries(sample.entries); setSelectedPath(sample.path); setContent(sample.content); setMediaUrl(sample.mediaUrl);
      setExpanded(new Set()); setFolderPath(""); setVaultMenuOpen(false);
      modeRef.current = sample.path && !isMarkdown(sample.path) ? "source" : "write";
      setViewMode(modeRef.current);
      setWorkspaceView(sample.view);
      loadMarkdownNote(editorRef.current, isMarkdown(sample.path) ? sample.content : "");
      resetNavigation({ vault: SAMPLE_ROOT, view: sample.view, path: sample.path });
      rememberVault(SAMPLE_ROOT);
    } catch (error) { setNotice(`Couldn't switch workspace: ${errorMessage(error)}`); }
  }, [flushAll, rememberVault, resetNavigation]);

  /** AFFiNE's page menu duplicates the page; in a folder of files the
   * honest version is a copy beside the original, opened as it lands. */
  const duplicateEntry = useCallback(async (node: TreeNode) => {
    setContextMenu(null);
    try {
      const text = await readNote(vaultRef.current, node.path);
      const folder = parentPath(node.path) || vaultRef.current;
      const taken = new Set(entriesRef.current.map((entry) => normalizePath(entry.path)));
      const named = (suffix: string) => {
        const stem = `${displayEntryName(node.name)}${suffix}`;
        const special = /\.(?:comet-todo|comet-whiteboard|canva|url)$/i.exec(node.name);
        if (special) return stem + (special[0].toLowerCase() === ".comet-whiteboard" ? ".canva" : special[0]);
        return stem + (/\.[^./\\]+$/.test(node.name) ? node.name.match(/\.[^./\\]+$/)![0] : "");
      };
      let candidate = named(" copy");
      for (let n = 2; taken.has(normalizePath(joinPath(folder, candidate))); n++) candidate = named(` copy ${n}`);
      const path = joinPath(folder, candidate);
      await createNote(vaultRef.current, path, text);
      await refresh(vaultRef.current);
      setNotice(`Duplicated as ${candidate}.`);
      await selectNote(path);
    } catch {
      setNotice("Couldn't duplicate that file.");
    }
  }, [refresh, selectNote]);

  const openCreate = useCallback((kind: "note" | "folder" | "todo" | "whiteboard", folder: string) => {
    setEntryName("");
    setDialogError("");
    setDialogBusy(false);
    setCreateDialog({ kind, folder });
    setContextMenu(null);
  }, []);

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!createDialog || dialogBusy) return;
    const extension = createDialog.kind === "todo" ? ".comet-todo" : createDialog.kind === "whiteboard" ? ".canva" : "";
    const proposed = extension && entryName.trim() && !entryName.trim().toLowerCase().endsWith(extension) ? `${entryName.trim()}${extension}` : entryName;
    const { name, error } = validEntryName(proposed, createDialog.kind === "todo" || createDialog.kind === "whiteboard" ? "file" : createDialog.kind);
    if (error) {
      setDialogError(error);
      return;
    }
    const path = joinPath(createDialog.folder, name);
    setDialogBusy(true);
    setDialogError("");
    try {
      if (createDialog.kind === "note") await createNote(vaultRef.current, path, fileKind(path) === "todo" ? serializeTodo(newTodoDocument()) : fileKind(path) === "whiteboard" ? serializeWhiteboard(newWhiteboard()) : "");
      else if (createDialog.kind === "todo") await createNote(vaultRef.current, path, serializeTodo(newTodoDocument()));
      else if (createDialog.kind === "whiteboard") await createNote(vaultRef.current, path, serializeWhiteboard(newWhiteboard()));
      else await createFolder(vaultRef.current, path);
      await refresh(vaultRef.current);
      setExpanded((previous) => new Set([...previous, createDialog.folder, ...(createDialog.kind === "folder" ? [path] : [])]));
      setCreateDialog(null);
      if (createDialog.kind !== "folder") {
        if (createDialog.kind === "note") changeMode("write");
        await selectNote(path);
        window.setTimeout(() => editorRef.current?.commands.focus(), 0);
      } else {
        setNotice(`Folder "${name}" created.`);
      }
    } catch (error) {
      setDialogError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  };

  const showOverview = useCallback(async (view: "all" | "folders" | "pinned" | "favorites" | "tree" | "brain" | "calendar" | "subscriptions" | "rss" | "tools", record = true, tool: ToolId | null = null): Promise<boolean> => {
    const request = ++loadRequest.current;
    try {
      await flushAll();
      if (request !== loadRequest.current) return false;
      loadingRef.current = false;
      setLoading(false);
      setWorkspaceView(view);
      if (view === "tools") setActiveTool(tool);
      if (record) recordNavigation(view, "", tool);
      setSearchQuery("");
      if (window.innerWidth <= 760) setExplorerOpen(false);
      return true;
    } catch {
      if (request === loadRequest.current) {
        loadingRef.current = false;
        setLoading(false);
        setNotice("Couldn't save this note. Retry the save before leaving it.");
      }
      return false;
    }
  }, [flushAll, recordNavigation]);

  const showFolder = useCallback(async (path: string, record = true): Promise<boolean> => {
    const request = ++loadRequest.current;
    try {
      await flushAll();
      if (request !== loadRequest.current) return false;
      loadingRef.current = false;
      setLoading(false);
      setFolderPath(path);
      setWorkspaceView("folder");
      if (record) recordNavigation("folder", path);
      setExpanded((previous) => new Set([...previous, path]));
      expandParents(path, vaultRef.current);
      setSearchQuery("");
      if (window.innerWidth <= 760) setExplorerOpen(false);
      return true;
    } catch {
      if (request === loadRequest.current) {
        loadingRef.current = false;
        setLoading(false);
        setNotice("Couldn't save this note. Retry the save before leaving it.");
      }
      return false;
    }
  }, [expandParents, flushAll, recordNavigation]);
  showFolderRef.current = (path) => { void showFolder(path); };

  const showSettings = useCallback(async (record = true): Promise<boolean> => {
    if (workspaceView === "settings") return true;
    const request = ++loadRequest.current;
    try {
      await flushAll();
      if (request !== loadRequest.current) return false;
      loadingRef.current = false;
      setLoading(false);
      previousWorkspaceView.current = workspaceView;
      setWorkspaceView("settings");
      if (record) recordNavigation("settings");
      setContextMenu(null);
      if (window.innerWidth <= 760) setExplorerOpen(false);
      return true;
    } catch {
      if (request === loadRequest.current) {
        loadingRef.current = false;
        setLoading(false);
        setNotice("Couldn't save this note. Retry the save before opening settings.");
      }
      return false;
    }
  }, [flushAll, workspaceView, recordNavigation]);

  const navigateHistory = useCallback(async (direction: -1 | 1) => {
    if (navigatingHistory.current) return;
    const current = historyRef.current;
    let index = current.index + direction;
    while (index >= 0 && index < current.items.length) {
      const point = current.items[index];
      const exists = !["note", "file", "todo", "whiteboard", "folder"].includes(point.view) || entries.some((item) => item.path === point.path && (point.view === "folder" ? item.kind === "folder" : item.kind === "file"));
      if (point.vault === vaultRef.current && exists) break;
      index += direction;
    }
    if (index < 0 || index >= current.items.length) return;
    navigatingHistory.current = true;
    const point = current.items[index];
    try {
      const success = point.view === "note" || point.view === "file" || point.view === "todo" || point.view === "whiteboard" ? await selectNote(point.path, false)
        : point.view === "folder" ? await showFolder(point.path, false)
        : point.view === "settings" ? await showSettings(false)
        : await showOverview(point.view, false, point.tool ?? null);
      if (success && historyRef.current === current) {
        const next = { ...current, index }; historyRef.current = next; setHistory(next);
      }
    } finally { navigatingHistory.current = false; }
  }, [entries, selectNote, showFolder, showOverview, showSettings]);

  const goToPath = (plan: PathPlan) => {
    if (plan.kind === "error") return;
    setPathEditing(false);
    pathInputRef.current?.blur();
    setSearchQuery("");
    if (plan.kind === "root") void showOverview("all");
    else if (plan.kind === "folder") void showFolder(plan.path);
    else if (plan.kind === "note") void selectNote(plan.path);
    else if (plan.kind === "create") {
      ++loadRequest.current;
      loadingRef.current = false;
      setLoading(false);
      setDialogError("");
      setDialogBusy(false);
      setPathCreateDialog({ ...plan, vault: vaultRef.current });
    }
  };

  const submitPath = (event: FormEvent) => {
    event.preventDefault();
    goToPath(planWorkspacePath(pathEditing ? pathDraft : displayedPath, vaultRef.current, entries));
  };

  const confirmPathCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!pathCreateDialog || dialogBusy) return;
    setDialogBusy(true);
    setDialogError("");
    try {
      await flushAll();
      if (vaultRef.current !== pathCreateDialog.vault) throw new Error("The workspace changed. Please enter the path again.");
      // Every directory is created exclusively, one at a time, after the
      // previous component was containment-checked by the bridge.
      if (pathCreateDialog.target === "folder") {
        for (const folder of pathCreateDialog.missingFolders) await createFolder(pathCreateDialog.vault, folder);
      } else await createNote(pathCreateDialog.vault, pathCreateDialog.path, fileKind(pathCreateDialog.path) === "todo" ? serializeTodo(newTodoDocument()) : fileKind(pathCreateDialog.path) === "whiteboard" ? serializeWhiteboard(newWhiteboard()) : "");
      try {
        await refresh(pathCreateDialog.vault);
      } catch {
        setNotice("The note was created, but the folder list couldn't refresh.");
      }
      expandParents(pathCreateDialog.path, pathCreateDialog.vault);
      setPathCreateDialog(null);
      if (pathCreateDialog.target === "folder") await showFolder(pathCreateDialog.path);
      else {
        changeMode("write");
        await selectNote(pathCreateDialog.path);
        window.setTimeout(() => editorRef.current?.commands.focus(), 0);
      }
    } catch (error) {
      // Refresh the listing after a collision or partial parent creation.
      void refresh(pathCreateDialog.vault).catch(() => undefined);
      setDialogError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  };

  const toggleFocus = () => {
    if (focusMode) {
      setExplorerOpen(previousExplorerOpen.current);
      setFocusMode(false);
    } else {
      previousExplorerOpen.current = explorerOpen;
      setExplorerOpen(false);
      setFocusMode(true);
    }
  };

  const openRename = (node: TreeNode) => {
    const initial =
      node.kind === "folder"
        ? node.name
        : isMarkdown(node.name)
          ? noteTitle(node.name)
          : displayEntryName(node.name);
    setEntryName(initial);
    setDialogError("");
    setDialogBusy(false);
    setContextMenu(null);
    setRenameNode(node);
  };

  const remapOpenPaths = useCallback(async (from: string, to: string, metaOverride?: WorkspaceMeta) => {
    let selectedToReload = "";
    if (selectedRef.current && isPathInside(selectedRef.current, from)) {
      const nextPath = remapPath(selectedRef.current, from, to);
      selectedRef.current = nextPath;
      setSelectedPath(nextPath);
      if (workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard") {
        selectedToReload = nextPath;
        loadingRef.current = true;
        setLoading(true);
      }
      if (isSamplePath(vaultRef.current)) saveSampleSelection(nextPath);
      else persistSession(vaultRef.current, nextPath);
    }
    setFolderPath((previous) => previous ? remapPath(previous, from, to) : previous);
    setSelection((previous) => new Set([...previous].map((path) => remapPath(path, from, to))));
    selectionAnchor.current = remapPath(selectionAnchor.current, from, to);
    remapNavigation(from, to);
    skipMetaUndoRef.current += 1;
    try {
      commitMeta((current) => metaOverride ?? renameMeta(current, from, to));
    } finally {
      skipMetaUndoRef.current -= 1;
    }
    setExpanded((previous) => new Set([...previous].map((path) => remapPath(path, from, to))));
    await refresh(vaultRef.current);
    if (selectedToReload) await selectNote(selectedToReload);
  }, [commitMeta, persistSession, refresh, remapNavigation, selectNote, workspaceView]);

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!renameNode || dialogBusy) return;
    const kind = renameNode.kind === "folder" ? "folder" : "file";
    const candidateName = kind === "file" ? preserveRenamedExtension(renameNode.name, entryName) : entryName;
    const { name, error } = validEntryName(candidateName, kind);
    if (error) { setDialogError(error); return; }
    const fromPath = renameNode.path;
    const destination = joinPath(parentPath(fromPath), name);
    if (destination === fromPath) { setRenameNode(null); return; }
    const vault = vaultRef.current;
    const prevMeta = metaRef.current;
    setDialogBusy(true);
    setDialogError("");
    try {
      await flushAll();
      await renameEntry(vault, fromPath, destination);
      await remapOpenPaths(fromPath, destination);
      const afterMeta = metaRef.current;
      recordAppAction({
        undo: async () => {
          if (vaultRef.current !== vault) return;
          await flushAll();
          await renameEntry(vault, destination, fromPath);
          await remapOpenPaths(destination, fromPath, prevMeta);
        },
        redo: async () => {
          if (vaultRef.current !== vault) return;
          await flushAll();
          await renameEntry(vault, fromPath, destination);
          await remapOpenPaths(fromPath, destination, afterMeta);
        },
      });
      setSearchQuery("");
      setRenameNode(null);
      setNotice(`Renamed to “${displayEntryName(name)}”.`);
    } catch (error) {
      setDialogError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  };

  const openDelete = (node: TreeNode) => {
    setDialogError("");
    setDialogBusy(false);
    setContextMenu(null);
    setDeleteNode(node);
  };

  const confirmDelete = async () => {
    if (!deleteNode || dialogBusy) return;
    setDialogBusy(true);
    setDialogError("");
    try {
      await flushAll();
      await deleteEntry(vaultRef.current, deleteNode.path);
      if (selectedRef.current && isPathInside(selectedRef.current, deleteNode.path)) {
        selectedRef.current = "";
        contentRef.current = "";
        setSelectedPath("");
        setContent("");
        setWorkspaceView("all");
        recordNavigation("all");
        loadMarkdownNote(editorRef.current, "");
        if (isSamplePath(vaultRef.current)) saveSampleSelection("");
        else persistSession(vaultRef.current, "");
      }
      if (folderPath && isPathInside(folderPath, deleteNode.path)) {
        setFolderPath("");
        if (workspaceView === "folder") { setWorkspaceView("all"); recordNavigation("all"); }
        else if (workspaceView === "settings" && previousWorkspaceView.current === "folder") previousWorkspaceView.current = "all";
      }
      commitMeta((current) => removeMeta(current, deleteNode.path));
      setSelection((previous) => new Set([...previous].filter((path) => !isPathInside(path, deleteNode.path))));
      setExpanded((previous) => new Set([...previous].filter((path) => !isPathInside(path, deleteNode.path))));
      setSearchQuery("");
      await refresh(vaultRef.current);
      setDeleteNode(null);
      setNotice(`Deleted “${displayEntryName(deleteNode.name)}”.`);
    } catch (error) {
      setDialogError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  };

  const openBulkDelete = () => {
    const roots = selectionRoots([...selectionRef.current]);
    const selected = roots.map((path) => entries.find((entry) => entry.path === path)).filter((entry): entry is Entry => Boolean(entry));
    if (!selected.length) { setNotice("Select one or more items first."); return; }
    setDialogBusy(false); setDialogError(""); setBulkDelete(selected);
  };
  const confirmBulkDelete = async () => {
    if (!bulkDelete || dialogBusy) return;
    setDialogBusy(true); setDialogError("");
    const vault = vaultRef.current; const removed: Entry[] = []; const failed: { entry: Entry; error: string }[] = [];
    try {
      await flushAll();
      if (vaultRef.current !== vault) throw new Error("The workspace changed. Please select the items again.");
      for (const entry of bulkDelete) {
        try { await deleteEntry(vault, entry.path); removed.push(entry); }
        catch (error) { failed.push({ entry, error: errorMessage(error) }); }
      }
      if (removed.length) {
        const isRemoved = (path: string) => removed.some((entry) => isPathInside(path, entry.path));
        commitMeta((current) => removed.reduce((meta, entry) => removeMeta(meta, entry.path), current));
        const remaining = new Set([...selectionRef.current].filter((path) => !isRemoved(path)));
        selectionRef.current = remaining; setSelection(remaining);
        setExpanded((previous) => new Set([...previous].filter((path) => !isRemoved(path))));
        if (selectedRef.current && isRemoved(selectedRef.current)) {
          selectedRef.current = ""; contentRef.current = ""; setSelectedPath(""); setContent(""); setMediaUrl("");
          setWorkspaceView("all"); loadMarkdownNote(editorRef.current, "");
          if (isSamplePath(vault)) saveSampleSelection(""); else persistSession(vault, "");
          recordNavigation("all");
        }
        if (folderPath && isRemoved(folderPath)) { setFolderPath(""); if (workspaceView === "folder") { setWorkspaceView("all"); recordNavigation("all"); } }
      }
      try { await refresh(vault); } catch { setNotice("Some items were deleted, but the workspace couldn't refresh."); }
      if (failed.length) {
        setBulkDelete(failed.map(({ entry }) => entry));
        setDialogError(`${removed.length} deleted. ${failed.map(({ entry, error }) => `${entry.name}: ${error}`).join(" ")} A folder that failed may have been partially deleted.`);
      } else { setBulkDelete(null); setNotice(`${removed.length} ${removed.length === 1 ? "item" : "items"} permanently deleted.`); }
    } catch (error) { setDialogError(errorMessage(error)); }
    finally { setDialogBusy(false); }
  };

  const openLink = () => {
    if (!editorRef.current) return;
    const linked = String(editorRef.current.getAttributes("link").href || "");
    setLinkValue(fileUrlToPath(linked) ?? linked);
    setDialogError("");
    setLinkOpen(true);
  };

  const submitLink = (event: FormEvent) => {
    event.preventDefault();
    const current = editorRef.current;
    if (!current) return;
    try {
      const raw = linkValue.trim();
      // a folder or a file of this computer: saved with the path as typed
      // ([Path](C:\Users\…)), and opened in the file manager when clicked
      const place = systemPath(raw);
      if (place) {
        if (current.state.selection.empty && !current.isActive("link")) current.chain().focus().insertContent({ type: "text", text: raw.replace(/^["']|["']$/g, ""), marks: [{ type: "link", attrs: { href: place } }] }).unsetMark("link").run();
        else if (current.isActive("link")) current.chain().focus().extendMarkRange("link").setLink({ href: place }).run();
        else current.chain().focus().setLink({ href: place }).run();
        setLinkOpen(false);
        return;
      }
      const href = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? `mailto:${raw}` : `https://${raw}`;
      const url = new URL(href);
      if (!["http:", "https:", "mailto:"].includes(url.protocol) || !raw) throw new Error();
      if (current.state.selection.empty && !current.isActive("link")) {
        current.chain().focus().insertContent({ type: "text", text: url.href, marks: [{ type: "link", attrs: { href: url.href } }] }).run();
      } else {
        current.chain().focus().extendMarkRange("link").setLink({ href: url.href }).run();
      }
      setLinkOpen(false);
    } catch {
      setDialogError("Enter a web address, an email address, or the full path of a folder or file.");
    }
  };

  const openCapture = useCallback(() => {
    setCaptureType("text");
    setCaptureText("");
    setCaptureImage("");
    setCaptureFiles([]); setCapturePaths([]); setCaptureDragOver(false);
    setCaptureFolder(workspaceDestination);
    setDialogError("");
    setDialogBusy(false);
    setContextMenu(null);
    setCaptureOpen(true);
  }, [workspaceDestination]);

  const chooseImage = async () => {
    if (isSamplePath(vaultRef.current)) {
      setDialogError("Open a local vault to capture an image.");
      return;
    }
    try {
      const path = await open({
        multiple: false,
        title: "Choose an image",
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp"] }],
      });
      if (path && !Array.isArray(path)) {
        setCaptureImage(path);
        setDialogError("");
      }
    } catch (error) {
      setDialogError(errorMessage(error));
    }
  };

  const chooseCaptureFiles = async () => {
    if (isSamplePath(vaultRef.current)) { captureInputRef.current?.click(); return; }
    try {
      const chosen = await open({ directory: false, multiple: true, title: "Choose files to capture" });
      if (chosen) { setCapturePaths(Array.isArray(chosen) ? chosen : [chosen]); setCaptureFiles([]); setDialogError(""); }
    } catch (error) { setDialogError(errorMessage(error)); }
  };

  const submitCapture = async (event: FormEvent) => {
    event.preventDefault();
    if (dialogBusy) return;
    if (captureType === "file") {
      if (!captureFiles.length && !capturePaths.length) { setDialogError("Choose or drop one or more files first."); return; }
      if (captureFolder !== vaultRef.current && !entries.some((entry) => entry.kind === "folder" && entry.path === captureFolder)) { setDialogError("Choose a folder inside your current workspace."); return; }
      setCaptureOpen(false);
      if (capturePaths.length) void importPaths(capturePaths, captureFolder);
      else void importBrowserFiles(captureFiles, captureFolder);
      return;
    }
    let body = captureText.trim();
    let captureTitle = captureType === "image" ? fileName(captureImage).replace(/\.[^.]+$/, "") : body.split(/\s+/).slice(0, 6).join(" ");
    if (captureType === "image" && !captureImage) {
      setDialogError("Choose an image to capture.");
      return;
    }
    if (captureType !== "image" && !body) {
      setDialogError(captureType === "link" ? "Paste a link to capture." : "Write something to capture.");
      return;
    }
    if (captureType === "link") {
      try {
        const url = new URL(body);
        if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error();
        captureTitle = url.hostname;
        body = serializeShortcut(url.href);
      } catch {
        setDialogError("Enter a complete http or https link.");
        return;
      }
    }
    if (captureFolder !== vaultRef.current && !entries.some((entry) => entry.kind === "folder" && entry.path === captureFolder)) {
      setDialogError("Choose a folder inside your current workspace.");
      return;
    }
    setDialogBusy(true);
    setDialogError("");
    try {
      await flushAll();
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      if (captureType === "image") {
        const name = `${stamp}-${fileName(captureImage).replace(/[^a-zA-Z0-9._-]/g, "-")}`;
        const dest = joinPath(captureFolder, name);
        await invoke("copy_asset", { vault: vaultRef.current, src: captureImage, dest });
        body = `![${fileName(captureImage).replace(/[\[\]]/g, "")}](./${name})${body ? `\n\n${body}` : ""}`;
      }
      const title = captureTitle.replace(/[\\/:*?"<>|\x00-\x1f]/g, "").slice(0, 45).trim() || "Quick capture";
      const path = joinPath(captureFolder, `${title} - ${stamp}.${captureType === "link" ? "url" : "md"}`);
      await createNote(vaultRef.current, path, body);
      await refresh(vaultRef.current);
      setExpanded((previous) => new Set([...previous, captureFolder]));
      setCaptureOpen(false);
      if (captureType !== "link") changeMode("write");
      await selectNote(path);
      setNotice(`Captured to ${captureFolder === vaultRef.current ? "workspace" : fileName(captureFolder)}.`);
    } catch (error) {
      setDialogError(errorMessage(error));
    } finally {
      setDialogBusy(false);
    }
  };

  useEffect(() => {
    const query = searchQuery.trim();
    if (!query || !searchOpen) { setSearchResults([]); setSearching(false); return; }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try { await flushAll(); } catch { if (active) setNotice("Couldn't save; search may not include your latest changes."); }
        const tagOnly = query.startsWith("#");
        const term = (tagOnly ? query.slice(1) : query).trim().toLowerCase();
        const matchingTags = metadata.tags.filter((tag) => tag.name.toLowerCase().includes(term));
        const ids = new Set(matchingTags.map((tag) => tag.id));
        const matched = entries.filter((entry) => {
          const hasTag = itemMeta(metadata, entry.path).tags.some((id) => ids.has(id));
          return tagOnly ? hasTag : entry.name.toLowerCase().includes(term) || hasTag;
        }).map((entry) => ({ path: entry.path, name: entry.name, snippet: itemMeta(metadata, entry.path).tags.map((id) => metadata.tags.find((tag) => tag.id === id)?.name).filter(Boolean).map((name) => `#${name}`).join(" ") || (entry.kind === "folder" ? "Folder" : "File") }));
        const contentResults = tagOnly ? [] : await searchVault(vaultPath, query);
        const combined = new Map<string, SearchHit>();
        for (const result of [...matched, ...contentResults]) combined.set(result.path, result);
        return [...combined.values()].slice(0, 100);
      })().then((results) => { if (active) setSearchResults(results); })
        .catch(() => { if (active) setNotice("Search couldn't finish. Please try again."); })
        .finally(() => { if (active) setSearching(false); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [entries, flushAll, metadata, searchOpen, searchQuery, vaultPath]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!desktopAvailable) return;
    let active = true;
    let unlistenStep: (() => void) | null = null;
    void listen<string>("comet-update-step", (event) => {
      if (!active) return;
      if (event.payload === "downloading" || event.payload === "opening") {
        setUpdateInstallStep(event.payload);
      }
    })
      .then((stop) => {
        if (!active) stop();
        else unlistenStep = stop;
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unlistenStep?.();
    };
  }, []);

  useEffect(() => {
    if (!desktopAvailable) return;
    let active = true;
    const unlisten: Array<() => void> = [];
    const windowHandle = getCurrentWindow();
    // The initially hidden native window is shown only after its handlers are
    // ready. A failed tray or listener setup always falls back to a visible app.
    void (async () => {
      let available = false, handlersReady = false;
      try {
        available = await invoke<boolean>("tray_available").catch(() => false);
        const finishAndQuit = async () => {
          if (quitting.current) return;
          if (activeUploads.current) { await windowHandle.show().catch(() => undefined); setNotice("Wait for file imports to finish before quitting."); return; }
          quitting.current = true;
          (document.activeElement as HTMLElement | null)?.blur?.();
          editorRef.current?.setEditable(false, false);
          flushSync(() => setQuitPending(true));
          quitStatus.current?.focus({ preventScroll: true });
          try {
            await flushAll();
            await invoke("quit_app");
          } catch {
            await windowHandle.show().catch(() => undefined);
            setNotice("Couldn't save your changes, so Comet stayed open. Retry before quitting.");
          } finally {
            quitting.current = false; setQuitPending(false);
            editorRef.current?.setEditable(modeRef.current === "write" && isMarkdown(selectedRef.current), false);
          }
        };
        const stopClose = await windowHandle.onCloseRequested(async (event) => {
          event.preventDefault();
          const hideToTray = settingsRef.current.closeToTray && available && handlersReady;
          if (!hideToTray) { await finishAndQuit(); return; }
          try { await flushAll(); await windowHandle.hide(); }
          catch { setNotice("Couldn't save your changes or hide the window, so Comet stayed open. Retry before closing."); }
        });
        if (!active) { stopClose(); return; }
        unlisten.push(stopClose);
        const stopQuit = await listen("comet-request-quit", async () => { await finishAndQuit(); });
        if (!active) { stopQuit(); return; }
        unlisten.push(stopQuit);
        handlersReady = true;
        setTrayAvailable(available);
      } catch {
        available = false;
        if (active) setTrayAvailable(false);
      } finally {
        if (active && (!available || !handlersReady || !settingsRef.current.startInTray)) await windowHandle.show().catch(() => undefined);
      }
    })();
    return () => { active = false; unlisten.forEach((stop) => stop()); };
  }, [flushAll]);

  const modalOpen = Boolean(quitPending || bulkDelete || workspaceCustomize || createDialog || pathCreateDialog || renameNode || deleteNode || linkOpen || hyperlinkDialog || captureOpen || desktopInfoOpen || searchOpen || tagDialogOpen || moveDialog);
  useEffect(() => {
    if (!modalOpen) return;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
    if (!dialog) return;
    const focusable = () => [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.getClientRects().length > 0);
    if (!dialog.contains(document.activeElement)) focusable()[0]?.focus();
    const trapTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); return; }
      const active = document.activeElement;
      if (!dialog.contains(active) || (event.shiftKey && active === items[0]) || (!event.shiftKey && active === items[items.length - 1])) {
        event.preventDefault();
        (event.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    };
    document.addEventListener("keydown", trapTab, true);
    return () => document.removeEventListener("keydown", trapTab, true);
  }, [modalOpen, searchOpen, tagDialogOpen, moveDialog]);

  useEffect(() => {
    const sideButton = (event: globalThis.MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      if (event.type === "mousedown" && !modalOpen && !restoring) void navigateHistory(event.button === 3 ? -1 : 1);
    };
    window.addEventListener("mousedown", sideButton, true);
    window.addEventListener("auxclick", sideButton, true);
    return () => { window.removeEventListener("mousedown", sideButton, true); window.removeEventListener("auxclick", sideButton, true); };
  }, [modalOpen, navigateHistory, restoring]);

  const focusSearch = () => { setSearchOpen(true); };

  const toggleFolder = useCallback((path: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const visibleTreePaths = useMemo(() => {
    const paths: string[] = [];
    const walk = (nodes: TreeNode[]) => { for (const node of nodes) { paths.push(node.path); if (node.kind === "folder" && expanded.has(node.path)) walk(node.children); } };
    walk(tree); return paths;
  }, [tree, expanded]);
  const clearSelection = () => { deleteShortcutArmed.current = false; const empty = new Set<string>(); selectionRef.current = empty; selectionAnchor.current = ""; selectionAnchorOpened.current = false; setSelection(empty); };
  const activateSelection = (event: MouseEvent, entry: Entry, ordered: string[]) => {
    deleteShortcutArmed.current = true;
    const next = selectRange(selectionRef.current, selectionAnchor.current, ordered, entry.path, event.ctrlKey || event.metaKey, event.shiftKey, selectionAnchorOpened.current);
    selectionAnchorOpened.current = next.open;
    selectionRef.current = next.selected; selectionAnchor.current = next.anchor; setSelection(next.selected);
    if (next.open) { if (entry.kind === "folder") void showFolder(entry.path); else void selectNote(entry.path); }
  };
  const handleTreeContext = useCallback((event: MouseEvent, item: TreeNode) => {
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || bounds.right;
    const y = event.clientY || bounds.bottom;
    const scale = Number(document.documentElement.style.zoom) || 1;
    const next = { x: Math.max(8, Math.min(x, window.innerWidth - 240 * scale)) / scale, y: Math.max(8, Math.min(y, window.innerHeight - 450 * scale)) / scale, node: item, folder: item.kind === "folder" ? item.path : parentPath(item.path) || vaultRef.current };
    // The three-dots button is a switch: a second click on it puts the menu away.
    // A right-click always opens the menu where the pointer is.
    const fromButton = event.type === "click";
    setContextMenu((open) => (fromButton && open?.node?.path === item.path ? null : next));
  }, []);

  const startVaultDrag = (event: React.PointerEvent, source: string) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const pointer = event.pointerId, sx = event.clientX, sy = event.clientY;
    let moving = false;
    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return;
      if (!moving && Math.hypot(next.clientX - sx, next.clientY - sy) < 4) return;
      if (!moving) liftForDrag([...document.querySelectorAll<HTMLElement>("[data-vault-path]")].find((item) => item.dataset.vaultPath === source) ?? null, sx, sy);
      moving = true; const seen = document.elementFromPoint(next.clientX, next.clientY)?.closest<HTMLElement>("[data-vault-path]");
      const row = seen ? restingRow(seen, "[data-vault-path]", next.clientX, next.clientY) : nearestRestingRow<HTMLElement>("[data-vault-path]", next.clientX, next.clientY);
      const rest = row && restRect(row);
      const value = row && rest && row.dataset.vaultPath && row.dataset.vaultPath !== source ? { path: row.dataset.vaultPath, after: next.clientY >= rest.top + rest.height / 2 } : null;
      const held = vaultDropRef.current;
      if (held?.path === value?.path && held?.after === value?.after) return;
      vaultDropRef.current = value; setVaultDrop(value);
      const rows = [...document.querySelectorAll<HTMLElement>("[data-vault-path]")];
      showArrangement(rows.find((item) => item.dataset.vaultPath === source) ?? null, value ? rows.find((item) => item.dataset.vaultPath === value.path) ?? null : null, !!value?.after, (element) => element.hasAttribute("data-vault-path"));
    };
    const cleanup = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", cancel); vaultDropRef.current = null; setVaultDrop(null); };
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return;
      const target = vaultDropRef.current;
      if (moving && target) settleArrangement(); else clearArrangement();
      cleanup();
      if (moving && target) {
        setVaults((previous) => {
          const reordered = reorderVaults(previous, source, target.path, target.after);
          if (JSON.stringify(previous) !== JSON.stringify(reordered)) {
            recordAppAction({
              undo: () => { setVaults(previous); saveVaultList(previous); },
              redo: () => { setVaults(reordered); saveVaultList(reordered); },
            });
          }
          saveVaultList(reordered);
          return reordered;
        });
      }
    };
    const cancel = (next: PointerEvent) => { if (next.pointerId === pointer) { clearArrangement(); cleanup(); } };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", finish); window.addEventListener("pointercancel", cancel);
  };

  const openNewMenu = (event: MouseEvent, folder: string) => {
    event.preventDefault(); event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || bounds.left, y = event.clientY || bounds.bottom;
    const scale = Number(document.documentElement.style.zoom) || 1;
    setContextMenu({ x: Math.max(8, Math.min(x, window.innerWidth - 240 * scale)) / scale, y: Math.max(8, Math.min(y, window.innerHeight - 225 * scale)) / scale, folder });
  };
  const entryContext = (event: MouseEvent, entry: Entry) => handleTreeContext(event, { ...entry, children: [] });
  const openEntry = (entry: Entry) => { if (entry.kind === "folder") void showFolder(entry.path); else void selectNote(entry.path); };

  /**
   * A note (or any file) onto a canvas, the AFFiNE way of seeing one document
   * as a page and as a board: a new `.canva` beside the file,
   * holding the file as a preview card under its title, already connected.
   * The file itself is untouched, and the board format does not change.
   */
  const openInCanvas = async (node: TreeNode) => {
    setContextMenu(null);
    if (node.kind !== "file") return;
    const vault = vaultRef.current;
    const place = relativePath(node.path, vault);
    if (!isWorkspaceFilePath(place)) { setNotice("That file can't go on a canvas inside this workspace."); return; }
    const heading = newWhiteboardItem("text", 40, 40);
    heading.text = `## ${noteTitle(displayEntryName(node.name))}`;
    const card = newWhiteboardItem("file", 40, 130);
    card.text = place;
    card.view = "preview";
    card.width = FILE_PREVIEW_SIZE.width;
    card.height = FILE_PREVIEW_SIZE.height;
    const board: WhiteboardDocument = {
      ...newWhiteboard(),
      items: [heading, card],
      connections: [{ from: heading.id, to: card.id, color: "#9c9fe1" }],
    };
    try {
      await flushAll().catch(() => undefined);
      const taken = new Set(entriesRef.current.map((entry) => normalizePath(entry.path).toLowerCase()));
      const folder = parentPath(node.path) || vault;
      const stem = `${noteTitle(displayEntryName(node.name))} canvas`;
      let name = `${stem}.canva`;
      let path = joinPath(folder, name);
      for (let n = 2; taken.has(normalizePath(path).toLowerCase()); n += 1) {
        name = `${stem} ${n}.canva`;
        path = joinPath(folder, name);
      }
      await createNote(vault, path, serializeWhiteboard(board));
      await refresh(vault);
      await selectNote(path);
    } catch (error) {
      setNotice(`Couldn't make the canvas: ${errorMessage(error)}`);
    }
  };
  const revealPath = async (path: string) => {
    setContextMenu(null);
    const vault = vaultRef.current;
    if (isSamplePath(vault) || !isPathInside(path, vault)) return;
    try {
      if (normalizePath(path) === normalizePath(vault)) await invoke("open_workspace_directory", { path: vault });
      else await invoke("reveal_vault_entry", { vault, path });
    } catch (error) { setNotice(`Couldn't show the path in your file explorer: ${errorMessage(error)}`); }
  };
  const toggleProperty = (path: string, property: "pinned" | "favorite") => {
    commitMeta((current) => updateItem(current, path, { [property]: !itemMeta(current, path)[property] }));
    setContextMenu(null);
  };
  const openTags = (path: string | null = null) => { setTagTarget(path); setTagDialogOpen(true); setContextMenu(null); };
  const createTag = (name: string, color: string): string => {
    const clean = name.trim();
    if (!clean || clean.length > 40) return "Use a tag name between 1 and 40 characters.";
    if (metaRef.current.tags.some((tag) => tag.name.toLowerCase() === clean.toLowerCase())) return "A tag with this name already exists.";
    const tag = { id: globalThis.crypto?.randomUUID?.() ?? `tag-${Date.now()}-${Math.random().toString(36).slice(2)}`, name: clean, color };
    commitMeta((current) => {
      const next = { ...current, tags: [...current.tags, tag] };
      return tagTarget ? updateItem(next, tagTarget, { tags: [...itemMeta(next, tagTarget).tags, tag.id] }) : next;
    });
    return "";
  };
  const deleteTag = (id: string) => commitMeta((current) => ({
    ...current,
    tags: current.tags.filter((tag) => tag.id !== id),
    items: Object.fromEntries(Object.entries(current.items).map(([path, item]) => [path, { ...item, tags: item.tags.filter((tag) => tag !== id) }])),
  }));
  const toggleTag = (path: string, id: string) => commitMeta((current) => {
    const tags = itemMeta(current, path).tags;
    return updateItem(current, path, { tags: tags.includes(id) ? tags.filter((tag) => tag !== id) : [...tags, id] });
  });

  const moveItem = useCallback(async (source: string, folder: string, reportError?: (message: string) => void, recordUndo = true) => {
    if (!isPathInside(source, vaultRef.current) || !isPathInside(folder, vaultRef.current)) return null;
    const request = ++loadRequest.current;
    const vault = vaultRef.current;
    const originalParent = parentPath(source) || vault;
    const prevMeta = metaRef.current;
    try {
      await flushAll();
      if (request !== loadRequest.current || vaultRef.current !== vault) return null;
      const next = await moveEntry(vault, source, folder);
      if (vaultRef.current !== vault) {
        const updated = renameMeta(metaCache.current[vault] ?? readWorkspaceMeta(vault), source, next);
        metaCache.current[vault] = updated;
        saveWorkspaceMeta(vault, updated);
        return null;
      }
      skipMetaUndoRef.current += 1;
      try {
        commitMeta((current) => renameMeta(current, source, next));
      } finally {
        skipMetaUndoRef.current -= 1;
      }
      const afterMeta = metaRef.current;
      if (recordUndo && normalizePath(next) !== normalizePath(source)) {
        recordAppAction({
          undo: async () => {
            if (vaultRef.current !== vault) return;
            await flushAll();
            const restored = await moveEntry(vault, next, originalParent);
            await remapOpenPaths(next, restored, prevMeta);
          },
          redo: async () => {
            if (vaultRef.current !== vault) return;
            await flushAll();
            const movedAgain = await moveEntry(vault, source, folder);
            await remapOpenPaths(source, movedAgain, afterMeta);
          },
        });
      }
      setExpanded((previous) => new Set([...previous].map((path) => remapPath(path, source, next))));
      setFolderPath((previous) => remapPath(previous, source, next));
      setSelection((previous) => new Set([...previous].map((path) => remapPath(path, source, next))));
      selectionAnchor.current = remapPath(selectionAnchor.current, source, next);
      remapNavigation(source, next);
      if (selectedRef.current && isPathInside(selectedRef.current, source)) {
        const selected = remapPath(selectedRef.current, source, next);
        selectedRef.current = selected;
        setSelectedPath(selected);
        if (isMarkdown(selected)) loadMarkdownNote(editorRef.current, contentRef.current);
        if (!isTextFile(selected)) setMediaUrl(isSamplePath(vaultRef.current) ? sampleVault.read(selected) : convertFileSrc(selected));
        if (isSamplePath(vaultRef.current)) saveSampleSelection(selected); else persistSession(vaultRef.current, selected);
      }
      await refresh(vaultRef.current);
      setExpanded((previous) => new Set([...previous, folder]));
      setMoveDialog(null);
      setNotice(`Moved to ${folder === vaultRef.current ? "workspace" : fileName(folder)}. Links in other notes are unchanged.`);
      return next;
    } catch (error) { const message = errorMessage(error); if (reportError) reportError(message); else setNotice(`Couldn't move: ${message}`); return null; }
  }, [commitMeta, flushAll, persistSession, recordAppAction, refresh, remapNavigation, remapOpenPaths]);

  const importPaths = useCallback(async (paths: string[], folder: string) => {
    const vault = vaultRef.current;
    if (!paths.length || !isPathInside(folder, vault)) return;
    const id = beginUpload(paths.length); if (!id) return; let imported = 0;
    const errors: string[] = [];
    try {
      await flushAll();
      for (const path of paths) {
        if (vaultRef.current !== vault) { errors.push("The workspace changed; remaining files were left in place."); break; }
        updateUpload(id, { current: fileName(path), phase: "copying", loaded: undefined, bytes: undefined });
        try { await importFile(vault, path, folder); imported++; updateUpload(id, { completed: imported }); }
        catch (error) { errors.push(`${fileName(path)}: ${errorMessage(error)}`); }
      }
      if (vaultRef.current === vault) {
        await refresh(vault);
        setExpanded((previous) => new Set([...previous, folder]));
      }
    } catch (error) { errors.push(`Couldn't import: ${errorMessage(error)}`); }
    finishUpload(id, imported, errors);
  }, [flushAll, refresh, beginUpload, updateUpload, finishUpload]);

  const importBrowserFiles = async (files: File[], folder: string) => {
    const vault = vaultRef.current;
    if (!files.length || !isPathInside(folder, vault)) return;
    const id = beginUpload(files.length); if (!id) return; let imported = 0;
    const errors: string[] = [];
    const readFile = (file: File, asDataUrl: boolean): Promise<ArrayBuffer | string> => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = (event) => { if (event.lengthComputable) updateUpload(id, { phase: "reading", loaded: event.loaded, bytes: event.total }); };
      reader.onload = () => reader.result !== null ? resolve(reader.result) : reject(new Error("Couldn't read file."));
      reader.onerror = () => reject(reader.error ?? new Error("Couldn't read file."));
      reader.onabort = () => reject(new Error("Reading the file was cancelled."));
      if (asDataUrl) reader.readAsDataURL(file); else reader.readAsArrayBuffer(file);
    });
    try {
      await flushAll();
      for (const file of files) {
        if (vaultRef.current !== vault) { errors.push("The workspace changed; remaining files were left in place."); break; }
        updateUpload(id, { current: file.name, phase: "reading", loaded: undefined, bytes: undefined });
        try {
          if (file.size <= 32_768 && /\.(?:download|crdownload|part|webloc|desktop|url)$/i.test(file.name)) {
            const probeBuf = await readFile(file, false).catch(() => null);
            if (probeBuf instanceof ArrayBuffer) {
              const probeText = new TextDecoder("utf-8", { fatal: false }).decode(probeBuf);
              const shortcutUrl = parseDroppedShortcutFile(file.name, probeText);
              if (shortcutUrl) {
                const yt = videoLink(shortcutUrl);
                const host = new URL(shortcutUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, "-").slice(0, 55) || "Web link";
                const baseLabel = yt?.kind === "youtube" ? `YouTube - ${yt.id}` : host;
                const stamp = new Date().toISOString().replace(/[:.]/g, "-");
                const suffix = globalThis.crypto?.randomUUID?.().slice(0, 6) ?? Math.random().toString(36).slice(2, 8);
                await createNote(vault, joinPath(folder, `${baseLabel} - ${stamp}-${suffix}.url`), serializeShortcut(shortcutUrl));
                imported++;
                updateUpload(id, { completed: imported });
                continue;
              }
            }
          }
          const checked = validEntryName(file.name, "file");
          if (checked.error) throw new Error(checked.error);
          const path = joinPath(folder, checked.name);
          if (isSamplePath(vault)) {
            const text = isTextFile(file.name) || ["link", "todo", "whiteboard"].includes(fileKind(file.name));
            ensureSampleStorageCapacity(file.size, text, localStorage);
            const result = await readFile(file, !text);
            if (vaultRef.current !== vault) throw new Error("The workspace changed; the file was not added.");
            updateUpload(id, { phase: "copying", loaded: undefined, bytes: undefined });
            let value: string;
            if (text) {
              if (!(result instanceof ArrayBuffer)) throw new Error("Couldn't read file.");
              value = new TextDecoder("utf-8", { fatal: true }).decode(result);
              if (value.includes("\0")) throw new Error("This text file contains binary data.");
            } else {
              if (typeof result !== "string") throw new Error("Couldn't read file.");
              value = result;
            }
            sampleVault.createNote(path, value);
          } else {
            await streamDroppedFile(file, vault, path, invoke, (loaded, bytes) => updateUpload(id, { phase: "copying", loaded, bytes }), () => vaultRef.current === vault);
          }
          imported++; updateUpload(id, { completed: imported });
        } catch (error) { errors.push(`${file.name}: ${errorMessage(error)}`); }
      }
      if (vaultRef.current === vault) {
        await refresh(vault); setExpanded((previous) => new Set([...previous, folder]));
      }
      if (isSamplePath(vault) && !sampleVault.isPersisted()) errors.push("Browser storage is full or unavailable; sample changes last only for this session.");
    } catch (error) { errors.push(`Couldn't import: ${errorMessage(error)}`); }
    finishUpload(id, imported, errors);
  };

  const importLink = async (url: string, folder: string) => {
    const vault = vaultRef.current;
    if (!isPathInside(folder, vault)) return;
    try {
      const body = serializeShortcut(url);
      await flushAll();
      if (vaultRef.current !== vault) return;
      const yt = videoLink(url);
      const host = new URL(url).hostname.replace(/[^a-zA-Z0-9.-]/g, "-").slice(0, 55) || "Web link";
      const baseLabel = yt?.kind === "youtube" ? `YouTube - ${yt.id}` : host;
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const suffix = globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10);
      const cleanCandidate = joinPath(folder, `${baseLabel}.url`);
      const targetPath = yt?.kind === "youtube" && !entries.some((e) => normalizePath(e.path) === normalizePath(cleanCandidate))
        ? cleanCandidate
        : joinPath(folder, `${baseLabel} - ${stamp}-${suffix}.url`);
      await createNote(vault, targetPath, body);
      await refresh(vault);
      if (vaultRef.current === vault) setExpanded((previous) => new Set([...previous, folder]));
      setNotice("Web link added as a shortcut. The video itself was not downloaded.");
    } catch (error) { setNotice(`Couldn't add link: ${errorMessage(error)}`); }
  };

  const upload = async (folder: string) => {
    setContextMenu(null);
    if (isSamplePath(vaultRef.current)) { setUploadFolder(folder); uploadInputRef.current?.click(); return; }
    try {
      const paths = await open({ directory: false, multiple: true, title: "Add files to your workspace" });
      if (paths) await importPaths(Array.isArray(paths) ? paths : [paths], folder);
    } catch (error) { setNotice(`Couldn't choose files: ${errorMessage(error)}`); }
  };
  const dragPaths = (source: string) => selectionRef.current.has(source) ? selectionRoots([...selectionRef.current]) : [source];
  const moveItems = async (paths: string[], folder: string): Promise<string[] | null> => {
    const roots = selectionRoots(paths), vault = vaultRef.current;
    if (roots.some((path) => isPathInside(folder, path))) { setNotice("A folder cannot be moved into itself or its descendants."); return null; }
    const prevMeta = metaRef.current;
    const movedPairs: Array<{ from: string; to: string; origParent: string }> = [];
    let moved = 0; const destinations: string[] = [];
    for (const path of roots) {
      if (normalizePath(parentPath(path)) === normalizePath(folder)) { destinations.push(path); continue; }
      const origParent = parentPath(path) || vault;
      let reason = "The workspace changed or the operation was interrupted.";
      const destination = await moveItem(path, folder, (message) => { reason = message; }, false);
      if (!destination || vaultRef.current !== vault) { setNotice(`${moved} item${moved === 1 ? "" : "s"} moved. Couldn't move ${displayEntryName(fileName(path))}: ${reason} Remaining items were left in place.`); return null; }
      movedPairs.push({ from: path, to: destination, origParent });
      destinations.push(destination); moved++;
    }
    if (movedPairs.length > 0) {
      const afterMeta = metaRef.current;
      recordAppAction({
        undo: async () => {
          if (vaultRef.current !== vault) return;
          await flushAll();
          for (const pair of [...movedPairs].reverse()) {
            const restored = await moveEntry(vault, pair.to, pair.origParent);
            await remapOpenPaths(pair.to, restored);
          }
          applyMetaSnapshot(vault, prevMeta);
        },
        redo: async () => {
          if (vaultRef.current !== vault) return;
          await flushAll();
          for (const pair of movedPairs) {
            const movedAgain = await moveEntry(vault, pair.from, folder);
            await remapOpenPaths(pair.from, movedAgain);
          }
          applyMetaSnapshot(vault, afterMeta);
        },
      });
    }
    if (roots.length > 1 && moved) setNotice(`Moved ${moved} items to ${folder === vault ? "workspace" : fileName(folder)}.`);
    return destinations;
  };
  const dragStart = (event: DragEvent, entry: Entry) => {
    dragSourceRef.current = entry.path;
    event.dataTransfer.setData("application/x-comet-entry", JSON.stringify({ vault: vaultRef.current, path: entry.path, paths: dragPaths(entry.path) }));
    event.dataTransfer.effectAllowed = "move";
    // No see-through copy under the pointer: the row itself shows where it will land.
    hideDragGhost(event.dataTransfer);
  };
  const draggedEntries = (event: DragEvent): { source: string; paths: string[] } => {
    try {
      const data = JSON.parse(event.dataTransfer.getData("application/x-comet-entry"));
      if (data.vault !== vaultRef.current || typeof data.path !== "string" || !isPathInside(data.path, vaultRef.current)) return { source: "", paths: [] };
      const paths: string[] = Array.isArray(data.paths) ? data.paths.filter((path: unknown): path is string => typeof path === "string" && isPathInside(path, vaultRef.current) && normalizePath(path) !== normalizePath(vaultRef.current)) : [];
      // A selected parent replaces its selected descendants in the drag roots.
      return { source: data.path, paths: paths.some((root) => isPathInside(data.path, root)) ? selectionRoots(paths) : [data.path] };
    } catch { return { source: "", paths: [] }; }
  };
  const dropToFolder = (event: DragEvent, folder: string) => {
    event.preventDefault(); event.stopPropagation();
    showDropIndicator(null);
    const { source, paths } = draggedEntries(event); dragSourceRef.current = "";
    if (source) { void moveItems(paths, folder); return; }
    const browserUrl = droppedBrowserLink(event.dataTransfer);
    if (browserUrl) { void importLink(browserUrl, folder); return; }
    if (event.dataTransfer.files.length) void importBrowserFiles([...event.dataTransfer.files], folder);
    else { const url = firstDroppedUrl(event.dataTransfer.getData("text/uri-list"), event.dataTransfer.getData("text/plain")); if (url) void importLink(url, folder); }
  };
  const treePlacement = (source: string, item: Entry, bounds: DOMRect, y: number, surface: "sidebar" | "map" = "sidebar"): DropIndicator | null => {
    if (!source) return { path: item.kind === "folder" ? item.path : parentPath(item.path), position: "into", surface };
    if (source === item.path || isPathInside(parentPath(item.path), source)) return null;
    // Edges of a file or folder mean ordering among its siblings. This also
    // works across folders: the item is moved into that parent before ordering.
    // The answer for this same row a moment ago holds until the pointer is
    // clearly past the line, so a hand on the line does not flip between two.
    const held = dropIndicatorRef.current;
    // Just over the line into another row, the answer for the row before still holds.
    if (held && held.path !== item.path && held.surface === surface && held.source === source && held.path !== source && (y - bounds.top < 3 || bounds.bottom - y < 3) && entries.some((entry) => entry.path === held.path)) return held;
    let zone = dropZone((y - bounds.top) / Math.max(bounds.height, 1), bounds.height, item.kind === "folder", held && held.path === item.path && held.surface === surface ? held.position : null);
    // Under the name of an open folder come its own items, so its lower part
    // means "into it", not "after everything in it".
    if (zone === "after" && surface === "sidebar" && item.kind === "folder" && expanded.has(item.path) && entries.some((entry) => parentPath(entry.path) === item.path) && !isPathInside(item.path, source)) zone = "into";
    if (zone !== "into") return { path: item.path, position: zone, surface, source };
    if (!isPathInside(item.path, source)) return { path: item.path, position: "into", surface, source };
    return null;
  };
  const applyTreeDrop = (source: string, item: Entry, indicator: DropIndicator | null, paths = [source]) => {
    if (!indicator || !source || source === item.path || paths.includes(item.path)) return;
    if (indicator.position === "into") { void moveItems(paths, item.path); return; }
    const targetParent = parentPath(item.path);
    const siblings = orderItems(entries.filter((entry) => parentPath(entry.path) === targetParent), targetParent).map((entry) => entry.path);
    if ((paths.length > 1 || paths[0] !== source) && paths.some((path) => normalizePath(parentPath(path)) !== normalizePath(targetParent))) {
      const vault = vaultRef.current;
      void moveItems(paths, targetParent).then((destinations) => { if (destinations && vaultRef.current === vault) commitMeta((current) => reorderChildrenGroup(current, targetParent, [...siblings, ...destinations], destinations, item.path, indicator.position === "after")); });
      return;
    }
    if (normalizePath(parentPath(source)) === normalizePath(targetParent)) {
      commitMeta((current) => reorderChildrenGroup(current, targetParent, siblings, paths, item.path, indicator.position === "after"));
    } else {
      const vault = vaultRef.current;
      void moveItem(source, targetParent).then((destination) => {
        if (!destination || vaultRef.current !== vault) return;
        commitMeta((current) => reorderChildren(current, targetParent, [...siblings, destination], destination, item.path, indicator.position === "after"));
      });
    }
  };
  // While neighbours are slid aside for a drag, the row "under the pointer" is
  // the one that rests there, not the one that has slid there.
  const restingTreeRow = (seen: HTMLElement, fallback: Entry, x: number, y: number): { item: Entry; bounds: DOMRect } => {
    const row = restingRow(seen, "[data-tree-path]", x, y);
    const found = row === seen ? fallback : entries.find((entry) => entry.path === row.dataset.treePath) ?? fallback;
    return { item: found, bounds: restRect(found === fallback ? seen : row) as DOMRect };
  };
  const restingWorkspaceRow = (seen: HTMLElement, fallback: Entry, x: number, y: number): { item: Entry; bounds: DOMRect } => {
    const row = restingRow(seen, "[data-workspace-path]", x, y);
    const found = row === seen ? fallback : entries.find((entry) => entry.path === row.dataset.workspacePath) ?? fallback;
    return { item: found, bounds: restRect(found === fallback ? seen : row) as DOMRect };
  };
  const dragOverTree = (event: DragEvent, seenItem: TreeNode, surface: "sidebar" | "map" = "sidebar") => {
    event.preventDefault(); event.stopPropagation();
    const { item, bounds } = restingTreeRow(event.currentTarget as HTMLElement, seenItem, event.clientX, event.clientY);
    const indicator = treePlacement(dragSourceRef.current, item, bounds, event.clientY, surface);
    event.dataTransfer.dropEffect = indicator ? (dragSourceRef.current ? "move" : "copy") : "none";
    showDropIndicator(indicator);
  };
  const dropOnTree = (event: DragEvent, seenItem: TreeNode, surface: "sidebar" | "map" = "sidebar") => {
    event.preventDefault(); event.stopPropagation();
    const { item, bounds } = restingTreeRow(event.currentTarget as HTMLElement, seenItem, event.clientX, event.clientY);
    const { source, paths } = draggedEntries(event); const indicator = treePlacement(source, item, bounds, event.clientY, surface);
    settleArrangement(); showDropIndicator(null); dragSourceRef.current = "";
    if (!source) {
      const folder = item.kind === "folder" ? item.path : parentPath(item.path);
      const browserUrl = droppedBrowserLink(event.dataTransfer);
      if (browserUrl) { void importLink(browserUrl, folder); return; }
      if (event.dataTransfer.files.length) void importBrowserFiles([...event.dataTransfer.files], folder);
      else { const url = firstDroppedUrl(event.dataTransfer.getData("text/uri-list"), event.dataTransfer.getData("text/plain")); if (url) void importLink(url, folder); }
      return;
    }
    if (!indicator && source !== item.path) setNotice("Drop on a folder to move an item, or on a sibling to reorder it.");
    applyTreeDrop(source, item, indicator, paths);
  };
  const applyWorkspaceDrop = (source: string, item: Entry, indicator: WorkspaceDropIndicator | null, paths = [source]) => {
    if (!indicator || !source || source === item.path || paths.includes(item.path)) return;
    if (indicator.position === "into") { void moveItems(paths, item.path); return; }
    if (workspaceView === "folder") {
      applyTreeDrop(source, item, { ...indicator, surface: "workspace", source }, paths);
      return;
    }
    const orderedAll = orderItems(entries, vaultPath).map((entry) => entry.path);
    commitMeta((current) => reorderChildrenGroup(current, vaultPath, orderedAll, paths, item.path, indicator.position === "after"));
  };
  const dragOverWorkspaceEntry = (event: DragEvent, seenItem: Entry, currentLayout: WorkspaceLayout) => {
    event.preventDefault(); event.stopPropagation();
    const { item, bounds } = restingWorkspaceRow(event.currentTarget as HTMLElement, seenItem, event.clientX, event.clientY);
    const sources = dragSourceRef.current ? dragPaths(dragSourceRef.current) : [];
    if (!sources.length) {
      const folder = item.kind === "folder" ? item.path : workspaceDestination;
      event.dataTransfer.dropEffect = "copy";
      showDropIndicator({ path: folder, position: "into", surface: "workspace" });
      return;
    }
    const placement = workspacePlacement(sources, item, bounds, event.clientX, event.clientY, currentLayout, dropIndicatorRef.current?.surface === "workspace" ? dropIndicatorRef.current : null);
    event.dataTransfer.dropEffect = placement ? "move" : "none";
    showDropIndicator(placement ? { ...placement, surface: "workspace", source: dragSourceRef.current } : null);
  };
  // Between two rows, and around the list, no row is under the pointer. While
  // one of our own rows is dragged, that spot belongs to the nearest row: the
  // list keeps its shape instead of closing up and opening again, and a drop
  // there does what is shown.
  // Moving onto another element (a row, its icon, its name) sends "dragenter"
  // first and "dragover" only afterwards. Until then the browser takes the spot
  // as one that refuses a drop, so a release at that instant did nothing.
  const acceptOwnDrag = (event: DragEvent) => { if (dragSourceRef.current) event.preventDefault(); };
  const dragOverWorkspaceBlank = (event: DragEvent, folder: string) => {
    event.preventDefault(); event.stopPropagation();
    const near = dragSourceRef.current ? nearestRestingRow<HTMLElement>("[data-workspace-path]", event.clientX, event.clientY, 36) : null;
    const item = near && entries.find((entry) => entry.path === near.dataset.workspacePath);
    if (near && item) {
      const nearLayout = (near.closest<HTMLElement>("[data-workspace-layout]")?.dataset.workspaceLayout as WorkspaceLayout | undefined) ?? "list";
      const placement = workspacePlacement(dragPaths(dragSourceRef.current), item, restRect(near) as DOMRect, event.clientX, event.clientY, nearLayout, dropIndicatorRef.current?.surface === "workspace" ? dropIndicatorRef.current : null);
      if (placement) { event.dataTransfer.dropEffect = "move"; showDropIndicator({ ...placement, surface: "workspace", source: dragSourceRef.current }); return; }
      // The nearest row is the dragged one: this is the room made for it.
      if (arranging()) return;
    }
    showDropIndicator({ path: folder, position: "into", surface: "workspace" });
  };
  const dropOnWorkspaceBlank = (event: DragEvent, folder: string) => {
    const shownPlace = dropIndicatorRef.current;
    const item = dragSourceRef.current && shownPlace?.surface === "workspace" && shownPlace.source && shownPlace.position !== "into" ? entries.find((entry) => entry.path === shownPlace.path) : undefined;
    if (!shownPlace || !item) { dropToFolder(event, folder); return; }
    event.preventDefault(); event.stopPropagation();
    const { source, paths } = draggedEntries(event);
    settleArrangement(); showDropIndicator(null); dragSourceRef.current = "";
    if (source) applyWorkspaceDrop(source, item, { path: shownPlace.path, position: shownPlace.position }, paths);
  };
  const dragOverTreeBlank = (event: DragEvent) => {
    event.preventDefault();
    const near = dragSourceRef.current ? nearestRestingRow<HTMLElement>(".tree-list [data-tree-path]", event.clientX, event.clientY, 24) : null;
    const item = near && entries.find((entry) => entry.path === near.dataset.treePath);
    if (near && item) {
      const indicator = treePlacement(dragSourceRef.current, item, restRect(near) as DOMRect, event.clientY, "sidebar");
      if (indicator) { event.dataTransfer.dropEffect = "move"; showDropIndicator(indicator); return; }
      if (arranging()) return;
    }
    showDropIndicator({ path: vaultPath, position: "into", surface: "sidebar" });
  };
  const dropOnTreeBlank = (event: DragEvent) => {
    const shownPlace = dropIndicatorRef.current;
    const item = dragSourceRef.current && shownPlace?.surface === "sidebar" && shownPlace.source && shownPlace.path !== vaultPath ? entries.find((entry) => entry.path === shownPlace.path) : undefined;
    if (!shownPlace || !item) { dropToFolder(event, vaultPath); return; }
    event.preventDefault(); event.stopPropagation();
    const { source, paths } = draggedEntries(event);
    settleArrangement(); showDropIndicator(null); dragSourceRef.current = "";
    if (source) applyTreeDrop(source, item, shownPlace, paths);
  };
  const dropOnWorkspaceEntry = (event: DragEvent, seenItem: Entry, currentLayout: WorkspaceLayout) => {
    event.preventDefault(); event.stopPropagation();
    const { item, bounds } = restingWorkspaceRow(event.currentTarget as HTMLElement, seenItem, event.clientX, event.clientY);
    const { source, paths } = draggedEntries(event);
    const placement = source ? workspacePlacement(paths, item, bounds, event.clientX, event.clientY, currentLayout, dropIndicatorRef.current?.surface === "workspace" ? dropIndicatorRef.current : null) : null;
    settleArrangement(); showDropIndicator(null); dragSourceRef.current = "";
    if (!source) {
      const folder = item.kind === "folder" ? item.path : workspaceDestination;
      const browserUrl = droppedBrowserLink(event.dataTransfer);
      if (browserUrl) { void importLink(browserUrl, folder); return; }
      if (event.dataTransfer.files.length) void importBrowserFiles([...event.dataTransfer.files], folder);
      else { const url = firstDroppedUrl(event.dataTransfer.getData("text/uri-list"), event.dataTransfer.getData("text/plain")); if (url) void importLink(url, folder); }
      return;
    }
    applyWorkspaceDrop(source, item, placement, paths);
  };
  const startPointerDrag = (event: React.PointerEvent, source: Entry) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const startX = event.clientX, startY = event.clientY, pointer = event.pointerId, paths = dragPaths(source.path);
    let moving = false;
    const handle = event.currentTarget as HTMLElement;
    try { handle.setPointerCapture(pointer); } catch { /* Pointer capture is optional. */ }
    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return;
      if (!moving && Math.hypot(next.clientX - startX, next.clientY - startY) < 5) return;
      // The item is in the hand from here on: it follows the pointer within its own list.
      if (!moving) liftForDrag(handle.closest<HTMLElement>(".tree-branch, .tree-map-branch, [data-workspace-path]"), startX, startY);
      moving = true; next.preventDefault();
      const hit = document.elementFromPoint(next.clientX, next.clientY);
      const wsSeen = hit?.closest<HTMLElement>("[data-workspace-path]");
      const treeSeen = wsSeen ? null : hit?.closest<HTMLElement>("[data-tree-path]");
      // Between two rows, or in the room made for the dragged item, nothing is under the pointer: the nearest row counts.
      const near = wsSeen || treeSeen ? null : nearestRestingRow<HTMLElement>("[data-workspace-path], [data-tree-path]", next.clientX, next.clientY);
      const wsRow = wsSeen ? restingRow(wsSeen, "[data-workspace-path]", next.clientX, next.clientY) : near?.hasAttribute("data-workspace-path") ? near : null;
      const wsItem = wsRow && entries.find((entry) => entry.path === wsRow.dataset.workspacePath);
      if (wsRow && wsItem) {
        const wsLayout = (wsRow.closest<HTMLElement>("[data-workspace-layout]")?.dataset.workspaceLayout as WorkspaceLayout | undefined) ?? layout;
        const placement = workspacePlacement(paths, wsItem, restRect(wsRow) as DOMRect, next.clientX, next.clientY, wsLayout, dropIndicatorRef.current?.surface === "workspace" ? dropIndicatorRef.current : null);
        showDropIndicator(placement ? { ...placement, surface: "workspace", source: source.path } : null);
        return;
      }
      const row = treeSeen ? restingRow(treeSeen, "[data-tree-path]", next.clientX, next.clientY) : near?.hasAttribute("data-tree-path") ? near : null;
      const item = row && entries.find((entry) => entry.path === row.dataset.treePath);
      const mapRoot = (row ?? hit)?.closest<HTMLElement>("[data-map-root]");
      showDropIndicator(row && item ? treePlacement(source.path, item, restRect(row) as DOMRect, next.clientY, mapRoot ? "map" : "sidebar") : mapRoot && hit?.closest<HTMLElement>("[data-map-path]")?.dataset.mapPath === vaultRef.current && normalizePath(parentPath(source.path)) !== normalizePath(vaultRef.current) ? { path: vaultRef.current, position: "into", surface: "map", source: source.path } : null);
    };
    const finish = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return;
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", escape, true);
      const indicator = dropIndicatorRef.current;
      const item = indicator && entries.find((entry) => entry.path === indicator.path);
      if (moving) settleArrangement();
      showDropIndicator(null);
      if (moving && indicator?.surface === "workspace" && item) { applyWorkspaceDrop(source.path, item, indicator, paths); }
      else if (moving && indicator?.path === vaultRef.current && indicator.position === "into") { void moveItems(paths, vaultRef.current); }
      else if (moving && item && indicator) applyTreeDrop(source.path, item, indicator, paths);
    };
    const cancel = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", escape, true); showDropIndicator(null); cancelLift(); };
    // Escape calls the drag off: nothing moves.
    const escape = (key: KeyboardEvent) => { if (key.key !== "Escape" || !moving) return; key.preventDefault(); key.stopPropagation(); cancel(); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", finish); window.addEventListener("pointercancel", cancel); window.addEventListener("keydown", escape, true);
  };

  useEffect(() => {
    const clear = (event: Event) => {
      if (event.type === "dragleave" && (event as globalThis.DragEvent).relatedTarget) return;
      showDropIndicator(null); dragSourceRef.current = "";
    };
    window.addEventListener("dragleave", clear); window.addEventListener("drop", clear); window.addEventListener("dragend", clear);
    return () => { window.removeEventListener("dragleave", clear); window.removeEventListener("drop", clear); window.removeEventListener("dragend", clear); };
  }, []);

  useEffect(() => {
    if (!desktopAvailable || isSamplePath(vaultPath)) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWindow().onDragDropEvent((event) => {
      if (event.payload.type !== "drop") return;
      const scale = window.devicePixelRatio || 1;
      const target = document.elementFromPoint(event.payload.position.x / scale, event.payload.position.y / scale);
      const folder = target?.closest<HTMLElement>("[data-drop-folder]")?.dataset.dropFolder;
      if (folder) void importPaths(event.payload.paths, folder);
      else setNotice("Drop files on a workspace or folder to import them.");
    }).then((off) => { if (disposed) off(); else unlisten = off; }).catch(() => undefined);
    return () => { disposed = true; unlisten?.(); };
  }, [vaultPath, importPaths]);

  const openUnknownAsText = async () => {
    try {
      let next = await readNote(vaultRef.current, selectedRef.current);
      if (isSamplePath(vaultRef.current) && isSampleDataUrl(next)) {
        // Browser sample uploads are stored as data URLs; decode only after the
        // user explicitly asks to try text, and reject invalid UTF-8.
        try { next = new TextDecoder("utf-8", { fatal: true }).decode(await (await fetch(next)).arrayBuffer()); }
        catch { throw new Error("This file contains binary data and cannot be edited as text."); }
      }
      if (next.includes("\0")) throw new Error("This file contains binary data and cannot be edited as text.");
      contentRef.current = next; setContent(next);
      modeRef.current = "source"; setViewMode("source"); setWorkspaceView("note");
    } catch (error) { setNotice(`Couldn't open as text: ${errorMessage(error)}`); }
  };
  const openExternal = async () => {
    try { await invoke("open_vault_file", { vault: vaultRef.current, path: selectedRef.current }); }
    catch (error) { setNotice(`Couldn't open file: ${errorMessage(error)}`); }
  };

  const runSourceUndoRedo = (direction: "undo" | "redo"): boolean => {
    const next = direction === "undo"
      ? sourceHistoryRef.current.undo(contentRef.current)
      : sourceHistoryRef.current.redo(contentRef.current);
    if (next === undefined) return false;
    contentRef.current = next;
    setContent(next);
    if (selectedRef.current) queueSave(selectedRef.current, next);
    return true;
  };
  const runAppUndoRedo = async (direction: "undo" | "redo"): Promise<boolean> => {
    if (undoingAppRef.current) return false;
    const stack = direction === "undo" ? appUndoRef.current : appRedoRef.current;
    const inverse = direction === "undo" ? appRedoRef.current : appUndoRef.current;
    const step = stack.pop();
    if (!step) return false;
    undoingAppRef.current = true;
    try {
      await (direction === "undo" ? step.undo() : step.redo());
      inverse.push(step);
      if (inverse.length > 80) inverse.splice(0, inverse.length - 80);
      return true;
    } catch (error) {
      stack.push(step);
      setNotice(`Couldn't ${direction}: ${errorMessage(error)}`);
      return false;
    } finally {
      undoingAppRef.current = false;
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!modalOpen && selectionRef.current.size) { const empty = new Set<string>(); selectionRef.current = empty; selectionAnchor.current = ""; selectionAnchorOpened.current = false; setSelection(empty); }
        setContextMenu(null);
        setLinkContextMenu(null);
        if (!dialogBusy) {
          setCreateDialog(null); setPathCreateDialog(null); setRenameNode(null); setDeleteNode(null); setBulkDelete(null);
          setLinkOpen(false); setHyperlinkDialog(null); setCaptureOpen(false); setDesktopInfoOpen(false); setSearchOpen(false);
          setTagDialogOpen(false); setMoveDialog(null); setVaultMenuOpen(false); setWorkspaceCustomize(false);
        }
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (modalOpen || document.querySelector('[aria-modal="true"]') || restoring || event.repeat || target?.closest(".shortcut-edit.recording")) return;
      const overviewSelection = selectionRef.current.size > 0 && ["all", "folders", "folder", "pinned", "favorites", "tree", "brain"].includes(workspaceView);
      const armed = deleteShortcutArmed.current && (target !== document.body || currentLocation === selectionAnchor.current || overviewSelection);
      const paths = deleteShortcutPaths(event, selectionRef.current, selectionAnchor.current, selectionAnchorOpened.current, armed);
      const items = paths.map((path) => entries.find((entry) => entry.path === path)).filter((entry): entry is Entry => Boolean(entry));
      if (items.length) {
        event.preventDefault(); setContextMenu(null); setDialogBusy(false); setDialogError("");
        if (items.length === 1) openDelete({ ...items[0], children: [] }); else setBulkDelete(items);
        return;
      }
      const pressed = keyboardShortcut(event, modifier === "⌘");
      const action = (Object.entries(settings.shortcuts) as [keyof Settings["shortcuts"], string][]).find(([, value]) => value === pressed)?.[0];
      const undoRedo = action === "undo" || action === "redo" ? action : undoRedoKey(event);
      if (undoRedo) {
        if (target?.closest(".ProseMirror")) return;
        if (target?.closest(".source-editor")) {
          if (runSourceUndoRedo(undoRedo)) event.preventDefault();
          return;
        }
        if (isStandaloneTextInput(target)) return;
        if (workspaceView === "note" && viewMode === "source" && runSourceUndoRedo(undoRedo)) {
          event.preventDefault();
          return;
        }
        if (workspaceView === "note" && viewMode === "write" && editor && (undoRedo === "undo" ? editor.can().undo() : editor.can().redo())) {
          event.preventDefault();
          if (undoRedo === "undo") editor.chain().focus().undo().run();
          else editor.chain().focus().redo().run();
          return;
        }
        const stack = undoRedo === "undo" ? appUndoRef.current : appRedoRef.current;
        if (stack.length > 0) {
          event.preventDefault();
          void runAppUndoRedo(undoRedo);
        }
        return;
      }
      if (!action) return;
      event.preventDefault();
      if (action === "search") setSearchOpen(true);
      else if (action === "capture") openCapture();
      else if (action === "path") { pathInputRef.current?.focus(); pathInputRef.current?.select(); }
      else if (action === "newFile") openCreate("note", workspaceDestination);
      else if (action === "newFolder") openCreate("folder", workspaceDestination);
      else if (action === "sidebar") setExplorerOpen((previous) => !previous);
      else if (action === "save") void flushAll().catch(() => setNotice("Couldn't save this note. Your changes are still here; use Retry to try again."));
      else if (action === "back") void navigateHistory(-1);
      else if (action === "forward") void navigateHistory(1);
      else if (action === "tags") openTags(currentLocation !== vaultRef.current ? currentLocation : null);
      else if ((action === "pin" || action === "favorite") && currentLocation && currentLocation !== vaultRef.current) toggleProperty(currentLocation, action === "pin" ? "pinned" : "favorite");
    };
    const onPageHide = () => { void flushPending().catch(() => undefined); };
    window.addEventListener("keydown", onKey); window.addEventListener("pagehide", onPageHide);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pagehide", onPageHide); };
  });

  const updatePreferencesRef = useRef(updatePreferences);
  updatePreferencesRef.current = updatePreferences;

  const changeUpdatePreferences = (next: UpdatePreferences) => {
    setUpdatePreferences(next);
    saveUpdatePreferences(next);
  };

  const runUpdateCheck = useCallback(async (notify = false, prefsOverride?: UpdatePreferences) => {
    const prefs = prefsOverride ?? updatePreferencesRef.current;
    setUpdateChecking(true);
    if (!notify) setUpdateStatus("Checking GitHub releases…");
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 12_000);
      let result: UpdateInfo | null = null;
      try {
        result = await checkUpdates(APP_VERSION, {
          includePrereleases: prefs.includePrereleases,
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timer);
      }
      setAvailableUpdate(result);
      if (result) {
        setUpdateStatus(`Comet ${result.version} is out. This is ${APP_VERSION}.`);
        if (notify) setUpdateNotice(true);
      } else if (!notify) {
        setUpdateStatus(`No newer release was found. This is Comet ${APP_VERSION}.`);
      }
    } catch {
      if (!notify) {
        setUpdateStatus("Couldn't check for updates. Check your connection and try again.");
      }
    } finally {
      setUpdateChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!updatePreferencesRef.current.checkOnLaunch) return;
    const timer = window.setTimeout(() => {
      void runUpdateCheck(true);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [runUpdateCheck]);

  const installUpdate = async () => {
    if (!availableUpdate || !desktopAvailable) return;
    const asset =
      availableUpdate.platformAsset ??
      (availableUpdate.installer
        ? { ...availableUpdate.installer, platform: "windows" as const }
        : null);
    if (!asset) {
      openUpdatePage(availableUpdate.url);
      return;
    }
    setUpdateInstallStep("downloading");
    setUpdateStatus("Saving your work…");
    try {
      await flushAll();
      setUpdateStatus(`Downloading and verifying ${asset.name}…`);
      await invoke("install_update", {
        version: availableUpdate.version,
        digest: asset.digest,
        assetName: asset.name,
        tag: availableUpdate.tag,
      });
      setUpdateNotice(false);
      setUpdateStatus(
        "The installer has opened. Follow its prompts to finish updating Comet.",
      );
    } catch (reason) {
      setUpdateStatus(
        `Couldn't start the update: ${errorMessage(reason)}. Opening the release page lets you download manually.`,
      );
    } finally {
      setUpdateInstallStep("idle");
    }
  };
  const openUpdatePage = (targetUrl?: string) => {
    const href = targetUrl || availableUpdate?.url || availableUpdate?.page || RELEASES_URL;
    if (desktopAvailable) void openUrl(href).catch(() => setNotice("Couldn't open the releases page."));
    else window.open(href, "_blank", "noopener,noreferrer");
  };

  const updateTodo = (board: TodoDocument) => {
    if (workspaceView !== "todo" || selectedRef.current !== selectedPath || fileKind(selectedPath) !== "todo") return false;
    const next = serializeTodo(board);
    const textError = editableTextError(next);
    if (textError || !parseTodo(next)) { setNotice(textError || "This change exceeds the to-do board limits and wasn't saved."); return false; }
    contentRef.current = next; setContent(next); queueSave(selectedPath, next);
    return true;
  };

  const updateWhiteboard = (board: WhiteboardDocument) => {
    if (workspaceView !== "whiteboard" || selectedRef.current !== selectedPath || fileKind(selectedPath) !== "whiteboard") return false;
    const next = serializeWhiteboard(board), textError = editableTextError(next);
    if (textError || !parseWhiteboard(next)) { setNotice(textError || "This change exceeds canvas limits and wasn't saved."); return false; }
    contentRef.current = next; setContent(next); queueSave(selectedPath, next); return true;
  };

  const saveLabel = saveState === "error" ? "Save failed" : saveState === "saving" ? "Saving…" : saveState === "unsaved" ? "Unsaved changes" : "Saved";

  return (
    <div className={`comet-root mountain-visible${focusMode ? " focus-mode" : ""}${selection.size ? " has-selection" : ""}${customTitleBar ? " has-title-bar" : ""}`} style={{ "--editor-font-size": `${settings.editorFontSize}px` } as CSSProperties} onPointerDownCapture={(event) => { if (!(event.target as Element).closest(".tree-item, .workspace-entry-open, .tree-map-node[data-tree-path], .brain-node[data-graph-path]")) deleteShortcutArmed.current = false; }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); showDropIndicator(null); dragSourceRef.current = ""; }} onDragEnd={() => { showDropIndicator(null); dragSourceRef.current = ""; }} onClick={(event) => { if (contextMenu) setContextMenu(null); if (linkContextMenu) setLinkContextMenu(null); if (vaultMenuOpen && !(event.target as Element).closest(".workspace-switcher")) setVaultMenuOpen(false); }}>
      {customTitleBar && <div className="full-screen-window-controls"><WindowControls show /></div>}
      <div className="app-shell">
        <button className={`sidebar-scrim${explorerOpen ? " is-open" : ""}`} type="button" aria-label="Close sidebar" aria-hidden={!explorerOpen} tabIndex={explorerOpen ? 0 : -1} onClick={() => setExplorerOpen(false)} />
        <aside className={`sidebar${explorerOpen ? "" : " is-closed"}`} aria-label="Workspace navigation" aria-hidden={!explorerOpen} inert={!explorerOpen} style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
          <div role="separator" tabIndex={0} aria-label="Resize sidebar" aria-orientation="vertical" aria-valuemin={200} aria-valuemax={500} aria-valuenow={Math.round(sidebarWidth)} className="sidebar-resize" onPointerDown={resizeSidebar} onDoubleClick={() => persistSidebarWidth(260)} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); persistSidebarWidth(sidebarWidth + (event.key === "ArrowRight" ? 10 : -10)); } }} />
          <div className="sidebar-brand" data-tauri-drag-region={customTitleBar || undefined}>
            <div className="brand-mark" aria-hidden="true"><img src="/comet.svg" alt="" /></div>
            <div className="brand-name">comet<span>.</span></div>
            <button className="sidebar-close-mobile icon-button" type="button" aria-label="Close sidebar" onClick={() => setExplorerOpen(false)}><X size={18} /></button>
          </div>

          <div className="workspace-switcher">
            <button className="workspace-picker" type="button" onClick={() => setVaultMenuOpen((value) => !value)} aria-label="Switch workspace" aria-expanded={vaultMenuOpen}>
              <span className="workspace-avatar">{workspaceIdentity.icon}</span>
              <span className="workspace-picker-copy"><strong>{vaultName}</strong><small>{isSample ? (desktopAvailable ? "Sample data" : "Interactive browser sample") : "Local workspace"}</small></span>
              <ChevronDown size={16} className="workspace-chevron" aria-hidden="true" />
            </button>
            {vaultMenuOpen && <div className="vault-dropdown">
              <span className="dropdown-label">WORKSPACES</span>
              {vaults.map((path) => { const sample = path === SAMPLE_ROOT; const identity = identityFor(identities, path, sample ? "Sample workspace" : vaultLabel(path)); return <div className={`vault-option-row${path === vaultPath ? " selected" : ""}${vaultDrop?.path === path ? vaultDrop.after ? " drop-after" : " drop-before" : ""}`} data-vault-path={path} key={path}>
                <button type="button" className="vault-drag" aria-label={`Reorder ${identity.name}`} title="Drag to reorder workspaces" onPointerDown={(event) => startVaultDrag(event, path)}><GripVertical size={14} /></button>
                <button type="button" className="vault-option" onClick={() => sample ? void activateSample() : void activateVault(path, true)} title={sample ? "Sample workspace" : path}><span className="vault-mini-avatar">{identity.icon}</span><span>{identity.name}</span>{path === vaultPath && <CheckCircle2 size={14} />}</button>
                {!sample && <button type="button" className="icon-button vault-explore" title="Open in system file explorer" aria-label={`Open ${identity.name} in file explorer`} onClick={() => void invoke("open_workspace_directory", { path }).catch((error) => setNotice(`Couldn't open the folder: ${errorMessage(error)}`))}><FolderOpen size={15} /></button>}
                <button type="button" className="icon-button vault-remove" title={sample ? "Remove from list (sample data is kept)" : "Remove from list (files stay on disk)"} aria-label={`Remove ${identity.name} from workspace list`} onClick={() => { const next = vaults.filter((item) => item !== path); setVaults(next); saveVaultList(next); }}><X size={14} /></button>
              </div>; })}
              {!vaults.includes(SAMPLE_ROOT) && <button type="button" className="vault-add" onClick={() => void activateSample()}><Plus size={15} /> Add sample workspace</button>}
              <div className="context-divider" /><button type="button" className="vault-add" onClick={() => { setWorkspaceNameDraft(vaultName); setWorkspaceIconDraft(workspaceIdentity.icon); setDialogError(""); setWorkspaceCustomize(true); setVaultMenuOpen(false); }}><Pencil size={15} /> Customize current workspace</button><button type="button" className="vault-add" onClick={() => void openVault()}><Plus size={16} /> Add workspace</button>
            </div>}
          </div>

          <button className="sidebar-search" type="button" onClick={focusSearch} aria-label="Search files and tags"><Search size={16} /><span>Search anything</span><kbd>{shortcutLabel(settings.shortcuts.search, modifier === "⌘")}</kbd></button>
          <nav className="primary-nav" aria-label="Library">
            <button className={workspaceView === "all" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "all" ? "page" : undefined} onClick={() => void showOverview("all")}><BookOpen size={17} /><span>All files</span><small>{noteCount}</small></button>
            <button className={workspaceView === "pinned" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "pinned" ? "page" : undefined} onClick={() => void showOverview("pinned")}><Pin size={17} /><span>Pinned</span><small>{entries.filter((entry) => itemMeta(metadata, entry.path).pinned).length}</small></button>
            <button className={workspaceView === "favorites" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "favorites" ? "page" : undefined} onClick={() => void showOverview("favorites")}><Star size={17} /><span>Favorites</span><small>{entries.filter((entry) => itemMeta(metadata, entry.path).favorite).length}</small></button>
            <button className={workspaceView === "tree" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "tree" ? "page" : undefined} onClick={() => void showOverview("tree")}><GitBranch size={17} /><span>Tree view</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
            <button className={workspaceView === "brain" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "brain" ? "page" : undefined} onClick={() => void showOverview("brain")}><Network size={17} /><span>Brain view</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
            <button className={workspaceView === "calendar" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "calendar" ? "page" : undefined} onClick={() => void showOverview("calendar")}><CalendarDays size={17} /><span>Calendar</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
            <button className={workspaceView === "subscriptions" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "subscriptions" ? "page" : undefined} onClick={() => void showOverview("subscriptions")}><WalletCards size={17} /><span>Subscriptions</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
            <button className={workspaceView === "rss" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "rss" ? "page" : undefined} onClick={() => void showOverview("rss")}><Rss size={17} /><span>RSS</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
            <button className={workspaceView === "tools" ? "nav-item active" : "nav-item"} type="button" aria-current={workspaceView === "tools" ? "page" : undefined} onClick={() => void showOverview("tools")}><Wrench size={17} /><span>Tools</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
            <button className="nav-item" type="button" onClick={async () => {
              const folder = joinPath(vaultRef.current, TEMPLATE_FOLDER);
              try { await createFolder(vaultRef.current, folder); await refresh(vaultRef.current); } catch { /* it is already there */ }
              void showFolder(folder);
            }}><FilePlus2 size={17} /><span>Templates</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
            <button className="nav-item" type="button" onClick={() => openTags()}><Tag size={17} /><span>Manage tags</span><ChevronRight size={14} className="settings-nav-arrow" /></button>
          </nav>
          <div className="sidebar-section-heading">
            <button
              type="button"
              className={`sidebar-section-link${workspaceView === "folders" ? " active" : ""}`}
              aria-current={workspaceView === "folders" ? "page" : undefined}
              title="Show all folders"
              onClick={() => void showOverview("folders")}
            >
              <span>YOUR FILES</span>
            </button>
            <div className="section-actions"><button type="button" className="icon-button section-add" onClick={() => openCreate("folder", vaultPath)} aria-label="New folder" title="New folder"><FolderPlus size={16} /></button><button type="button" className="icon-button section-add" onClick={(event) => openNewMenu(event, vaultPath)} aria-label="Add file or upload" title="New file, folder, or upload"><Plus size={18} /></button></div>
          </div>
          <div className={`tree-scroll${dropIndicator?.surface === "sidebar" && dropGroup === vaultPath ? " drop-target" : ""}`} data-drop-folder={vaultPath} onClick={(event) => { if (event.target === event.currentTarget || (event.target as Element).classList.contains("tree-list") || (event.target as Element).classList.contains("tree-message")) clearSelection(); }} onContextMenu={(event) => { if (event.target === event.currentTarget || (event.target as Element).classList.contains("tree-list")) openNewMenu(event, vaultPath); }} onDragEnter={acceptOwnDrag} onDragOver={dragOverTreeBlank} onDrop={dropOnTreeBlank}>
            {tree.length === 0 && <div className="tree-message">Nothing here yet.<br /><span>Create a file to get started.</span></div>}
            <div className="tree-list">{tree.map((node) => <TreeNodeView key={node.path} node={node} depth={0} selectedPath={workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard" ? selectedPath : workspaceView === "folder" ? folderPath : ""} expanded={expanded} metadata={metadata} onToggle={toggleFolder} onActivate={(event, item) => activateSelection(event, item, visibleTreePaths)} selectedPaths={selection} onContext={handleTreeContext} onDragStart={dragStart} onDragOver={dragOverTree} onDrop={dropOnTree} onPointerDrag={startPointerDrag} dropIndicator={dropIndicator} dropGroup={dropIndicator?.surface === "sidebar" ? dropGroup : ""} />)}</div>
          </div>
          <div className="sidebar-bottom">
            <button className={workspaceView === "settings" ? "nav-item settings-nav active" : "nav-item settings-nav"} type="button" aria-current={workspaceView === "settings" ? "page" : undefined} onClick={() => { setSettingsSection(availableUpdate ? "updates" : "general"); void showSettings(); }}><Settings2 size={17} /><span>Settings</span>{availableUpdate && <span className="update-dot" aria-label="Update available" />}<ChevronRight size={14} className="settings-nav-arrow" /></button>
            <div className="sidebar-footer"><span>{isSample ? (sampleVault.isPersisted() ? "Sample · saved here" : "Sample · temporary") : "Local workspace"}</span><span>v{APP_VERSION}</span></div>
          </div>
        </aside>

        <main className="main-area">
          <header className={`app-topbar${customTitleBar ? " is-title-bar" : ""}`} data-tauri-drag-region={customTitleBar || undefined}>
            <div className="topbar-left" data-tauri-drag-region={customTitleBar || undefined}>
              <button className="icon-button sidebar-toggle" type="button" onClick={() => { setExplorerOpen((value) => !value); if (focusMode) setFocusMode(false); }} aria-label={explorerOpen ? "Hide sidebar" : "Show sidebar"} aria-expanded={explorerOpen} title={`Toggle sidebar (${shortcutLabel(settings.shortcuts.sidebar, modifier === "⌘")})`}>{explorerOpen ? <PanelLeftClose size={19} /> : <PanelLeftOpen size={19} />}</button>
              <button className="icon-button history-button" type="button" aria-label="Go back" title="Go back" disabled={history.index <= 0} onClick={() => void navigateHistory(-1)}><ArrowLeft size={17} /></button>
              <button className="icon-button history-button" type="button" aria-label="Go forward" title="Go forward" disabled={history.index >= history.items.length - 1} onClick={() => void navigateHistory(1)}><ArrowRight size={17} /></button>
            </div>
              <form className="pathbar" onSubmit={submitPath} onBlur={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setPathEditing(false); }}>
                <div className="pathbar-field">
                  <FolderOpen size={16} aria-hidden="true" />
                  <input ref={pathInputRef} aria-label="Workspace path" aria-describedby={pathEditing ? "path-hint" : undefined} autoComplete="off" spellCheck={false} value={pathEditing ? pathDraft : displayedPath} placeholder={"Comet\\Folder\\note.md"} onFocus={(event) => { setPathDraft(event.currentTarget.value); setPathEditing(true); }} onChange={(event) => setPathDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setPathEditing(false); event.currentTarget.blur(); } }} />
                  <kbd className="path-shortcut">{shortcutLabel(settings.shortcuts.path, modifier === "⌘")}</kbd>
                  <button type="submit" className="path-go" aria-label="Go to path" title="Open or create this path"><ArrowRight size={15} /></button>
                </div>
                {pathEditing && <div className="path-popover" id="path-hint" aria-live="polite">
                  <div className="path-popover-heading"><span>GO TO A PATH</span><span>IN THIS WORKSPACE</span></div>
                  <p>Type a folder or file path, then press Enter.</p>
                  {pathPlan.kind === "error" ? <div className="path-feedback error"><AlertCircle size={16} /><span>{pathPlan.message}</span></div> : <button className="path-feedback" type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => goToPath(pathPlan)}>
                    <span className="path-feedback-icon">{pathPlan.kind === "folder" || pathPlan.kind === "root" ? <FolderOpen size={16} /> : pathPlan.kind === "create" ? (pathPlan.target === "folder" ? <FolderPlus size={16} /> : <FilePlus2 size={16} />) : <FileIcon entry={{ path: pathPlan.path, name: fileName(pathPlan.path), kind: "file" }} size={16} />}</span>
                    <span><strong>{pathPlan.kind === "root" ? "Open all files" : pathPlan.kind === "folder" ? "Open folder" : pathPlan.kind === "note" ? "Open file" : pathPlan.kind === "create" && pathPlan.target === "folder" ? "Create a new folder" : "Create a new file"}</strong><small>{pathPlan.kind === "root" ? "Comet" : displayWorkspacePath(pathPlan.path, vaultPath)}</small></span>
                    <kbd>↵</kbd>
                  </button>}
                  <div className="path-popover-foot">Use / or {"\\"} · End with a slash to create a folder.</div>
                </div>}
              </form>
            <div className="topbar-actions" data-tauri-drag-region={customTitleBar || undefined}>
              {!isSample && <button className="icon-button" type="button" aria-label="Show current path in file explorer" title="Show current path in file explorer" onClick={() => void revealPath(currentLocation)}><FolderOpen size={17} /></button>}
              {selection.size > 0 && <button className="selection-clear icon-button" type="button" aria-label="Clear selection" title="Clear selection (Escape)" onClick={() => { const empty = new Set<string>(); selectionRef.current = empty; selectionAnchor.current = ""; selectionAnchorOpened.current = false; setSelection(empty); }}><X size={15} /></button>}
              {selection.size > 0 && <button className="selection-trash icon-button" type="button" aria-label={`Delete ${selection.size} selected items`} title={`Delete ${selection.size} selected items`} onClick={openBulkDelete}><Trash2 size={17} /><span>{selection.size}</span></button>}
              {isSample && <span className="sample-badge" aria-label={desktopAvailable ? "Sample workspace" : "Interactive browser sample"} title={desktopAvailable ? "Sample workspace" : "Interactive browser sample, not local files"}><span /> Sample</span>}
              <button className="icon-button top-search-button" type="button" onClick={focusSearch} aria-label="Search notes" title={`Search (${shortcutLabel(settings.shortcuts.search, modifier === "⌘")})`}><Search size={18} /></button>
              <button className="capture-icon" type="button" onClick={openCapture} aria-label="Quick capture" title={`Quick capture (${shortcutLabel(settings.shortcuts.capture, modifier === "⌘")})`}><Plus size={18} /></button>
              <WindowControls show={customTitleBar} />
            </div>
          </header>

          <div ref={workspaceScrollRef} className={`workspace-scroll without-cover${workspaceView === "rss" ? " rss-viewport" : ""}${dropIndicator?.surface === "workspace" && dropIndicator.path === workspaceDestination && dropIndicator.position === "into" ? " drop-target" : ""}`} data-drop-folder={workspaceDestination} onScroll={() => { if (linkContextMenu) setLinkContextMenu(null); setBubble(null); }} onClick={(event) => { const target = event.target as Element; if (!target.closest("button, a, input, select, textarea, [contenteditable=true], .workspace-entry, .brain-node, .todo-card, .todo-link-hit, .note-card, .media-card")) clearSelection(); }} onDragOver={(event) => { event.preventDefault(); showDropIndicator({ path: workspaceDestination, position: "into", surface: "workspace" }); }} onDrop={(event) => dropToFolder(event, workspaceDestination)} onContextMenu={(event) => { if (event.target === event.currentTarget) openNewMenu(event, workspaceDestination); }}>
            {workspaceView === "tree" ? <TreeExplore key={vaultPath} vault={vaultPath} name={vaultName} tree={tree} onOpen={openEntry} onContext={entryContext} selectedPaths={selection} onActivate={activateSelection} onClearSelection={clearSelection} dropIndicator={dropIndicator?.surface === "map" ? dropIndicator : null} dropGroup={dropIndicator?.surface === "map" ? dropGroup : ""} onDragStart={dragStart} onDragOverNode={(event, item) => dragOverTree(event, item, "map")} onDropNode={(event, item) => dropOnTree(event, item, "map")} onDragOverRoot={(event) => { event.preventDefault(); event.stopPropagation(); const root = (event.target as Element).closest<HTMLElement>("[data-map-path]"); if (root?.dataset.mapPath === vaultPath && (!dragSourceRef.current || normalizePath(parentPath(dragSourceRef.current)) !== normalizePath(vaultPath))) showDropIndicator({ path: vaultPath, position: "into", surface: "map", source: dragSourceRef.current }); else showDropIndicator(null); }} onDropRoot={(event) => { const root = (event.target as Element).closest<HTMLElement>("[data-map-path]"); if (root?.dataset.mapPath === vaultPath) dropToFolder(event, vaultPath); else { event.preventDefault(); event.stopPropagation(); showDropIndicator(null); } }} /> : workspaceView === "brain" ? <BrainExplore key={vaultPath} vault={vaultPath} name={vaultName} entries={entries} onOpen={openEntry} onContext={entryContext} selectedPaths={selection} onActivate={activateSelection} onClearSelection={clearSelection} /> : workspaceView === "calendar" ? <CalendarView key={vaultPath} vault={vaultPath} name={vaultName} showSubscriptions={settings.subscriptionsOnCalendar} /> : workspaceView === "subscriptions" ? <SubscriptionsView key={vaultPath} vault={vaultPath} iconsOnline={settings.subscriptionIconsOnline} onCalendar={settings.subscriptionsOnCalendar} /> : workspaceView === "rss" ? <RssView key={vaultPath} vault={vaultPath} name={vaultName} /> : workspaceView === "tools" ? <ToolsView active={activeTool} onToolChange={(tool) => { setActiveTool(tool); recordNavigation("tools", "", tool); }} /> : workspaceView === "settings" ? <SettingsPage settings={settings} persisted={settingsPersisted} isSample={isSample} workspace={vaultPath} workspaceName={vaultName} onOpenWorkspace={(path) => { void activateVault(path, false); }} modifier={modifier} desktop={desktopAvailable} trayAvailable={trayAvailable} section={settingsSection} onSection={setSettingsSection} version={APP_VERSION} update={availableUpdate} updateStatus={updateStatus} updateInstallStep={updateInstallStep} updateChecking={updateChecking} updatePreferences={updatePreferences} onUpdatePreferencesChange={(next) => { changeUpdatePreferences(next); if (next.includePrereleases !== updatePreferences.includePrereleases) void runUpdateCheck(false, next); }} onCheckUpdate={() => void runUpdateCheck()} onInstallUpdate={() => void installUpdate()} onUpdatePage={openUpdatePage} onChange={updateSettings} onBack={() => history.index > 0 ? void navigateHistory(-1) : void showOverview("all")} onOpenVault={() => void openVault()} /> : workspaceView === "whiteboard" && selectedPath && parseWhiteboard(content) ? <div className="todo-workspace"><div className="media-top-actions"><button className="icon-button" type="button" aria-label={`More options for ${selectedName}`} onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={19} /></button></div><Whiteboard key={selectedPath} path={selectedPath} vault={vaultPath} entries={entries} onOpenFile={(file) => void selectNote(file)} board={parseWhiteboard(content)!} name={selectedName.replace(/\.(?:comet-whiteboard|canva)$/i, "")} saveState={saveState} onChange={updateWhiteboard} onRename={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })} onRetry={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))} /></div> : workspaceView === "todo" && selectedPath && parseTodo(content) ? <div className="todo-workspace"><div className="media-top-actions"><button className={`icon-button ${itemMeta(metadata, selectedPath).pinned ? "active" : ""}`} type="button" aria-label={itemMeta(metadata, selectedPath).pinned ? "Unpin board" : "Pin board"} onClick={() => toggleProperty(selectedPath, "pinned")}><Pin size={17} /></button><button className={`icon-button ${itemMeta(metadata, selectedPath).favorite ? "active" : ""}`} type="button" aria-label={itemMeta(metadata, selectedPath).favorite ? "Remove board from favorites" : "Add board to favorites"} onClick={() => toggleProperty(selectedPath, "favorite")}><Star size={17} /></button><button className="icon-button" type="button" aria-label="Edit board tags" onClick={() => openTags(selectedPath)}><Tag size={17} /></button><button className="icon-button" type="button" aria-label={`More options for ${selectedName}`} onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={19} /></button></div><TodoBoard key={selectedPath} board={parseTodo(content)!} arrowheads={settings.todoArrowheads} name={selectedName.replace(/\.comet-todo$/i, "")} onRename={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })} saveState={saveState} onChange={updateTodo} onRetry={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))} /></div> : workspaceView === "note" && selectedPath ? <section className="note-card" aria-label={`File: ${selectedName}`}>
              <div className="document-header note-topbar">
                <div className="note-topbar-left">
                  <button className="note-topbar-title rename-title" type="button" aria-label={`Rename ${selectedName}`} title="Click to rename" onClick={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })}><FileText size={15} /><span>{isMarkdown(selectedPath) ? noteTitle(selectedName) : selectedName}</span></button>
                </div>
                <div className="note-topbar-right">
                  <div className={`save-indicator ${saveState}`} role="status">{saveState === "error" ? <AlertCircle size={14} /> : saveState === "saving" ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}<span>{saveLabel}</span>{saveState === "error" && <button type="button" onClick={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))}>Retry</button>}</div>
                  {isMarkdown(selectedPath) && <div className="view-tabs" role="tablist" aria-label="Note view">
                    {(["write", "source", "read"] as const).map((mode) => <button key={mode} role="tab" type="button" aria-selected={viewMode === mode} disabled={loading} className={viewMode === mode ? "active" : ""} onClick={() => changeMode(mode)}>{mode === "source" ? "Markdown" : mode === "write" ? "Write" : "Read"}</button>)}
                  </div>}
                  <button className={`icon-button note-topbar-act ${itemMeta(metadata, selectedPath).pinned ? "active" : ""}`} type="button" aria-label={itemMeta(metadata, selectedPath).pinned ? "Unpin note" : "Pin note"} title={itemMeta(metadata, selectedPath).pinned ? "Unpin note" : "Pin note"} onClick={() => toggleProperty(selectedPath, "pinned")}><Pin size={15} /></button>
                  <button className={`icon-button note-topbar-act ${itemMeta(metadata, selectedPath).favorite ? "active" : ""}`} type="button" aria-label={itemMeta(metadata, selectedPath).favorite ? "Remove note from favorites" : "Add note to favorites"} title={itemMeta(metadata, selectedPath).favorite ? "Remove from favorites" : "Add to favorites"} onClick={() => toggleProperty(selectedPath, "favorite")}><Star size={15} /></button>
                  <button className="icon-button note-topbar-act" type="button" aria-label="Edit note tags" title="Tags" onClick={() => openTags(selectedPath)}><Tag size={15} /></button>
                  {viewMode === "write" && <><button className="icon-button note-topbar-act" type="button" aria-label="Undo" title="Undo" onClick={() => editor?.commands.undo()}><Undo2 size={15} /></button><button className="icon-button note-topbar-act" type="button" aria-label="Redo" title="Redo" onClick={() => editor?.commands.redo()}><Redo2 size={15} /></button></>}
                  <button className="icon-button note-topbar-act focus-button" type="button" onClick={toggleFocus} aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"} title={focusMode ? "Exit focus mode" : "Focus mode"}>{focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
                  <button className="icon-button note-topbar-act document-more" type="button" aria-label={`More options for ${selectedName}`} title="Note options" onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={17} /></button>
                </div>
              </div>
              <div className="document-body">
                {loading ? <div className="document-loading"><LoaderCircle size={18} className="spin" /> Opening your note…</div> : viewMode === "source" ? <textarea ref={sourceRef} readOnly={quitPending} className="source-editor" aria-label={isMarkdown(selectedPath) ? "Markdown source" : "Text editor"} spellCheck={settings.spellcheck} value={isMarkdown(selectedPath) ? toLineView(content) : content} placeholder={isMarkdown(selectedPath) ? "Start writing in Markdown…" : "Start writing…"} onChange={(event) => {
                  // The view leaves out the empty line Markdown needs between two blocks; the file keeps it.
                  const next = isMarkdown(selectedRef.current) ? fromLineView(event.target.value) : event.target.value;
                  sourceHistoryRef.current.record(contentRef.current, `src:${selectedRef.current}`);
                  contentRef.current = next;
                  setContent(next);
                  queueSave(selectedRef.current, next);
                }} /> : <div className={viewMode === "read" ? "rich-editor is-reading" : "rich-editor"} onClick={handleNoteRichClick} onContextMenu={handleNoteRichContextMenu}>
                  <EditorContent editor={editor} />
                  {!content && viewMode === "read" && <p className="empty-note">This note is empty. Switch to Write to get started.</p>}
                </div>}
              </div>
              <div className="document-footer"><div><span>{words} {words === 1 ? "word" : "words"}</span><span className="footer-dot" /> <span>{isMarkdown(selectedPath) ? "Markdown" : "Plain text"}</span></div><span>{isSample ? (sampleVault.isPersisted() ? (desktopAvailable ? "Sample saved in this app" : "Sample saved in this browser") : "Temporary sample") : "Saved locally"}</span></div>
            </section> : workspaceView === "file" && selectedPath ? <div className="media-workspace">
              <div className="media-top-actions"><button className={`icon-button ${itemMeta(metadata, selectedPath).pinned ? "active" : ""}`} type="button" aria-label={itemMeta(metadata, selectedPath).pinned ? "Unpin file" : "Pin file"} onClick={() => toggleProperty(selectedPath, "pinned")}><Pin size={17} /></button><button className={`icon-button ${itemMeta(metadata, selectedPath).favorite ? "active" : ""}`} type="button" aria-label={itemMeta(metadata, selectedPath).favorite ? "Remove from favorites" : "Add to favorites"} onClick={() => toggleProperty(selectedPath, "favorite")}><Star size={17} /></button><button className="icon-button" type="button" aria-label="Edit file tags" onClick={() => openTags(selectedPath)}><Tag size={17} /></button><button className="icon-button" type="button" aria-label={`More options for ${selectedName}`} onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={19} /></button></div>
              <MediaView key={selectedPath} path={selectedPath} vault={vaultPath} url={mediaUrl} content={content} sample={isSample} autoCoverArt={settings.autoCoverArt} onRename={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })} onOpenExternal={() => void openExternal()} onEditAsText={() => void openUnknownAsText()} onOpenWeb={openExternalWebUrl} />
            </div> : <>
              {workspaceView === "folder" && <button className="folder-parent workspace-parent" type="button" onClick={() => folderParentIsRoot ? void showOverview("all") : void showFolder(folderParent)}><ArrowRight size={14} /> {folderParentIsRoot ? "All files" : fileName(folderParent)}</button>}
              <WorkspacePanel title={workspaceView === "folder" ? fileName(folderPath) : workspaceView === "folders" ? "Folders" : workspaceView === "pinned" ? "Pinned" : workspaceView === "favorites" ? "Favorites" : "All files"} description={workspaceView === "folder" ? "Everything in this folder, together." : workspaceView === "folders" ? "All your folders, in one place." : workspaceView === "pinned" ? "The things you want close at hand." : workspaceView === "favorites" ? "A little collection of your favorites." : "All your files and folders, in one place."} entries={workspaceEntries} vault={vaultPath} destination={workspaceDestination} metadata={metadata} layout={layout} iconSize={iconSize} onLayout={setLayout} onIconSize={setIconSize} onOpen={(event, entry) => activateSelection(event, entry, workspaceEntries.map((item) => item.path))} selectedPaths={selection} onMenu={entryContext} onBackgroundMenu={openNewMenu} onCreate={openNewMenu} onDragStart={dragStart} onDragEnter={acceptOwnDrag} onDragOver={dragOverWorkspaceBlank} dropFolder={dropIndicator?.surface === "workspace" && dropIndicator.position === "into" ? dropIndicator.path : ""} dropIndicator={dropIndicator?.surface === "workspace" ? dropIndicator : null} onDragOverEntry={dragOverWorkspaceEntry} onDropEntry={dropOnWorkspaceEntry} onDrop={dropOnWorkspaceBlank} />
            </>}
          </div>
        </main>
      </div>

      {updateNotice && availableUpdate && (
        <div className="update-notice" role="status">
          <div>
            <strong>Comet {availableUpdate.version} is out</strong>
            <span>This is Comet {APP_VERSION}. Ready to update whenever you are.</span>
          </div>
          <button type="button" className="secondary-button" onClick={() => setUpdateNotice(false)}>
            Later
          </button>
          <button type="button" className="secondary-button" onClick={() => openUpdatePage(availableUpdate.url)}>
            Release notes
          </button>
          {desktopAvailable && (availableUpdate.platformAsset || availableUpdate.installer) ? (
            <button
              type="button"
              className="primary-button"
              disabled={updateInstallStep !== "idle"}
              onClick={() => void installUpdate()}
            >
              {updateInstallStep === "downloading"
                ? "Downloading…"
                : updateInstallStep === "opening"
                  ? "Opening…"
                  : `Install ${availableUpdate.version}`}
            </button>
          ) : (
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                setUpdateNotice(false);
                setSettingsSection("updates");
                void showSettings();
              }}
            >
              Go to settings
            </button>
          )}
        </div>
      )}

      <UploadProgress uploads={uploads} onDismiss={(id) => setUploads((previous) => previous.filter((item) => item.id !== id))} />
      {notice && <div className="toast" role="status"><AlertCircle size={17} /> <span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Dismiss message"><X size={16} /></button></div>}

      {contextMenu && <div ref={contextMenuRef} className="context-menu" role="menu" style={{ left: contextMenu.x, top: contextMenu.y }} onClick={(event) => event.stopPropagation()}>
        <div className="context-heading" title={contextMenu.node?.name ?? contextMenu.folder}>{(contextMenu.node?.kind === "folder" ? contextMenu.node.name : displayEntryName(contextMenu.node?.name ?? "")) || `Add to ${contextMenu.folder === vaultPath ? "workspace" : fileName(contextMenu.folder)}`}</div>
        {contextMenu.node && <button role="menuitem" type="button" onClick={() => { const node = contextMenu.node!; setContextMenu(null); openEntry(node); }}><FolderOpen size={16} /> Open</button>}
        {!isSample && <button role="menuitem" type="button" onClick={() => void revealPath(contextMenu.node?.path ?? contextMenu.folder)}><FolderOpen size={16} /> Open in explorer</button>}
        {(!contextMenu.node || contextMenu.node.kind === "folder") && <>
        {contextMenu.node && <div className="context-divider" />}
        <button role="menuitem" type="button" onClick={() => openCreate("note", contextMenu.folder)}><FilePlus2 size={16} /> New file</button>
        <button role="menuitem" type="button" onClick={() => openCreate("folder", contextMenu.folder)}><FolderPlus size={16} /> New folder</button>
        <button role="menuitem" type="button" onClick={() => openCreate("todo", contextMenu.folder)}><ListChecks size={16} /> New to-do board</button>
        <button role="menuitem" type="button" onClick={() => openCreate("whiteboard", contextMenu.folder)}><Square size={16} /> New canvas</button>
        <button role="menuitem" type="button" onClick={() => void upload(contextMenu.folder)}><Upload size={16} /> Upload files</button>
        </>}
        {contextMenu.node && <>
          {contextMenu.node.kind === "folder" && <div className="context-divider" />}
          <button role="menuitem" type="button" onClick={() => toggleProperty(contextMenu.node!.path, "pinned")}><Pin size={16} /> {itemMeta(metadata, contextMenu.node.path).pinned ? "Unpin" : "Pin"}</button>
          <button role="menuitem" type="button" onClick={() => toggleProperty(contextMenu.node!.path, "favorite")}><Star size={16} /> {itemMeta(metadata, contextMenu.node.path).favorite ? "Remove favorite" : "Add favorite"}</button>
          <button role="menuitem" type="button" onClick={() => openTags(contextMenu.node!.path)}><Tag size={16} /> Edit tags</button>
          {contextMenu.node.kind === "file" && <button role="menuitem" type="button" onClick={() => void duplicateEntry(contextMenu.node!)}><Copy size={16} /> Duplicate</button>}
          {contextMenu.node.kind === "file" && <button role="menuitem" type="button" onClick={() => { const path = contextMenu.node!.path; setContextMenu(null); void navigator.clipboard?.writeText(path).then(() => setNotice("Path copied.")).catch(() => setNotice("Couldn't copy the path.")); }}><Link2 size={16} /> Copy path</button>}
          {contextMenu.node.kind === "file" && fileKind(contextMenu.node.path) !== "whiteboard" && <button role="menuitem" type="button" onClick={() => void openInCanvas(contextMenu.node!)}><Square size={16} /> Open a copy in Canvas</button>}
          <button role="menuitem" type="button" onClick={() => { setMoveDialog(contextMenu.node!); setMoveFolder(parentPath(contextMenu.node!.path) || vaultPath); setContextMenu(null); }}><FolderOpen size={16} /> Move to…</button>
          <button role="menuitem" type="button" onClick={() => openRename(contextMenu.node!)}><Pencil size={16} /> Rename</button>
          <button role="menuitem" type="button" className="danger" onClick={() => openDelete(contextMenu.node!)}><Trash2 size={16} /> Delete</button>
        </>}
      </div>}

      {bubble && viewMode === "write" && !linkOpen && !hyperlinkDialog && !linkContextMenu && (
        <div ref={bubbleRef} className="selection-bubble" role="toolbar" aria-label="Formatting for the selected text"
          style={{
            left: (() => { const scale = Number(document.documentElement.style.zoom) || 1; const vw = window.innerWidth / scale; return Math.max(bubbleHalf + 8, Math.min(bubble.x, vw - bubbleHalf - 8)); })(),
            top: bubble.y,
            translate: bubble.below ? "-50% 22px" : "-50% calc(-100% - 10px)",
          }}
          onMouseDown={(event) => event.preventDefault()}>
          <span className="bubble-turn-wrap">
            <button className="bubble-turn-btn" type="button" aria-haspopup="menu" aria-expanded={bubbleTurnOpen} aria-label="Turn into" title="Turn into" disabled={!editor || loading}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setBubbleTurnOpen((open) => !open)}>
              {formatting && formatting.headingLevel > 0 ? `Heading ${formatting.headingLevel}` : formatting?.codeBlock ? "Code block" : formatting?.quote ? "Quote" : formatting?.bulletList ? "Bulleted list" : formatting?.orderedList ? "Numbered list" : formatting?.taskList ? "To-do list" : "Text"}
              <ChevronDown size={13} />
            </button>
            {bubbleTurnOpen && (
              <div className="bubble-turn-pop" role="menu" aria-label="Turn into">
                {([
                  ["Text", () => editor?.chain().focus().setParagraph().run()],
                  ["Heading 1", () => editor?.chain().focus().toggleHeading({ level: 1 }).run()],
                  ["Heading 2", () => editor?.chain().focus().toggleHeading({ level: 2 }).run()],
                  ["Heading 3", () => editor?.chain().focus().toggleHeading({ level: 3 }).run()],
                  ["Heading 4", () => editor?.chain().focus().toggleHeading({ level: 4 }).run()],
                  ["Bulleted list", () => editor?.chain().focus().toggleBulletList().run()],
                  ["Numbered list", () => editor?.chain().focus().toggleOrderedList().run()],
                  ["To-do list", () => editor?.chain().focus().toggleTaskList().run()],
                  ["Quote", () => editor?.chain().focus().toggleBlockquote().run()],
                  ["Code block", () => editor?.chain().focus().toggleCodeBlock().run()],
                ] as const).map(([label, run]) => (
                  <button key={label} type="button" role="menuitem" className={(label === "Text" && !formatting?.headingLevel && !formatting?.codeBlock && !formatting?.quote && !formatting?.bulletList && !formatting?.orderedList && !formatting?.taskList) || label === `Heading ${formatting?.headingLevel}` || (label === "Code block" && formatting?.codeBlock) || (label === "Quote" && formatting?.quote) || (label === "Bulleted list" && formatting?.bulletList) || (label === "Numbered list" && formatting?.orderedList) || (label === "To-do list" && formatting?.taskList) ? "is-active" : ""}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => { run(); setBubbleTurnOpen(false); }}>
                    {label}
                  </button>
                ))}
              </div>
            )}
          </span>
          <span className="format-divider" />
          <ToolButton label="Bold" icon={Bold} active={formatting?.bold} disabled={!editor || loading} onClick={() => editor?.chain().focus().toggleBold().run()} />
          <ToolButton label="Italic" icon={Italic} active={formatting?.italic} disabled={!editor || loading} onClick={() => editor?.chain().focus().toggleItalic().run()} />
          <ToolButton label="Underline" icon={Underline} active={formatting?.underline} disabled={!editor || loading} onClick={() => editor?.chain().focus().toggleUnderline().run()} />
          <ToolButton label="Strikethrough" icon={Strikethrough} active={formatting?.strike} disabled={!editor || loading} onClick={() => editor?.chain().focus().toggleStrike().run()} />
          <span className="format-divider" />
          <ColorMenu label="Text color" color={formatting?.textColor ?? "#263f4f"} palette={PALETTE} preserveSelection onReset={() => editor?.chain().focus().unsetColor().run()} onChange={(color) => editor?.chain().focus().setColor(color).run()} trigger={<span className="bubble-colour-mark"><span className="bubble-colour-letter" style={{ borderBottomColor: formatting?.textColor ?? "#263f4f" }}>A</span></span>} />
          <ColorMenu label="Highlight color" color={formatting?.highlightColor || "#f2df8d"} palette={HIGHLIGHT_PALETTE} preserveSelection onReset={() => editor?.chain().focus().unsetHighlight().run()} onChange={(color) => editor?.chain().focus().setHighlight({ color }).run()} trigger={<span className="bubble-colour-mark"><Highlighter size={15} /><span className="bubble-colour-bar" style={{ background: formatting?.highlightColor || "#f2df8d" }} /></span>} />
          <button className="format-button" type="button" title="Smaller text" aria-label="Smaller text" disabled={!editor || loading}
            onMouseDown={(event) => event.preventDefault()} onClick={() => stepBubbleFont(-1)}>
            <span className="bubble-font-a is-small">A</span>
          </button>
          <button className="format-button" type="button" title="Larger text" aria-label="Larger text" disabled={!editor || loading}
            onMouseDown={(event) => event.preventDefault()} onClick={() => stepBubbleFont(1)}>
            <span className="bubble-font-a is-large">A</span>
          </button>
          <span className="format-divider" />
          {([["Align left", AlignLeft, "left"], ["Align center", AlignCenter, "center"], ["Align right", AlignRight, "right"], ["Justify", AlignJustify, "justify"]] as const).map(([label, Icon, value]) => (
            <ToolButton key={value} label={label} icon={Icon} active={(formatting?.textAlign ?? "left") === value} disabled={!editor || loading} onClick={() => editor?.chain().focus().setTextAlign(value).run()} />
          ))}
          <span className="format-divider" />
          <ToolButton label={formatting?.link ? "Edit link" : "Add link"} icon={Link2} active={formatting?.link} disabled={!editor || loading} onClick={openLink} />
          <ToolButton label="Copy text" icon={Copy} disabled={!editor || loading} onClick={() => { if (editor) void navigator.clipboard?.writeText(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, "\n")); }} />
          <ToolButton label="Clear formatting" icon={RemoveFormatting} disabled={!editor || loading} onClick={() => editor?.chain().focus().unsetAllMarks().run()} />
          <ToolButton label="Inline code" icon={Code2} active={formatting?.code} disabled={!editor || loading} onClick={() => editor?.chain().focus().toggleCode().run()} />
          <ToolButton label="Clear formatting" icon={Eraser} disabled={!editor || loading} onClick={() => editor?.chain().focus().clearNodes().unsetAllMarks().run()} />
        </div>
      )}

      {linkContextMenu && (
        <div
          ref={linkContextMenuRef}
          className="context-menu link-context-menu"
          role="menu"
          aria-label="Link options"
          style={{ left: linkContextMenu.x, top: linkContextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="context-heading" title={linkContextMenu.target.href}>
            {linkContextMenu.target.text}
          </div>
          {!linkContextMenu.target.systemPath && (
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              const { scope, target } = linkContextMenu;
              setLinkContextMenu(null);
              setEmbedDismissed(scope, target.href, false);
            }}
          >
            <Eye size={16} /> Show embed
          </button>
          )}
          {linkContextMenu.target.workspacePath && (
            <>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  const { target } = linkContextMenu;
                  setLinkContextMenu(null);
                  const place = resolveVaultAsset(vaultRef.current, selectedRef.current, target.href);
                  if (place) pathWorkspaceRef.current?.open(place);
                }}
              >
                <BookOpen size={16} /> Open in Comet
              </button>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  const { target } = linkContextMenu;
                  setLinkContextMenu(null);
                  void navigator.clipboard?.writeText(target.text).catch(() => undefined);
                }}
              >
                <Copy size={16} /> Copy the path
              </button>
            </>
          )}
          {linkContextMenu.target.systemPath && !linkContextMenu.target.workspacePath && (
            <>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  const { target } = linkContextMenu;
                  setLinkContextMenu(null);
                  const place = systemPath(target.href) ?? fileUrlToPath(target.href);
                  if (place) showSystemPath(place);
                }}
              >
                <FolderOpen size={16} /> Show in file manager
              </button>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  const { target } = linkContextMenu;
                  setLinkContextMenu(null);
                  void navigator.clipboard?.writeText(target.text).catch(() => undefined);
                }}
              >
                <Copy size={16} /> Copy the path
              </button>
            </>
          )}
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              const { target } = linkContextMenu;
              setLinkContextMenu(null);
              setDialogError("");
              setHyperlinkDialog({
                target,
                labelDraft: target.systemPath || target.text.trim() === target.href.trim() ? "" : target.text,
              });
            }}
          >
            <Link2 size={16} /> {linkContextMenu.target.systemPath || linkContextMenu.target.text.trim() === linkContextMenu.target.href.trim() ? "Turn into hyperlink…" : "Edit hyperlink text…"}
          </button>
          {!linkContextMenu.target.systemPath && linkContextMenu.target.text.trim() !== linkContextMenu.target.href.trim() && (
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                const { target } = linkContextMenu;
                setLinkContextMenu(null);
                const ed = editorRef.current;
                if (ed && !ed.isDestroyed && replaceLinkDisplayText(ed, target, fileUrlToPath(target.href) ?? target.href)) {
                  if (modeRef.current !== "write") {
                    const next = cleanNoteMarkdown(ed.getMarkdown());
                    contentRef.current = next;
                    setContent(next);
                    queueSave(selectedRef.current, next);
                  }
                }
              }}
            >
              <Undo2 size={16} /> Back to normal link
            </button>
          )}
        </div>
      )}

      {hyperlinkDialog && (
        <div className="modal-backdrop" onMouseDown={() => setHyperlinkDialog(null)}>
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hyperlink-dialog-title"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const label = hyperlinkDialog.labelDraft.trim();
              if (!label) {
                setDialogError("Enter the text you want displayed for this link.");
                return;
              }
              const ed = editorRef.current;
              if (ed && !ed.isDestroyed && replaceLinkDisplayText(ed, hyperlinkDialog.target, label)) {
                if (modeRef.current !== "write") {
                  const next = cleanNoteMarkdown(ed.getMarkdown());
                  contentRef.current = next;
                  setContent(next);
                  queueSave(selectedRef.current, next);
                }
              }
              setDialogError("");
              setHyperlinkDialog(null);
            }}
          >
            <div className="modal-icon">
              <Link2 size={20} />
            </div>
            <button
              className="modal-close icon-button"
              type="button"
              onClick={() => setHyperlinkDialog(null)}
              aria-label="Close dialog"
            >
              <X size={18} />
            </button>
            <h2 id="hyperlink-dialog-title">Turn into hyperlink</h2>
            <p>
              Choose the text displayed in your note for{" "}
              <strong style={{ wordBreak: "break-all" }}>{hyperlinkDialog.target.href}</strong>.
            </p>
            <label className="modal-label" htmlFor="hyperlink-display-text">
              Display text
            </label>
            <input
              id="hyperlink-display-text"
              autoFocus
              value={hyperlinkDialog.labelDraft}
              onChange={(event) => {
                setHyperlinkDialog((prev) =>
                  prev ? { ...prev, labelDraft: event.target.value } : null,
                );
                setDialogError("");
              }}
              placeholder="e.g. Rclone Crypt"
              autoComplete="off"
            />
            <span className="input-hint">
              Saved in Markdown as [{hyperlinkDialog.labelDraft.trim() || "text"}]({hyperlinkDialog.target.href})
            </span>
            {dialogError && (
              <div className="dialog-error" role="alert">
                <AlertCircle size={15} /> {dialogError}
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setHyperlinkDialog(null)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Save hyperlink
              </button>
            </div>
          </form>
        </div>
      )}
      {searchOpen && <SearchDialog query={searchQuery} results={searchResults} searching={searching} entries={entries} tags={metadata.tags} onQuery={setSearchQuery} onOpen={(entry) => { setSearchOpen(false); openEntry(entry); }} onClose={() => setSearchOpen(false)} />}
      {tagDialogOpen && <TagDialog metadata={metadata} target={tagTarget} onClose={() => setTagDialogOpen(false)} onCreate={createTag} onToggle={toggleTag} onDelete={deleteTag} onSearch={(name) => { setTagDialogOpen(false); setSearchQuery(`#${name}`); setSearchOpen(true); }} />}
      {moveDialog && <MovePicker item={moveDialog} tree={tree} vault={vaultPath} name={vaultName} destination={moveFolder} onDestination={setMoveFolder} onClose={() => setMoveDialog(null)} onMove={() => void moveItem(moveDialog.path, moveFolder)} />}
      <input ref={uploadInputRef} type="file" multiple hidden onChange={(event) => { const files = [...(event.currentTarget.files ?? [])]; event.currentTarget.value = ""; void importBrowserFiles(files, uploadFolder); }} />

      {workspaceCustomize && <div className="modal-backdrop" onMouseDown={() => setWorkspaceCustomize(false)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="workspace-custom-title" onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => {
          event.preventDefault();
          const name = workspaceNameDraft.trim(); const icon = workspaceIconDraft.trim();
          if (!name || name.length > 60 || [...icon].length > 8) { setDialogError("Enter a name and an icon of up to eight characters."); return; }
          const next = { ...identities, [normalizePath(vaultPath)]: { name, icon } };
          setIdentities(next); if (!saveWorkspaceIdentities(next)) setNotice("Workspace customization will last for this session only.");
          setDialogError(""); setWorkspaceCustomize(false);
        }}>
          <div className="modal-icon"><Pencil size={20} /></div><button className="modal-close icon-button" type="button" aria-label="Close workspace customization" onClick={() => setWorkspaceCustomize(false)}><X size={18} /></button>
          <h2 id="workspace-custom-title">Make this workspace yours</h2><p>Choose a name and a small icon. These are saved on this device and don't rename your folder.</p>
          <label className="modal-label" htmlFor="workspace-name">Workspace name</label><input id="workspace-name" autoFocus maxLength={60} value={workspaceNameDraft} onChange={(event) => { setWorkspaceNameDraft(event.target.value); setDialogError(""); }} />
          <label className="modal-label" htmlFor="workspace-icon">Icon or emoji</label><input id="workspace-icon" maxLength={16} value={workspaceIconDraft} onChange={(event) => setWorkspaceIconDraft(event.target.value)} placeholder="e.g. 🏔️" />
          <div className="workspace-icon-options">{["🏔️", "✦", "📚", "🌿", "💎", "🚀", "🎨", "☁️"].map((icon) => <button key={icon} type="button" aria-label={`Use ${icon} icon`} aria-pressed={workspaceIconDraft === icon} onClick={() => setWorkspaceIconDraft(icon)}>{icon}</button>)}</div>
          {dialogError && <div className="dialog-error" role="alert">{dialogError}</div>}
          <div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setWorkspaceCustomize(false)}>Cancel</button><button className="primary-button" type="submit">Save workspace</button></div>
        </form>
      </div>}

      {pathCreateDialog && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setPathCreateDialog(null)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="path-create-title" onSubmit={(event) => void confirmPathCreate(event)} onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><FilePlus2 size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setPathCreateDialog(null)} aria-label="Close dialog" disabled={dialogBusy}><X size={18} /></button>
          <h2 id="path-create-title">Create this {pathCreateDialog.target}?</h2><p>{pathCreateDialog.target === "folder" ? "We'll create this folder and any missing parent folders. No file will be created." : "We'll create a file at this path. Names without an extension use .md; existing files are never overwritten."}</p>
          <div className="path-create-location"><FileText size={16} /><span>{displayWorkspacePath(pathCreateDialog.path, pathCreateDialog.vault)}</span></div>
          {pathCreateDialog.target === "file" && pathCreateDialog.missingFolders.length > 0 && <p className="path-create-folders"><FolderPlus size={15} /> {pathCreateDialog.missingFolders.length === 1 ? "1 new folder will be created" : `${pathCreateDialog.missingFolders.length} new folders will be created`} along the way.</p>}
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions"><button type="button" className="secondary-button" autoFocus onClick={() => setPathCreateDialog(null)} disabled={dialogBusy}>Cancel</button><button type="submit" className="primary-button" disabled={dialogBusy}>{dialogBusy ? "Creating…" : `Create ${pathCreateDialog.target}`}</button></div>
        </form>
      </div>}

      {createDialog && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setCreateDialog(null)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="create-title" onSubmit={(event) => void submitCreate(event)} onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><FilePlus2 size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setCreateDialog(null)} aria-label="Close dialog" disabled={dialogBusy}><X size={18} /></button>
          <h2 id="create-title">New {createDialog.kind === "note" ? "file" : createDialog.kind === "todo" ? "to-do board" : createDialog.kind === "whiteboard" ? "canvas" : "folder"}</h2>
          <p>Give your {createDialog.kind === "note" ? "file" : createDialog.kind === "todo" ? "to-do board" : createDialog.kind === "whiteboard" ? "canvas" : "folder"} a name. It will be saved in <strong>{createDialog.folder === vaultPath ? vaultName : relativePath(createDialog.folder, vaultPath)}</strong>.</p>
          <label className="modal-label" htmlFor="entry-name">{createDialog.kind === "note" ? "File name" : createDialog.kind === "todo" || createDialog.kind === "whiteboard" ? "Board name" : "Folder name"}</label>
          <input id="entry-name" autoFocus value={entryName} onChange={(event) => { setEntryName(event.target.value); setDialogError(""); }} placeholder={createDialog.kind === "note" ? "e.g. ideas.md or list.txt" : createDialog.kind === "todo" || createDialog.kind === "whiteboard" ? "e.g. My ideas" : "Give your folder a name"} autoComplete="off" />
          {createDialog.kind === "note" && <span className="input-hint">Use any extension. Names without one are saved as .md.</span>}{createDialog.kind === "todo" && <span className="input-hint">Saved as a dedicated .comet-todo file.</span>}{createDialog.kind === "whiteboard" && <span className="input-hint">Saved as a dedicated .canva file.</span>}
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setCreateDialog(null)} disabled={dialogBusy}>Cancel</button><button type="submit" className="primary-button" disabled={dialogBusy}>{dialogBusy ? "Creating…" : `Create ${createDialog.kind === "note" ? "file" : createDialog.kind === "todo" || createDialog.kind === "whiteboard" ? "board" : "folder"}`}</button></div>
        </form>
      </div>}

      {renameNode && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setRenameNode(null)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="rename-title" onSubmit={(event) => void submitRename(event)} onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><Pencil size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setRenameNode(null)} aria-label="Close dialog" disabled={dialogBusy}><X size={18} /></button>
          <h2 id="rename-title">Rename {renameNode.kind === "folder" ? "folder" : "file"}</h2><p>Choose a new name for <strong>{renameNode.name}</strong>. Links in other notes won't be updated automatically.</p>
          <label className="modal-label" htmlFor="rename-name">Name</label><input id="rename-name" autoFocus value={entryName} onChange={(event) => { setEntryName(event.target.value); setDialogError(""); }} autoComplete="off" />
          {renameNode.kind === "file" && <span className="input-hint">{/\.(?:url|comet-todo|comet-whiteboard|canva)$/i.test(renameNode.name) ? "The shortcut or board format is kept automatically." : "Your file extension is kept automatically unless you include a new one."}</span>}
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setRenameNode(null)} disabled={dialogBusy}>Cancel</button><button type="submit" className="primary-button" disabled={dialogBusy}>{dialogBusy ? "Renaming…" : "Rename"}</button></div>
        </form>
      </div>}

      {bulkDelete && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setBulkDelete(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-icon danger-icon"><Trash2 size={20} /></div><button className="modal-close icon-button" type="button" aria-label="Close delete selection" disabled={dialogBusy} onClick={() => setBulkDelete(null)}><X size={18} /></button>
        <h2 id="bulk-delete-title">Permanently delete {bulkDelete.length} {bulkDelete.length === 1 ? "item" : "items"}?</h2><p>Folders and everything inside them will be deleted {isSample ? "from the sample" : "from your computer, not moved to the trash"}. This cannot be undone.</p>
        <ul className="delete-selection-list">{bulkDelete.map((entry) => <li key={entry.path}>{displayWorkspacePath(entry.path, vaultPath)}</li>)}</ul>
        {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
        <div className="modal-actions"><button className="secondary-button" type="button" autoFocus disabled={dialogBusy} onClick={() => setBulkDelete(null)}>Cancel</button><button className="danger-button" type="button" disabled={dialogBusy} onClick={() => void confirmBulkDelete()}>{dialogBusy ? "Deleting…" : "Delete permanently"}</button></div>
      </div></div>}

      {deleteNode && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setDeleteNode(null)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="delete-title" onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon danger-icon"><Trash2 size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setDeleteNode(null)} aria-label="Close dialog" disabled={dialogBusy}><X size={18} /></button>
          <h2 id="delete-title">Delete {deleteNode.kind === "folder" ? "folder" : "file"}?</h2><p><strong>{deleteNode.name}</strong>{deleteNode.kind === "folder" ? " and everything inside it" : ""} will be permanently deleted {isSample ? "from the sample workspace" : "from your computer"}. This cannot be undone{isSample ? "." : " and does not move it to the trash."}</p>
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions"><button type="button" className="secondary-button" autoFocus onClick={() => setDeleteNode(null)} disabled={dialogBusy}>Cancel</button><button type="button" className="danger-button" disabled={dialogBusy} onClick={() => void confirmDelete()}>{dialogBusy ? "Deleting…" : "Delete permanently"}</button></div>
        </div>
      </div>}

      {linkOpen && <div className="modal-backdrop" onMouseDown={() => setLinkOpen(false)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="link-title" onSubmit={submitLink} onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><Link2 size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setLinkOpen(false)} aria-label="Close dialog"><X size={18} /></button>
          <h2 id="link-title">Add a link</h2><p>Link the selected text, or insert an address at the cursor.</p>
          <label className="modal-label" htmlFor="link-url">Web address, email, or a folder or file</label><input id="link-url" autoFocus value={linkValue} onChange={(event) => { setLinkValue(event.target.value); setDialogError(""); }} placeholder={"example.com   or   C:\\Users\\…"} spellCheck={false} autoComplete="off" />
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions">{formatting?.link && <button type="button" className="text-button" onClick={() => { editor?.chain().focus().extendMarkRange("link").unsetLink().run(); setLinkOpen(false); }}>Remove link</button>}<button type="button" className="secondary-button" onClick={() => setLinkOpen(false)}>Cancel</button><button type="submit" className="primary-button">Add link</button></div>
        </form>
      </div>}

      {captureOpen && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setCaptureOpen(false)}>
        <form className="modal capture-modal" role="dialog" aria-modal="true" aria-labelledby="capture-title" onSubmit={(event) => void submitCapture(event)} onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><Sparkles size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setCaptureOpen(false)} aria-label="Close dialog" disabled={dialogBusy}><X size={18} /></button>
          <h2 id="capture-title">Quick capture</h2><p>Save a thought now and come back to it whenever you're ready.</p>
          <div className="capture-tabs" role="tablist" aria-label="Capture type">
            {(["text", "link", "image", "file"] as const).map((type) => <button key={type} role="tab" type="button" aria-selected={captureType === type} className={captureType === type ? "active" : ""} onClick={() => { setCaptureType(type); setDialogError(""); }}>{type === "text" ? <FileText size={15} /> : type === "link" ? <Link2 size={15} /> : type === "image" ? <ImageIcon size={15} /> : <Upload size={15} />}{type[0].toUpperCase() + type.slice(1)}</button>)}
          </div>
          {captureType === "image" && <button className="image-picker" type="button" onClick={() => void chooseImage()}><ImageIcon size={17} /> {captureImage ? fileName(captureImage) : "Choose an image"}</button>}
          {captureType !== "file" && <><label className="modal-label" htmlFor="capture-content">{captureType === "link" ? "Link" : captureType === "image" ? "Add a note (optional)" : "Your thought"}</label>
          <textarea id="capture-content" autoFocus value={captureText} onChange={(event) => { setCaptureText(event.target.value); setDialogError(""); }} placeholder={captureType === "link" ? "https://example.com" : captureType === "image" ? "A few words about this image…" : "What would you like to remember?"} /></>}
          {captureType === "file" && <>
            <input ref={captureInputRef} type="file" multiple hidden onChange={(event) => { const files = [...(event.currentTarget.files ?? [])]; event.currentTarget.value = ""; if (files.length) { setCaptureFiles(files); setCapturePaths([]); setDialogError(""); } }} />
            <button type="button" className={`capture-dropzone${captureDragOver ? " drag-over" : ""}`} onClick={() => void chooseCaptureFiles()} onDragEnter={(event) => { event.preventDefault(); event.stopPropagation(); setCaptureDragOver(true); }} onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "copy"; setCaptureDragOver(true); }} onDragLeave={(event) => { event.preventDefault(); event.stopPropagation(); if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setCaptureDragOver(false); }} onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setCaptureDragOver(false); const browserUrl = droppedBrowserLink(event.dataTransfer); if (browserUrl) { setCaptureType("link"); setCaptureText(browserUrl); setCaptureFiles([]); setCapturePaths([]); setDialogError(""); return; } const files = [...event.dataTransfer.files]; if (files.length) { setCaptureFiles(files); setCapturePaths([]); setDialogError(""); } else setDialogError("Drop files here, or choose files using the button."); }}>
              <span className="capture-drop-icon"><Upload size={21} /></span><strong>Drop files here or click to browse</strong><small>{isSample ? "Browser storage space varies by device" : "Browse or drop files of any size"}</small>
            </button>
            {(captureFiles.length > 0 || capturePaths.length > 0) && <div className="capture-file-selection"><strong>{captureFiles.length || capturePaths.length} {(captureFiles.length || capturePaths.length) === 1 ? "file" : "files"} selected</strong><button type="button" onClick={() => { setCaptureFiles([]); setCapturePaths([]); }}>Clear</button><ul>{(captureFiles.length ? captureFiles.map((file) => file.name) : capturePaths.map(fileName)).map((name, index) => <li key={`${index}:${name}`} title={name}>{name}</li>)}</ul></div>}
          </>}
          <span className="modal-label capture-destination-label">Save to folder</span><FolderTreePicker tree={tree} vault={vaultPath} name={vaultName} destination={captureFolder} onDestination={setCaptureFolder} />
          <div className="move-destination"><span>Saving to</span><strong title={displayWorkspacePath(captureFolder, vaultPath)}>{normalizePath(captureFolder) === normalizePath(vaultPath) ? vaultName : displayWorkspacePath(captureFolder, vaultPath)}</strong></div>
          <span className="input-hint">{captureType === "file" ? "Choose one or more files to copy into this folder." : <>Saved as a new {captureType === "link" ? "web shortcut (.url)" : "Markdown file"} in the selected folder{captureType === "image" && isSample ? ". Image capture requires a local folder." : "."}</>}</span>
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setCaptureOpen(false)} disabled={dialogBusy}>Cancel</button><button type="submit" className="primary-button" disabled={dialogBusy}>{dialogBusy ? "Saving…" : captureType === "file" ? "Add files" : "Save capture"}</button></div>
        </form>
      </div>}

      {outsideFile && <div className="modal-backdrop" onMouseDown={() => setOutsideFile("")}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="outside-file-title" onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><FolderOpen size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setOutsideFile("")} aria-label="Close dialog"><X size={18} /></button>
          <h2 id="outside-file-title">Open “{fileName(outsideFile)}”?</h2>
          <p>This file is not in any of your workspaces. To open it, Comet adds the folder it is in as a workspace:</p>
          <p className="modal-path">{folderOfFile(outsideFile)}</p>
          <div className="modal-actions">
            <button type="button" className="secondary-button" onClick={() => setOutsideFile("")}>Not now</button>
            <button type="button" className="primary-button" autoFocus onClick={() => { const file = outsideFile; setOutsideFile(""); void (async () => { await activateVault(folderOfFile(file), false); await openFileInWorkspace(file, folderOfFile(file)); })(); }}>Add folder and open</button>
          </div>
        </div>
      </div>}
      {desktopInfoOpen && <div className="modal-backdrop" onMouseDown={() => setDesktopInfoOpen(false)}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="desktop-title" onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><FolderOpen size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setDesktopInfoOpen(false)} aria-label="Close dialog"><X size={18} /></button>
          <h2 id="desktop-title">Your notes, your folder</h2><p>Open a folder on your computer in the Comet desktop app. This browser preview is an interactive sample, {sampleVault.isPersisted() ? "saved only in this browser" : "kept temporarily for this session"}.</p>
          <div className="modal-actions"><button type="button" className="primary-button" onClick={() => setDesktopInfoOpen(false)}>Back to sample</button></div>
        </div>
      </div>}
      {quitPending && <div ref={quitStatus} tabIndex={-1} className="restoring-overlay" role="status"><LoaderCircle size={20} className="spin" /> Saving your changes before quitting…</div>}
      {restoring && <div className="restoring-overlay" role="status"><LoaderCircle size={20} className="spin" /> Reopening your workspace…</div>}
    </div>
  );
}

interface ToolButtonProps {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function ToolButton({ label, icon: Icon, active, disabled, onClick }: ToolButtonProps) {
  return <button className={active ? "format-button active" : "format-button"} type="button" title={label} aria-label={label} aria-pressed={active === undefined ? undefined : active} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={onClick}><Icon size={17} /></button>;
}

interface TreeNodeViewProps {
  node: TreeNode;
  depth: number;
  selectedPath: string;
  expanded: Set<string>;
  metadata: WorkspaceMeta;
  onToggle: (path: string) => void;
  onActivate: (event: MouseEvent, node: TreeNode) => void;
  selectedPaths: Set<string>;
  onContext: (event: MouseEvent, node: TreeNode) => void;
  onDragStart: (event: DragEvent, entry: Entry) => void;
  onDrop: (event: DragEvent, node: TreeNode) => void;
  onDragOver: (event: DragEvent, node: TreeNode) => void;
  onPointerDrag: (event: React.PointerEvent, node: TreeNode) => void;
  dropIndicator: DropIndicator | null;
  dropGroup: string;
}

const TreeNodeView = memo(function TreeBranch({ node, depth, selectedPath, expanded, metadata, onToggle, onActivate, selectedPaths, onContext, onDragStart, onDragOver, onDrop, onPointerDrag, dropIndicator, dropGroup }: TreeNodeViewProps) {
  const folder = node.kind === "folder";
  const openFolder = expanded.has(node.path);
  const selected = node.path === selectedPath;
  const meta = itemMeta(metadata, node.path);
  return <div className={`tree-branch${folder && dropGroup === node.path ? " drop-group" : ""}`}>
    <div className={`tree-row${selected ? " selected" : ""}${selectedPaths.has(node.path) ? " multi-selected" : ""}${dropIndicator?.surface === "sidebar" && dropIndicator.path === node.path && dropIndicator.position !== "into" ? ` drop-${dropIndicator.position}` : ""}${dropIndicator?.surface === "sidebar" && dropIndicator.path === node.path && dropIndicator.position === "into" ? " drop-into" : ""}${folder && dropGroup === node.path && dropIndicator?.position !== "into" ? " drop-parent" : ""}`} data-tree-path={node.path} data-drop-position={dropIndicator?.surface === "sidebar" && dropIndicator.path === node.path ? dropIndicator.position : undefined} style={{ paddingLeft: `${8 + depth * 14}px`, "--row-indent": `${depth * 14}px` } as CSSProperties} draggable data-drop-folder={folder ? node.path : undefined} onDragStart={(event) => { event.stopPropagation(); onDragStart(event, node); }} onDragOver={(event) => onDragOver(event, node)} onDrop={(event) => onDrop(event, node)} onContextMenu={(event) => onContext(event, node)}>
      {folder ? <button type="button" className="tree-disclosure" aria-label={`${openFolder ? "Collapse" : "Expand"} ${node.name}`} aria-expanded={openFolder} onClick={() => onToggle(node.path)}>{openFolder ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button> : <span className="tree-disclosure" aria-hidden="true" />}
      <button type="button" className="tree-item" onClick={(event) => onActivate(event, node)} aria-pressed={selectedPaths.has(node.path)} aria-current={selected ? "page" : undefined} title={folder ? node.name : displayEntryName(node.name)}>
        <span className={`tree-icon ${folder ? "folder" : fileKind(node.path)}`}><FileIcon entry={node} size={16} expanded={openFolder} /></span>
        <span className="tree-name">{folder ? node.name : isMarkdown(node.name) ? noteTitle(node.name) : displayEntryName(node.name)}</span>{meta.pinned && <Pin size={11} className="tree-badge" />}{meta.favorite && <Star size={11} className="tree-badge" />}
      </button>
      <button type="button" className="tree-drag-handle" aria-label={`Drag to arrange ${node.name}`} title="Drag to arrange or move" onPointerDown={(event) => onPointerDrag(event, node)} onClick={(event) => event.stopPropagation()}><GripVertical size={14} /></button>
      <button type="button" className="tree-action" aria-label={`More options for ${node.name}`} title={`More options for ${node.name}`} onClick={(event) => onContext(event, node)}><MoreHorizontal size={16} /></button>
    </div>
    {folder && openFolder && node.children.map((child) => <TreeNodeView key={child.path} node={child} depth={depth + 1} selectedPath={selectedPath} expanded={expanded} metadata={metadata} onToggle={onToggle} onActivate={onActivate} selectedPaths={selectedPaths} onContext={onContext} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} onPointerDrag={onPointerDrag} dropIndicator={dropIndicator} dropGroup={dropGroup} />)}
  </div>;
});

export default App;
