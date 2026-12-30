/**
 * A stand-in for the device, for looking at Comet Mobile in an ordinary
 * browser and for the tests: a few sample notes kept in the browser's own
 * storage, and a pretend computer to pair with. Nothing here is used when the
 * app runs on a phone or tablet.
 */
import { RATES_URL } from "../../shared/ts/currency";
import type { RemoteWorkspace, SyncStatus } from "../../shared/ts/lanSync";
import type { Device, DeviceEvent, Entry, Hit } from "./device";
import { isWithin, joinPath, mediaType, nameOf, nameProblem, parentOf } from "./paths";

interface Item { dir: boolean; text: string; modified: number }
type Tree = Record<string, Item>;
// The samples changed with version 0.3 (a whiteboard and a to-do board that can be opened), so they are kept anew.
const KEY = "comet-mobile:stand-in:v3";
const DAY = 86_400_000;

/** A whiteboard and a to-do board as the desktop app writes them. */
const card = (id: string, type: "text" | "todo" | "shape", x: number, y: number, width: number, height: number, color: string, text: string, more: Record<string, unknown> = {}) => ({ id, type, x, y, text, done: false, color, image: "", width, height, shape: "rectangle", ...more });
const KITCHEN = `${JSON.stringify({
  format: "comet-whiteboard", version: 5,
  items: [
    card("plan", "text", 60, 60, 260, 170, "#78b5cf", "**Kitchen**, by the end of May\n\nKeep the window wall free.", { title: "Plan" }),
    card("buy", "todo", 400, 40, 240, 200, "#8bc49f", "Measure the wall", { title: "To buy", todos: [{ id: "buy-2", text: "Order the worktop", done: true }, { id: "buy-3", text: "Two bar stools", done: false }] }),
    card("oven", "shape", 120, 320, 150, 90, "#efa768", "Oven", { shape: "rectangle", filled: false }),
    card("table", "shape", 420, 310, 170, 120, "#9c9fe1", "Table", { shape: "ellipse", filled: true }),
  ],
  connections: [{ from: "plan", to: "buy", color: "#9c9fe1" }, { from: "plan", to: "oven", color: "#9c9fe1" }],
  strokes: [{ id: "line", color: "#e78383", width: 4, points: [{ x: 300, y: 365 }, { x: 340, y: 350 }, { x: 380, y: 372 }, { x: 410, y: 366 }] }],
}, null, 2)}\n`;
const BEFORE = `${JSON.stringify({
  format: "comet-todo", version: 3,
  tasks: [
    { id: "t1", text: "Book the train", done: true, notes: "", x: 100, y: 110, categoryId: "c1", subtasks: [] },
    { id: "t2", text: "Find a hotel near Campo de' Fiori", done: false, notes: "Two nights, quiet side.", x: 100, y: 360, categoryId: "c1", subtasks: [{ id: "s1", text: "Ask Anna", done: true }, { id: "s2", text: "Compare three", done: false }] },
    { id: "t3", text: "Water the plants", done: false, notes: "", x: 460, y: 110, categoryId: "c2", subtasks: [] },
    { id: "t4", text: "Charge the camera", done: false, notes: "", x: 460, y: 360, categoryId: null, subtasks: [] },
  ],
  categories: [{ id: "c1", title: "Rome", color: "#78b5cf" }, { id: "c2", title: "Home", color: "#8bc49f" }],
  connections: [{ from: "t1", to: "t2", color: "#9c9fe1" }],
  legacyListConnections: [],
}, null, 2)}\n`;

