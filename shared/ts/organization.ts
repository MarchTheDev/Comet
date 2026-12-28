/**
 * How tags, pins and favorites are written in `.comet/organization.json`,
 * for the desktop app and Comet Mobile alike.
 *
 *   tag:<name, lower-cased>    { name, color }
 *   item:<path in workspace>   { tags: [<tag key>, ...], pinned, favorite }
 *   order:<folder>             [<path in workspace>, ...]
 *   identity                   { icon }   the icon chosen for the workspace
 *
 * A file or folder with no tag that is neither pinned nor a favorite has no
 * record. A change here changes both apps.
 */
import type { Json } from "./portable";

export const TAG_PREFIX = "tag:", ITEM_PREFIX = "item:", ORDER_PREFIX = "order:", IDENTITY_KEY = "identity";
/** The icons a workspace is offered; any other can be typed on the desktop. */
export const WORKSPACE_ICONS = ["🏔️", "✦", "📚", "🌿", "💎", "🚀", "🎨", "☁️"];

// A tag is known by its name on every device (two tags can't share a name); the id an app uses for it stays on the device.
export const tagKey = (name: string) => name.trim().toLowerCase();
export const validTag = (tag: Record<string, Json> | null): tag is { name: string; color: string } =>
  !!tag && typeof tag.name === "string" && !!tag.name.trim() && tag.name.length <= 200 && typeof tag.color === "string" && /^#[0-9a-f]{6}$/i.test(tag.color);

export interface ItemMarks { tags: string[]; pinned: boolean; favorite: boolean }
const asObject = (value: Json | undefined): Record<string, Json> | null => (value && typeof value === "object" && !Array.isArray(value) ? value : null);

/** What a record says about a file or folder; nothing set when it is missing or not understood. */
export function itemMarks(value: Json | undefined): ItemMarks {
  const item = asObject(value);
  const tags = item && Array.isArray(item.tags) ? [...new Set(item.tags.filter((tag): tag is string => typeof tag === "string"))].sort() : [];
  return { tags, pinned: item?.pinned === true, favorite: item?.favorite === true };
}
/** The record for these marks, or null when there is nothing to say and the record should go. */
export function itemRecord(marks: ItemMarks): Json | null {
  const tags = [...new Set(marks.tags)].sort();
  return marks.pinned || marks.favorite || tags.length ? { tags, pinned: marks.pinned, favorite: marks.favorite } : null;
}
/** The tag a record describes, or null when it is not a tag under its own name. */
export function tagOfRecord(key: string, value: Json | undefined): { key: string; name: string; color: string } | null {
  if (!key.startsWith(TAG_PREFIX)) return null;
  const tag = asObject(value);
  return validTag(tag) && tagKey(tag.name) === key.slice(TAG_PREFIX.length) ? { key: key.slice(TAG_PREFIX.length), name: tag.name, color: tag.color } : null;
}
