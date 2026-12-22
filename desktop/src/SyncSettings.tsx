import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Laptop, RefreshCw } from "lucide-react";
import {
  codeComplete, countdown, parseRemoteWorkspaces, parseReplaced, parseSyncStatus, REPLACED_DAYS, REPLACED_MEGABYTES, roomLimit, roomTaken, shareAt, shareLine, shownAddress, sinceText, tidyCode, timeZoneMinutes,
  type RemoteWorkspace, type ReplacedFiles, type SyncPeer, type SyncShare, type SyncStatus,
} from "../../shared/ts/lanSync";
import { AppSelect } from "./AppSelect";

/** How this page reaches the desktop app. Tests put their own in its place. */
export interface SyncBridge {
  call: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  watch: (onStatus: (status: unknown) => void) => () => void;
  chooseFolder: (title: string) => Promise<string | null>;
}

const desktopBridge: SyncBridge = {
  call: (command, args) => invoke(command, args),
  watch: (onStatus) => {
    let stop: (() => void) | undefined, active = true;
    void listen("lan-sync", (event) => onStatus(event.payload)).then((unlisten) => { if (active) stop = unlisten; else unlisten(); }, () => undefined);
    return () => { active = false; stop?.(); };
  },
  chooseFolder: async (title) => {
    const chosen = await open({ directory: true, multiple: false, title });
    return chosen && !Array.isArray(chosen) ? chosen : null;
  },
};

const said = (error: unknown) => (typeof error === "string" ? error : error instanceof Error ? error.message : "Something went wrong.");

interface SyncSettingsProps {
  desktop: boolean;
  /** The folder of the workspace that is open, or "" when it is the sample. */
  workspace: string;
  workspaceName: string;
  onOpenWorkspace: (path: string) => void;
  bridge?: SyncBridge;
}

