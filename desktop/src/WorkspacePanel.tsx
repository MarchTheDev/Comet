import { Folder, GitBranch, Grid2X2, List, MoreHorizontal, Network, Plus, SlidersHorizontal, Star } from "lucide-react";
import { FileIcon } from "./FileIcon";
import type { CSSProperties, DragEvent, MouseEvent } from "react";
import { dropZone } from "./utils/arrange";
import { fileKind, fileKindLabel } from "./utils/fileTypes";
import { isFavorite, itemMeta, type WorkspaceMeta } from "./utils/workspaceMeta";
import { displayEntryName, isPathInside, normalizePath, noteTitle, parentPath, relativePath, type Entry } from "./utils/vault";

export type WorkspaceLayout = "list" | "gallery";
export type WorkspaceDropPosition = "before" | "after" | "into";
export interface WorkspaceDropIndicator {
  path: string;
  position: WorkspaceDropPosition;
}

export function workspacePlacement(
  sources: string[],
  target: Entry,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
  clientX: number,
  clientY: number,
  layout: WorkspaceLayout,
  held: { path: string; position: WorkspaceDropPosition } | null = null,
): WorkspaceDropIndicator | null {
  if (!sources.length) return null;
  const normTarget = normalizePath(target.path);
  for (const rawSource of sources) {
    const src = normalizePath(rawSource);
    if (!src || src === normTarget || isPathInside(normTarget, src)) return null;
  }
  const ratio =
    layout === "gallery"
      ? (clientX - bounds.left) / Math.max(bounds.width, 1)
      : (clientY - bounds.top) / Math.max(bounds.height, 1);
  // The answer given for this same item a moment ago holds until the pointer is clearly past the line.
  const size = layout === "gallery" ? bounds.width : bounds.height;
  return { path: target.path, position: dropZone(ratio, size, target.kind === "folder", held && held.path === target.path ? held.position : null) };
}

export type FilesView = WorkspaceLayout | "tree" | "brain";
const FILES_VIEWS: { view: FilesView; label: string; icon: typeof List }[] = [
  { view: "list", label: "List view", icon: List },
  { view: "gallery", label: "Gallery view", icon: Grid2X2 },
  { view: "tree", label: "Tree view", icon: GitBranch },
  { view: "brain", label: "Brain view", icon: Network },
];

/** The ways to look at files. Tree and Brain show the whole workspace, so only All files offers them. */
export function FilesViewSwitch({ view, onView, whole }: { view: FilesView; onView: (view: FilesView) => void; whole: boolean }) {
  return <div className="layout-toggle" role="group" aria-label="Workspace view">
    {FILES_VIEWS.slice(0, whole ? 4 : 2).map(({ view: value, label, icon: Icon }) => <button key={value} type="button" aria-label={label} title={label} aria-pressed={view === value} onClick={() => onView(value)}><Icon size={16} /></button>)}
  </div>;
}

interface Props {
  title: string;
  description: string;
  entries: Entry[];
  vault: string;
  destination: string;
  metadata: WorkspaceMeta;
  layout: WorkspaceLayout;
  iconSize: number;
  onView: (view: FilesView) => void;
  /** All files, rather than one folder or the favorites. */
  whole: boolean;
  onIconSize: (size: number) => void;
  onOpen: (event: MouseEvent, entry: Entry) => void;
  selectedPaths: Set<string>;
  onMenu: (event: MouseEvent, entry: Entry) => void;
  onBackgroundMenu: (event: MouseEvent, folder: string) => void;
  onCreate: (event: MouseEvent, folder: string) => void;
  onDragStart: (event: DragEvent, entry: Entry) => void;
  onDrop: (event: DragEvent, folder: string) => void;
  onDragOver: (event: DragEvent, folder: string) => void;
  /** Covers the whole panel: rows and what is inside them pass it up. */
  onDragEnter?: (event: DragEvent) => void;
  dropFolder: string;
  dropIndicator?: WorkspaceDropIndicator | null;
  onDragOverEntry?: (event: DragEvent, entry: Entry, layout: WorkspaceLayout) => void;
  onDropEntry?: (event: DragEvent, entry: Entry, layout: WorkspaceLayout) => void;
}

