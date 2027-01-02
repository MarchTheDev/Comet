import { TextMenu } from "./TextMenu";
import { setSpelling } from "./utils/spelling";
import { TableBar } from "./TableBar";
import { SelectionBubble } from "./SelectionBubble";
import { FindBar } from "./FindBar";
import { Fold } from "./Fold";
import { LinkedFrom, NoteOutline } from "./NoteLinks";
import { fitsBeside, SidePane, type SideFile } from "./SidePane";
import { TabBar, type TabItem } from "./TabBar";
import { noteEditorExtensions, type NoteHost } from "./utils/noteEditor";
import { linkForPath, noteAsset, opensInComet, type NoteFiles } from "./utils/noteMedia";
import { MEDIA_EXTENSIONS, newNoteFileFolder } from "../../shared/ts/noteMedia";
import { arranging, cancelLift, clearArrangement, dropZone, liftForDrag, nearestRestingRow, restRect, restingRow, settleArrangement, showArrangement, hideDragGhost } from "./utils/arrange";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { flushSync } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WindowControls } from "./WindowControls";
import { hasCustomTitleBar } from "./utils/windowChrome";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import {
  AlertCircle, ArrowLeft, ArrowRight, BookOpen, CalendarDays, CheckCircle2,
  ChevronDown, ChevronRight, Copy, Eye, FilePlus2, FileText,
  FolderOpen, FolderPlus, GripVertical, Image as ImageIcon, Link2,
  Columns2, ListTree, SquarePlus,
  ListChecks, LoaderCircle, Maximize2, Minimize2,
  MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Rss,
  Search, Settings2, Sparkles, Shapes, Square, Star, Tag, Upload, WalletCards, Wrench, Trash2, Undo2, Redo2, X,
  GitBranch, MessageSquareQuote, Network, Workflow,
} from "lucide-react";
import type { EditorProps } from "@tiptap/pm/view";
import { fromLineView, toLineView } from "./utils/lineView";
import { flowchartFence, FLOWCHART_START, readFlowchartFile } from "../../shared/ts/flowchart";
import { mindMapFence, MIND_MAP_START } from "../../shared/ts/mindMap";
import { SAVE_MIND_MAP } from "../../shared/ts/mapBlock";
import { APP_VERSION, BUILT } from "virtual:comet-version";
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
import { MindMapPage } from "./MindMapPage";
import { Whiteboard } from "./Whiteboard";
import { isWorkspaceFilePath, newWhiteboard, parseWhiteboard, serializeWhiteboard, type WhiteboardDocument } from "./utils/whiteboard";
import { CalendarView } from "./CalendarView";
import { RssView } from "./RssView";
import { TOOLS, ToolsView, type ToolId } from "./ToolsView";
import { SubscriptionsView } from "./SubscriptionsTool";
import { parseTodo, newTodoDocument, serializeTodo, type TodoDocument } from "./utils/todo";
import { editableTextError } from "./utils/textSafety";
import { useAutosizeTextarea } from "./utils/useAutosizeTextarea";
import { deleteShortcutPaths } from "./utils/deleteShortcut";
import { BrainExplore, TreeExplore } from "./ExploreViews";
import { ASSISTANT_ACCESS } from "./AssistantSettings";
import { SettingsPage, type SettingsSection } from "./SettingsPage";
import { holdPlace, movePlaces, rememberPlaces } from "../../shared/ts/lastPlace";
import { settleDuplicates, type Coming, type DuplicateAnswer, type DuplicatePlace, type DuplicateQuestion } from "../../shared/ts/duplicates";
import { DuplicateDialog, type DuplicateAsked } from "./DuplicateDialog";
import { conflictCopyPath, sameSyncPath, timeZoneMinutes, touchedBy } from "../../shared/ts/lanSync";
import { FilesViewSwitch, viewEntries, WorkspacePanel, workspacePlacement as placementInList, type FilesView, type ListView, type WorkspaceDropIndicator, type WorkspaceLayout } from "./WorkspacePanel";
import { FileIcon } from "./FileIcon";
import { FolderTreePicker, MovePicker } from "./MovePicker";
import { UploadProgress, type UploadInfo } from "./UploadProgress";
import { ensureSampleStorageCapacity, streamDroppedFile } from "./utils/droppedUpload";
import { MediaView } from "./MediaView";
import { isEmbedDismissed, openExternalWebUrl, setEmbedDismissed, showSystemPath, type SystemPathWorkspace } from "./utils/linkEmbeds";
import { fileUrlToPath, findKnownPaths, systemPath } from "./utils/systemPaths";
import { SearchDialog, type Command } from "./SearchDialog";
import { TagDialog } from "./TagDialog";
import { fileKind, isPageFile, isTextFile } from "./utils/fileTypes";
import { droppedBrowserLink, firstDroppedUrl, parseDroppedShortcutFile, serializeShortcut, videoLink } from "./utils/links";
import {
  findLinkMarkRange,
  replaceLinkDisplayText,
  type LinkMarkTarget,
} from "./utils/noteExtensions";
import { TEMPLATE_FOLDER, isTemplatePath } from "./utils/templates";
import { followMoved, moveWithSurface as moveEntry, noteSurfacePath, onFollowed, remapWithSurface, renameWithSurface as renameEntry, surfaceExists, surfaceNotePath, withNoteCard, writeNoteSurface } from "./utils/noteSurface";
import { clearOldTrash, listTrash, moveToTrash, restoreFromTrash, restoredMarks, TRASH_DAYS, type TrashedItem } from "./utils/trash";
import { TrashView } from "./TrashView";
import { noteRelativeHref } from "./utils/triggerItems";
import { isStandaloneTextInput, UndoHistory, undoRedoKey } from "./utils/undoHistory";
import { isFavorite, itemMeta, orderItems as sortWorkspaceItems, readWorkspaceMeta, saveWorkspaceMeta, updateItem, renameMeta, removeMeta, reorderChildren, reorderChildrenGroup, type WorkspaceMeta } from "./utils/workspaceMeta";
import { WORKSPACE_ICONS } from "../../shared/ts/organization";
import { identityFor, readWorkspaceIdentities, saveWorkspaceIdentities } from "./utils/workspaceIdentity";
import { readVaultList, reorderVaults, saveVaultList, vaultLabel } from "./utils/vaultList";
import { folderOfFile, samePath, workspaceOfFile } from "./utils/openedFiles";
import { onCalloutStudio } from "../../shared/ts/callouts";
import { cleanNoteMarkdown, countWords } from "../../shared/ts/markdown";
import { displayWorkspacePath, planWorkspacePath, type PathPlan } from "./utils/pathNavigation";
import { selectRange, selectionRoots } from "./utils/selection";
import { keyboardShortcut, shortcutLabel } from "./utils/shortcuts";
import { readSettings, saveSettings, type Settings, type SidebarItemId } from "./utils/settings";
import { dataBus } from "./utils/dataBus";
import { kindsOfPaths } from "./utils/workspaceData";
import { onWorkspaceDataWritten, workspaceData } from "./utils/workspaceDataLive";
import { loadMarkdownNote } from "./utils/editor";
import { SAMPLE_ROOT, SAMPLE_WELCOME, sampleVault } from "./utils/sampleVault";
import { SaveQueue, type SaveState } from "./utils/saveQueue";
import { clearSession, readOpenTabs, readSampleSelection, readSession, saveOpenTabs, saveSampleSelection, saveSession } from "./utils/session";
import {
  buildTree,
  fileName,
  freePath,
  isMarkdown,
  isPathInside,
  isUntitled,
  joinPath,
  nameFromText,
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
  desktopAvailable,
  isSamplePath,
  listVault,
  importFile,
  readNote,
  restoreVaultAccess,
  searchVault,
  writeNote,
  noteOnDisk,
  saveNote,
} from "./utils/vaultBridge";

type ViewMode = "write" | "source" | "read";
type WorkspaceView = "note" | "file" | "todo" | "whiteboard" | "mindmap" | "flowchart" | "all" | "folders" | "folder" | "favorites" | "tree" | "brain" | "calendar" | "subscriptions" | "rss" | "tools" | "trash" | "settings";
const FILE_VIEWS: readonly WorkspaceView[] = ["note", "file", "todo", "whiteboard", "mindmap", "flowchart"];
type NavigationPoint = { vault: string; view: WorkspaceView; path: string; tool?: ToolId | null };
type NavigationHistory = { items: NavigationPoint[]; index: number };
/** A tab is a place and the way back from it. The one on screen keeps its history in `history`; here is what the others left. */
type Tab = { id: number; history: NavigationHistory; scroll: number };
type CaptureType = "text" | "link" | "image" | "file";
type CreateDialog = { kind: "note" | "folder" | "todo" | "whiteboard" | "mindmap" | "flowchart"; folder: string };
type PathCreateDialog = Extract<PathPlan, { kind: "create" }> & { vault: string };
type DropIndicator = { path: string; position: "before" | "after" | "into"; surface: "sidebar" | "workspace" | "map"; source?: string };
/** Something that is moved: where from, where to, and once a file made room for it, what that one is in the trash. */
type MovedItem = { from: string; folder: string; place: DuplicatePlace; trashed?: string };
type ContextMenu = { x: number; y: number; node?: TreeNode; folder: string };

/** The files that are made with a name: what they are called, and their ending. */
const BOARDS = { todo: ["to-do board", ".comet-todo"], whiteboard: ["edgeless", ".edgeless"], mindmap: ["mind map", ".mindmap"], flowchart: ["flowchart", ".flowchart"] } as const;
/** What a new file holds before anything is written in it. */
const blankFile = (path: string) => { const kind = fileKind(path); return kind === "todo" ? serializeTodo(newTodoDocument()) : kind === "whiteboard" ? serializeWhiteboard(newWhiteboard()) : kind === "mindmap" ? mindMapFence("", MIND_MAP_START) : kind === "flowchart" ? flowchartFence("", FLOWCHART_START) : ""; };

const viewOfFile = (path: string): WorkspaceView => { const kind = fileKind(path); return kind === "todo" || kind === "whiteboard" || kind === "mindmap" || kind === "flowchart" ? kind : isTextFile(path) ? "note" : "file"; };

function initialSample() {
  const entries = sampleVault.list();
  const previous = readSampleSelection();
  const selected = entries.find((entry) => entry.path === previous && entry.kind === "file")
    ?? entries.find((entry) => entry.path === SAMPLE_WELCOME)
    ?? entries.find((entry) => entry.kind === "file" && isTextFile(entry.path));
  const path = selected?.path ?? "";
  const raw = path ? sampleVault.read(path) : "";
  const editable = Boolean(path && isTextFile(path) && !isSampleDataUrl(raw) && !raw.includes("\0"));
  const specialText = path && isPageFile(path) && !isSampleDataUrl(raw) && !raw.includes("\0");
  const view: WorkspaceView = path ? (fileKind(path) === "todo" && specialText && parseTodo(raw) ? "todo" : fileKind(path) === "whiteboard" && specialText && parseWhiteboard(raw) ? "whiteboard" : fileKind(path) === "mindmap" ? "mindmap" : fileKind(path) === "flowchart" && specialText && readFlowchartFile(raw) ? "flowchart" : editable ? "note" : "file") : "all";
  return { entries, path, editable, view, content: editable || specialText ? raw : "", mediaUrl: isSampleDataUrl(raw) ? raw : "" };
}

/** Pages that are not a file or a folder. A tab left on one opens on it again. */
const PAGE_VIEWS: string[] = ["all", "folders", "favorites", "tree", "brain", "calendar", "subscriptions", "rss", "tools", "trash", "settings"];
const viewName = (view: string) => view === "all" ? "All files" : view === "rss" ? "RSS" : `${view[0].toUpperCase()}${view.slice(1)}${view === "tree" || view === "brain" ? " view" : ""}`;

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

/** A note's two views, side by side: the page, and the edgeless with the note in the middle. */
function ViewSwitch({ edgeless, onChange }: { edgeless: boolean; onChange: () => void }) {
  return (
    <div className="view-switch" role="group" aria-label="View of this note">
      <button type="button" className={edgeless ? "" : "active"} aria-pressed={!edgeless} aria-label="Page" title="Page" onClick={() => edgeless && onChange()}><FileText size={15} /></button>
      <button type="button" className={edgeless ? "active" : ""} aria-pressed={edgeless} aria-label="Edgeless" title="Edgeless: the note, with room around it" onClick={() => !edgeless && onChange()}><Shapes size={15} /></button>
    </div>
  );
}