const SAMPLE: Array<[string, string]> = [
  ["Notes/Welcome.md", "# Welcome to Comet Mobile\n\nThis is a preview with sample notes. On a phone or tablet your own workspaces are here instead. The trip is planned in [Rome](Trips/Rome.md), and [Ideas](Ideas.md) holds the rest.\n\n- [x] Open a note\n- [ ] Tick this box\n- [ ] Pair with Comet on a computer in **Sync**\n\n> Notes are ordinary Markdown files. Nothing leaves your own network.\n"],
  ["Notes/Ideas.md", "## Ideas\n\n1. A reading list for the summer\n2. Photos from the *Matterhorn* walk\n3. Learn `rust`\n\n---\n\nSee https://example.org for more.\n"],
  ["Notes/Trips/Rome.md", "# Rome\n\n**Friday** arrive at 14:05, hotel near Campo de' Fiori.\n\n- Pantheon\n- Trastevere in the evening\n- ~~Vatican on Monday~~ closed\n\n```\nTrain 9520  Milano C.le 10:10 -> Roma T.ni 13:20\n```\n"],
  ["Notes/Trips/Packing.md", "For [Rome](Rome.md).\n\n- [x] Passport\n- [x] Charger\n- [ ] Sunscreen\n- [ ] Book\n"],
  ["Notes/Shopping.txt", "milk\nbread\ncoffee\n"],
  ["Notes/Kitchen plan.comet-whiteboard", KITCHEN],
  ["Notes/Before the trip.comet-todo", BEFORE],
  ["Notes/.comet/organization.json", JSON.stringify({ format: "comet-workspace-data", kind: "organization", version: 1, records: {
    "tag:travel": { at: 1, value: { name: "Travel", color: "#3b82f6" } },
    "tag:home": { at: 1, value: { name: "Home", color: "#22c55e" } },
    "item:Welcome.md": { at: 1, value: { tags: [], pinned: true, favorite: false } },
    "item:Trips/Rome.md": { at: 1, value: { tags: ["travel"], pinned: false, favorite: true } },
    "item:Shopping.txt": { at: 1, value: { tags: ["home"], pinned: false, favorite: false } },
  } })],
  ["Journal/Monday.md", "Slept well. Walked to the lake.\n"],
];
const REMOTE: Array<[string, string]> = [
  ["Recipes/Focaccia.md", "# Focaccia\n\n- 500 g flour\n- 400 g water\n- 10 g salt\n\nLeave it overnight.\n"],
  ["Recipes/Pesto.md", "Basil, pine nuts, garlic, parmesan, oil.\n"],
];

function seeded(files: Array<[string, string]>, now: number): Tree {
  const tree: Tree = {};
  files.forEach(([path, text], index) => {
    for (let folder = parentOf(path); folder; folder = parentOf(folder)) tree[folder] ??= { dir: true, text: "", modified: now - index * DAY };
    tree[path] = { dir: false, text, modified: now - index * DAY - 3_600_000 };
  });
  return tree;
}

