import Image from "@tiptap/extension-image";
import { convertFileSrc } from "@tauri-apps/api/core";
import { resolveVaultAsset } from "./vault";
import { desktopAvailable, isSamplePath } from "./vaultBridge";

/**
 * Pictures in a note. Markdown keeps their relative paths portable; only what
 * is drawn on screen is turned into an address the app can load, and only when
 * the path stays inside the workspace. An editor without this drops every
 * picture from the note it saves.
 */
export const noteImage = (where: () => { vault: string; note: string }) =>
  Image.extend({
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
            const { vault, note } = where();
            const path = resolveVaultAsset(vault, note, source);
            if (path && desktopAvailable && !isSamplePath(vault)) image.src = convertFileSrc(path);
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
  }).configure({ allowBase64: true });