export function SyncSettings({ desktop, workspace, workspaceName, onOpenWorkspace, bridge = desktopBridge }: SyncSettingsProps) {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [pairing, setPairing] = useState<"" | "type">("");
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [pairProblem, setPairProblem] = useState("");
  const [paired, setPaired] = useState("");
  const [browsing, setBrowsing] = useState<{ peer: SyncPeer; list: RemoteWorkspace[] | null; problem: string } | null>(null);
  const [joined, setJoined] = useState<{ name: string; path: string } | null>(null);
  const [forgetting, setForgetting] = useState("");
  const [kept, setKept] = useState<ReplacedFiles | null>(null);
  const [clearing, setClearing] = useState(false);
  const alive = useRef(true);

  /** How much the syncs have put aside. It is counted when the page opens and after each thing done here, not all the time. */
  const weigh = useCallback(async () => {
    try { const next = parseReplaced(await bridge.call("lan_sync_replaced")); if (alive.current && next) setKept(next); } catch { /* an older app: the row shows no amount */ }
  }, [bridge]);
  useEffect(() => { if (desktop) void weigh(); }, [desktop, weigh]);
  const keepFor = (days: number, megabytes: number) => run("replaced", async () => {
    const next = parseReplaced(await bridge.call("lan_sync_set_replaced", { days, megabytes }));
    if (alive.current && next) setKept(next);
  });

  const load = useCallback(async () => {
    try {
      const next = parseSyncStatus(await bridge.call("lan_sync_status", { zone: timeZoneMinutes() }));
      if (alive.current && next) { setStatus(next); setNow(Date.now()); }
    } catch (error) { if (alive.current) setProblem(said(error)); }
  }, [bridge]);

  useEffect(() => {
    alive.current = true;
    if (!desktop) return () => { alive.current = false; };
    void load();
    const stop = bridge.watch((payload) => { const next = parseSyncStatus(payload); if (alive.current && next) { setStatus(next); setNow(Date.now()); } });
    // who is nearby, and how long a code is still good, change without anything being told
    const timer = window.setInterval(() => { void load(); }, 2000);
    return () => { alive.current = false; stop(); window.clearInterval(timer); };
  }, [bridge, desktop, load]);

  /** Do one thing, show what went wrong where the person is looking, and read the state again. */
  const run = async (what: string, action: () => Promise<void>, report: (message: string) => void = setProblem) => {
    if (busy) return;
    setBusy(what); report("");
    try { await action(); } catch (error) { if (alive.current) report(said(error)); }
    finally { if (alive.current) { setBusy(""); void load(); } }
  };

  if (!desktop) {
    return <section className="settings-card sync-card" aria-labelledby="sync-title">
      <div className="settings-card-heading"><div><h2 id="sync-title">Sync between your computers</h2><p>Keep a workspace the same on two or more of your own computers, directly over your home or office network.</p></div></div>
      <p className="sync-note">Sync is part of the Comet desktop app. This browser sample keeps everything in the browser, so there is nothing here to sync.</p>
    </section>;
  }
  if (!status) {
    return <section className="settings-card sync-card" aria-labelledby="sync-title">
      <div className="settings-card-heading"><div><h2 id="sync-title">Sync between your computers</h2><p>{problem || "One moment…"}</p></div></div>
    </section>;
  }

  const here = shareAt(status, workspace);
  const others = status.shares.filter((share) => share !== here);
  const own = shownAddress(status);
  const saveName = () => {
    if (nameDraft === null) return;
    const wanted = nameDraft.trim();
    setNameDraft(null);
    if (wanted && wanted !== status.name) void run("name", async () => { await bridge.call("lan_sync_set_name", { name: wanted }); });
  };
  const pair = () => run("pair", async () => {
    const name = await bridge.call("lan_sync_pair", { address: address.trim(), code });
    if (!alive.current) return;
    setPaired(typeof name === "string" && name ? name : "the other computer");
    setPairing(""); setCode(""); setAddress("");
  }, setPairProblem);
  const browse = (peer: SyncPeer) => {
    setJoined(null);
    setBrowsing({ peer, list: null, problem: "" });
    void run(`browse:${peer.id}`, async () => {
      const list = parseRemoteWorkspaces(await bridge.call("lan_sync_remote", { peer: peer.id }));
      if (alive.current) setBrowsing({ peer, list, problem: "" });
    }, (message) => { if (message) setBrowsing({ peer, list: [], problem: message }); });
  };
  const join = (item: RemoteWorkspace, merge: boolean) => run(`join:${item.id}`, async () => {
    const folder = merge ? workspace : await bridge.chooseFolder(`Where should "${item.name}" be kept on this computer?`);
    if (!folder) return;
    const path = await bridge.call("lan_sync_join", { share: item.id, name: item.name, folder, merge });
    if (!alive.current || typeof path !== "string") return;
    setJoined({ name: item.name, path });
    setBrowsing((current) => current && { ...current, list: current.list?.map((entry) => (entry.id === item.id ? { ...entry, here: path } : entry)) ?? null, problem: "" });
  }, (message) => setBrowsing((current) => current && { ...current, problem: message }));

  const shareRow = (share: SyncShare, current: boolean) => <li key={share.id} className={`sync-share is-${share.state}`}>
    <span className="sync-share-copy">
      <strong>{share.name}{current && <em>open now</em>}</strong>
      <small className="sync-path" title={share.path}>{share.path}</small>
      <small className="sync-state" role={share.state === "error" ? "alert" : undefined}>{shareLine(share, status, now)}</small>
      {share.notes.length > 0 && <details className="sync-notes"><summary>{share.notes.length === 1 ? "1 file was left for the next sync" : `${share.notes.length} files were left for the next sync`}</summary><ul>{share.notes.slice(0, 50).map((note, index) => <li key={index}>{note}</li>)}</ul></details>}
    </span>
    <span className="setting-actions">
      {!current && <button type="button" className="secondary-button" onClick={() => onOpenWorkspace(share.path)}>Open</button>}
      <button type="button" className="secondary-button" disabled={!!busy} onClick={() => void run("share", async () => { await bridge.call("lan_sync_share", { path: share.path, on: false }); })}>Stop syncing</button>
    </span>
  </li>;

  return <div className="sync-settings">
    <section className="settings-card sync-card" aria-labelledby="sync-title">
      <div className="settings-card-heading"><div><h2 id="sync-title">Sync between your computers</h2><p>Keep a workspace the same on two or more of your own computers. They talk to each other directly over your home or office network: nothing is sent over the internet, and no account or server is involved. Comet has to be open on both for them to sync.</p></div></div>
      <label className="setting-row">
        <span className="setting-copy"><strong id="sync-on-label">Sync on this computer</strong><small>{status.enabled ? "Paired computers on the same network can sync with this one." : "Off. This computer neither looks for others nor answers them."}</small></span>
        <input className="setting-toggle" type="checkbox" role="switch" aria-labelledby="sync-on-label" checked={status.enabled} disabled={busy === "enabled"} onChange={(event) => { const on = event.target.checked; void run("enabled", async () => { await bridge.call("lan_sync_set_enabled", { on }); }); }} />
      </label>
      <div className="setting-row">
        <span className="setting-copy"><strong id="sync-name-label">This computer's name</strong><small>How it appears on your other computers.</small></span>
        <input className="sync-input" type="text" aria-labelledby="sync-name-label" maxLength={40} value={nameDraft ?? status.name} onChange={(event) => setNameDraft(event.target.value)} onBlur={saveName} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setNameDraft(null); }} />
      </div>
      {status.enabled && !status.running && <p className="sync-problem" role="alert">Comet couldn't start listening on the network, so other computers can't reach this one. Turn sync off and on again; if that doesn't help, another program may be in the way.</p>}
      {status.enabled && status.running && !status.discovery && <p className="sync-note">This computer can't announce itself on the network, so the others won't find it by themselves. Pairing still works when you type its address{own ? <>: <b>{own}</b></> : ""}.</p>}
      {problem && <p className="sync-problem" role="alert">{problem}</p>}
    </section>

    {status.enabled && <section className="settings-card sync-card" aria-labelledby="sync-computers-title">
      <div className="settings-card-heading"><div><h2 id="sync-computers-title">Computers</h2><p>Pair each of your computers once. Pairing needs a code that one computer shows and you type on the other, so nobody else on the network can join in.</p></div></div>
      {status.peers.length > 0 && <ul className="sync-list" aria-label="Paired computers">{status.peers.map((peer) => <li key={peer.id} className="sync-peer">
        <span className={`sync-dot${peer.online ? " is-online" : ""}`} aria-hidden="true" />
        <span className="sync-share-copy"><strong>{peer.name}</strong><small>{peer.online ? "On the network now" : "Not on the network right now"} · {peer.synced ? `synced ${sinceText(peer.synced, now)}` : "not synced yet"}</small></span>
        <span className="setting-actions">
          <button type="button" className="secondary-button" disabled={!!busy} onClick={() => browse(peer)}>Get a workspace</button>
          {forgetting === peer.id
            ? <><button type="button" className="danger-button" onClick={() => { setForgetting(""); if (browsing?.peer.id === peer.id) setBrowsing(null); void run("forget", async () => { await bridge.call("lan_sync_forget", { peer: peer.id }); }); }}>Forget it</button><button type="button" className="secondary-button" onClick={() => setForgetting("")}>Keep</button></>
            : <button type="button" className="secondary-button" onClick={() => setForgetting(peer.id)}>Forget</button>}
        </span>
        {forgetting === peer.id && <small className="sync-wide">This computer stops syncing with {peer.name}. Files stay where they are on both. To sync again you pair again.</small>}
      </li>)}</ul>}

      {browsing && <div className="sync-panel" role="group" aria-label={`Workspaces on ${browsing.peer.name}`}>
        <div className="sync-panel-head"><strong>Workspaces on {browsing.peer.name}</strong><button type="button" className="secondary-button" onClick={() => { setBrowsing(null); setJoined(null); }}>Close</button></div>
        {browsing.list === null && <p className="sync-note">Asking {browsing.peer.name}…</p>}
        {browsing.list && browsing.list.length === 0 && !browsing.problem && <p className="sync-note">{browsing.peer.name} isn't syncing any workspace yet. Open the workspace there, go to Settings, then Sync, and choose "Sync this workspace".</p>}
        {browsing.list && browsing.list.length > 0 && <ul className="sync-list">{browsing.list.map((item) => <li key={item.id} className="sync-share">
          <span className="sync-share-copy"><strong>{item.name}</strong>{item.here ? <small className="sync-path" title={item.here}>Already on this computer: {item.here}</small> : <small>Not on this computer yet.</small>}</span>
          <span className="setting-actions">
            {item.here
              ? <button type="button" className="secondary-button" onClick={() => onOpenWorkspace(item.here!)}>Open</button>
              : <>
                <button type="button" className="primary-button" disabled={!!busy} onClick={() => void join(item, false)}><FolderOpen size={14} /> Put it in a folder…</button>
                {workspace && !here && <button type="button" className="secondary-button" disabled={!!busy} title="The files of both are kept. Where the same file differs, both versions are kept." onClick={() => void join(item, true)}>Join it with "{workspaceName}"</button>}
              </>}
          </span>
        </li>)}</ul>}
        {joined && <p className="sync-good" role="status">"{joined.name}" is now kept in {joined.path}. Its files arrive with the next sync. <button type="button" className="sync-link" onClick={() => onOpenWorkspace(joined.path)}>Open it</button></p>}
        {browsing.problem && <p className="sync-problem" role="alert">{browsing.problem}</p>}
      </div>}

      {paired && <p className="sync-good" role="status">Paired with {paired}. Now choose "Get a workspace" next to it, or turn on "Sync this workspace" below and get it from the other computer.</p>}

      {status.pairing
        ? <div className="sync-panel sync-code-panel" role="group" aria-label="Pairing code">
          <span className="sync-code-label">Type this code on the other computer</span>
          <output className="sync-code" aria-live="off">{status.pairing.code}</output>
          <small>Good for {countdown(status.pairing.seconds)} more, for one computer.{own && <> If the other computer doesn't list this one, type its address there: <b>{own}</b></>}</small>
          <button type="button" className="secondary-button" onClick={() => void run("code", async () => { await bridge.call("lan_sync_pair_stop"); })}>Hide the code</button>
        </div>
        : pairing === "type"
          ? <form className="sync-panel" aria-label="Pair with a code" onSubmit={(event) => { event.preventDefault(); if (address.trim() && codeComplete(code)) void pair(); }}>
            <div className="sync-panel-head"><strong>Pair with the computer that shows a code</strong><button type="button" className="secondary-button" onClick={() => { setPairing(""); setPairProblem(""); }}>Cancel</button></div>
            {status.found.length > 0 && <div className="sync-found" role="group" aria-label="Computers found on this network">
              {status.found.map((found) => <button key={found.id} type="button" className={`sync-found-item${address === found.address ? " is-chosen" : ""}`} aria-pressed={address === found.address} onClick={() => setAddress(found.address)}><Laptop size={15} /><span>{found.name}</span><small>{found.address.replace(/:47820$/, "")}</small></button>)}
            </div>}
            <label className="sync-field"><span>{status.found.length > 0 ? "Its address (choose it above, or type it)" : "Its address, as shown next to the code"}</span><input className="sync-input" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="for example 192.168.1.20" value={address} onChange={(event) => setAddress(event.target.value)} /></label>
            <label className="sync-field"><span>The code</span><input className="sync-input sync-code-input" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX" value={code} onChange={(event) => setCode(tidyCode(event.target.value))} /></label>
            {pairProblem && <p className="sync-problem" role="alert">{pairProblem}</p>}
            <button type="submit" className="primary-button" disabled={busy === "pair" || !address.trim() || !codeComplete(code)}>{busy === "pair" ? "Pairing…" : "Pair"}</button>
          </form>
          : <div className="sync-pair-actions">
            <button type="button" className="primary-button" disabled={!!busy || !status.running} onClick={() => { setPaired(""); void run("code", async () => { await bridge.call("lan_sync_pair_start"); }); }}>Show a code</button>
            <button type="button" className="secondary-button" disabled={!status.running} onClick={() => { setPaired(""); setPairProblem(""); setCode(""); setAddress(status.found.length === 1 ? status.found[0].address : ""); setPairing("type"); }}>Type a code</button>
            <small>{status.peers.length ? "To add another computer: show a code on one, type it on the other." : "On one computer choose \"Show a code\". On the other choose \"Type a code\"."}</small>
          </div>}
    </section>}

    {status.enabled && <section className="settings-card sync-card" aria-labelledby="sync-workspaces-title">
      <div className="settings-card-heading"><div><h2 id="sync-workspaces-title">Workspaces</h2><p>Choose which workspaces sync. Everything in the folder is synced, including to-do boards, whiteboards and your subscriptions.</p></div>
        <button type="button" className="secondary-button" disabled={!!busy || !status.shares.length || !status.peers.length} onClick={() => void run("now", async () => { await bridge.call("lan_sync_now"); })}><RefreshCw size={14} className={busy === "now" ? "is-spinning" : undefined} /> {busy === "now" ? "Syncing…" : "Sync now"}</button>
      </div>
      {workspace
        ? !here && <label className="setting-row">
          <span className="setting-copy"><strong id="sync-this-label">Sync this workspace</strong><small>"{workspaceName}" becomes available to your paired computers. On each of them, choose "Get a workspace".</small></span>
          <input className="setting-toggle" type="checkbox" role="switch" aria-labelledby="sync-this-label" checked={false} disabled={!!busy} onChange={() => void run("share", async () => { await bridge.call("lan_sync_share", { path: workspace, on: true }); })} />
        </label>
        : <p className="sync-note">The sample workspace lives inside Comet and can't be synced. Open a workspace of your own to sync it.</p>}
      {(here || others.length > 0) && <ul className="sync-list" aria-label="Synced workspaces">{here && shareRow(here, true)}{others.map((share) => shareRow(share, false))}</ul>}
      <div className="setting-row sync-replaced">
        <span className="setting-copy"><strong>Replaced files</strong><small>When a sync replaces or removes a file on this computer, the file it had is put aside instead of being destroyed. It stays for {kept?.days === 1 ? "1 day" : `${kept?.days ?? 30} days`}, and no more than {roomLimit(kept?.megabytes ?? 500)} is ever kept: beyond that the oldest go first. When the same file was changed on two computers, both versions stay in the workspace, one of them with "conflict" in its name.</small>
          {kept && <small className="sync-replaced-now" aria-live="polite">{kept.files === 0 ? "Nothing is put aside right now." : `Put aside right now: ${kept.files === 1 ? "1 file" : `${kept.files} files`}, ${roomTaken(kept.bytes)}.`}</small>}
        </span>
        <span className="setting-actions">
          {kept && <>
            <AppSelect label="Keep replaced files for" value={kept.days} disabled={!!busy} onChange={(value) => void keepFor(Number(value), kept.megabytes)}>
              {[...new Set([...REPLACED_DAYS, kept.days])].sort((a, b) => a - b).map((days) => <option key={days} value={days}>{days === 1 ? "1 day" : `${days} days`}</option>)}
            </AppSelect>
            <AppSelect label="Keep at most" value={kept.megabytes} disabled={!!busy} onChange={(value) => void keepFor(kept.days, Number(value))}>
              {[...new Set([...REPLACED_MEGABYTES, kept.megabytes])].sort((a, b) => a - b).map((megabytes) => <option key={megabytes} value={megabytes}>Up to {roomLimit(megabytes)}</option>)}
            </AppSelect>
          </>}
          <button type="button" className="secondary-button" onClick={() => void run("replaced", async () => { await bridge.call("lan_sync_open_replaced"); })}>Open the folder</button>
          {kept && kept.files > 0 && (clearing
            ? <><button type="button" className="danger-button" disabled={!!busy} onClick={() => void run("replaced", async () => { const next = parseReplaced(await bridge.call("lan_sync_clear_replaced")); if (alive.current) { setClearing(false); if (next) setKept(next); } })}>Remove them for good</button><button type="button" className="text-button" onClick={() => setClearing(false)}>Keep them</button></>
            : <button type="button" className="secondary-button" disabled={!!busy} onClick={() => setClearing(true)}>Clear now</button>)}
        </span>
      </div>
    </section>}
  </div>;
}