export function WorkspacePanel({
  title,
  description,
  entries,
  vault,
  destination,
  metadata,
  layout,
  iconSize,
  onView,
  whole,
  onIconSize,
  onOpen,
  selectedPaths,
  onMenu,
  onBackgroundMenu,
  onCreate,
  onDragStart,
  onDragOver,
  onDragEnter,
  onDrop,
  dropFolder,
  dropIndicator = null,
  onDragOverEntry,
  onDropEntry,
}: Props) {
  return (
    <section
      className={`overview-card workspace-panel${dropFolder === destination && !dropIndicator ? " drop-target" : ""}`}
      aria-label={title}
      data-drop-folder={destination}
      data-workspace-layout={layout}
      onContextMenu={(event) => {
        if (!(event.target as Element).closest(".workspace-entry")) onBackgroundMenu(event, destination);
      }}
      onDragEnter={onDragEnter}
      onDragOver={(event) => onDragOver(event, destination)}
      onDrop={(event) => onDrop(event, destination)}
    >
      <div className="overview-heading workspace-heading">
        <div>
          <span className="section-eyebrow">YOUR WORKSPACE</span>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <button
          className="primary-button overview-create"
          type="button"
          onClick={(event) => onCreate(event, destination)}
        >
          <Plus size={16} /> New
        </button>
      </div>
      <div className="workspace-controls">
        <span className="workspace-count">
          {entries.length} {entries.length === 1 ? "item" : "items"}
        </span>
        <label className="workspace-size" title="Adjust file icon size">
          <SlidersHorizontal size={14} />
          <span>Size</span>
          <input
            type="range"
            min="24"
            max="72"
            step="4"
            value={iconSize}
            aria-label="File icon size"
            onChange={(event) => onIconSize(Number(event.target.value))}
          />
        </label>
        <FilesViewSwitch view={layout} onView={onView} whole={whole} />
      </div>
      {entries.length ? (
        <div
          className={layout === "list" ? "file-list" : "file-gallery"}
          style={
            {
              "--file-icon-size": `${iconSize}px`,
              "--file-tile-width": `${Math.max(140, iconSize + 90)}px`,
            } as CSSProperties
          }
        >
          {entries.map((entry) => {
            const details = itemMeta(metadata, entry.path);
            const tags = metadata.tags.filter((tag) => details.tags.includes(tag.id));
            const label =
              entry.kind === "folder"
                ? entry.name
                : fileKind(entry.path) === "markdown"
                  ? noteTitle(entry.name)
                  : displayEntryName(entry.name);
            const indicator =
              dropIndicator?.path === entry.path ? dropIndicator.position : undefined;
            const isFolderTarget =
              entry.kind === "folder" &&
              (indicator === "into" || (!indicator && dropFolder === entry.path));
            return (
              <div
                key={entry.path}
                className={`workspace-entry${isFolderTarget ? " drop-target" : ""}${indicator && indicator !== "into" ? ` drop-${indicator}` : ""}${selectedPaths.has(entry.path) ? " multi-selected" : ""}`}
                draggable
                onDragStart={(event) => onDragStart(event, entry)}
                onContextMenu={(event) => onMenu(event, entry)}
                data-path={entry.path}
                data-workspace-path={entry.path}
                data-drop-folder={entry.kind === "folder" ? entry.path : undefined}
                onDragOver={(event) => {
                  if (onDragOverEntry) {
                    onDragOverEntry(event, entry, layout);
                  } else if (entry.kind === "folder") {
                    onDragOver(event, entry.path);
                  }
                }}
                onDrop={(event) => {
                  if (onDropEntry) {
                    event.stopPropagation();
                    onDropEntry(event, entry, layout);
                  } else if (entry.kind === "folder") {
                    event.stopPropagation();
                    onDrop(event, entry.path);
                  }
                }}
              >
                <button
                  className="workspace-entry-open"
                  type="button"
                  aria-pressed={selectedPaths.has(entry.path)}
                  onClick={(event) => onOpen(event, entry)}
                >
                  <span
                    className={`workspace-entry-icon ${entry.kind === "folder" ? "folder" : fileKind(entry.path)}`}
                  >
                    <FileIcon entry={entry} size={iconSize} />
                  </span>
                  <span className="workspace-entry-copy">
                    <strong title={label}>{label}</strong>
                    <small>
                      {entry.kind === "folder" ? "Folder" : fileKindLabel(entry.path)}
                      {layout === "list" &&
                        ` · ${parentPath(entry.path) === vault ? "Workspace" : relativePath(parentPath(entry.path), vault)}`}
                    </small>
                    {tags.length > 0 && (
                      <span className="entry-tags">
                        {tags.slice(0, 3).map((tag) => (
                          <span
                            className="entry-tag"
                            key={tag.id}
                            style={{ "--tag-color": tag.color } as CSSProperties}
                          >
                            {tag.name}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  <span className="entry-badges">
                    {isFavorite(metadata, entry.path) && <Star size={14} aria-label="Favorite" />}
                  </span>
                </button>
                <button
                  className="workspace-entry-more icon-button"
                  type="button"
                  aria-label={`More options for ${entry.name}`}
                  onClick={(event) => onMenu(event, entry)}
                >
                  <MoreHorizontal size={18} />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overview-empty workspace-blank">
          <div className="overview-empty-icon">
            <Folder size={24} />
          </div>
          <h3>Nothing here yet</h3>
          <p>Create a file, add a folder, or drop something here to get started.</p>
          <button
            type="button"
            className="secondary-button"
            onClick={(event) => onCreate(event, destination)}
          >
            <Plus size={15} /> Add something
          </button>
        </div>
      )}
      <div className="workspace-drop-hint workspace-blank">
        Drop files or web links here to add them · Drag items to reorder or drop onto a folder
      </div>
    </section>
  );
}