function App() {
  const [settings, setSettings] = useState(readSettings);
  const [settingsPersisted, setSettingsPersisted] = useState(true);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [calloutShown, setCalloutShown] = useState("");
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
  const [tabs, setTabs] = useState<{ active: number; items: Tab[] }>(() => ({ active: 1, items: [{ id: 1, history, scroll: 0 }] }));
  const tabsRef = useRef(tabs);
  const commitTabs = (next: { active: number; items: Tab[] }) => { tabsRef.current = next; setTabs(next); };
  const nextTabId = useRef(2), changingTab = useRef(false), pendingScroll = useRef(0);
  const [lastTabs] = useState(readOpenTabs);
  // The file open beside the main one, and what it holds.
  const [side, setSideState] = useState("");
  const sideRef = useRef("");
  const setSide = (path: string) => { sideRef.current = path; setSideState(path); };
  const sideFile = useRef<SideFile | null>(null);
  const [sideSaveState, setSideSaveState] = useState<SaveState>("saved");
  const [sideWidth, setSideWidth] = useState(() => { try { const n = Number(localStorage.getItem("comet:split-width")); return n >= 25 && n <= 75 ? n : 50; } catch { return 50; } });
  const [outlineOpen, setOutlineOpen] = useState(() => { try { return localStorage.getItem("comet:note-outline") === "1"; } catch { return false; } });
  const [find, setFind] = useState<{ pane: "main" | "side"; asked: number } | null>(null);
  const [mediaUrl, setMediaUrl] = useState(sampleStart.mediaUrl);
  const [layout, setLayout] = useState<WorkspaceLayout>(() => { try { return localStorage.getItem("comet:workspace-layout") === "gallery" ? "gallery" : "list"; } catch { return "list"; } });
  const [listView, setListView] = useState<ListView>(() => { let sort: string | null = null; try { sort = localStorage.getItem("comet:workspace-sort"); } catch {} return { sort: sort === "name" || sort === "newest" || sort === "oldest" ? sort : "manual", type: "", tag: "" }; });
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
  const [duplicate, setDuplicate] = useState<DuplicateAsked | null>(null);
  /** One question at a time, also when files are added in two places at once. */
  const duplicateTurn = useRef<Promise<unknown>>(Promise.resolve());
  /** Where each of `coming` goes in a folder that may have its name already: the person is asked. */
  const settleIn = useCallback(async (vault: string, folder: string, coming: readonly Coming[], from?: string[]) => {
    const entries = await listVault(vault), inside = (place: string) => entries.filter((entry) => normalizePath(parentPath(entry.path)) === normalizePath(place)).map((entry) => ({ name: entry.name, dir: entry.kind === "folder" }));
    const ask = (question: DuplicateQuestion) => {
      const asked = duplicateTurn.current.then(() => new Promise<DuplicateAnswer>((resolve) => setDuplicate({
        ...question, moving: from !== undefined, folder: normalizePath(folder) === normalizePath(vault) ? "This workspace" : fileName(folder),
        answer: (answer) => { setDuplicate(null); resolve(answer); },
      })));
      duplicateTurn.current = asked;
      return asked;
    };
    return settleDuplicates(inside(folder), coming, ask, (from ?? []).flatMap(inside).map((item) => item.name));
  }, []);
  /** Puts the file at `path` in the trash while `put` brings another to its place, and says it. If that fails the old one comes back. Gives its id in the trash. */
  const replaceEntryRef = useRef<(vault: string, path: string, put: () => Promise<string>, moved?: string) => Promise<string>>(async () => "");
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
  // Files saved since the list was last read are newer than it says.
  const savedAt = useRef(new Map<string, number>());
  const changedTime = (entry: Entry) => Math.max(entry.modified ?? 0, savedAt.current.get(entry.path) ?? 0);
  // Another program wrote the file while it was being written here: its version stands beside it now.
  const keptBeside = (path: string, copy: string | null) => {
    if (!copy) return;
    setNotice(`"${fileName(path)}" was changed outside Comet while you were typing. Your version is kept; the other one is saved next to it as "${fileName(copy)}".`);
    const vault = vaultRef.current;
    void listVault(vault).then((next) => { if (vaultRef.current === vault) setEntries(next); }).catch(() => undefined);
  };
  const saveQueue = useRef<SaveQueue | null>(null);
  if (!saveQueue.current) {
    saveQueue.current = new SaveQueue(async (path, value) => { const vault = vaultRef.current; keptBeside(path, await saveNote(vault, path, value)); pokeSync(vault); savedAt.current.set(path, Date.now()); }, setSaveState, (error) => setNotice(`Couldn't save (${errorMessage(error)}). Your changes are still here; use Retry to try again.`));
  }
  // The file beside has a queue of its own, so neither has to wait for, or give up its place to, the other.
  const sideQueue = useRef<SaveQueue | null>(null);
  if (!sideQueue.current) {
    sideQueue.current = new SaveQueue(async (path, value) => { const vault = vaultRef.current; keptBeside(path, await saveNote(vault, path, value)); pokeSync(vault); savedAt.current.set(path, Date.now()); }, setSideSaveState, (error) => setNotice(`Couldn't save the file beside (${errorMessage(error)}). Your changes are still here; use Retry to try again.`));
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
  const workspaceFiles = (vault: string): Map<string, string> => {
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
      return map;
  };
  const pathWorkspaceFor = (here: () => string): SystemPathWorkspace => ({
    find: (text) => vaultRef.current ? findKnownPaths(text, vaultRef.current, workspaceFiles(vaultRef.current)) : [],
    resolve: (place) => {
      const vault = vaultRef.current;
      if (!vault) return null;
      const map = workspaceFiles(vault);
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
      const current = here();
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
  const pathWorkspaceRef = useRef<SystemPathWorkspace | null>(pathWorkspaceFor(() => selectedRef.current));
  const sidePaths = useRef<SystemPathWorkspace | null>(pathWorkspaceFor(() => sideRef.current));

  const orderItems = useCallback(<T extends Entry>(items: T[], parent: string) => sortWorkspaceItems(items, metadata, parent), [metadata]);
  // Templates are the Templates box's notes: they are on disk, they sync and
  // they edit like any note, but the workspace lists them only when the
  // Templates folder is the place being looked at.
  const lookingAtTemplates = workspaceView === "folder" && isTemplatePath(vaultPath, folderPath);
  const listedEntries = useMemo(
    () => (lookingAtTemplates ? entries : entries.filter((entry) => !isTemplatePath(vaultPath, entry.path))),
    [entries, vaultPath, lookingAtTemplates],
  );
  const tree = useMemo(() => {
    const sort = (items: TreeNode[], parent: string): TreeNode[] => orderItems(items, parent).map((item) => ({ ...item, children: sort(item.children, item.path) }));
    return sort(buildTree(listedEntries, vaultPath), vaultPath);
  }, [listedEntries, vaultPath, orderItems]);
  const notes = useMemo(() => listedEntries.filter((entry) => entry.kind === "file"), [listedEntries]);
  const noteCount = notes.length;
  const words = useMemo(() => countWords(content), [content]);
  const isSample = isSamplePath(vaultPath);
  const vaultFallback = isSample ? "Sample workspace" : fileName(vaultPath);
  const workspaceIdentity = identityFor(identities, vaultPath, vaultFallback);
  const vaultName = workspaceIdentity.name;
  const selectedName = selectedPath ? fileName(selectedPath) : "";
  const modifier = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.userAgent) ? "⌘" : "Ctrl";
  // A note's own edgeless is the note seen another way: everywhere the app says
  // where it is, it says the note.
  const surfaceNote = workspaceView === "whiteboard" && selectedPath ? surfaceNotePath(vaultPath, selectedPath) : null;
  const shownPath = surfaceNote ?? selectedPath;
  const currentLocation = workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard" || workspaceView === "mindmap" || workspaceView === "flowchart" ? shownPath : workspaceView === "folder" ? folderPath : vaultPath;
  const displayedPath = displayWorkspacePath(currentLocation, vaultPath);
  const pathPlan = useMemo(() => planWorkspacePath(pathDraft, vaultPath, entries), [pathDraft, vaultPath, entries]);
  const folderEntries = useMemo(() => orderItems(listedEntries.filter((entry) => parentPath(entry.path) === folderPath), folderPath), [listedEntries, folderPath, orderItems]);
  const folderParent = parentPath(folderPath);
  const folderParentIsRoot = normalizePath(folderParent) === normalizePath(vaultPath);
  const workspaceDestination = workspaceView === "folder" ? folderPath : (workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard" || workspaceView === "mindmap" || workspaceView === "flowchart") && selectedPath ? parentPath(shownPath) || vaultPath : vaultPath;
  const placeEntries =
    workspaceView === "folder"
      ? folderEntries
      : workspaceView === "folders"
        ? orderItems(listedEntries.filter((entry) => entry.kind === "folder"), vaultPath)
        : workspaceView === "favorites"
            ? orderItems(listedEntries.filter((entry) => isFavorite(metadata, entry.path)), vaultPath)
            : orderItems(listedEntries, vaultPath);
  const workspaceEntries = viewEntries(placeEntries, listView, metadata, changedTime);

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
  // Tags belong to one workspace, so a filter does not outlive it.
  useEffect(() => { setListView((view) => ({ ...view, type: "", tag: "" })); }, [vaultPath]);
  useEffect(() => { sourceHistoryRef.current.clear(); }, [selectedPath]);
  // Workspace data that travels with the workspace (tags and pins, calendar, feeds, brain view positions, shortcuts):
  // its files in the workspace are read when the workspace is opened, and what this device has is written to them.
  useEffect(() => { void workspaceData.open(vaultPath); }, [vaultPath]);
  useEffect(() => { void clearOldTrash(vaultPath).catch(() => undefined); }, [vaultPath]);
  useEffect(() => dataBus.onArrived((kind, vault) => {
    // Another device's changes were just put into this device's storage. What the window holds is replaced at
    // once, before anything else can save the older picture over them. (The calendar, the feeds and the brain
    // view listen for themselves.)
    if (kind === "shortcuts") setSettings((previous) => ({ ...previous, shortcuts: readSettings().shortcuts }));
    if (kind !== "organization") return;
    setIdentities(readWorkspaceIdentities());
    const next = readWorkspaceMeta(vault);
    metaCache.current[vault] = next;
    if (vaultRef.current !== vault) return;
    metaRef.current = next; setMetadata(next);
    // Undo steps remember the whole of the tags and pins as they were: taking one now would undo the other device's changes too.
    appUndoRef.current = []; appRedoRef.current = [];
  }), []);
  useEffect(() => { try { localStorage.setItem("comet:workspace-layout", layout); localStorage.setItem("comet:workspace-icon-size", String(iconSize)); localStorage.setItem("comet:workspace-sort", listView.sort); } catch {} }, [layout, iconSize, listView.sort]);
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
    // Tabs and the file beside belong to the workspace that was open.
    const id = nextTabId.current++;
    commitTabs({ active: id, items: [{ id, history: next, scroll: 0 }] });
    setSide(""); setFind(null);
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
    const remap = (history: NavigationHistory) => ({ ...history, items: history.items.map((point) => point.vault === vaultRef.current && point.path ? { ...point, path: remapWithSurface(point.vault, point.path, from, to) } : point) });
    const next = remap(historyRef.current);
    historyRef.current = next; setHistory(next);
    commitTabs({ ...tabsRef.current, items: tabsRef.current.items.map((tab) => ({ ...tab, history: remap(tab.history) })) });
    movePlaces((path) => remapWithSurface(vaultRef.current, path, from, to));
    if (sideRef.current) setSide(remapPath(sideRef.current, from, to));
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

  // Said before anything is drawn: what is open looks for its place as it appears.
  rememberPlaces(settings.rememberPlace);
  const startAt = useRef(0);
  useLayoutEffect(() => {
    if (workspaceScrollRef.current) workspaceScrollRef.current.scrollTop = pendingScroll.current;
    startAt.current = pendingScroll.current;
    pendingScroll.current = 0;
  }, [workspaceView, selectedPath, folderPath, vaultPath]);
  // Let go of before the text of a file on its way out is taken away: how far that scrolls is not where it was left.
  useLayoutEffect(() => {
    const host = workspaceScrollRef.current, top = startAt.current;
    if (!host || loading || !selectedPath || (workspaceView !== "note" && workspaceView !== "file")) return;
    startAt.current = 0;
    // A tab goes back to its own place; a file opened anew to the last one it was seen at.
    return holdPlace(host, selectedPath, top ? { top } : undefined);
  }, [workspaceView, selectedPath, loading]);

  useEffect(() => {
    setSettingsPersisted(saveSettings(settings));
  }, [settings]);

  useEffect(() => {
    document.documentElement.style.setProperty("--interface-text-scale", String(settings.textScale * 1.2 / 100));
    document.documentElement.style.zoom = String(settings.interfaceScale / 100);
    return () => { document.documentElement.style.removeProperty("--interface-text-scale"); document.documentElement.style.removeProperty("zoom"); };
  }, [settings.textScale, settings.interfaceScale]);

  useEffect(() => setSpelling({ enabled: settings.spellcheck, languages: settings.spellLanguages, words: settings.spellWords }), [settings.spellcheck, settings.spellLanguages, settings.spellWords]);

  // Ctrl with the wheel zooms the app. A surface with a zoom of its own (edgeless, PDF, boards, Brain) has taken the event already.
  const zoomRef = useRef(settings.interfaceScale);
  zoomRef.current = settings.interfaceScale;
  useEffect(() => {
    let turned = 0;
    const wheel = (event: WheelEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || !event.deltaY) return;
      event.preventDefault();
      // A touchpad sends many small turns where a wheel sends one large one.
      turned = Math.sign(turned) === Math.sign(event.deltaY) ? turned + event.deltaY : event.deltaY;
      if (event.deltaMode === 0 && Math.abs(turned) < 40) return;
      const next = Math.max(75, Math.min(150, Math.round(zoomRef.current / 5) * 5 + (turned < 0 ? 5 : -5)));
      turned = 0;
      if (next !== zoomRef.current) { zoomRef.current = next; updateSettings({ interfaceScale: next }); }
      setNotice(`Zoom ${next}%`);
    };
    window.addEventListener("wheel", wheel, { passive: false });
    return () => window.removeEventListener("wheel", wheel);
  }, []);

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

  const noteFilesRef = useRef<NoteFiles | null>(null);
  const noteHost = useMemo<NoteHost>(() => ({
    note: () => selectedRef.current, vault: () => vaultRef.current, entries: () => entriesRef.current, metadata: () => metaRef.current, paths: () => pathWorkspaceRef.current,
    files: {
      save: (files, folder) => noteFilesRef.current!.save(files, folder), pick: (kind) => noteFilesRef.current!.pick(kind),
      hover: () => noteFilesRef.current!.hover(), open: (path) => noteFilesRef.current!.open(path),
    },
  }), []);
  const extensions = useMemo(() => noteEditorExtensions(noteHost), [noteHost]);
  const sideHost = useMemo(() => ({ ...noteHost, paths: () => sidePaths.current }), [noteHost]);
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

  const followNoteLink = useCallback((event: MouseEvent, from: string, openNote: (path: string, event: MouseEvent) => void) => {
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
    // Ctrl with a press selects the block in the editor; that is not someone selecting words.
    if (!event.ctrlKey && !event.metaKey && selection && !selection.isCollapsed) return;
    const href = link.getAttribute("href") || "";
    const notePath = noteAsset({ vault: vaultRef.current, note: from, entries: entriesRef.current }, href);
    if (notePath && entriesRef.current.some((entry) => entry.path === notePath && entry.kind === "folder")) { showFolderRef.current(notePath); return; }
    if (notePath && opensInComet(notePath, entriesRef.current)) {
      openNote(notePath, event);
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

  /** The untitled note being written, and the first line it will be named after. */
  const untitledRef = useRef<{ vault: string; path: string; title: string } | null>(null);
  const nameUntitledRef = useRef<() => Promise<void>>(async () => {});
  const editor = useEditor({
    extensions,
    content: cleanNoteMarkdown(initialEditorContent.current),
    contentType: "markdown",
    editorProps,
    onUpdate: ({ editor: currentEditor }) => {
      if (loadingRef.current || !selectedRef.current || modeRef.current !== "write" || !isMarkdown(selectedRef.current)) return;
      const next = cleanNoteMarkdown(currentEditor.getMarkdown());
      const path = selectedRef.current, wasBlank = !contentRef.current.trim();
      contentRef.current = next;
      setContent(next);
      queueSaveRef.current(path, next);
      if (!isUntitled(path) || !(wasBlank || untitledRef.current?.path === path)) return;
      // A new note is named from its first line, once the caret has gone past that line.
      const { doc, selection } = currentEditor.state;
      untitledRef.current = { vault: vaultRef.current, path, title: doc.textBetween(0, doc.content.size, "\n", "\n").trim().split("\n")[0] };
      if (doc.textBetween(0, selection.from, "\n", "\n").trimStart().includes("\n")) void nameUntitledRef.current();
    },
  });
  const editorRef = useRef(editor);
  editorRef.current = editor;
  useEffect(() => {
    if (!editor) return;
    if (isMarkdown(selectedRef.current)) loadMarkdownNote(editor, contentRef.current);
    editor.setEditable(modeRef.current === "write" && isMarkdown(selectedRef.current), false);
  }, [editor]);
  const flushPending = useCallback(() => Promise.all([saveQueue.current!.flush(), sideQueue.current!.flush()]), []);
  const flushAll = useCallback(async () => {
    const results = await Promise.allSettled([saveQueue.current!.flushAll(), sideQueue.current!.flushAll()]);
    for (const result of results) if (result.status === "rejected") throw result.reason;
  }, []);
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
      if (/\.(?:comet-whiteboard|canva)$/i.test(path) && !isSamplePath(vaultRef.current)) {
        // A board from before the `.edgeless` name: opening it finishes the
        // move by renaming the file. If that name is already taken, the
        // board simply opens under its old name, as an edgeless still.
        const migrated = `${path.replace(/\.(?:comet-whiteboard|canva)$/i, "")}.edgeless`;
        try {
          await renameEntry(vaultRef.current, path, migrated);
          path = migrated;
          const vaultHere = vaultRef.current;
          void listVault(vaultHere).then((next) => { if (vaultRef.current === vaultHere) setEntries(next); }).catch(() => undefined);
        } catch { /* the old name stays; the edgeless opens either way */ }
      }
      loadingRef.current = true;
      setLoading(true);
      const text = isTextFile(path);
      const specialText = isPageFile(path);
      const next = text || specialText ? await readNote(vaultRef.current, path) : "";
      if (text || specialText) noteOnDisk(path, next);
      if ((text || specialText) && ((isSamplePath(vaultRef.current) && isSampleDataUrl(next)) || next.includes("\0"))) throw new Error("This file contains binary data, not editable text.");
      const asset = text || specialText ? "" : isSamplePath(vaultRef.current) ? sampleVault.read(path) : convertFileSrc(path);
      if (request !== loadRequest.current) return false;
      const previousWasMarkdown = isMarkdown(selectedRef.current);
      // A file is written in one place at a time: when the one beside is opened here, the one that was here takes its place there.
      if (sideRef.current && sideRef.current === (surfaceNotePath(vaultRef.current, path) ?? path)) {
        const left = ["note", "file", "whiteboard"].includes(workspaceViewRef.current) ? surfaceNotePath(vaultRef.current, selectedRef.current) ?? selectedRef.current : "";
        setSide(left !== sideRef.current && left && fitsBeside(left) ? left : "");
      }
      selectedRef.current = path;
      contentRef.current = next;
      setSelectedPath(path);
      setContent(next);
      setMediaUrl(asset);
      const nextView: WorkspaceView = fileKind(path) === "todo" && parseTodo(next) ? "todo" : fileKind(path) === "whiteboard" && parseWhiteboard(next) ? "whiteboard" : fileKind(path) === "mindmap" ? "mindmap" : fileKind(path) === "flowchart" && readFlowchartFile(next) ? "flowchart" : text ? "note" : "file";
      setWorkspaceView(nextView);
      if (text) {
        const mode: ViewMode = isMarkdown(path) ? (previousWasMarkdown ? modeRef.current : "write") : "source";
        modeRef.current = mode;
        setViewMode(mode);
        if (isMarkdown(path)) loadMarkdownNote(editorRef.current, next);
        editorRef.current?.setEditable(mode === "write" && isMarkdown(path), false);
      }
      if (isSamplePath(vaultRef.current)) saveSampleSelection(path);
      else persistSession(vaultRef.current, surfaceNotePath(vaultRef.current, path) ?? path);
      setSaveState("saved");
      expandParents(surfaceNotePath(vaultRef.current, path) ?? path, vaultRef.current);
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
        if (nextPath && (isTextFile(nextPath) || isPageFile(nextPath))) {
          try { nextContent = await readNote(lastSession.vault, nextPath); noteOnDisk(nextPath, nextContent); } catch { nextPath = ""; }
        }
        if (!active || request !== loadRequest.current) return;
        vaultRef.current = lastSession.vault;
        selectedRef.current = nextPath;
        contentRef.current = nextContent;
        setVaultPath(lastSession.vault);
        setEntries(nextEntries);
        setSelectedPath(nextPath);
        setContent(nextContent);
        setMediaUrl(nextPath && !isTextFile(nextPath) && !isPageFile(nextPath) ? convertFileSrc(nextPath) : "");
        const restoredView: WorkspaceView = nextPath ? (fileKind(nextPath) === "todo" && parseTodo(nextContent) ? "todo" : fileKind(nextPath) === "whiteboard" && parseWhiteboard(nextContent) ? "whiteboard" : fileKind(nextPath) === "mindmap" ? "mindmap" : fileKind(nextPath) === "flowchart" && readFlowchartFile(nextContent) ? "flowchart" : isTextFile(nextPath) ? "note" : "file") : "all";
        setWorkspaceView(restoredView);
        modeRef.current = nextPath && !isMarkdown(nextPath) ? "source" : "write";
        setViewMode(modeRef.current);
        setExpanded(new Set());
        if (nextPath) expandParents(nextPath, lastSession.vault);
        loadMarkdownNote(editorRef.current, isMarkdown(nextPath) ? nextContent : "");
        persistSession(lastSession.vault, nextPath);
        // Reopening the active session should not undo a deliberate removal
        // of that workspace from the switcher.
        const here: NavigationPoint = { vault: lastSession.vault, view: restoredView, path: nextPath };
        resetNavigation(here);
        if (lastTabs?.vault === lastSession.vault) {
          const listed = (path: string, kind: Entry["kind"]) => nextEntries.some((entry) => entry.kind === kind && entry.path === (surfaceNotePath(lastSession.vault, path) ?? path));
          const items = lastTabs.tabs.map((point, index) => index === lastTabs.active ? here : { vault: lastSession.vault, view: point.view as WorkspaceView, path: point.path })
            .filter((point) => point === here || (point.path ? listed(point.path, point.view === "folder" ? "folder" : "file") : !point.view || PAGE_VIEWS.includes(point.view)))
            .map((point) => ({ point, tab: { id: nextTabId.current++, history: { items: [point], index: 0 }, scroll: 0 } }));
          const active = items.find(({ point }) => point === here);
          if (active) commitTabs({ active: active.tab.id, items: items.map(({ tab }) => tab) });
          if (lastTabs.side && lastTabs.side !== nextPath && listed(lastTabs.side, "file") && fitsBeside(lastTabs.side)) setSide(lastTabs.side);
        }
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

  /** A markdown note has one view: the one you write in. This puts the
   * editor back in it — from the source view of a plain-text file, say —
   * without offering that view as a choice anywhere. */
  const writeMode = useCallback(() => {
    if (modeRef.current === "source") {
      editorRef.current?.commands.setContent(cleanNoteMarkdown(contentRef.current), { contentType: "markdown", emitUpdate: false });
    }
    modeRef.current = "write";
    setViewMode("write");
    editorRef.current?.setEditable(true, false);
    editorRef.current?.view.dom.setAttribute("aria-readonly", "false");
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
  const syncChanged = useCallback(async (vault: string, paths: string[], from: "on another computer" | "by an assistant" = "on another computer") => {
    if (!vault || !vaultRef.current || !sameSyncPath(vaultRef.current, vault)) return;
    vault = vaultRef.current;
    // Tags, calendar, feeds and the like that arrived are put together with what is here.
    void workspaceData.filesChanged(vault, kindsOfPaths(paths));
    let next: Entry[];
    try { next = await listVault(vault); } catch { return; }
    if (vaultRef.current !== vault) return;
    setEntries(next);
    // Typed since Comet last saved: what was typed stays and is saved as usual.
    // The version that arrived is kept beside it instead of being written over.
    const keepBoth = async (file: string, mine: () => string | null) => {
      try {
        const incoming = await readNote(vault, file), typed = mine();
        if (typed === null || incoming === typed) return;
        const copy = conflictCopyPath(file, new Date(), from === "by an assistant" ? "from an assistant" : undefined);
        // Said first, so that saving what was typed does not keep the same version a second time.
        noteOnDisk(file, incoming);
        await createNote(vault, copy, incoming);
        setNotice(`"${fileName(file)}" was changed ${from} while you were typing. Your version is kept; the other one is saved next to it as "${fileName(copy)}".`);
        if (vaultRef.current === vault) setEntries(await listVault(vault));
      } catch { /* the other computer still has its version, put aside when ours arrives */ }
    };
    const beside = sideRef.current, besideFile = () => sideFile.current?.path === beside && sideRef.current === beside ? sideFile.current : null;
    if (beside && besideFile() && touchedBy(paths, beside) && next.some((entry) => entry.path === beside)) {
      if (sideQueue.current!.unsaved === beside) await keepBoth(beside, () => besideFile()?.content ?? null);
      else try {
        await sideQueue.current!.flushAll();
        const disk = await readNote(vault, beside), shown = besideFile();
        if (shown && !sideQueue.current!.unsaved && disk !== shown.content) { noteOnDisk(beside, disk); shown.load(disk); }
      } catch { /* it is read again the next time the file is opened */ }
      if (vaultRef.current !== vault) return;
    }
    const open = selectedRef.current;
    if (!open || !touchedBy(paths, open)) return;
    const kind = fileKind(open);
    const editable = isTextFile(open) || isPageFile(open);
    const present = next.some((entry) => entry.path === open);
    if (saveQueue.current!.unsaved === open) {
      if (present && editable) await keepBoth(open, () => selectedRef.current === open ? contentRef.current : null);
      return;
    }
    try { await flushAll(); } catch { return; }
    if (selectedRef.current !== open || vaultRef.current !== vault) return;
    if (!present) {
      // removed on another computer (the file itself was put aside, not destroyed)
      selectedRef.current = ""; contentRef.current = "";
      setSelectedPath(""); setContent("");
      setWorkspaceView((view) => (view === "note" || view === "file" || view === "todo" || view === "whiteboard" || view === "mindmap" || view === "flowchart" ? "all" : view));
      loadMarkdownNote(editorRef.current, "");
      persistSession(vault, "");
      setNotice(`"${fileName(open)}" was removed on another computer.`);
      return;
    }
    if (!editable) return;
    try {
      const disk = await readNote(vault, open);
      if (selectedRef.current !== open || saveQueue.current!.unsaved || disk === contentRef.current) return;
      if ((kind === "todo" && !parseTodo(disk)) || (kind === "whiteboard" && !parseWhiteboard(disk)) || (kind === "flowchart" && !readFlowchartFile(disk))) { selectNoteRef.current(open); return; }
      noteOnDisk(open, disk);
      contentRef.current = disk;
      setContent(disk);
      if (isMarkdown(open)) loadMarkdownNote(editorRef.current, disk);
      setSaveState("saved");
    } catch { /* it is read again the next time the file is opened */ }
  }, [flushAll, persistSession]);
  const syncChangedRef = useRef(syncChanged);
  syncChangedRef.current = syncChanged;
  // What is open and shows a file that got another name is read again too.
  useEffect(() => onFollowed((vault, paths) => syncChangedRef.current(vault, paths)), []);
  // An assistant works in a program of its own (src-tauri/src/mcp.rs) and leaves a list of what it changed.
  // ponytail: asked for every second and a half, and only in a workspace opened to assistants; a file watcher if other programs should show at once too.
  const [assistants, setAssistants] = useState(false);
  useEffect(() => {
    setAssistants(false);
    if (!desktopAvailable || !vaultPath || isSamplePath(vaultPath)) return;
    let active = true;
    const look = () => void invoke<{ access: string }>("assistant_access", { vault: vaultPath }).then((now) => { if (active) setAssistants(now.access === "write"); }, () => undefined);
    look();
    window.addEventListener(ASSISTANT_ACCESS, look);
    return () => { active = false; window.removeEventListener(ASSISTANT_ACCESS, look); };
  }, [vaultPath]);
  useEffect(() => {
    if (!assistants) return;
    const timer = window.setInterval(() => {
      const vault = vaultRef.current;
      if (vault !== vaultPath) return;
      void invoke<string[]>("take_assistant_changes", { vault }).then((paths) => {
        if (!paths.length) return;
        pokeSync(vault);
        return syncChangedRef.current(vault, paths, "by an assistant");
      }).catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [assistants, vaultPath]);
  useEffect(() => {
    if (!desktopAvailable) return;
    let active = true;
    const stops: (() => void)[] = [];
    const keep = (unlisten: () => void) => { if (active) stops.push(unlisten); else unlisten(); };
    // Before a sync reads the folder it asks for what is still being typed to be saved.
    void listen<{ id?: number }>("lan-sync-flush", async (event) => {
      try { await flushAll(); } catch { /* an edit that can't be saved stays in the editor */ }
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
        const special = /\.(?:comet-todo|comet-whiteboard|canva|edgeless|mindmap|flowchart|url)$/i.exec(node.name);
        if (special) return stem + (/\.(?:comet-whiteboard|canva)$/i.test(special[0]) ? ".edgeless" : special[0]);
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

  const openCreate = useCallback((kind: "note" | "folder" | "todo" | "whiteboard" | "mindmap" | "flowchart", folder: string) => {
    setEntryName("");
    setDialogError("");
    setDialogBusy(false);
    setCreateDialog({ kind, folder });
    setContextMenu(null);
  }, []);

  const creatingNote = useRef(false);
  /** Make a note, an edgeless or a mind map at once and open it. Without a name it is "Untitled" until its first line is written. */
  const createNow = async (folder: string, kind: "note" | "whiteboard" | "mindmap" | "flowchart" = "note", text = "") => {
    setContextMenu(null);
    if (creatingNote.current) return;
    // Already on a fresh one: a second is not needed.
    if (!text && workspaceView === "note" && isUntitled(selectedRef.current) && !contentRef.current.trim() && parentPath(selectedRef.current) === folder) { editorRef.current?.commands.focus(); return; }
    creatingNote.current = true;
    try {
      const vault = vaultRef.current, extension = kind === "note" ? ".md" : BOARDS[kind][1];
      const stem = nameFromText(text.toLowerCase().endsWith(extension) ? text.slice(0, -extension.length) : text) || "Untitled";
      const path = freePath(folder, stem, extension, entriesRef.current);
      await createNote(vault, path, blankFile(path));
      await refresh(vault);
      if (vaultRef.current !== vault) return;
      setExpanded((previous) => new Set([...previous, folder]));
      if (kind === "note") writeMode();
      if (await selectNote(path) && kind === "note") window.setTimeout(() => editorRef.current?.commands.focus(), 0);
    } catch (error) {
      setNotice(`Couldn't create it: ${errorMessage(error)}`);
    } finally {
      creatingNote.current = false;
    }
  };

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!createDialog || dialogBusy) return;
    const extension = createDialog.kind in BOARDS ? BOARDS[createDialog.kind as keyof typeof BOARDS][1] : "";
    const proposed = extension && entryName.trim() && !entryName.trim().toLowerCase().endsWith(extension) ? `${entryName.trim()}${extension}` : entryName;
    const { name, error } = validEntryName(proposed, createDialog.kind === "folder" ? "folder" : createDialog.kind === "note" ? "note" : "file");
    if (error) {
      setDialogError(error);
      return;
    }
    const path = joinPath(createDialog.folder, name);
    setDialogBusy(true);
    setDialogError("");
    try {
      if (createDialog.kind !== "folder") await createNote(vaultRef.current, path, blankFile(path));
      else await createFolder(vaultRef.current, path);
      await refresh(vaultRef.current);
      setExpanded((previous) => new Set([...previous, createDialog.folder, ...(createDialog.kind === "folder" ? [path] : [])]));
      setCreateDialog(null);
      if (createDialog.kind !== "folder") {
        if (createDialog.kind === "note") writeMode();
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

  const showOverview = useCallback(async (view: "all" | "folders" | "favorites" | "tree" | "brain" | "calendar" | "subscriptions" | "rss" | "tools" | "trash", record = true, tool: ToolId | null = null): Promise<boolean> => {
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

  /** Which way of looking at All files was used last, so the sidebar comes back to it. */
  const [filesView, setFilesView] = useState<FilesView>(layout);
  const showFiles = async (view: FilesView) => {
    if (view === "list" || view === "gallery") setLayout(view);
    if (await showOverview(view === "tree" || view === "brain" ? view : "all")) setFilesView(view);
  };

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

  const openCallouts = useCallback((word: string) => { setCalloutShown(word); setSettingsSection("callouts"); void showSettings(); }, [showSettings]);
  // The menu of a callout in a note leads to the page where its type is changed.
  useEffect(() => { onCalloutStudio(openCallouts, () => dataBus.touched("callouts")); return () => onCalloutStudio(null); }, [openCallouts]);

  const visit = useCallback((point: NavigationPoint): Promise<boolean> =>
    point.view === "note" || point.view === "file" || point.view === "todo" || point.view === "whiteboard" || point.view === "mindmap" || point.view === "flowchart" ? selectNote(point.path, false)
      : point.view === "folder" ? showFolder(point.path, false)
      : point.view === "settings" ? showSettings(false)
      : showOverview(point.view, false, point.tool ?? null), [selectNote, showFolder, showOverview, showSettings]);

  // Tabs. Going to one is going to its place, with its own way back; nothing is kept loaded behind the others.
  const changeTab = async (point: NavigationPoint, scroll: number, change: (items: Tab[]) => { active: number; items: Tab[] }, history?: NavigationHistory) => {
    if (changingTab.current || navigatingHistory.current) return;
    changingTab.current = true;
    const host = workspaceScrollRef.current, leavingAt = host?.scrollTop ?? 0, before = historyRef.current.items[historyRef.current.index];
    pendingScroll.current = scroll;
    try {
      if (!(await visit(point))) { pendingScroll.current = 0; return; }
      if (before && before.view === point.view && before.path === point.path) { pendingScroll.current = 0; if (host) host.scrollTop = scroll; }
      const { active, items } = tabsRef.current, left = historyRef.current;
      const next = history ?? { items: [point], index: 0 };
      commitTabs(change(items.map((tab) => tab.id === active ? { ...tab, history: left, scroll: leavingAt } : tab)));
      historyRef.current = next; setHistory(next); setFind(null);
    } finally { changingTab.current = false; }
  };
  const openInTab = (view: WorkspaceView, path = "") => {
    setContextMenu(null);
    const id = nextTabId.current++, point: NavigationPoint = { vault: vaultRef.current, view, path }, after = tabsRef.current.active;
    return changeTab(point, 0, (items) => { const at = items.findIndex((tab) => tab.id === after) + 1; return { active: id, items: [...items.slice(0, at), { id, history: { items: [point], index: 0 }, scroll: 0 }, ...items.slice(at)] }; });
  };
  const openEntryInTab = (entry: Entry) => openInTab(entry.kind === "folder" ? "folder" : viewOfFile(entry.path), entry.path);
  const goToTab = (id: number, change = (items: Tab[]) => items) => {
    const tab = tabsRef.current.items.find((item) => item.id === id);
    if (tab && id !== tabsRef.current.active) return changeTab(tab.history.items[tab.history.index], tab.scroll, (items) => ({ active: id, items: change(items) }), tab.history);
  };
  const closeTab = (id: number) => {
    const { active, items } = tabsRef.current, at = items.findIndex((tab) => tab.id === id);
    if (at < 0 || items.length < 2) return;
    if (id !== active) commitTabs({ active, items: items.filter((tab) => tab.id !== id) });
    else void goToTab((items[at + 1] ?? items[at - 1]).id, (rest) => rest.filter((tab) => tab.id !== id));
  };
  const moveTab = (id: number, onto: number) => {
    const { active, items } = tabsRef.current, moved = items.find((tab) => tab.id === id), to = items.findIndex((tab) => tab.id === onto);
    if (moved && to >= 0) { const rest = items.filter((tab) => tab.id !== id); rest.splice(to, 0, moved); commitTabs({ active, items: rest }); }
  };

  // Split view: one file beside the main one.
  const closeSide = async () => {
    try { await sideQueue.current!.flushAll(); setSide(""); setFind((open) => (open?.pane === "side" ? null : open)); }
    catch { setNotice("Couldn't save the file beside. Retry the save before closing it."); }
  };
  const openBeside = async (path: string) => {
    setContextMenu(null);
    const here = ["note", "file", "todo", "whiteboard", "mindmap", "flowchart"].includes(workspaceView) ? shownPath : "";
    // A board only works in the main pane, so there the two change places.
    if (!fitsBeside(path)) {
      if (here === path) { setNotice("A board stays in the main pane. Open a note or another file to the side of it."); return; }
      if (await selectNote(path) && here && fitsBeside(here)) setSide(here);
      return;
    }
    try { await flushAll(); } catch { setNotice("Couldn't save your changes. Retry the save before opening another file."); return; }
    // The note being read goes to the side and leaves room to choose what stands next to it.
    if (here === path && !(await showOverview("all"))) return;
    setSide(path);
  };
  const resizeSplit = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return; event.preventDefault();
    const row = event.currentTarget.parentElement!.getBoundingClientRect(), handle = event.currentTarget; let last = sideWidth;
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove = (next) => { last = Math.round(Math.max(25, Math.min(75, (row.right - next.clientX) / row.width * 100)) * 10) / 10; setSideWidth(last); };
    handle.onlostpointercapture = () => { handle.onpointermove = null; handle.onlostpointercapture = null; try { localStorage.setItem("comet:split-width", String(last)); } catch {} };
  };
  /** A link followed with Ctrl (or Cmd) opens in a new tab, as in a browser. */
  const openLinked = (path: string, event: MouseEvent) => { if (event.ctrlKey || event.metaKey) void openInTab(viewOfFile(path), path); else void selectNote(path); };
  // The middle button opens a file, a folder or a link to a note in a new tab.
  const middlePath = (event: MouseEvent) => {
    const target = event.target as Element;
    if (event.button !== 1 || target.closest(".whiteboard")) return null;
    const place = target.closest<HTMLElement>("[data-open-path], [data-workspace-path], .tree-row[data-tree-path]"), link = target.closest("a");
    const path = place ? place.dataset.openPath ?? place.dataset.workspacePath ?? place.dataset.treePath : link ? noteAsset({ vault: vaultRef.current, note: link.closest(".split-side") ? sideRef.current : selectedRef.current, entries }, link.getAttribute("href") ?? "") : null;
    return entries.find((entry) => entry.path === path) ?? null;
  };

  // A file that is gone closes where it was open, however it went.
  useEffect(() => {
    const there = (path: string) => entries.some((entry) => entry.path === (surfaceNotePath(vaultRef.current, path) ?? path));
    if (sideRef.current && !there(sideRef.current)) setSide("");
    const { active, items } = tabsRef.current;
    const kept = items.filter((tab) => { const point = tab.history.items[tab.history.index]; return tab.id === active || !point?.path || there(point.path); });
    if (kept.length !== items.length) commitTabs({ active, items: kept });
  }, [entries]);
  useEffect(() => { setFind(null); }, [selectedPath, workspaceView]);
  useEffect(() => {
    if (restoring || !desktopAvailable || isSamplePath(vaultPath)) return;
    if (!settings.reopenWorkspace) { saveOpenTabs(null); return; }
    const points = tabs.items.map((tab) => { const from = tab.id === tabs.active ? history : tab.history, point = from.items[from.index]; return { view: point?.view ?? "all", path: point?.path ?? "" }; });
    saveOpenTabs({ vault: vaultPath, tabs: points, active: tabs.items.findIndex((tab) => tab.id === tabs.active), side });
  }, [tabs, history, side, vaultPath, restoring, settings.reopenWorkspace]);

  const navigateHistory = useCallback(async (direction: -1 | 1) => {
    if (navigatingHistory.current || changingTab.current) return;
    const current = historyRef.current;
    let index = current.index + direction;
    while (index >= 0 && index < current.items.length) {
      const point = current.items[index];
      const exists = !["note", "file", "todo", "whiteboard", "mindmap", "flowchart", "folder"].includes(point.view) || entries.some((item) => item.path === (surfaceNotePath(point.vault, point.path) ?? point.path) && (point.view === "folder" ? item.kind === "folder" : item.kind === "file"));
      if (point.vault === vaultRef.current && exists) break;
      index += direction;
    }
    if (index < 0 || index >= current.items.length) return;
    navigatingHistory.current = true;
    const point = current.items[index];
    try {
      const success = await visit(point);
      if (success && historyRef.current === current) {
        const next = { ...current, index }; historyRef.current = next; setHistory(next);
      }
    } finally { navigatingHistory.current = false; }
  }, [entries, visit]);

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
      } else await createNote(pathCreateDialog.vault, pathCreateDialog.path, blankFile(pathCreateDialog.path));
      try {
        await refresh(pathCreateDialog.vault);
      } catch {
        setNotice("The note was created, but the folder list couldn't refresh.");
      }
      expandParents(pathCreateDialog.path, pathCreateDialog.vault);
      setPathCreateDialog(null);
      if (pathCreateDialog.target === "folder") await showFolder(pathCreateDialog.path);
      else {
        writeMode();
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
    const nextPath = remapWithSurface(vaultRef.current, selectedRef.current, from, to);
    if (selectedRef.current && nextPath !== selectedRef.current) {
      selectedRef.current = nextPath;
      setSelectedPath(nextPath);
      if (workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard" || workspaceView === "mindmap" || workspaceView === "flowchart") {
        selectedToReload = nextPath;
        loadingRef.current = true;
        setLoading(true);
      }
      if (isSamplePath(vaultRef.current)) saveSampleSelection(nextPath);
      else persistSession(vaultRef.current, surfaceNotePath(vaultRef.current, nextPath) ?? nextPath);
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

  // The note may still be open and being typed in, so unlike a rename by hand nothing is loaded again.
  // ponytail: a one-line note left by switching workspace stays "Untitled"; it can be renamed by hand.
  nameUntitledRef.current = async () => {
    const draft = untitledRef.current;
    untitledRef.current = null;
    const name = nameFromText(draft?.title ?? "");
    if (!draft || !name || draft.vault !== vaultRef.current) return;
    const to = freePath(parentPath(draft.path) || draft.vault, name, ".md", entriesRef.current.filter((entry) => entry.path !== draft.path));
    if (to === draft.path) return;
    try {
      await saveQueue.current!.move(draft.path, to, async () => {
        await renameEntry(draft.vault, draft.path, to, false);
        if (vaultRef.current === draft.vault) selectedRef.current = remapWithSurface(draft.vault, selectedRef.current, draft.path, to);
      });
      if (vaultRef.current !== draft.vault) return;
      setSelectedPath((path) => remapWithSurface(draft.vault, path, draft.path, to));
      if (isSamplePath(draft.vault)) saveSampleSelection(selectedRef.current);
      else persistSession(draft.vault, surfaceNotePath(draft.vault, selectedRef.current) ?? selectedRef.current);
      await remapOpenPaths(draft.path, to);
      await followMoved(draft.vault, draft.path, to);
    } catch { /* it was deleted or could not be renamed: the words are saved either way, under "Untitled" */ }
  };
  // Leaving a note that is only one line long names it too.
  useEffect(() => {
    if (untitledRef.current && (shownPath !== untitledRef.current.path || (workspaceView !== "note" && workspaceView !== "whiteboard"))) void nameUntitledRef.current();
  }, [shownPath, workspaceView]);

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
    setDialogError(""); setDialogBusy(false); setContextMenu(null); setBulkDelete([node]);
  };

  const openBulkDelete = () => {
    const roots = selectionRoots([...selectionRef.current]);
    const selected = roots.map((path) => entries.find((entry) => entry.path === path)).filter((entry): entry is Entry => Boolean(entry));
    if (!selected.length) { setNotice("Select one or more items first."); return; }
    setDialogBusy(false); setDialogError(""); setBulkDelete(selected);
  };
  /** What is open, selected or listed as open stops being so once it is in the trash. */
  const leaveRemoved = (vault: string, removed: readonly string[], comesBack = false) => {
    const isRemoved = (path: string) => removed.some((place) => isPathInside(path, place));
    const remaining = new Set([...selectionRef.current].filter((path) => !isRemoved(path)));
    selectionRef.current = remaining; setSelection(remaining);
    setExpanded((previous) => new Set([...previous].filter((path) => !isRemoved(path))));
    if (selectedRef.current && isRemoved(surfaceNotePath(vault, selectedRef.current) ?? selectedRef.current)) {
      selectedRef.current = ""; contentRef.current = ""; setSelectedPath(""); setContent(""); setMediaUrl("");
      if (!comesBack || FILE_VIEWS.includes(workspaceViewRef.current)) setWorkspaceView("all");
      loadMarkdownNote(editorRef.current, "");
      if (isSamplePath(vault)) saveSampleSelection(""); else persistSession(vault, "");
      if (!comesBack) recordNavigation("all");
    }
    if (folderPath && isRemoved(folderPath)) {
      setFolderPath("");
      if (workspaceView === "folder") { setWorkspaceView("all"); recordNavigation("all"); }
      else if (workspaceView === "settings" && previousWorkspaceView.current === "folder") previousWorkspaceView.current = "all";
    }
  };
  const quietMeta = (change: (current: WorkspaceMeta) => WorkspaceMeta) => {
    skipMetaUndoRef.current += 1;
    try { commitMeta(change); } finally { skipMetaUndoRef.current -= 1; }
  };
  /** Put things in the trash. What couldn't go is given back with the reason. */
  const trashEntries = async (vault: string, items: readonly { path: string; name: string; kind: Entry["kind"] }[]) => {
    const removed: { path: string; id: string }[] = [], failed: { entry: Entry; error: string }[] = [];
    for (const entry of items) {
      try { removed.push({ path: entry.path, id: await moveToTrash(vault, entry.path, metaRef.current) }); }
      catch (error) { failed.push({ entry, error: errorMessage(error) }); }
    }
    if (removed.length && vaultRef.current === vault) {
      quietMeta((current) => removed.reduce((meta, entry) => removeMeta(meta, entry.path), current));
      leaveRemoved(vault, removed.map((entry) => entry.path));
    }
    return { removed, failed };
  };
  const restoreTrashed = async (vault: string, items: readonly TrashedItem[]) => {
    const places: string[] = [];
    for (const item of items) {
      const place = await restoreFromTrash(vault, item);
      places.push(place);
      if (vaultRef.current === vault) quietMeta((current) => restoredMarks(vault, item, place, current));
    }
    await refresh(vault);
    return places;
  };
  replaceEntryRef.current = async (vault, path, put, moved) => {
    await flushAll();
    const open = (surfaceNotePath(vault, selectedRef.current) ?? selectedRef.current) === path && FILE_VIEWS.includes(workspaceViewRef.current), beside = sideRef.current === path;
    const id = await moveToTrash(vault, path, metaRef.current);
    // Closed meanwhile: what is typed in the old file must not end up in the new one.
    if (vaultRef.current === vault) { leaveRemoved(vault, [path], true); if (beside) setSide(""); }
    let now = path;
    try { now = await put(); }
    catch (error) {
      const item = (await listTrash(vault)).find((trashed) => trashed.id === id);
      if (item) await restoreFromTrash(vault, item);
      throw error;
    } finally {
      if (vaultRef.current === vault && open && await selectNote(now, false) && !isSamplePath(vault)) {
        // The same address as before: without this the window would show the old picture it still remembers.
        setMediaUrl((url) => url && `${url}?v=${Date.now()}`);
      }
      if (vaultRef.current === vault && beside && selectedRef.current !== moved) setSide(now);
    }
    return id;
  };
  const confirmBulkDelete = async () => {
    if (!bulkDelete || dialogBusy) return;
    setDialogBusy(true); setDialogError("");
    const vault = vaultRef.current, asked = bulkDelete;
    try {
      await flushAll();
      if (vaultRef.current !== vault) throw new Error("The workspace changed. Please select the items again.");
      const { removed, failed } = await trashEntries(vault, asked);
      if (removed.length) {
        let ids = removed.map((entry) => entry.id);
        const gone = asked.filter((entry) => removed.some((item) => item.path === entry.path));
        recordAppAction({
          undo: async () => { await restoreTrashed(vault, (await listTrash(vault)).filter((item) => ids.includes(item.id))); },
          redo: async () => { await flushAll(); ids = (await trashEntries(vault, gone)).removed.map((entry) => entry.id); await refresh(vault); },
        });
      }
      try { await refresh(vault); } catch { setNotice("Some items were deleted, but the workspace couldn't refresh."); }
      if (failed.length) {
        setBulkDelete(failed.map(({ entry }) => entry));
        setDialogError(`${removed.length ? `${removed.length} moved to the trash. ` : ""}${failed.map(({ entry, error }) => `${entry.name}: ${error}`).join(" ")}`);
      } else { setBulkDelete(null); setNotice(`${asked.length === 1 ? `“${displayEntryName(asked[0].name)}”` : `${asked.length} items`} moved to the trash.`); }
    } catch (error) { setDialogError(errorMessage(error)); }
    finally { setDialogBusy(false); }
  };

  const linkEditorRef = useRef<Editor | null>(null);
  const openLink = (target: Editor) => {
    linkEditorRef.current = target;
    const linked = String(target.getAttributes("link").href || "");
    setLinkValue(fileUrlToPath(linked) ?? linked);
    setDialogError("");
    setLinkOpen(true);
  };

  const submitLink = (event: FormEvent) => {
    event.preventDefault();
    const current = linkEditorRef.current;
    if (!current || current.isDestroyed) return;
    try {
      const raw = linkValue.trim();
      // a folder or a file of this computer: saved with the path as typed
      // ([Path](C:\Users\…)), and opened in the file manager when clicked
      const typed = systemPath(raw);
      const known = linkForPath({ vault: vaultRef.current, note: current === editorRef.current ? selectedRef.current : sideRef.current, entries: entriesRef.current }, raw);
      // An address with a space in it is no Markdown link, so such a path is written as a `file:` address.
      const place = known?.href ?? typed;
      if (place) {
        if (current.state.selection.empty && !current.isActive("link")) current.chain().focus().insertContent({ type: "text", text: known?.label ?? raw.replace(/^["']|["']$/g, ""), marks: [{ type: "link", attrs: { href: place } }] }).unsetMark("link").run();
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
      if (captureType !== "link") writeMode();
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
            await nameUntitledRef.current();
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
          try { await flushAll(); await invoke("hide_to_tray"); }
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

  const modalOpen = Boolean(quitPending || bulkDelete || workspaceCustomize || createDialog || pathCreateDialog || renameNode || linkOpen || hyperlinkDialog || captureOpen || desktopInfoOpen || searchOpen || tagDialogOpen || moveDialog);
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

  const focusSearch = () => { setSearchQuery(""); setSearchOpen(true); };
  const showTemplates = async () => {
    const folder = joinPath(vaultRef.current, TEMPLATE_FOLDER);
    try { await createFolder(vaultRef.current, folder); await refresh(vaultRef.current); } catch { /* it is already there */ }
    void showFolder(folder);
  };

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
   * The note's own edgeless surface: one file, two ways of seeing it.
   *
   * AFFiNE opens a document's edgeless view as part of the document, so the
   * move is a switch and not a copy: the surface is the note's, kept in the
   * workspace's own folder, holding the note itself in the middle of an empty
   * surface. It never appears among the workspace's files — a note is not two
   * files — and switch back is the same press. The note is never duplicated,
   * so writing around it never forks it.
   */
  const openEdgeless = async (path: string) => {
    setContextMenu(null);
    if (isSamplePath(vaultRef.current)) { setNotice("Edgeless surfaces are part of a real workspace."); return; }
    const vault = vaultRef.current;
    const companion = noteSurfacePath(vault, path);
    try {
      await flushAll();
      const place = relativePath(path, vault);
      if (!isWorkspaceFilePath(place)) { setNotice("That file can't go on an edgeless surface inside this workspace."); return; }
      // The note sits in the middle of the surface with room around it: the
      // surface is the place to write about the note, so the note is always on it.
      if (await surfaceExists(vault, companion)) {
        const board = parseWhiteboard(await readNote(vault, companion));
        const whole = board && withNoteCard(board, place);
        if (whole && whole !== board) await writeNote(vault, companion, serializeWhiteboard(whole));
      } else await writeNoteSurface(vault, companion, serializeWhiteboard(withNoteCard(newWhiteboard(), place)));
      await selectNote(companion);
    } catch (error) {
      setNotice(`Couldn't open the edgeless: ${errorMessage(error)}`);
    }
  };
  /** A copy of a note's surface as a file of the workspace; the note keeps its own. */
  const saveEdgelessAsFile = async (path: string) => {
    setContextMenu(null);
    const vault = vaultRef.current;
    try {
      await flushAll();
      const taken = new Set(entriesRef.current.map((entry) => normalizePath(entry.path)));
      const stem = noteTitle(fileName(path));
      const folder = parentPath(path) || vault;
      let name = `${stem}.edgeless`;
      for (let n = 2; taken.has(normalizePath(joinPath(folder, name))); n++) name = `${stem} ${n}.edgeless`;
      await createNote(vault, joinPath(folder, name), await readNote(vault, noteSurfacePath(vault, path)));
      await refresh(vault);
      setNotice(`Saved a copy as ${name}. The note keeps its own edgeless.`);
    } catch (error) {
      setNotice(`Couldn't save the edgeless as a file: ${errorMessage(error)}`);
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
  const toggleFavorite = (path: string) => {
    commitMeta((current) => updateItem(current, path, isFavorite(current, path) ? { favorite: false, pinned: false } : { favorite: true }));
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

  /** Moves it to the place that was settled for it, which can mean another name, or another file making room. */
  const moveToPlace = async (vault: string, move: MovedItem): Promise<string> => {
    const { from, folder, place } = move;
    const put = async () => {
      if (place.name === fileName(from)) return moveEntry(vault, from, folder);
      const named = joinPath(parentPath(from), place.name);
      await renameEntry(vault, from, named);
      try { return await moveEntry(vault, named, folder); }
      catch (error) { await renameEntry(vault, named, from).catch(() => undefined); throw error; }
    };
    let to = "";
    if (place.replaces) move.trashed = await replaceEntryRef.current(vault, joinPath(folder, place.replaces), async () => (to = await put()), from);
    else to = await put();
    return to;
  };
  const moveBack = async (vault: string, to: string, { from, trashed }: MovedItem): Promise<string> => {
    const moved = await moveEntry(vault, to, parentPath(from) || vault);
    if (moved !== from) await renameEntry(vault, moved, from);
    const item = trashed && (await listTrash(vault)).find((old) => old.id === trashed);
    if (item) await restoreFromTrash(vault, item);
    return from;
  };
  const moveItem = useCallback(async (source: string, folder: string, reportError?: (message: string) => void, recordUndo = true, settled?: MovedItem) => {
    if (!isPathInside(source, vaultRef.current) || !isPathInside(folder, vaultRef.current)) return null;
    const request = ++loadRequest.current;
    const vault = vaultRef.current;
    const prevMeta = metaRef.current;
    try {
      await flushAll();
      if (request !== loadRequest.current || vaultRef.current !== vault) return null;
      const place = settled?.place ?? (normalizePath(parentPath(source)) === normalizePath(folder) ? { name: fileName(source), replaces: null }
        : await (await settleIn(vault, folder, [{ name: fileName(source), dir: entriesRef.current.some((entry) => entry.path === source && entry.kind === "folder") }], [parentPath(source)]))(0));
      if (!place) { setMoveDialog(null); return null; }
      if (vaultRef.current !== vault) return null;
      const move: MovedItem = settled ?? { from: source, folder, place };
      const next = await moveToPlace(vault, move);
      if (vaultRef.current !== vault) {
        const updated = renameMeta(metaCache.current[vault] ?? readWorkspaceMeta(vault), source, next);
        metaCache.current[vault] = updated;
        saveWorkspaceMeta(vault, updated);
        return null;
      }
      skipMetaUndoRef.current += 1;
      try {
        // The tags of the file that made room are not those of the one that came.
        commitMeta((current) => renameMeta(place.replaces ? removeMeta(current, next) : current, source, next));
      } finally {
        skipMetaUndoRef.current -= 1;
      }
      const afterMeta = metaRef.current;
      if (recordUndo && normalizePath(next) !== normalizePath(source)) {
        recordAppAction({
          undo: async () => {
            if (vaultRef.current !== vault) return;
            await flushAll();
            const restored = await moveBack(vault, next, move);
            await remapOpenPaths(next, restored, prevMeta);
          },
          redo: async () => {
            if (vaultRef.current !== vault) return;
            await flushAll();
            const movedAgain = await moveToPlace(vault, move);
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
      // A note that moved has other ways to its files now: it is read again.
      if (selectedRef.current && isPathInside(selectedRef.current, next)) await syncChangedRef.current(vault, [selectedRef.current]);
      const surface = remapWithSurface(vault, selectedRef.current, source, next);
      if (selectedRef.current && surface !== selectedRef.current) await selectNote(surface);
      setExpanded((previous) => new Set([...previous, folder]));
      setMoveDialog(null);
      setNotice(`Moved to ${folder === vaultRef.current ? "workspace" : fileName(folder)}.`);
      return next;
    } catch (error) { const message = errorMessage(error); if (reportError) reportError(message); else setNotice(`Couldn't move: ${message}`); return null; }
  }, [commitMeta, flushAll, persistSession, recordAppAction, refresh, remapNavigation, remapOpenPaths, selectNote, settleIn]);

  const importPaths = useCallback(async (paths: string[], folder: string) => {
    const vault = vaultRef.current;
    if (!paths.length || !isPathInside(folder, vault)) return;
    const id = beginUpload(paths.length); if (!id) return; let imported = 0, skipped = 0;
    const errors: string[] = [];
    try {
      await flushAll();
      const settle = await settleIn(vault, folder, paths.map((path) => ({ name: fileName(path), keep: normalizePath(parentPath(path)) === normalizePath(folder) })));
      for (const [index, path] of paths.entries()) {
        if (vaultRef.current !== vault) { errors.push("The workspace changed; remaining files were left in place."); break; }
        updateUpload(id, { current: fileName(path), phase: "copying", loaded: undefined, bytes: undefined });
        try {
          const place = await settle(index);
          if (!place) { skipped++; updateUpload(id, { total: paths.length - skipped }); continue; }
          if (vaultRef.current !== vault) throw new Error("The workspace changed; the file was not added.");
          const put = async () => { await importFile(vault, path, folder, place.name); return joinPath(folder, place.name); };
          if (place.replaces) await replaceEntryRef.current(vault, joinPath(folder, place.replaces), put); else await put();
          imported++; updateUpload(id, { completed: imported });
        }
        catch (error) { errors.push(`${fileName(path)}: ${errorMessage(error)}`); }
      }
      if (vaultRef.current === vault) {
        await refresh(vault);
        setExpanded((previous) => new Set([...previous, folder]));
      }
    } catch (error) { errors.push(`Couldn't import: ${errorMessage(error)}`); }
    finishUpload(id, imported, errors);
    if (skipped === paths.length) setUploads((previous) => previous.filter((item) => item.id !== id));
  }, [flushAll, refresh, beginUpload, updateUpload, finishUpload, settleIn]);

  const noteFileFolder = (vault: string) => newNoteFileFolder().split("/").reduce(joinPath, vault);
  /** `forNote`: the workspace stays folded as it is, and without a folder each file goes to where the files of notes are kept. Gives the paths the files got. */
  const importBrowserFiles = async (files: File[], into: string | null, forNote = false): Promise<string[]> => {
    const vault = vaultRef.current, saved: string[] = [];
    if (!files.length || (into && !isPathInside(into, vault))) return saved;
    const id = beginUpload(files.length); if (!id) return saved; let imported = 0, skipped = 0;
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
      const note = forNote ? surfaceNotePath(vault, selectedRef.current) ?? selectedRef.current : "";
      const settle = into ? await settleIn(vault, into, files.map((file) => ({ name: file.name.trim(), keep: note === joinPath(into, file.name.trim()) }))) : null;
      for (const [index, file] of files.entries()) {
        if (vaultRef.current !== vault) { errors.push("The workspace changed; remaining files were left in place."); break; }
        updateUpload(id, { current: file.name, phase: "reading", loaded: undefined, bytes: undefined });
        const folder = into ?? noteFileFolder(vault);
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
                const shortcut = joinPath(folder, `${baseLabel} - ${stamp}-${suffix}.url`);
                await createNote(vault, shortcut, serializeShortcut(shortcutUrl));
                saved.push(shortcut);
                imported++;
                updateUpload(id, { completed: imported });
                continue;
              }
            }
          }
          const checked = validEntryName(file.name, "file");
          if (checked.error) throw new Error(checked.error);
          const place: DuplicatePlace | null = settle ? await settle(index) : { name: checked.name, replaces: null };
          if (!place) { skipped++; updateUpload(id, { total: files.length - skipped }); continue; }
          if (vaultRef.current !== vault) throw new Error("The workspace changed; the file was not added.");
          const path = joinPath(folder, place.name);
          const put = async () => { if (isSamplePath(vault)) {
            const text = isTextFile(file.name) || isPageFile(file.name);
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
          } return path; };
          if (place.replaces) await replaceEntryRef.current(vault, joinPath(folder, place.replaces), put); else await put();
          saved.push(path); imported++; updateUpload(id, { completed: imported });
        } catch (error) { errors.push(`${file.name}: ${errorMessage(error)}`); }
      }
      if (vaultRef.current === vault) {
        await refresh(vault); if (!forNote && into) setExpanded((previous) => new Set([...previous, into]));
      }
      if (isSamplePath(vault) && !sampleVault.isPersisted()) errors.push("Browser storage is full or unavailable; sample changes last only for this session.");
    } catch (error) { errors.push(`Couldn't import: ${errorMessage(error)}`); }
    finishUpload(id, imported, errors);
    // In the note the file itself shows that it is there.
    if ((forNote && !errors.length) || skipped === files.length) setUploads((previous) => previous.filter((item) => item.id !== id));
    return vaultRef.current === vault ? saved : [];
  };

  noteFilesRef.current = {
    hover: () => showDropIndicator(null),
    open: (path) => void selectNote(path),
    save: (files, folder) => importBrowserFiles(files, folder ?? null, true),
    pick: async (kind) => {
      const vault = vaultRef.current, extensions = MEDIA_EXTENSIONS[kind];
      if (isSamplePath(vault)) {
        const files = await new Promise<File[]>((resolve) => {
          const input = Object.assign(document.createElement("input"), { type: "file", multiple: true, accept: extensions.map((extension) => `.${extension}`).join(",") });
          const done = () => { input.remove(); resolve([...(input.files ?? [])]); };
          input.addEventListener("change", done); input.addEventListener("cancel", done);
          input.hidden = true; document.body.append(input); input.click();
        });
        return importBrowserFiles(files, null, true);
      }
      const added: string[] = [];
      try {
        const chosen = await open({ directory: false, multiple: true, title: "Add to the note", filters: [{ name: { image: "Pictures", pdf: "PDF documents", video: "Videos", audio: "Music" }[kind], extensions }] });
        for (const path of chosen ? [chosen].flat() : []) {
          // A file of the workspace is shown from where it is.
          if (isPathInside(path, vault)) { added.push(path); continue; }
          const folder = noteFileFolder(vault);
          await importFile(vault, path, folder);
          added.push(joinPath(folder, fileName(path)));
        }
      } catch (error) { setNotice(`Couldn't add the file: ${errorMessage(error)}`); }
      if (added.length) await refresh(vault);
      return vaultRef.current === vault ? added : [];
    },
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
    const movedPairs: Array<{ to: string; move: MovedItem }> = [];
    let moved = 0; const destinations: string[] = [];
    const known = (path: string) => entriesRef.current.find((entry) => entry.path === path);
    const movers = roots.filter((path) => normalizePath(parentPath(path)) !== normalizePath(folder));
    const settle = await settleIn(vault, folder, movers.map((path) => ({ name: fileName(path), dir: known(path)?.kind === "folder" })), [...new Set(movers.map(parentPath))]).catch(() => null);
    if (!settle || vaultRef.current !== vault) { setNotice("Couldn't move: the workspace can't be read just now."); return null; }
    for (const path of roots) {
      if (normalizePath(parentPath(path)) === normalizePath(folder)) { destinations.push(path); continue; }
      const place = await settle(movers.indexOf(path));
      if (!place) continue;
      const move: MovedItem = { from: path, folder, place };
      let reason = "The workspace changed or the operation was interrupted.";
      const destination = await moveItem(path, folder, (message) => { reason = message; }, false, move);
      if (!destination || vaultRef.current !== vault) { setNotice(`${moved} item${moved === 1 ? "" : "s"} moved. Couldn't move ${displayEntryName(fileName(path))}: ${reason} Remaining items were left in place.`); return null; }
      movedPairs.push({ to: destination, move });
      destinations.push(destination); moved++;
    }
    if (movedPairs.length > 0) {
      const afterMeta = metaRef.current;
      recordAppAction({
        undo: async () => {
          if (vaultRef.current !== vault) return;
          await flushAll();
          for (const pair of [...movedPairs].reverse()) {
            const restored = await moveBack(vault, pair.to, pair.move);
            await remapOpenPaths(pair.to, restored);
          }
          applyMetaSnapshot(vault, prevMeta);
        },
        redo: async () => {
          if (vaultRef.current !== vault) return;
          await flushAll();
          for (const pair of movedPairs) {
            const movedAgain = await moveToPlace(vault, pair.move);
            await remapOpenPaths(pair.move.from, movedAgain);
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
    event.dataTransfer.effectAllowed = "linkMove"; // moved in the sidebar, linked from an edgeless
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
  // In a sorted list there is no place between two rows to drop on, only folders.
  const workspacePlacement: typeof placementInList = (...args) => {
    const placement = placementInList(...args);
    if (!placement || listView.sort === "manual" || placement.position === "into") return placement;
    return args[1].kind === "folder" ? { ...placement, position: "into" } : null;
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
          setCreateDialog(null); setPathCreateDialog(null); setRenameNode(null); setBulkDelete(null);
          setLinkOpen(false); setHyperlinkDialog(null); setCaptureOpen(false); setDesktopInfoOpen(false); setSearchOpen(false);
          setTagDialogOpen(false); setMoveDialog(null); setVaultMenuOpen(false); setWorkspaceCustomize(false);
        }
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (modalOpen || document.querySelector('[aria-modal="true"]') || restoring || event.repeat || target?.closest(".shortcut-edit.recording")) return;
      const overviewSelection = selectionRef.current.size > 0 && ["all", "folders", "folder", "favorites", "tree", "brain"].includes(workspaceView);
      const armed = deleteShortcutArmed.current && (target !== document.body || currentLocation === selectionAnchor.current || overviewSelection);
      const paths = deleteShortcutPaths(event, selectionRef.current, selectionAnchor.current, selectionAnchorOpened.current, armed);
      const items = paths.map((path) => entries.find((entry) => entry.path === path)).filter((entry): entry is Entry => Boolean(entry));
      if (items.length) {
        event.preventDefault(); setContextMenu(null); setDialogBusy(false); setDialogError("");
        setBulkDelete(items);
        return;
      }
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key === "Tab" && tabs.items.length > 1) {
        event.preventDefault();
        const at = tabs.items.findIndex((tab) => tab.id === tabs.active);
        void goToTab(tabs.items[(at + (event.shiftKey ? -1 : 1) + tabs.items.length) % tabs.items.length].id);
        return;
      }
      const pressed = keyboardShortcut(event, modifier === "⌘");
      const action = (Object.entries(settings.shortcuts) as [keyof Settings["shortcuts"], string][]).find(([, value]) => value === pressed)?.[0];
      const undoRedo = action === "undo" || action === "redo" ? action : undoRedoKey(event);
      if (undoRedo) {
        if (target?.closest(".ProseMirror")) return;
        if (target?.closest(".source-editor:not(.split-side-source)")) {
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
      if (action === "find") {
        const main = workspaceView === "note" && viewMode === "write" && !loading, beside = isMarkdown(side) && Boolean(sideFile.current);
        if (main || beside) { event.preventDefault(); askFind(beside && (!main || target?.closest(".split-side")) ? "side" : "main"); }
        return;
      }
      event.preventDefault();
      if (action === "search") focusSearch();
      else if (action === "capture") openCapture();
      else if (action === "path") { pathInputRef.current?.focus(); pathInputRef.current?.select(); }
      else if (action === "newFile") void createNow(workspaceDestination);
      else if (action === "newFolder") openCreate("folder", workspaceDestination);
      else if (action === "newTab") void openInTab("all");
      else if (action === "closeTab") closeTab(tabs.active);
      else if (action === "sidebar") setExplorerOpen((previous) => !previous);
      else if (action === "save") void flushAll().catch(() => setNotice("Couldn't save this note. Your changes are still here; use Retry to try again."));
      else if (action === "back") void navigateHistory(-1);
      else if (action === "forward") void navigateHistory(1);
      else if (action === "tags") openTags(currentLocation !== vaultRef.current ? currentLocation : null);
      else if (action === "favorite" && currentLocation && currentLocation !== vaultRef.current) toggleFavorite(currentLocation);
    };
    const onPageHide = () => { void flushPending().catch(() => undefined); };
    window.addEventListener("keydown", onKey); window.addEventListener("pagehide", onPageHide);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pagehide", onPageHide); };
  });

  const askFind = (pane: "main" | "side") => setFind((open) => ({ pane, asked: (open?.pane === pane ? open.asked : 0) + 1 }));
  const toggleOutline = () => { setOutlineOpen(!outlineOpen); try { localStorage.setItem("comet:note-outline", outlineOpen ? "0" : "1"); } catch {} };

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

  const updateMindMap = (next: string) => {
    if ((workspaceView !== "mindmap" && workspaceView !== "flowchart") || selectedRef.current !== selectedPath || fileKind(selectedPath) !== workspaceView) return;
    const textError = editableTextError(next);
    if (textError) { setNotice(textError); return; }
    contentRef.current = next; setContent(next); queueSave(selectedPath, next);
  };

  /** A mind map or a flowchart of a note or an edgeless, copied into a file of its own beside it. */
  const saveMindMap = async ({ text, name, ending }: { text: string; name: string; ending: string }) => {
    const vault = vaultRef.current;
    try {
      const path = freePath(workspaceDestination, nameFromText(name) || "Untitled", ending, entriesRef.current);
      await createNote(vault, path, text);
      await refresh(vault);
      setNotice(`Saved a copy as ${fileName(path)}. The one here stays where it is.`);
    } catch (error) {
      setNotice(`Couldn't save it as a file: ${errorMessage(error)}`);
    }
  };
  const saveMindMapRef = useRef(saveMindMap);
  saveMindMapRef.current = saveMindMap;
  useEffect(() => {
    const save = (event: Event) => void saveMindMapRef.current((event as CustomEvent<{ text: string; name: string; ending: string }>).detail);
    window.addEventListener(SAVE_MIND_MAP, save);
    return () => window.removeEventListener(SAVE_MIND_MAP, save);
  }, []);

  const updateWhiteboard = (board: WhiteboardDocument) => {
    if (workspaceView !== "whiteboard" || selectedRef.current !== selectedPath || fileKind(selectedPath) !== "whiteboard") return false;
    const next = serializeWhiteboard(board), textError = editableTextError(next);
    if (textError || !parseWhiteboard(next)) { setNotice(textError || "This change exceeds the edgeless limits and wasn't saved."); return false; }
    contentRef.current = next; setContent(next); queueSave(selectedPath, next); return true;
  };

  /** What Ctrl+K offers besides files. */
  const searchCommands = (): Command[] => {
    const keys = (action: keyof Settings["shortcuts"]) => shortcutLabel(settings.shortcuts[action], modifier === "⌘");
    const go = (view: Parameters<typeof showOverview>[0], tool?: ToolId) => () => void showOverview(view, true, tool ?? null);
    return [
      { label: "New note", icon: FilePlus2, keywords: "create page", shortcut: keys("newFile"), run: () => void createNow(workspaceDestination) },
      { label: "New edgeless", icon: Shapes, keywords: "create whiteboard canvas", run: () => void createNow(workspaceDestination, "whiteboard") },
      { label: "New mind map", icon: Network, keywords: "create mindmap branches ideas", run: () => void createNow(workspaceDestination, "mindmap") },
      { label: "New flowchart", icon: Workflow, keywords: "create diagram steps decision yes no process mermaid", run: () => void createNow(workspaceDestination, "flowchart") },
      { label: "New to-do board", icon: ListChecks, keywords: "create todo tasks", run: () => openCreate("todo", workspaceDestination) },
      { label: "New folder", icon: FolderPlus, keywords: "create", shortcut: keys("newFolder"), run: () => openCreate("folder", workspaceDestination) },
      { label: "New tab", icon: SquarePlus, keywords: "open", shortcut: keys("newTab"), run: () => void openInTab("all") },
      { label: "Upload files", icon: Upload, keywords: "import add", run: () => void upload(workspaceDestination) },
      { label: "Quick capture", icon: Plus, keywords: "link image", shortcut: keys("capture"), run: openCapture },
      { label: "All files", icon: BookOpen, keywords: "home", run: () => void showFiles("list") },
      { label: "Folders", icon: FolderOpen, run: go("folders") },
      { label: "Favorites", icon: Star, keywords: "favourites starred pinned", run: go("favorites") },
      { label: "Tree view", icon: GitBranch, run: () => void showFiles("tree") },
      { label: "Brain view", icon: Network, keywords: "graph links", run: () => void showFiles("brain") },
      { label: "Calendar", icon: CalendarDays, keywords: "events", run: go("calendar") },
      { label: "Subscriptions", icon: WalletCards, keywords: "payments", run: go("subscriptions") },
      { label: "RSS", icon: Rss, keywords: "feeds news", run: go("rss") },
      { label: "Tools", icon: Wrench, run: go("tools") },
      ...TOOLS.map(({ id, title, icon }) => ({ label: title, icon, keywords: "tool", run: go("tools", id) })),
      { label: "Templates", icon: FilePlus2, run: () => void showTemplates() },
      { label: "Manage tags", icon: Tag, shortcut: keys("tags"), run: () => openTags() },
      { label: "Trash", icon: Trash2, keywords: "deleted restore", run: go("trash") },
      { label: "Callout types", icon: MessageSquareQuote, keywords: "callout studio color icon note warning", run: () => openCallouts("") },
      { label: "Settings", icon: Settings2, keywords: "preferences theme options", run: () => { setSettingsSection("general"); void showSettings(); } },
      { label: "Show or hide the sidebar", icon: PanelLeftClose, keywords: "toggle", shortcut: keys("sidebar"), run: () => setExplorerOpen((previous) => !previous) },
      { label: "Focus mode", icon: Maximize2, keywords: "toggle fullscreen", run: toggleFocus },
    ];
  };
  /** The files opened last, then the ones changed last, without the one already on screen. */
  const recentFiles = (): Entry[] => {
    const files = new Map(notes.map((entry) => [entry.path, entry]));
    const opened = [...history.items].reverse().filter((point) => point.vault === vaultPath).map((point) => files.get(surfaceNotePath(vaultPath, point.path) ?? point.path));
    const changed = notes.filter((entry) => changedTime(entry) > 0).sort((a, b) => changedTime(b) - changedTime(a));
    return [...new Set([...opened, ...changed])].filter((entry): entry is Entry => !!entry && entry.path !== currentLocation).slice(0, 6);
  };

  const saveLabel = saveState === "error" ? "Save failed" : saveState === "saving" ? "Saving…" : saveState === "unsaved" ? "Unsaved changes" : "Saved";

  const navItem = (label: string, Icon: typeof BookOpen, active: boolean, onClick: () => void, extra: ReactNode = null) => <button key={label} className={active ? "nav-item active" : "nav-item"} type="button" aria-current={active ? "page" : undefined} onClick={onClick}><Icon size={17} /><span>{label}</span>{typeof extra === "number" ? <small>{extra}</small> : extra}</button>;
  const viewItem = (label: string, Icon: typeof BookOpen, view: "favorites" | "calendar" | "subscriptions" | "rss" | "tools", extra?: ReactNode) => navItem(label, Icon, workspaceView === view, () => void showOverview(view), extra);
  const templateFolder = joinPath(vaultPath, TEMPLATE_FOLDER);
  const sidebarNav: Record<SidebarItemId, () => ReactNode> = {
    favorites: () => viewItem("Favorites", Star, "favorites", entries.filter((entry) => isFavorite(metadata, entry.path)).length),
    calendar: () => viewItem("Calendar", CalendarDays, "calendar"),
    subscriptions: () => viewItem("Subscriptions", WalletCards, "subscriptions"),
    rss: () => viewItem("RSS", Rss, "rss"),
    tools: () => viewItem("Tools", Wrench, "tools"),
    templates: () => navItem("Templates", FilePlus2, workspaceView === "folder" && normalizePath(folderPath) === normalizePath(templateFolder), () => void showTemplates()),
    tags: () => navItem("Manage tags", Tag, false, () => openTags()),
  };
  const bubbleHidden = Boolean(linkOpen || hyperlinkDialog || linkContextMenu);
  const outlineShown = outlineOpen && viewMode === "write" && !loading && isMarkdown(selectedPath);
  const tabItems: TabItem[] = tabs.items.map((tab) => {
    const from = tab.id === tabs.active ? history : tab.history, point = from.items[from.index];
    if (!point?.path) return { id: tab.id, title: viewName(point?.view ?? "all") };
    const path = surfaceNotePath(vaultPath, point.path) ?? point.path, name = fileName(path), kind = point.view === "folder" ? "folder" : "file";
    return { id: tab.id, title: kind === "folder" ? name : isMarkdown(name) ? noteTitle(name) : displayEntryName(name), entry: { path, name, kind } };
  });

  return (
    <div className={`comet-root mountain-visible${focusMode ? " focus-mode" : ""}${selection.size ? " has-selection" : ""}${customTitleBar ? " has-title-bar" : ""}`} style={{ "--editor-font-size": `${settings.editorFontSize}px` } as CSSProperties} onContextMenuCapture={() => { setContextMenu(null); setLinkContextMenu(null); }} onPointerDownCapture={(event) => { if (!(event.target as Element).closest(".tree-item, .workspace-entry-open, .tree-map-node[data-tree-path], .brain-node[data-graph-path]")) deleteShortcutArmed.current = false; }} onMouseDown={(event) => { if (middlePath(event)) event.preventDefault(); }} onAuxClick={(event) => { const entry = middlePath(event); if (entry) { event.preventDefault(); void openEntryInTab(entry); } }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); showDropIndicator(null); dragSourceRef.current = ""; }} onDragEnd={() => { showDropIndicator(null); dragSourceRef.current = ""; }} onClick={(event) => { if (contextMenu) setContextMenu(null); if (linkContextMenu) setLinkContextMenu(null); if (vaultMenuOpen && !(event.target as Element).closest(".workspace-switcher")) setVaultMenuOpen(false); }}>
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
            {navItem("All files", BookOpen, workspaceView === "all" || workspaceView === "tree" || workspaceView === "brain", () => void showFiles(filesView), noteCount)}
            {settings.sidebar.filter((item) => item.shown).map((item) => sidebarNav[item.id]())}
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
            <div className="tree-list">{tree.map((node) => <TreeNodeView key={node.path} node={node} depth={0} selectedPath={workspaceView === "note" || workspaceView === "file" || workspaceView === "todo" || workspaceView === "whiteboard" || workspaceView === "mindmap" || workspaceView === "flowchart" ? shownPath : workspaceView === "folder" ? folderPath : ""} expanded={expanded} metadata={metadata} onToggle={toggleFolder} onActivate={(event, item) => activateSelection(event, item, visibleTreePaths)} selectedPaths={selection} onContext={handleTreeContext} onDragStart={dragStart} onDragOver={dragOverTree} onDrop={dropOnTree} onPointerDrag={startPointerDrag} dropIndicator={dropIndicator} dropGroup={dropIndicator?.surface === "sidebar" ? dropGroup : ""} />)}</div>
          </div>
          <div className="sidebar-bottom">
            {navItem("Trash", Trash2, workspaceView === "trash", () => void showOverview("trash"))}
            {navItem("Settings", Settings2, workspaceView === "settings", () => { setSettingsSection(availableUpdate ? "updates" : "general"); void showSettings(); }, availableUpdate ? <span className="update-dot" aria-label="Update available" /> : null)}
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

          <TabBar hidden={tabItems.length < 2 || focusMode} tabs={tabItems} active={tabs.active} onSelect={(id) => void goToTab(id)} onClose={closeTab} onNew={() => void openInTab("all")} onMove={moveTab} />
          <div className={`workspace-row${side ? " is-split" : ""}`}>
          <div ref={workspaceScrollRef} className={`workspace-scroll without-cover${workspaceView === "rss" ? " rss-viewport" : ""}${workspaceView === "whiteboard" || workspaceView === "mindmap" || workspaceView === "flowchart" ? " has-edgeless" : ""}${dropIndicator?.surface === "workspace" && dropIndicator.path === workspaceDestination && dropIndicator.position === "into" ? " drop-target" : ""}`} data-drop-folder={workspaceDestination} onScroll={() => { if (linkContextMenu) setLinkContextMenu(null); }} onClick={(event) => { const target = event.target as Element; if (!target.closest("button, a, input, select, textarea, [contenteditable=true], .workspace-entry, .brain-node, .todo-card, .todo-link-hit, .note-card, .media-card")) clearSelection(); }} onDragOver={(event) => { event.preventDefault(); showDropIndicator({ path: workspaceDestination, position: "into", surface: "workspace" }); }} onDrop={(event) => dropToFolder(event, workspaceDestination)} onContextMenu={(event) => { if (event.target === event.currentTarget) openNewMenu(event, workspaceDestination); }}>
            {workspaceView === "tree" ? <TreeExplore viewSwitch={<FilesViewSwitch view={"tree"} onView={(view) => void showFiles(view)} whole />} key={vaultPath} vault={vaultPath} name={vaultName} tree={tree} onOpen={openEntry} onContext={entryContext} selectedPaths={selection} onActivate={activateSelection} onClearSelection={clearSelection} dropIndicator={dropIndicator?.surface === "map" ? dropIndicator : null} dropGroup={dropIndicator?.surface === "map" ? dropGroup : ""} onDragStart={dragStart} onDragOverNode={(event, item) => dragOverTree(event, item, "map")} onDropNode={(event, item) => dropOnTree(event, item, "map")} onDragOverRoot={(event) => { event.preventDefault(); event.stopPropagation(); const root = (event.target as Element).closest<HTMLElement>("[data-map-path]"); if (root?.dataset.mapPath === vaultPath && (!dragSourceRef.current || normalizePath(parentPath(dragSourceRef.current)) !== normalizePath(vaultPath))) showDropIndicator({ path: vaultPath, position: "into", surface: "map", source: dragSourceRef.current }); else showDropIndicator(null); }} onDropRoot={(event) => { const root = (event.target as Element).closest<HTMLElement>("[data-map-path]"); if (root?.dataset.mapPath === vaultPath) dropToFolder(event, vaultPath); else { event.preventDefault(); event.stopPropagation(); showDropIndicator(null); } }} /> : workspaceView === "brain" ? <BrainExplore viewSwitch={<FilesViewSwitch view={"brain"} onView={(view) => void showFiles(view)} whole />} key={vaultPath} vault={vaultPath} name={vaultName} entries={entries} onOpen={openEntry} onContext={entryContext} selectedPaths={selection} onActivate={activateSelection} onClearSelection={clearSelection} /> : workspaceView === "calendar" ? <CalendarView key={vaultPath} vault={vaultPath} name={vaultName} showSubscriptions={settings.subscriptionsOnCalendar} /> : workspaceView === "subscriptions" ? <SubscriptionsView key={vaultPath} vault={vaultPath} iconsOnline={settings.subscriptionIconsOnline} onCalendar={settings.subscriptionsOnCalendar} /> : workspaceView === "rss" ? <RssView key={vaultPath} vault={vaultPath} name={vaultName} /> : workspaceView === "tools" ? <ToolsView active={activeTool} onToolChange={(tool) => { setActiveTool(tool); recordNavigation("tools", "", tool); }} /> : workspaceView === "trash" ? <TrashView key={vaultPath} vault={vaultPath} entries={entries} onRestore={async (item) => { const [place] = await restoreTrashed(vaultPath, [item]); setNotice(`“${displayEntryName(fileName(place))}” is back in ${normalizePath(parentPath(place)) === normalizePath(vaultPath) ? "the workspace" : relativePath(parentPath(place), vaultPath)}.`); }} /> : workspaceView === "settings" ? <SettingsPage settings={settings} persisted={settingsPersisted} isSample={isSample} workspace={vaultPath} workspaceName={vaultName} onOpenWorkspace={(path) => { void activateVault(path, false); }} modifier={modifier} desktop={desktopAvailable} trayAvailable={trayAvailable} section={settingsSection} onSection={(section) => { setCalloutShown(""); setSettingsSection(section); }} vault={vaultPath} callout={calloutShown} onOpenNote={(path) => void selectNote(path)} version={APP_VERSION} built={BUILT} update={availableUpdate} updateStatus={updateStatus} updateInstallStep={updateInstallStep} updateChecking={updateChecking} updatePreferences={updatePreferences} onUpdatePreferencesChange={(next) => { changeUpdatePreferences(next); if (next.includePrereleases !== updatePreferences.includePrereleases) void runUpdateCheck(false, next); }} onCheckUpdate={() => void runUpdateCheck()} onInstallUpdate={() => void installUpdate()} onUpdatePage={openUpdatePage} onChange={updateSettings} onBack={() => history.index > 0 ? void navigateHistory(-1) : void showOverview("all")} onOpenVault={() => void openVault()} /> : workspaceView === "whiteboard" && selectedPath && parseWhiteboard(content) ? <div className="edgeless-workspace"><Whiteboard key={selectedPath} path={selectedPath} vault={vaultPath} entries={entries} note={surfaceNote && isMarkdown(surfaceNote) ? surfaceNote : ""} onSaveNote={queueSave} lead={surfaceNote && <ViewSwitch edgeless onChange={() => void selectNote(surfaceNote)} />} actions={<button className="icon-button" type="button" aria-label={`More options for ${fileName(shownPath)}`} onClick={(event) => handleTreeContext(event, { name: fileName(shownPath), path: shownPath, kind: "file", children: [] })}><MoreHorizontal size={18} /></button>} onOpenFile={(file) => void selectNote(file)} board={parseWhiteboard(content)!} name={surfaceNote ? noteTitle(fileName(surfaceNote)) : selectedName.replace(/\.(?:comet-whiteboard|canva|edgeless)$/i, "")} saveState={saveState} onChange={updateWhiteboard} onRename={() => openRename({ name: fileName(shownPath), path: shownPath, kind: "file", children: [] })} onRetry={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))} /></div> : (workspaceView === "mindmap" || workspaceView === "flowchart") && selectedPath ? <div className="edgeless-workspace"><MindMapPage key={selectedPath} path={selectedPath} kind={workspaceView} text={content} name={displayEntryName(selectedName)} saveState={saveState} onChange={updateMindMap} onRename={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })} onRetry={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))} actions={<button className="icon-button" type="button" aria-label={`More options for ${selectedName}`} onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={18} /></button>} /></div> : workspaceView === "todo" && selectedPath && parseTodo(content) ? <div className="todo-workspace"><div className="media-top-actions"><button className={`icon-button ${isFavorite(metadata, selectedPath) ? "active" : ""}`} type="button" aria-label={isFavorite(metadata, selectedPath) ? "Remove board from favorites" : "Add board to favorites"} onClick={() => toggleFavorite(selectedPath)}><Star size={17} /></button><button className="icon-button" type="button" aria-label="Edit board tags" onClick={() => openTags(selectedPath)}><Tag size={17} /></button><button className="icon-button" type="button" aria-label={`More options for ${selectedName}`} onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={19} /></button></div><TodoBoard key={selectedPath} path={selectedPath} board={parseTodo(content)!} arrowheads={settings.todoArrowheads} name={selectedName.replace(/\.comet-todo$/i, "")} onRename={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })} saveState={saveState} onChange={updateTodo} onRetry={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))} /></div> : workspaceView === "note" && selectedPath ? <section className="note-card" aria-label={`File: ${selectedName}`}>
              <div className="document-header note-topbar">
                <div className="note-topbar-left">
                  {isMarkdown(selectedPath) && <ViewSwitch edgeless={false} onChange={() => void openEdgeless(selectedPath)} />}
                  <button className="note-topbar-title rename-title" type="button" aria-label={`Rename ${selectedName}`} title="Click to rename" onClick={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })}><FileText size={15} /><span>{isMarkdown(selectedPath) ? noteTitle(selectedName) : selectedName}</span></button>
                </div>
                <div className="note-topbar-right">
                  <div className={`save-indicator ${saveState}`} role="status">{saveState === "error" ? <AlertCircle size={14} /> : saveState === "saving" ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}<span>{saveLabel}</span>{saveState === "error" && <button type="button" onClick={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))}>Retry</button>}</div>
                  <button className={`icon-button note-topbar-act ${isFavorite(metadata, selectedPath) ? "active" : ""}`} type="button" aria-label={isFavorite(metadata, selectedPath) ? "Remove note from favorites" : "Add note to favorites"} title={isFavorite(metadata, selectedPath) ? "Remove from favorites" : "Add to favorites"} onClick={() => toggleFavorite(selectedPath)}><Star size={15} /></button>
                  <button className="icon-button note-topbar-act" type="button" aria-label="Edit note tags" title="Tags" onClick={() => openTags(selectedPath)}><Tag size={15} /></button>
                  {viewMode === "write" && isMarkdown(selectedPath) && <><button className="icon-button note-topbar-act" type="button" aria-label="Find and replace" title={`Find and replace (${shortcutLabel(settings.shortcuts.find, modifier === "⌘")})`} onClick={() => askFind("main")}><Search size={15} /></button><button className={`icon-button note-topbar-act${outlineOpen ? " active" : ""}`} type="button" aria-label="Outline" aria-pressed={outlineOpen} title="Outline: the headings of this note, when it has any" onClick={toggleOutline}><ListTree size={15} /></button></>}
                  <button className="icon-button note-topbar-act" type="button" aria-label="Open to the side" title="Open to the side, and choose what goes next to it" onClick={() => void openBeside(selectedPath)}><Columns2 size={15} /></button>
                  {viewMode === "write" && <><button className="icon-button note-topbar-act" type="button" aria-label="Undo" title="Undo" onClick={() => editor?.commands.undo()}><Undo2 size={15} /></button><button className="icon-button note-topbar-act" type="button" aria-label="Redo" title="Redo" onClick={() => editor?.commands.redo()}><Redo2 size={15} /></button></>}
                  <button className="icon-button note-topbar-act focus-button" type="button" onClick={toggleFocus} aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"} title={focusMode ? "Exit focus mode" : "Focus mode"}>{focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
                  <button className="icon-button note-topbar-act document-more" type="button" aria-label={`More options for ${selectedName}`} title="Note options" onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={17} /></button>
                </div>
              </div>
              {viewMode === "write" && <TableBar editor={editor} active={!loading} />}
              {editor && find?.pane === "main" && viewMode === "write" && !loading && <FindBar editor={editor} asked={find.asked} onClose={() => setFind(null)} />}
              {editor && outlineShown && <NoteOutline key={selectedPath} editor={editor} scroller={workspaceScrollRef} />}
              <div className="document-body">
                {loading ? <div className="document-loading"><LoaderCircle size={18} className="spin" /> Opening your note…</div> : viewMode === "source" ? <textarea ref={sourceRef} readOnly={quitPending} className="source-editor" aria-label={isMarkdown(selectedPath) ? "Markdown source" : "Text editor"} spellCheck={settings.spellcheck} value={isMarkdown(selectedPath) ? toLineView(content) : content} placeholder={isMarkdown(selectedPath) ? "Start writing in Markdown…" : "Start writing…"} onChange={(event) => {
                  // The view leaves out the empty line Markdown needs between two blocks; the file keeps it.
                  const next = isMarkdown(selectedRef.current) ? fromLineView(event.target.value) : event.target.value;
                  sourceHistoryRef.current.record(contentRef.current, `src:${selectedRef.current}`);
                  contentRef.current = next;
                  setContent(next);
                  queueSave(selectedRef.current, next);
                }} /> : <div className={viewMode === "read" ? "rich-editor is-reading" : "rich-editor"} onClick={(event) => followNoteLink(event, selectedRef.current, openLinked)} onContextMenu={handleNoteRichContextMenu}>
                  <EditorContent editor={editor} />
                </div>}
              </div>
              {isMarkdown(selectedPath) && !loading && <LinkedFrom vault={vaultPath} path={selectedPath} entries={entries} onOpen={openLinked} />}
              <div className="document-footer"><div><span>{words} {words === 1 ? "word" : "words"}</span><span className="footer-dot" /> <span>{isMarkdown(selectedPath) ? "Markdown" : "Plain text"}</span></div><span>{isSample ? (sampleVault.isPersisted() ? (desktopAvailable ? "Sample saved in this app" : "Sample saved in this browser") : "Temporary sample") : "Saved locally"}</span></div>
            </section> : workspaceView === "file" && selectedPath ? <div className="media-workspace">
              <div className="media-top-actions"><button className={`icon-button ${isFavorite(metadata, selectedPath) ? "active" : ""}`} type="button" aria-label={isFavorite(metadata, selectedPath) ? "Remove from favorites" : "Add to favorites"} onClick={() => toggleFavorite(selectedPath)}><Star size={17} /></button><button className="icon-button" type="button" aria-label="Edit file tags" onClick={() => openTags(selectedPath)}><Tag size={17} /></button><button className="icon-button" type="button" aria-label={`More options for ${selectedName}`} onClick={(event) => handleTreeContext(event, { name: selectedName, path: selectedPath, kind: "file", children: [] })}><MoreHorizontal size={19} /></button></div>
              <MediaView key={selectedPath} path={selectedPath} vault={vaultPath} url={mediaUrl} content={content} sample={isSample} autoCoverArt={settings.autoCoverArt} onRename={() => openRename({ name: selectedName, path: selectedPath, kind: "file", children: [] })} onOpenExternal={() => void openExternal()} onEditAsText={() => void openUnknownAsText()} onOpenWeb={openExternalWebUrl} />
            </div> : <>
              {workspaceView === "folder" && <button className="folder-parent workspace-parent" type="button" onClick={() => folderParentIsRoot ? void showOverview("all") : void showFolder(folderParent)}><ArrowRight size={14} /> {folderParentIsRoot ? "All files" : fileName(folderParent)}</button>}
              <WorkspacePanel key={`${workspaceView}:${folderPath}`} title={workspaceView === "folder" ? fileName(folderPath) : workspaceView === "folders" ? "Folders" : workspaceView === "favorites" ? "Favorites" : "All files"} description={workspaceView === "folder" ? "Everything in this folder, together." : workspaceView === "folders" ? "All your folders, in one place." : workspaceView === "favorites" ? "A little collection of your favorites." : "All your files and folders, in one place."} entries={workspaceEntries} allEntries={placeEntries} listing={listView} onListing={setListView} vault={vaultPath} destination={workspaceDestination} metadata={metadata} layout={layout} iconSize={iconSize} onView={(view) => { if (workspaceView === "all") void showFiles(view); else if (view === "list" || view === "gallery") setLayout(view); }} whole={workspaceView === "all"} onIconSize={setIconSize} onOpen={(event, entry) => activateSelection(event, entry, workspaceEntries.map((item) => item.path))} selectedPaths={selection} onMenu={entryContext} onBackgroundMenu={openNewMenu} onCreate={openNewMenu} onDragStart={dragStart} onDragEnter={acceptOwnDrag} onDragOver={dragOverWorkspaceBlank} dropFolder={dropIndicator?.surface === "workspace" && dropIndicator.position === "into" ? dropIndicator.path : ""} dropIndicator={dropIndicator?.surface === "workspace" ? dropIndicator : null} onDragOverEntry={dragOverWorkspaceEntry} onDropEntry={dropOnWorkspaceEntry} onDrop={dropOnWorkspaceBlank} />
            </>}
          </div>
          {side && <div className="split-resize" role="separator" tabIndex={0} aria-label="Resize split view" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(sideWidth)} onPointerDown={resizeSplit} onDoubleClick={() => setSideWidth(50)} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); setSideWidth(Math.max(25, Math.min(75, sideWidth + (event.key === "ArrowLeft" ? 3 : -3)))); } }} />}
          <div className={`split-side-place${side ? " is-open" : ""}`} style={{ "--split-width": `${sideWidth}%` } as CSSProperties}>
            {side && <SidePane key={side} path={side} vault={vaultPath} entries={entries} host={sideHost} file={sideFile} queue={sideQueue.current} saveState={sideSaveState} readOnly={quitPending} spellcheck={settings.spellcheck} autoCoverArt={settings.autoCoverArt}
                find={find?.pane === "side" ? find.asked : 0} onFind={() => askFind("side")} onFindClose={() => setFind(null)} bubbleHidden={bubbleHidden} onAddLink={openLink}
                onFollow={(event, from) => followNoteLink(event, from, (path, press) => press.ctrlKey || press.metaKey ? void openInTab(viewOfFile(path), path) : void openBeside(path))} onOpen={(path, press) => press.ctrlKey || press.metaKey ? void openInTab(viewOfFile(path), path) : void openBeside(path)}
                onOpenExternal={(path) => void invoke("open_vault_file", { vault: vaultPath, path }).catch((error) => setNotice(`Couldn't open file: ${errorMessage(error)}`))}
                onSwap={() => void selectNote(side)} onMenu={entryContext} onClose={() => void closeSide()} onRetry={() => void flushAll().catch(() => setNotice("Still couldn't save. Please check the folder and try again."))} />}
          </div>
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

      <TextMenu onLearn={(word) => setSettings((previous) => ({ ...previous, spellWords: [...new Set([...previous.spellWords, word])] }))} />
      {contextMenu && <div ref={contextMenuRef} className="context-menu" role="menu" style={{ left: contextMenu.x, top: contextMenu.y }} onClick={(event) => event.stopPropagation()}>
        <div className="context-heading" title={contextMenu.node?.name ?? contextMenu.folder}>{(contextMenu.node?.kind === "folder" ? contextMenu.node.name : displayEntryName(contextMenu.node?.name ?? "")) || `Add to ${contextMenu.folder === vaultPath ? "workspace" : fileName(contextMenu.folder)}`}</div>
        {contextMenu.node && <button role="menuitem" type="button" onClick={() => { const node = contextMenu.node!; setContextMenu(null); openEntry(node); }}><FolderOpen size={16} /> Open</button>}
        {contextMenu.node && <button role="menuitem" type="button" onClick={() => void openEntryInTab(contextMenu.node!)}><SquarePlus size={16} /> Open in new tab</button>}
        {contextMenu.node?.kind === "file" && contextMenu.node.path !== side && <button role="menuitem" type="button" onClick={() => void openBeside(contextMenu.node!.path)}><Columns2 size={16} /> Open to the side</button>}
        {!isSample && <button role="menuitem" type="button" onClick={() => void revealPath(contextMenu.node?.path ?? contextMenu.folder)}><FolderOpen size={16} /> Open in explorer</button>}
        {(!contextMenu.node || contextMenu.node.kind === "folder") && <>
        {contextMenu.node && <div className="context-divider" />}
        <button role="menuitem" type="button" onClick={() => void createNow(contextMenu.folder)}><FileText size={16} /> New note</button>
        <button role="menuitem" type="button" onClick={() => openCreate("note", contextMenu.folder)}><FilePlus2 size={16} /> New file</button>
        <button role="menuitem" type="button" onClick={() => openCreate("folder", contextMenu.folder)}><FolderPlus size={16} /> New folder</button>
        <button role="menuitem" type="button" onClick={() => openCreate("todo", contextMenu.folder)}><ListChecks size={16} /> New to-do board</button>
        <button role="menuitem" type="button" onClick={() => openCreate("whiteboard", contextMenu.folder)}><Square size={16} /> New edgeless</button>
        <button role="menuitem" type="button" onClick={() => openCreate("mindmap", contextMenu.folder)}><Network size={16} /> New mind map</button>
        <button role="menuitem" type="button" onClick={() => openCreate("flowchart", contextMenu.folder)}><Workflow size={16} /> New flowchart</button>
        <button role="menuitem" type="button" onClick={() => void upload(contextMenu.folder)}><Upload size={16} /> Upload files</button>
        </>}
        {contextMenu.node && <>
          {contextMenu.node.kind === "folder" && <div className="context-divider" />}
          <button role="menuitem" type="button" onClick={() => toggleFavorite(contextMenu.node!.path)}><Star size={16} /> {isFavorite(metadata, contextMenu.node.path) ? "Remove favorite" : "Add favorite"}</button>
          <button role="menuitem" type="button" onClick={() => openTags(contextMenu.node!.path)}><Tag size={16} /> Edit tags</button>
          {contextMenu.node.kind === "file" && <button role="menuitem" type="button" onClick={() => void duplicateEntry(contextMenu.node!)}><Copy size={16} /> Duplicate</button>}
          {contextMenu.node.path === surfaceNote && <button role="menuitem" type="button" title="The note keeps its own edgeless too" onClick={() => void saveEdgelessAsFile(contextMenu.node!.path)}><FilePlus2 size={16} /> Save edgeless as a file</button>}
          <button role="menuitem" type="button" title="The place in this workspace. Paste it in a note to link to it" onClick={() => { const path = relativePath(contextMenu.node!.path, vaultPath); setContextMenu(null); void navigator.clipboard?.writeText(path).then(() => setNotice("Comet path copied. Paste it in a note to link to it.")).catch(() => setNotice("Couldn't copy the path.")); }}><Link2 size={16} /> Copy Comet path</button>
          {contextMenu.node.kind === "file" && <button role="menuitem" type="button" onClick={() => { const path = contextMenu.node!.path; setContextMenu(null); void navigator.clipboard?.writeText(path).then(() => setNotice("Path copied.")).catch(() => setNotice("Couldn't copy the path.")); }}><Link2 size={16} /> Copy path</button>}

          <button role="menuitem" type="button" onClick={() => { setMoveDialog(contextMenu.node!); setMoveFolder(parentPath(contextMenu.node!.path) || vaultPath); setContextMenu(null); }}><FolderOpen size={16} /> Move to…</button>
          <button role="menuitem" type="button" onClick={() => openRename(contextMenu.node!)}><Pencil size={16} /> Rename</button>
          <button role="menuitem" type="button" className="danger" onClick={() => openDelete(contextMenu.node!)}><Trash2 size={16} /> Delete</button>
        </>}
      </div>}

      {editor && workspaceView === "note" && viewMode === "write" && !loading && <SelectionBubble key={selectedPath} editor={editor} scroller={workspaceScrollRef} hidden={bubbleHidden} onAddLink={() => openLink(editor)} />}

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
      {searchOpen && <SearchDialog query={searchQuery} results={searchResults} searching={searching} entries={entries} recent={recentFiles()} commands={searchCommands()} onCreate={(kind, name) => { setSearchOpen(false); void createNow(workspaceDestination, kind, name); }} tags={metadata.tags} onQuery={setSearchQuery} onOpen={(entry) => { setSearchOpen(false); openEntry(entry); }} onClose={() => setSearchOpen(false)} />}
      {tagDialogOpen && <TagDialog metadata={metadata} target={tagTarget} onClose={() => setTagDialogOpen(false)} onCreate={createTag} onToggle={toggleTag} onDelete={deleteTag} onSearch={(name) => { setTagDialogOpen(false); setSearchQuery(`#${name}`); setSearchOpen(true); }} />}
      {moveDialog && <MovePicker item={moveDialog} tree={tree} vault={vaultPath} name={vaultName} destination={moveFolder} onDestination={setMoveFolder} onClose={() => setMoveDialog(null)} onMove={() => void moveItem(moveDialog.path, moveFolder)} />}
      {duplicate && <DuplicateDialog key={duplicate.name} asked={duplicate} />}
      <input ref={uploadInputRef} type="file" multiple hidden onChange={(event) => { const files = [...(event.currentTarget.files ?? [])]; event.currentTarget.value = ""; void importBrowserFiles(files, uploadFolder); }} />

      {workspaceCustomize && <div className="modal-backdrop" onMouseDown={() => setWorkspaceCustomize(false)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="workspace-custom-title" onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => {
          event.preventDefault();
          const name = workspaceNameDraft.trim(); const icon = workspaceIconDraft.trim();
          if (!name || name.length > 60 || [...icon].length > 8) { setDialogError("Enter a name and an icon of up to eight characters."); return; }
          const next = { ...identities, [normalizePath(vaultPath)]: { name, icon } };
          setIdentities(next); if (saveWorkspaceIdentities(next)) dataBus.touched("organization", vaultPath); else setNotice("Workspace customization will last for this session only.");
          setDialogError(""); setWorkspaceCustomize(false);
        }}>
          <div className="modal-icon"><Pencil size={20} /></div><button className="modal-close icon-button" type="button" aria-label="Close workspace customization" onClick={() => setWorkspaceCustomize(false)}><X size={18} /></button>
          <h2 id="workspace-custom-title">Make this workspace yours</h2><p>Choose a name and a small icon. These are saved on this device and don't rename your folder.</p>
          <label className="modal-label" htmlFor="workspace-name">Workspace name</label><input id="workspace-name" autoFocus maxLength={60} value={workspaceNameDraft} onChange={(event) => { setWorkspaceNameDraft(event.target.value); setDialogError(""); }} />
          <label className="modal-label" htmlFor="workspace-icon">Icon or emoji</label><input id="workspace-icon" maxLength={16} value={workspaceIconDraft} onChange={(event) => setWorkspaceIconDraft(event.target.value)} placeholder="e.g. 🏔️" />
          <div className="workspace-icon-options">{WORKSPACE_ICONS.map((icon) => <button key={icon} type="button" aria-label={`Use ${icon} icon`} aria-pressed={workspaceIconDraft === icon} onClick={() => setWorkspaceIconDraft(icon)}>{icon}</button>)}</div>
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
          <h2 id="create-title">New {createDialog.kind === "note" ? "file" : createDialog.kind === "folder" ? "folder" : BOARDS[createDialog.kind][0]}</h2>
          <p>Give your {createDialog.kind === "note" ? "file" : createDialog.kind === "folder" ? "folder" : BOARDS[createDialog.kind][0]} a name. It will be saved in <strong>{createDialog.folder === vaultPath ? vaultName : relativePath(createDialog.folder, vaultPath)}</strong>.</p>
          <label className="modal-label" htmlFor="entry-name">{createDialog.kind === "note" ? "File name" : createDialog.kind === "folder" ? "Folder name" : "Name"}</label>
          <input id="entry-name" autoFocus value={entryName} onChange={(event) => { setEntryName(event.target.value); setDialogError(""); }} placeholder={createDialog.kind === "note" ? "e.g. ideas.md or list.txt" : createDialog.kind === "folder" ? "Give your folder a name" : "e.g. My ideas"} autoComplete="off" />
          {createDialog.kind === "note" && <span className="input-hint">Use any extension. Names without one are saved as .md.</span>}{createDialog.kind in BOARDS && <span className="input-hint">Saved as a dedicated {BOARDS[createDialog.kind as keyof typeof BOARDS][1]} file.</span>}
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setCreateDialog(null)} disabled={dialogBusy}>Cancel</button><button type="submit" className="primary-button" disabled={dialogBusy}>{dialogBusy ? "Creating…" : `Create ${createDialog.kind === "note" ? "file" : createDialog.kind === "folder" ? "folder" : createDialog.kind === "mindmap" || createDialog.kind === "flowchart" ? BOARDS[createDialog.kind][0] : "board"}`}</button></div>
        </form>
      </div>}

      {renameNode && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setRenameNode(null)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="rename-title" onSubmit={(event) => void submitRename(event)} onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><Pencil size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setRenameNode(null)} aria-label="Close dialog" disabled={dialogBusy}><X size={18} /></button>
          <h2 id="rename-title">Rename {renameNode.kind === "folder" ? "folder" : "file"}</h2><p>Choose a new name for <strong>{renameNode.name}</strong>. Notes and edgeless that show or link to it follow.</p>
          <label className="modal-label" htmlFor="rename-name">Name</label><input id="rename-name" autoFocus value={entryName} onChange={(event) => { setEntryName(event.target.value); setDialogError(""); }} autoComplete="off" />
          {renameNode.kind === "file" && <span className="input-hint">{/\.(?:url|comet-todo|comet-whiteboard|canva|edgeless|mindmap|flowchart)$/i.test(renameNode.name) ? "The shortcut or board format is kept automatically." : "Your file extension is kept automatically unless you include a new one."}</span>}
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setRenameNode(null)} disabled={dialogBusy}>Cancel</button><button type="submit" className="primary-button" disabled={dialogBusy}>{dialogBusy ? "Renaming…" : "Rename"}</button></div>
        </form>
      </div>}

      {bulkDelete && <div className="modal-backdrop" onMouseDown={() => !dialogBusy && setBulkDelete(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-icon danger-icon"><Trash2 size={20} /></div><button className="modal-close icon-button" type="button" aria-label="Close delete selection" disabled={dialogBusy} onClick={() => setBulkDelete(null)}><X size={18} /></button>
        <h2 id="bulk-delete-title">Move {bulkDelete.length === 1 ? `“${displayEntryName(bulkDelete[0].name)}”` : `${bulkDelete.length} items`} to the trash?</h2><p>{bulkDelete.some((entry) => entry.kind === "folder") ? "Everything in a folder goes with it. " : ""}You can put it back from the trash for {TRASH_DAYS} days.</p>
        {bulkDelete.length > 1 && <ul className="delete-selection-list">{bulkDelete.map((entry) => <li key={entry.path}>{displayWorkspacePath(entry.path, vaultPath)}</li>)}</ul>}
        {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
        <div className="modal-actions"><button className="secondary-button" type="button" autoFocus disabled={dialogBusy} onClick={() => setBulkDelete(null)}>Cancel</button><button className="danger-button" type="button" disabled={dialogBusy} onClick={() => void confirmBulkDelete()}>{dialogBusy ? "Moving…" : "Move to trash"}</button></div>
      </div></div>}

      {linkOpen && <div className="modal-backdrop" onMouseDown={() => setLinkOpen(false)}>
        <form className="modal" role="dialog" aria-modal="true" aria-labelledby="link-title" onSubmit={submitLink} onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-icon"><Link2 size={20} /></div><button className="modal-close icon-button" type="button" onClick={() => setLinkOpen(false)} aria-label="Close dialog"><X size={18} /></button>
          <h2 id="link-title">Add a link</h2><p>Link the selected text, or insert an address at the cursor.</p>
          <label className="modal-label" htmlFor="link-url">Web address, email, or a folder or file</label><input id="link-url" autoFocus value={linkValue} onChange={(event) => { setLinkValue(event.target.value); setDialogError(""); }} placeholder={"example.com   or   C:\\Users\\…"} spellCheck={false} autoComplete="off" />
          {dialogError && <div className="dialog-error" role="alert"><AlertCircle size={15} /> {dialogError}</div>}
          <div className="modal-actions">{linkEditorRef.current?.isActive("link") && <button type="button" className="text-button" onClick={() => { linkEditorRef.current?.chain().focus().extendMarkRange("link").unsetLink().run(); setLinkOpen(false); }}>Remove link</button>}<button type="button" className="secondary-button" onClick={() => setLinkOpen(false)}>Cancel</button><button type="submit" className="primary-button">Add link</button></div>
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
            <button type="button" className="primary-button" autoFocus onClick={() => { const file = outsideFile; setOutsideFile(""); void (async () => { await activateVault(folderOfFile(file), true); await openFileInWorkspace(file, folderOfFile(file)); })(); }}>Add folder and open</button>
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
      {folder ? <button type="button" className="tree-disclosure" aria-label={`${openFolder ? "Collapse" : "Expand"} ${node.name}`} aria-expanded={openFolder} onClick={() => onToggle(node.path)}><ChevronRight size={14} /></button> : <span className="tree-disclosure" aria-hidden="true" />}
      <button type="button" className="tree-item" onClick={(event) => onActivate(event, node)} aria-pressed={selectedPaths.has(node.path)} aria-current={selected ? "page" : undefined} title={folder ? node.name : displayEntryName(node.name)}>
        <span className={`tree-icon ${folder ? "folder" : fileKind(node.path)}`}><FileIcon entry={node} size={16} expanded={openFolder} /></span>
        <span className="tree-name">{folder ? node.name : isMarkdown(node.name) ? noteTitle(node.name) : displayEntryName(node.name)}</span>{(meta.favorite || meta.pinned) && <Star size={11} className="tree-badge" />}
      </button>
      <button type="button" className="tree-drag-handle" aria-label={`Drag to arrange ${node.name}`} title="Drag to arrange or move" onPointerDown={(event) => onPointerDrag(event, node)} onClick={(event) => event.stopPropagation()}><GripVertical size={14} /></button>
      <button type="button" className="tree-action" aria-label={`More options for ${node.name}`} title={`More options for ${node.name}`} onClick={(event) => onContext(event, node)}><MoreHorizontal size={16} /></button>
    </div>
    {folder && <Fold open={openFolder}>{node.children.map((child) => <TreeNodeView key={child.path} node={child} depth={depth + 1} selectedPath={selectedPath} expanded={expanded} metadata={metadata} onToggle={onToggle} onActivate={onActivate} selectedPaths={selectedPaths} onContext={onContext} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} onPointerDrag={onPointerDrag} dropIndicator={dropIndicator} dropGroup={dropGroup} />)}</Fold>}
  </div>;
});

export default App;
