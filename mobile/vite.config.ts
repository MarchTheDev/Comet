import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Comet Mobile's version, read from mobile/VERSION: the one line that also
 * names the files of a mobile release. It has nothing to do with the desktop
 * app's version in desktop/VERSION.
 */
const VERSION = process.env.COMET_MOBILE_VERSION?.trim() || readFileSync(path.resolve(here, "VERSION"), "utf8").trim();

const versionModule = {
  name: "comet-mobile-version",
  resolveId(id: string) {
    return id === "virtual:comet-mobile-version" ? "\0virtual:comet-mobile-version" : null;
  },
  load(id: string) {
    return id === "\0virtual:comet-mobile-version" ? `export const APP_VERSION = ${JSON.stringify(VERSION)};` : null;
  },
};

// When the app runs on a phone attached to this computer, the phone loads the
// page from here, so the server has to be reachable at the address Tauri names.
const host = process.env.TAURI_DEV_HOST;

/**
 * The code both apps use lives beside this folder, in ../shared/ts, where there
 * is no node_modules above it. A package it asks for is looked for from here.
 */
const sharedCode = path.resolve(here, "../shared");
// Asked through path.relative and not by comparing the two as text: on Windows the build names a file
// with forward slashes ("D:/a/Comet/shared/ts/x.ts") while this folder is written with backward ones.
const inShared = (file: string) => { const from = path.relative(sharedCode, file.split("?")[0]); return from !== "" && !from.startsWith("..") && !path.isAbsolute(from); };
const sharedPackages = {
  name: "comet-shared-packages",
  enforce: "pre" as const,
  async resolveId(this: import("rollup").PluginContext, id: string, importer: string | undefined, options: { isEntry: boolean }) {
    if (!importer || !inShared(importer) || /^[./\0]/.test(id) || path.isAbsolute(id)) return null;
    return this.resolve(id, path.join(here, "src/main.tsx"), { ...options, skipSelf: true });
  },
};

export default defineConfig({
  plugins: [sharedPackages, react(), versionModule],
  clearScreen: false,
  build: {
    target: ["es2020", "safari15", "chrome100"],
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: host || true,
    port: 1430,
    strictPort: true,
    allowedHosts: true,
    hmr: host ? { protocol: "ws", host, port: 1431 } : undefined,
    // The code shared with the desktop app lives beside this folder, in shared/ts.
    fs: { allow: [here, path.resolve(here, "../shared")] },
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