/** A feed with three articles, as a site would send it. */
function sampleFeed(host: string, now: number): string {
  const item = (title: string, path: string, age: number, text: string) => `<item><title>${title}</title><link>https://${host}/${path}</link><guid>https://${host}/${path}</guid><pubDate>${new Date(now - age).toUTCString()}</pubDate><description><![CDATA[${text}]]></description></item>`;
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${host.replace(/^www\./, "")}</title><link>https://${host}/</link>${[
    item("A quiet place to write", "quiet", 2 * 3_600_000, "<p>Writing goes better with <strong>fewer</strong> things on the page. <a href=\"/more\">Read on</a>.</p><h2>Start small</h2><ul><li>One note a day</li><li>No formatting until the end</li></ul><script>alert(1)</script>"),
    item("Notes that find each other", "links", 26 * 3_600_000, "<p>A link between two notes is worth more than a folder around them.</p><blockquote>Write it down where you will look for it.</blockquote>"),
    item("What a week of walking taught me", "walking", 5 * DAY, "<p>Seven days, seventy kilometres, and a notebook that got wet twice.</p>"),
  ].join("")}</channel></rss>`;
}

/** A few exchange rates, in the form the service sends them. */
const sampleRates = () => JSON.stringify({ data: { currency: "EUR", rates: { EUR: "1", USD: "1.16", GBP: "0.87", CHF: "0.93", JPY: "181.5", CAD: "1.62", AUD: "1.77", SEK: "10.9", PLN: "4.24", TRY: "49.8", KWD: "0.356", VND: "30480" } } });

/** What is not text is kept as base64 behind this. */
const PACKED = "data:;base64,";
async function packed(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { /* not text */ }
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return PACKED + btoa(raw);
}
const bytesOf = (text: string) => (text.startsWith(PACKED) ? Uint8Array.from(atob(text.slice(PACKED.length)), (char) => char.charCodeAt(0)) : new TextEncoder().encode(text));

export function standInDevice(store: Pick<Storage, "getItem" | "setItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage, clock: () => number = Date.now): Device {
  let tree: Tree;
  try { tree = JSON.parse(store?.getItem(KEY) ?? "null") ?? seeded(SAMPLE, clock()); } catch { tree = seeded(SAMPLE, clock()); }
  const keep = () => { try { store?.setItem(KEY, JSON.stringify(tree)); } catch { /* the preview forgets; nothing real is lost */ } };
  const full = (workspace: string, path: string) => (path ? joinPath(workspace, path) : workspace);
  const hidden = (name: string) => name.startsWith(".");
  const put = (workspace: string, from: string, to: string) => {
    if (Object.keys(tree).some((key) => key !== from && key.toLowerCase() === to.toLowerCase())) return fail("There is already something with that name here.");
    for (const key of Object.keys(tree)) if (isWithin(key, from)) { const item = tree[key]; delete tree[key]; tree[to + key.slice(from.length)] = item; }
    keep();
    return Promise.resolve(to.slice(workspace.length + 1));
  };
  const entry = (workspace: string, key: string): Entry => ({ name: nameOf(key), path: workspace ? key.slice(workspace.length + 1) : key, dir: tree[key].dir, size: tree[key].dir ? 0 : new TextEncoder().encode(tree[key].text).length, modified: tree[key].modified });
  const sorted = (items: Entry[]) => items.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const foldersOf = (key: string) => { for (let folder = parentOf(key); folder; folder = parentOf(folder)) tree[folder] ??= { dir: true, text: "", modified: clock() }; };
  const childrenOf = (workspace: string, folder: string) => sorted(Object.keys(tree).filter((key) => parentOf(key) === full(workspace, folder) && !hidden(nameOf(key))).map((key) => entry(workspace, key)));
  const walk = (workspace: string, folder: string): Entry[] => childrenOf(workspace, folder).flatMap((item) => (item.dir ? [item, ...walk(workspace, item.path)] : [item]));
  const fail = (message: string): Promise<never> => Promise.reject(new Error(message));

  // The preview pretends a sync once replaced three files here.
  const aside = { bytes: 188_416, files: 3, days: 30, megabytes: 500, folder: "" };
  const status: SyncStatus = { enabled: false, running: false, discovery: false, id: "a".repeat(32), name: "This device", address: "192.168.1.31", port: 47820, peers: [], found: [], shares: [], pairing: null, replaced: "" };
  const listeners = new Set<(event: DeviceEvent) => void>();
  const tell = (event: DeviceEvent) => { for (const listener of [...listeners]) listener(event); };
  const told = () => { status.found = status.enabled && !status.peers.length ? [{ id: "b".repeat(32), name: "Desk", address: "192.168.1.20:47820" }] : []; tell({ kind: "status", status: structuredClone(status) }); };
  const shareOf = (workspace: string) => status.shares.find((share) => share.path === `/preview/${workspace}`);

  return {
    sample: true,
    home: "/preview",
    workspaces: async () => childrenOf("", "").filter((item) => item.dir),
    createWorkspace: async (name) => { if (nameProblem(name)) return fail(nameProblem(name)); if (tree[name]) return fail("There is already something with that name here."); tree[name] = { dir: true, text: "", modified: clock() }; keep(); },
    removeWorkspace: async (name) => { for (const key of Object.keys(tree)) if (isWithin(key, name)) delete tree[key]; status.shares = status.shares.filter((share) => share.path !== `/preview/${name}`); keep(); told(); },
    list: async (workspace, folder) => (tree[full(workspace, folder)]?.dir ? childrenOf(workspace, folder) : fail("That folder is no longer there.")),
    all: async (workspace) => walk(workspace, ""),
    read: async (workspace, path) => { const item = tree[full(workspace, path)]; return item && !item.dir ? item.text : null; },
    write: async (workspace, path, text) => {
      const key = full(workspace, path);
      foldersOf(key);
      tree[key] = { dir: false, text, modified: clock() }; keep();
      return tree[key].modified;
    },
    bytes: async (workspace, path) => bytesOf(tree[full(workspace, path)]?.text ?? ""),
    address: async (workspace, path) => URL.createObjectURL(new Blob([bytesOf(tree[full(workspace, path)]?.text ?? "") as BlobPart], { type: mediaType(path) })),
    createNote: async (workspace, path, text) => { const key = full(workspace, path); if (nameProblem(nameOf(key))) return fail(nameProblem(nameOf(key))); if (tree[key]) return fail("There is already something with that name here."); foldersOf(key); tree[key] = { dir: false, text, modified: clock() }; keep(); },
    createFolder: async (workspace, path) => { const key = full(workspace, path); if (nameProblem(nameOf(key))) return fail(nameProblem(nameOf(key))); if (tree[key]) return fail("There is already something with that name here."); tree[key] = { dir: true, text: "", modified: clock() }; keep(); },
    addFile: async (workspace, path, file) => { const key = full(workspace, path); if (tree[key]) return fail("There is already something with that name here."); foldersOf(key); tree[key] = { dir: false, text: await packed(file), modified: clock() }; keep(); },
    rename: async (workspace, path, name) => (nameProblem(name) ? fail(nameProblem(name)) : put(workspace, full(workspace, path), joinPath(parentOf(full(workspace, path)), name))),
    move: async (workspace, path, folder) => (folder && isWithin(folder, path) ? fail("A folder can't be moved into itself.") : put(workspace, full(workspace, path), joinPath(full(workspace, folder), nameOf(path)))),
    remove: async (workspace, path) => { for (const key of Object.keys(tree)) if (isWithin(key, full(workspace, path))) delete tree[key]; keep(); },
    search: async (workspace, query) => {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean), hits: Hit[] = [];
      if (!words.length) return hits;
      for (const item of walk(workspace, "").filter((found) => !found.dir)) {
        const text = tree[full(workspace, item.path)].text;
        if (words.every((word) => item.name.toLowerCase().includes(word))) hits.push({ path: item.path, line: "" });
        else if (/\.(md|markdown|txt)$/i.test(item.name) && words.every((word) => text.toLowerCase().includes(word))) hits.push({ path: item.path, line: (text.split("\n").find((line) => line.toLowerCase().includes(words[0])) ?? "").trim().slice(0, 160) });
      }
      return hits;
    },

    // The preview asks nothing of the web: every address gives the same pretend feed, and a page names its feed.
    fetchText: async (url) => {
      if (url === RATES_URL) return { finalUrl: url, contentType: "application/json", body: sampleRates() };
      const site = (() => { try { return new URL(url); } catch { return null; } })();
      if (!site || site.hostname.startsWith("nothing.")) return fail("Couldn't reach that site. Check the address and the connection.");
      if (!/feed|rss|atom|xml/i.test(site.pathname)) return { finalUrl: url, contentType: "text/html", body: `<!doctype html><html><head><title>${site.hostname}</title><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body>A page.</body></html>` };
      return { finalUrl: url, contentType: "application/rss+xml", body: sampleFeed(site.hostname, clock()) };
    },
    player: async () => null,
    openUrl: async (url) => { globalThis.open?.(url, "_blank", "noopener"); },
    fetchImage: async () => fail("The preview shows no pictures from the web."),

    syncStatus: async () => structuredClone(status),
    syncEnable: async (on) => { status.enabled = on; status.running = on; status.discovery = on; if (!on) status.pairing = null; told(); },
    syncName: async (name) => { status.name = name.trim().slice(0, 60) || status.name; told(); },
    pairStart: async () => { status.pairing = { code: "K7QM-2HXP-9RTD", seconds: 600 }; told(); return "K7QM2HXP9RTD"; },
    pairStop: async () => { status.pairing = null; told(); },
    pair: async (_address, code) => {
      if (code.replace(/-/g, "") !== "K7QM2HXP9RTD") return fail("That code didn't match the one on the other computer.");
      status.peers = [{ id: "b".repeat(32), name: "Desk", online: true, address: "192.168.1.20:47820", synced: 0 }]; told();
      return "Desk";
    },
    forget: async (peer) => { status.peers = status.peers.filter((item) => item.id !== peer); told(); },
    share: async (workspace, on) => {
      if (on && !shareOf(workspace)) status.shares.push({ id: String(status.shares.length + 1).repeat(32).slice(0, 32), name: workspace, path: `/preview/${workspace}`, state: "idle", message: "", notes: [], synced: status.peers.length ? clock() : 0 });
      if (!on) status.shares = status.shares.filter((share) => share.path !== `/preview/${workspace}`);
      told();
    },
    remote: async (): Promise<RemoteWorkspace[]> => [{ id: "9".repeat(32), name: "Recipes", here: status.shares.find((share) => share.id === "9".repeat(32))?.path ?? null }],
    join: async (_share, name, into) => {
      const folder = into ?? name;
      if (status.shares.some((share) => share.id === "9".repeat(32))) return fail(`This workspace is already on this computer, in ${status.shares.find((share) => share.id === "9".repeat(32))!.path}.`);
      if (!into && tree[name]) return fail(`There is already something called "${name}" in that folder. Choose another place.`);
      if (into && shareOf(into)) return fail("That folder already syncs as another workspace.");
      // what the pretend computer has arrives in the folder chosen here; a file already there is kept
      for (const [key, item] of Object.entries(seeded(REMOTE, clock()))) { const here = key === "Recipes" ? folder : `${folder}${key.slice("Recipes".length)}`; tree[here] ??= item; }
      keep();
      status.shares.push({ id: "9".repeat(32), name, path: `/preview/${folder}`, state: "idle", message: "", notes: [], synced: clock() });
      told();
      return folder;
    },
    replaced: async () => ({ ...aside }),
    keepReplaced: async (days, megabytes) => { aside.days = days; aside.megabytes = megabytes; return { ...aside }; },
    clearReplaced: async () => { aside.files = 0; aside.bytes = 0; return { ...aside }; },
    syncNow: async () => { for (const share of status.shares) if (status.peers.length) share.synced = clock(); told(); return status.shares.length; },
    poke: () => undefined,
    flushed: () => undefined,
    wake: () => undefined,
    listen: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
