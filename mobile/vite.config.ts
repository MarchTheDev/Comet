import { readFileSync, readdirSync } from "fs";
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
const VERSION = process.env.COMET_MOBILE_VERSION?.trim() || readFileSync(path.resolve(here, "VERSION"), "utf8").trim().replace(/^(\d+\.\d+)\.0$/, "$1");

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

/** What PDF.js reads by its name while it draws a page: fonts, letter tables, colours and decoders. They are inside the app, so nothing is fetched. */
const pdfBase = path.join(here, "node_modules/pdfjs-dist"), pdfFolders = ["cmaps", "standard_fonts", "wasm", "iccs"];
/** Left out: scripts inside a PDF are not run (quickjs), and a PDF can't name the UTF-8 and UTF-32 letter tables (ISO 32000, 9.7.5.2). The decoders without WebAssembly stay: an iPhone in Lockdown Mode has none. */
const pdfUnused = /^quickjs|QUICKJS$|-UTF(?:8|32)-/;
const pdfResources = {
  name: "comet-pdf-resources",
  configureServer(server: import("vite").ViteDevServer) {
    server.middlewares.use("/pdfjs", (req, res, next) => {
      const [folder, name, more] = (req.url || "").split("?")[0].split("/").filter(Boolean);
      if (more || !pdfFolders.includes(folder) || !/^[\w.-]+$/.test(name ?? "")) return next();
      try { res.end(readFileSync(path.join(pdfBase, folder, name))); } catch { next(); }
    });
  },
  generateBundle(this: import("rollup").PluginContext) {
    // What colours code (shared/ts/codeHighlight.ts) asks for its licence to come with it.
    this.emitFile({ type: "asset", fileName: "licenses/highlight.js.txt", source: readFileSync(path.join(here, "node_modules/highlight.js/LICENSE")) });
    for (const folder of pdfFolders) for (const file of readdirSync(path.join(pdfBase, folder), { withFileTypes: true })) if (file.isFile() && !pdfUnused.test(file.name)) this.emitFile({ type: "asset", fileName: `pdfjs/${folder}/${file.name}`, source: readFileSync(path.join(pdfBase, folder, file.name)) });
  },
};

export default defineConfig({
  plugins: [sharedPackages, react(), versionModule, pdfResources],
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
