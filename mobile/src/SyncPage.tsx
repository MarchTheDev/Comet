/**
 * Sync with this person's computers over their own network: turning it on,
 * pairing, choosing which workspaces sync, and bringing one over. The work is
 * done by the engine the desktop app uses (shared/sync); this page only asks
 * it things and shows what it says.
 */
import { useEffect, useRef, useState } from "react";
import { codeComplete, countdown, REPLACED_DAYS, REPLACED_MEGABYTES, roomLimit, roomTaken, shareLine, shownAddress, sinceText, tidyCode, type RemoteWorkspace, type ReplacedFiles, type SyncPeer, type SyncShare } from "../../shared/ts/lanSync";
import { useApp } from "./App";
import { inDeviceWords, placeOf, type Entry } from "./device";
import { Icon } from "./icons";
import { freeName, nameProblem } from "./paths";
import { Header, NameSheet, SelectField, Sheet, Switch } from "./ui";

const said = (error: unknown) => (error instanceof Error ? error.message : "That didn't work.");

export function SyncPage() {
  const app = useApp();
  const { device, status } = app;
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<Entry[]>([]);
  const [typing, setTyping] = useState(false);
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [pairProblem, setPairProblem] = useState("");
  const [paired, setPaired] = useState("");
  const [forgetting, setForgetting] = useState<SyncPeer | null>(null);
  const [browsing, setBrowsing] = useState<{ peer: SyncPeer; list: RemoteWorkspace[] | null; problem: string; good: string } | null>(null);
  const [naming, setNaming] = useState<RemoteWorkspace | null>(null);
  const alive = useRef(true);
  // What a sync replaced here and put aside. It is asked for when the page opens and after each sync.
  const [aside, setAside] = useState<ReplacedFiles | null>(null);
  const [clearing, setClearing] = useState(false);
  useEffect(() => { let here = true; device.replaced().then((found) => { if (here && found) setAside(found); }, () => undefined); return () => { here = false; }; }, [device, app.lastSync.count]);

  // Who is nearby, and how long a code is still good, change without anything being told.
  useEffect(() => {
    alive.current = true;
    app.refreshStatus();
    const timer = setInterval(() => { app.refreshStatus(); setNow(Date.now()); }, 2000);
    return () => { alive.current = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { let here = true; device.workspaces().then((found) => { if (here) setWorkspaces(found); }, () => undefined); return () => { here = false; }; }, [device, app.filesVersion]);

  /** Do one thing, show what went wrong where the person is looking, and read the state again. */
  const run = async (what: string, action: () => Promise<void>, report: (message: string) => void = setProblem) => {
    if (busy) return;
    setBusy(what); report("");
    try { await action(); } catch (error) { if (alive.current) report(said(error)); }
    finally { if (alive.current) { setBusy(""); app.refreshStatus(); } }
  };

  if (!status) return <><Header title="Sync" onBack={app.closeDetail} /><div className="scroll"><p className="notice">One moment…</p></div></>;

  const own = shownAddress(status);
  const apple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
  const shareOf = (workspace: string): SyncShare | undefined => status.shares.find((share) => { const place = placeOf(device.home, share.path); return !!place && place.workspace === workspace && place.path === ""; });
  const nameHere = (path: string | null) => (path ? placeOf(device.home, path)?.workspace ?? "" : "");
  const line = (share: SyncShare) => inDeviceWords(shareLine(share, status, now)).replace("Pair another computer", "Pair a computer");
  const saveName = () => {
    if (nameDraft === null) return;
    const wanted = nameDraft.trim();
    setNameDraft(null);
    if (wanted && wanted !== status.name) void run("name", () => device.syncName(wanted));
  };
  const pair = () => run("pair", async () => {
    const name = await device.pair(address.trim(), code);
    if (!alive.current) return;
    setPaired(name || "the computer");
    setTyping(false); setCode(""); setAddress("");
  }, setPairProblem);
  const browse = (peer: SyncPeer) => {
    setBrowsing({ peer, list: null, problem: "", good: "" });
    void run(`browse:${peer.id}`, async () => {
      const list = await device.remote(peer.id);
      if (alive.current) setBrowsing({ peer, list, problem: "", good: "" });
    }, (message) => { if (message) setBrowsing({ peer, list: [], problem: message, good: "" }); });
  };
  const bring = async (item: RemoteWorkspace, name: string, into?: string) => {
    const here = await device.join(item.id, name, into);
    app.filesChanged(); app.refreshStatus();
    if (!alive.current) return;
    setBrowsing((current) => current && { ...current, problem: "", good: into ? `"${item.name}" is now joined with "${here}" on this device. The files of both are kept; they are brought together with the next sync.` : `"${here}" is now on this device. Its files arrive with the next sync.`, list: current.list?.map((entry) => (entry.id === item.id ? { ...entry, here: `${device.home}/${here}` } : entry)) ?? null });
  };
  const join = (item: RemoteWorkspace, into?: string) => run(`join:${item.id}`, () => bring(item, item.name, into), (message) => setBrowsing((current) => current && { ...current, problem: message, good: "" }));
  const taken = (name: string) => workspaces.some((workspace) => workspace.name.toLowerCase() === name.toLowerCase());

  return (
    <>
      <Header title="Sync" onBack={app.closeDetail} />
      <div className="scroll">
        <div className="card">
          <p>Keep a workspace the same on this device and on your computers. They talk to each other directly over your Wi-Fi: nothing is sent over the internet, and no account or server is involved.</p>
          <p className="hint">Comet has to be open here and on the computer for them to sync, and both have to be on the same network.</p>
        </div>

        <div className="card">
          <div className="setting">
            <div><strong>Sync on this device</strong><small>{status.enabled ? "Paired computers on the same network can sync with this device." : "Off. This device neither looks for others nor answers them."}</small></div>
            <Switch label="Sync on this device" on={status.enabled} disabled={busy === "enabled"} onChange={(on) => void run("enabled", () => device.syncEnable(on))} />
          </div>
          {apple && !status.peers.length ? <p className="hint">The first time, your device asks whether Comet may find devices on your local network. Allow it: without that it can't reach your computer.</p> : null}
          <label className="field"><span>This device's name, as your computers show it</span>
            <input type="text" maxLength={40} value={nameDraft ?? status.name} onChange={(event) => setNameDraft(event.target.value)} onBlur={saveName} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" />
          </label>
          {status.enabled && !status.running ? <p className="problem" role="alert">Comet couldn't start listening on the network, so your computers can't reach this device. Turn sync off and on again.</p> : null}
          {status.enabled && status.running && !status.discovery ? <p className="hint">This device can't announce itself on the network, so your computers won't find it by themselves. Pairing still works when you type an address.</p> : null}
          {problem ? <p className="problem" role="alert">{problem}</p> : null}
        </div>

        {status.enabled ? (
          <>
            <h2 className="section">Computers</h2>
            <div className="card">
              <p className="hint">Pair each computer once. Pairing needs a code that one of the two shows and you type on the other, so nobody else on the network can join in.</p>
              {status.peers.length ? (
                <ul className="plain" aria-label="Paired computers">
                  {status.peers.map((peer) => (
                    <li key={peer.id} className="peer">
                      <div className="peer-head">
                        <span className={peer.online ? "dot is-online" : "dot"} aria-hidden="true" />
                        <div><strong>{peer.name}</strong><small>{peer.online ? "On the network now" : "Not on the network right now"} · {peer.synced ? `synced ${sinceText(peer.synced, now)}` : "not synced yet"}</small></div>
                      </div>
                      <div className="actions">
                        <button type="button" className="button" disabled={!!busy} onClick={() => browse(peer)}>Get a workspace</button>
                        <button type="button" className="button" onClick={() => setForgetting(peer)}>Forget</button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              {paired ? <p className="good" role="status">Paired with {paired}. Now choose "Get a workspace" next to it, or turn on a workspace below and get it on the computer.</p> : null}

              {status.pairing ? (
                <div className="panel" role="group" aria-label="Pairing code">
                  <span className="hint">Type this code in Comet on the computer</span>
                  <output className="code">{status.pairing.code}</output>
                  <small>Good for {countdown(status.pairing.seconds)} more, for one computer.{own ? <> If the computer doesn't list this device, type its address there: <b>{own}</b></> : null}</small>
                  <button type="button" className="button" onClick={() => void run("code", () => device.pairStop())}>Hide the code</button>
                </div>
              ) : typing ? (
                <form className="panel" aria-label="Pair with a code" onSubmit={(event) => { event.preventDefault(); if (address.trim() && codeComplete(code)) void pair(); }}>
                  <strong>Pair with the computer that shows a code</strong>
                  <p className="hint">On the computer: Settings, then Sync, then "Show a code".</p>
                  {status.found.length ? (
                    <div className="found" role="group" aria-label="Computers found on this network">
                      {status.found.map((found) => (
                        <button key={found.id} type="button" className={address === found.address ? "found-item is-chosen" : "found-item"} aria-pressed={address === found.address} onClick={() => setAddress(found.address)}>
                          {Icon.device()}<span>{found.name}</span><small>{found.address.replace(/:47820$/, "")}</small>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <label className="field"><span>{status.found.length ? "Its address (choose it above, or type it)" : "Its address, as shown next to the code"}</span>
                    <input type="text" inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="for example 192.168.1.20" value={address} onChange={(event) => setAddress(event.target.value)} />
                  </label>
                  <label className="field"><span>The code</span>
                    <input className="code-input" type="text" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX" value={code} onChange={(event) => setCode(tidyCode(event.target.value))} />
                  </label>
                  {pairProblem ? <p className="problem" role="alert">{pairProblem}</p> : null}
                  <div className="actions">
                    <button type="button" className="button" onClick={() => { setTyping(false); setPairProblem(""); }}>Cancel</button>
                    <button type="submit" className="button is-main" disabled={busy === "pair" || !address.trim() || !codeComplete(code)}>{busy === "pair" ? "Pairing…" : "Pair"}</button>
                  </div>
                </form>
              ) : (
                <div className="actions">
                  <button type="button" className="button is-main" disabled={!status.running} onClick={() => { setPaired(""); setPairProblem(""); setCode(""); setAddress(status.found.length === 1 ? status.found[0].address : ""); setTyping(true); }}>Type a code</button>
                  <button type="button" className="button" disabled={!!busy || !status.running} onClick={() => { setPaired(""); void run("code", async () => { await device.pairStart(); }); }}>Show a code</button>
                </div>
              )}
            </div>

            <h2 className="section">Workspaces on this device</h2>
            <div className="card">
              <p className="hint">Choose which ones sync. Everything in a workspace is synced, also the files Comet Mobile can't open yet.</p>
              {workspaces.length ? (
                <ul className="plain" aria-label="Workspaces on this device">
                  {workspaces.map((workspace) => {
                    const share = shareOf(workspace.name);
                    return (
                      <li key={workspace.name} className="share">
                        <div className="setting">
                          <div><strong>{workspace.name}</strong><small role={share?.state === "error" ? "alert" : undefined}>{share ? line(share) : "Only on this device."}</small></div>
                          <Switch label={`Sync ${workspace.name}`} on={!!share} disabled={!!busy} onChange={(on) => void run("share", () => device.share(workspace.name, on))} />
                        </div>
                        {share?.notes.length ? <details className="notes"><summary>{share.notes.length === 1 ? "1 file was left for the next sync" : `${share.notes.length} files were left for the next sync`}</summary><ul>{share.notes.slice(0, 50).map((note, index) => <li key={index}>{inDeviceWords(note)}</li>)}</ul></details> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : <p>There is no workspace on this device yet. Get one from a paired computer, above.</p>}
              <div className="actions">
                <button type="button" className="button" disabled={!!busy || !status.shares.length || !status.peers.length} onClick={() => void run("now", async () => { await device.syncNow(); })}>{Icon.sync()} {busy === "now" ? "Syncing…" : "Sync now"}</button>
              </div>
              <p className="hint">A workspace you turn on here appears on a paired computer under "Get a workspace". When the same file was changed on two devices, both versions stay in the workspace, one with "conflict" in its name.</p>
            </div>
          </>
        ) : null}

        {aside ? (
          <>
            <h2 className="section">Replaced files</h2>
            <div className="card">
              <p className="hint">When a sync replaces or removes a file on this device, the file it had is put aside instead of being destroyed. It stays for {aside.days === 1 ? "1 day" : `${aside.days} days`}, and no more than {roomLimit(aside.megabytes)} is ever kept: the oldest go first. They are in Comet's own storage; this version of Comet Mobile counts them but can't show them yet.</p>
              <p role="status"><strong>{aside.files === 0 ? "Nothing is put aside right now." : `Put aside right now: ${aside.files === 1 ? "1 file" : `${aside.files} files`}, ${roomTaken(aside.bytes)}.`}</strong></p>
              <div className="pair">
                <SelectField label="Keep them for" value={String(aside.days)} onChange={(value) => void run("aside", async () => { const next = await device.keepReplaced(Number(value), aside.megabytes); if (alive.current && next) setAside(next); })} options={[...new Set([...REPLACED_DAYS, aside.days])].sort((a, b) => a - b).map((days) => ({ id: String(days), label: days === 1 ? "1 day" : `${days} days` }))} />
                <SelectField label="Keep at most" value={String(aside.megabytes)} onChange={(value) => void run("aside", async () => { const next = await device.keepReplaced(aside.days, Number(value)); if (alive.current && next) setAside(next); })} options={[...new Set([...REPLACED_MEGABYTES, aside.megabytes])].sort((a, b) => a - b).map((megabytes) => ({ id: String(megabytes), label: roomLimit(megabytes) }))} />
              </div>
              {aside.files ? <div className="actions"><button type="button" className="button is-danger" disabled={!!busy} onClick={() => setClearing(true)}>Remove them now</button></div> : null}
            </div>
          </>
        ) : null}
      </div>

      {clearing && aside ? (
        <Sheet title="Remove the replaced files?" onClose={() => setClearing(false)}>
          <div className="form">
            <p className="sheet-text">{aside.files === 1 ? "The 1 file" : `The ${aside.files} files`} a sync put aside ({roomTaken(aside.bytes)}) will be removed for good. The files in your workspaces are not touched.</p>
            <div className="form-actions">
              <button type="button" className="button" onClick={() => setClearing(false)}>Keep them</button>
              <button type="button" className="button is-danger" onClick={() => { setClearing(false); void run("aside", async () => { const next = await device.clearReplaced(); if (alive.current && next) setAside(next); }); }}>Remove them for good</button>
            </div>
          </div>
        </Sheet>
      ) : null}

      {forgetting ? (
        <Sheet title={`Forget ${forgetting.name}?`} onClose={() => setForgetting(null)}>
          <div className="form">
            <p className="sheet-text">This device stops syncing with {forgetting.name}. Files stay where they are on both. To sync again you pair again.</p>
            <div className="form-actions">
              <button type="button" className="button" onClick={() => setForgetting(null)}>Keep</button>
              <button type="button" className="button is-danger" onClick={() => { const peer = forgetting; setForgetting(null); void run("forget", () => device.forget(peer.id)); }}>Forget it</button>
            </div>
          </div>
        </Sheet>
      ) : null}

      {browsing && !naming ? (
        <Sheet title={`Workspaces on ${browsing.peer.name}`} onClose={() => setBrowsing(null)}>
          <div className="form">
            {browsing.list === null ? <p className="hint">Asking {browsing.peer.name}…</p> : null}
            {browsing.list && !browsing.list.length && !browsing.problem ? <p className="sheet-text">{browsing.peer.name} isn't syncing any workspace yet. Open the workspace there, go to Settings, then Sync, and choose "Sync this workspace".</p> : null}
            {browsing.list?.length ? (
              <ul className="plain">
                {browsing.list.map((item) => {
                  const here = nameHere(item.here), same = workspaces.find((workspace) => workspace.name.toLowerCase() === item.name.toLowerCase());
                  return (
                    <li key={item.id} className="share">
                      <div><strong>{item.name}</strong><small>{item.here ? `Already on this device${here && here !== item.name ? `, as "${here}"` : ""}.` : same ? `Not on this device yet. A workspace called "${same.name}" is already here.` : "Not on this device yet."}</small></div>
                      <div className="actions">
                        {item.here
                          ? (here ? <button type="button" className="button" onClick={() => { setBrowsing(null); app.show({ kind: "folder", workspace: here, folder: "" }); }}>Open</button> : null)
                          : same
                            ? <>
                              {shareOf(same.name) ? null : <button type="button" className="button is-main" disabled={!!busy} onClick={() => void join(item, same.name)}>Join it with "{same.name}"</button>}
                              <button type="button" className="button" disabled={!!busy} onClick={() => setNaming(item)}>Get it under another name</button>
                            </>
                            : <button type="button" className="button is-main" disabled={!!busy} onClick={() => void join(item)}>Get it</button>}
                      </div>
                      {!item.here && same && !shareOf(same.name) ? <small>Joining keeps the files of both. Where the same file differs, both versions are kept.</small> : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {browsing.good ? <p className="good" role="status">{browsing.good}</p> : null}
            {browsing.problem ? <p className="problem" role="alert">{browsing.problem}</p> : null}
          </div>
        </Sheet>
      ) : null}
      {naming ? (
        <NameSheet title={`Get "${naming.name}"`} label="Its name on this device" action="Get it" initial={freeName(workspaces.map((workspace) => workspace.name), naming.name)} onClose={() => setNaming(null)}
          check={(name) => nameProblem(name) || (taken(name) ? "There is already a workspace with that name here." : "")}
          submit={(name) => bring(naming, name)} />
      ) : null}
    </>
  );
}
