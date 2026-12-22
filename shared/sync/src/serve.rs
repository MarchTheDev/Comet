//! The computer that is asked. It trusts nothing the other side says about
//! this computer's own files: every path is checked, every file is compared
//! with what was listed, and what is replaced or removed is put aside first.

use super::crypto;
use super::plan::Base;
use super::session::{self, receive_file, send_file};
use super::tree::{self, Cache, Entry};
use super::wire::{self, Channel};
use super::{Held, Inner, Peer, Share, clean_name, nearby, now_ms, valid_id};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// The key two computers keep after pairing: from the key the code gave
/// them, and a secret each of them made up and sent sealed.
pub fn peer_key(session: &[u8; 32], client: &[u8; 32], server: &[u8; 32]) -> [u8; 32] {
    let mut salt = [0u8; 64];
    salt[..32].copy_from_slice(client);
    salt[32..].copy_from_slice(server);
    crypto::derive(session, &salt, b"comet-sync peer v1")
}

/// One workspace in the middle of being synced by the other computer.
struct Open {
    share: Share,
    root: PathBuf,
    /// The files as they were listed for the other computer, kept up to date
    /// with what this sync itself changes.
    listed: BTreeMap<String, Entry>,
    cache: Cache,
    kept: PathBuf,
    changed: Vec<String>,
    /// What crossed in this sync so far: a file both computers now hold alike
    /// (its hash), or one that is gone on both (`None`).
    crossed: Vec<(String, Option<String>)>,
    _held: Held,
}

impl Inner {
    /// Someone connected.
    pub(super) fn answer(self: &Arc<Self>, mut stream: TcpStream, from: SocketAddr) {
        if !nearby(&from.ip()) { return; }
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_nodelay(true);
        // the first message comes at once, or the caller is not Comet
        let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
        let _ = stream.set_write_timeout(Some(super::PATIENCE));
        let Ok(hello) = wire::read_greeting(&mut stream) else { return; };
        let refuse = |stream: &mut TcpStream, reason: &str| { let _ = wire::write_greeting(stream, &json!({ "ok": false, "reason": reason })); };
        if hello["comet"] != "sync" { return; }
        if hello["v"] != 1 { return refuse(&mut stream, "version"); }
        let (Some(their_id), Some(their_nonce)) = (hello["from"].as_str().filter(|id| valid_id(id)), hello["nonce"].as_str().and_then(crypto::unhex32)) else { return; };
        let their_port = hello["port"].as_u64().filter(|port| *port > 0 && *port < 65536).map(|port| port as u16);
        let their_address = their_port.map(|port| SocketAddr::new(from.ip(), port).to_string());
        let Ok(nonce) = crypto::random::<32>() else { return; };
        let (my_id, my_port) = {
            let state = self.lock();
            (state.config.id.clone(), state.services.as_ref().map(|services| services.port).unwrap_or(0))
        };
        if their_id == my_id { return; }
        let welcome = json!({ "ok": true, "id": my_id, "port": my_port, "nonce": crypto::hex(&nonce) });
        let _ = stream.set_read_timeout(Some(super::PATIENCE));

        match hello["kind"].as_str() {
            Some("pair") => {
                let code = {
                    let state = self.lock();
                    state.pairing.as_ref().filter(|pairing| pairing.until > Instant::now()).map(|pairing| pairing.code.clone())
                };
                let Some(code) = code else { return refuse(&mut stream, "nopair"); };
                if wire::write_greeting(&mut stream, &welcome).is_err() { return; }
                let mut salt = [0u8; 64];
                salt[..32].copy_from_slice(&their_nonce);
                salt[32..].copy_from_slice(&nonce);
                let session = wire::session_key(&crypto::pbkdf2(code.as_bytes(), &salt, self.options.rounds), &their_nonce, &nonce);
                let mut channel = Channel::server(stream, &session);
                let asked = channel.recv().ok().filter(|(head, _)| head["op"] == "pair" && head["id"] == their_id);
                let secret = asked.as_ref().and_then(|(head, _)| head["secret"].as_str().and_then(crypto::unhex32));
                let (Some((head, _)), Some(their_secret)) = (asked, secret) else {
                    // a wrong code: after a few, the code is withdrawn
                    let mut state = self.lock();
                    let withdraw = match state.pairing.as_mut() {
                        Some(pairing) if pairing.code == code => { pairing.misses += 1; pairing.misses >= 5 }
                        _ => false,
                    };
                    if withdraw { state.pairing = None; }
                    drop(state);
                    self.tell();
                    return;
                };
                let Ok(my_secret) = crypto::random::<32>() else { return; };
                let my_name = self.lock().config.name.clone();
                if channel.send(&json!({ "ok": true, "name": my_name, "secret": crypto::hex(&my_secret) }), &[]).is_err() { return; }
                let name = clean_name(head["name"].as_str().unwrap_or(""));
                let name = if name.is_empty() { "Another computer".to_string() } else { name };
                let address = their_address.unwrap_or_default();
                self.paired(their_id, &name, &peer_key(&session, &their_secret, &my_secret), &address);
            }
            Some("sync") => {
                let peer = self.lock().config.peers.iter().find(|peer| peer.id == their_id).cloned();
                let Some(peer) = peer else { return refuse(&mut stream, "unknown"); };
                let Some(key) = crypto::unhex32(&peer.key) else { return refuse(&mut stream, "unknown"); };
                if wire::write_greeting(&mut stream, &welcome).is_err() { return; }
                let mut channel = Channel::server(stream, &wire::session_key(&key, &their_nonce, &nonce));
                // Nothing is believed until the first sealed message opens:
                // only the paired computer can have written it.
                let Ok(first) = channel.recv() else { return; };
                if let Some(address) = &their_address {
                    let name = clean_name(hello["name"].as_str().unwrap_or(""));
                    if self.met(their_id, &name, address, true) { self.tell(); }
                }
                self.converse(&mut channel, &peer, first, their_address.as_deref());
            }
            _ => refuse(&mut stream, "version"),
        }
    }

    /// Answer the other computer's requests until it hangs up.
    fn converse(self: &Arc<Self>, channel: &mut Channel, peer: &Peer, first: (Value, Vec<u8>), address: Option<&str>) {
        let mut open: Option<Open> = None;
        let mut next = Some(first);
        let mut committed = false;
        loop {
            let (head, data) = match next.take() {
                Some(message) => message,
                None => match channel.recv() { Ok(message) => message, Err(_) => break },
            };
            let done = match head["op"].as_str().unwrap_or("") {
                "shares" => {
                    let shares: Vec<Value> = self.lock().config.shares.iter().map(|share| json!({ "id": share.id, "name": share.name })).collect();
                    channel.send(&json!({ "ok": true, "shares": shares }), &[])
                }
                "watch" => match self.wait_for_change(peer, head["since"].as_str().unwrap_or(""), address) {
                    Some(token) => channel.send(&json!({ "ok": true, "token": token }), &[]),
                    // sync was turned off here, or the pairing removed: hang up
                    None => Err("stopped".to_string()),
                },
                "begin" => {
                    self.close(open.take(), committed, &peer.id);
                    committed = false;
                    match self.begin(head["share"].as_str().unwrap_or("")) {
                        Ok((opened, list)) => {
                            // What the two computers agreed on is remembered on both, and is only good while
                            // both remember it. A computer that starts anew (the workspace was removed there
                            // and fetched again) says so, and what is remembered of it here is forgotten too;
                            // and it is told when nothing is remembered of it here.
                            let memory = self.memory_file(&opened.share.id, &peer.id);
                            if head["fresh"] == true { let _ = std::fs::remove_file(&memory); }
                            let fresh = !memory.is_file();
                            open = Some(opened);
                            channel.send(&json!({ "ok": true, "fresh": fresh }), &list)
                        }
                        Err((reason, message)) => channel.send(&json!({ "ok": false, "reason": reason, "message": message }), &[]),
                    }
                }
                "get" => match open.as_mut() {
                    Some(open) => get(channel, open, head["path"].as_str().unwrap_or("")),
                    None => channel.refuse("no workspace"),
                },
                "put" => match open.as_mut() {
                    Some(open) => put(channel, open, &head),
                    // the pieces are on their way whatever happens: read them
                    None => receive_file(channel, None, "").and_then(|_| channel.refuse("no workspace")),
                },
                "delete" => match open.as_mut() {
                    Some(open) => { let reply = delete(open, head["path"].as_str().unwrap_or("")); answer(channel, reply) }
                    None => channel.refuse("no workspace"),
                },
                // the other computer has fetched this file: both hold it alike now
                "have" => match open.as_mut() {
                    Some(open) => {
                        let (path, hash) = (head["path"].as_str().unwrap_or(""), head["hash"].as_str().unwrap_or(""));
                        if open.listed.get(path).is_some_and(|entry| !entry.dir && entry.hash == hash) { open.crossed.push((path.to_string(), Some(hash.to_string()))); }
                        channel.send(&json!({ "ok": true }), &[])
                    }
                    None => channel.refuse("no workspace"),
                },
                "mkdir" => match open.as_mut() {
                    Some(open) => {
                        let path = head["path"].as_str().unwrap_or("");
                        let made = tree::resolve(&open.root, path).and_then(|target| std::fs::create_dir_all(target).map_err(|error| format!("the folder couldn't be made: {error}")));
                        if made.is_ok() { open.changed.push(path.to_string()); }
                        answer(channel, made)
                    }
                    None => channel.refuse("no workspace"),
                },
                "rmdir" => match open.as_mut() {
                    Some(open) => {
                        let path = head["path"].as_str().unwrap_or("");
                        // only an empty folder goes: anything in it means it is still wanted
                        let gone = tree::resolve(&open.root, path).and_then(|target| std::fs::remove_dir(target).map_err(|_| "the folder is not empty".to_string()));
                        if gone.is_ok() { open.changed.push(path.to_string()); }
                        answer(channel, gone)
                    }
                    None => channel.refuse("no workspace"),
                },
                "commit" => match open.as_ref() {
                    Some(open) => {
                        let saved = serde_json::from_slice::<Base>(&data).map_err(|_| "the list couldn't be read".to_string())
                            .and_then(|mut base| {
                                base.retain(|path, _| tree::valid_rel(path));
                                session::store(&self.memory_file(&open.share.id, &peer.id), &base)
                            });
                        committed = saved.is_ok();
                        answer(channel, saved)
                    }
                    None => channel.refuse("no workspace"),
                },
                _ => channel.refuse("unknown"),
            };
            if done.is_err() { break; }
        }
        let synced = committed;
        self.close(open.take(), committed, &peer.id);
        if synced {
            let config = {
                let mut state = self.lock();
                if let Some(known) = state.config.peers.iter_mut().find(|known| known.id == peer.id) { known.synced = now_ms(); }
                state.config.clone()
            };
            self.save(&config);
        }
        self.tell();
    }

    /// List a workspace for the other computer, and keep it for this sync.
    fn begin(self: &Arc<Self>, id: &str) -> Result<(Open, Vec<u8>), (&'static str, String)> {
        let share = self.lock().config.shares.iter().find(|share| share.id == id).cloned();
        let Some(share) = share else { return Err(("absent", String::new())); };
        let Some(held) = self.hold(&share.id) else { return Err(("busy", String::new())); };
        self.tell();
        self.ask_flush();
        let root = PathBuf::from(&share.path);
        let mut cache: Cache = session::load(&self.cache_file(&share.id));
        let scan = match tree::scan(&root, &mut cache) {
            Ok(scan) => scan,
            Err(message) => {
                drop(held);
                self.progress(&share.id, "error", &message, None, false);
                return Err(("error", format!("On the other computer: {message}")));
            }
        };
        let list = serde_json::to_vec(&scan).map_err(|error| ("error", error.to_string()))?;
        self.prune_kept();
        let kept = self.kept_for(&share, &self.stamp());
        Ok((Open { share, root, listed: scan.entries, cache, kept, changed: Vec::new(), crossed: Vec::new(), _held: held }, list))
    }

    /// The sync of a workspace is over, finished or not.
    fn close(&self, open: Option<Open>, committed: bool, by: &str) {
        let Some(open) = open else { return; };
        let _ = session::store(&self.cache_file(&open.share.id), &open.cache);
        if !committed && !open.crossed.is_empty() {
            // The sync broke off before the other computer said what the two now agree on. The files
            // that did cross are remembered all the same: otherwise the next change to one of them
            // would look like a change on both computers, and a conflict copy would be made of it.
            let file = self.memory_file(&open.share.id, by);
            let mut base: Base = session::load(&file);
            for (path, hash) in &open.crossed {
                if !tree::valid_rel(path) { continue; }
                match hash {
                    Some(hash) => { base.insert(path.clone(), hash.clone()); }
                    None => { base.remove(path); }
                }
            }
            let _ = session::store(&file, &base);
        }
        if committed {
            self.progress(&open.share.id, "idle", "", None, true);
            // It came and synced, both ways: nothing is kept back for it any more, and this
            // computer's own turn to sync with it starts counting again.
            let mut state = self.lock();
            let key = (open.share.id.clone(), by.to_string());
            state.deferred.remove(&key);
            state.tried.insert(key, Instant::now());
        }
        self.changed(&open.share, &open.changed, by);
    }

    /// The other computer waits here until a workspace changes, so that it can
    /// come and fetch the change itself. This is how a change reaches a device
    /// that can't be connected to. `None`: this computer no longer answers it.
    fn wait_for_change(&self, peer: &Peer, since: &str, address: Option<&str>) -> Option<String> {
        if let Some(address) = address {
            if self.reached(&peer.id, &peer.name, address) { self.tell(); }
        }
        let generation = self.lock().generation;
        let until = Instant::now() + super::WATCH_WAIT;
        loop {
            let (token, paused) = {
                let mut state = self.lock();
                if state.services.is_none() || state.generation != generation || !state.config.peers.iter().any(|known| known.id == peer.id) { return None; }
                state.watching.insert(peer.id.clone(), Instant::now());
                (self.token_for(&state, &peer.id), state.stir_at.is_none_or(|at| at.elapsed() >= super::SETTLE))
            };
            // the first time it only asks where things stand; later, a change is told once the typing has paused
            if since.is_empty() || (token != since && paused) || Instant::now() >= until { return Some(token); }
            std::thread::sleep(Duration::from_millis(150));
        }
    }
}

fn answer(channel: &mut Channel, result: Result<(), String>) -> Result<(), String> {
    match result {
        Ok(()) => channel.send(&json!({ "ok": true }), &[]),
        Err(reason) => channel.refuse(&reason),
    }
}

const MOVED: &str = "it changed on the other computer during the sync; it will be synced next time";

fn get(channel: &mut Channel, open: &Open, path: &str) -> Result<(), String> {
    let found = open.listed.get(path).filter(|entry| !entry.dir).and_then(|entry| {
        let target = tree::resolve(&open.root, path).ok()?;
        tree::unchanged(&target, Some(entry)).then_some((target, entry.hash.clone()))
    });
    let Some((target, hash)) = found else { return channel.refuse(MOVED); };
    channel.send(&json!({ "ok": true }), &[])?;
    send_file(channel, &target, &hash).map(|_| ())
}

fn put(channel: &mut Channel, open: &mut Open, head: &Value) -> Result<(), String> {
    let path = head["path"].as_str().unwrap_or("");
    let hash = head["hash"].as_str().unwrap_or("");
    let mtime = head["mtime"].as_u64().unwrap_or(0);
    let target = tree::resolve(&open.root, path);
    let part = target.as_ref().ok().and_then(|target| tree::part_for(target).ok());
    let good = receive_file(channel, part.as_deref(), hash)?;
    let saved = (|| -> Result<(), String> {
        let target = target?;
        let part = part.ok_or("its folder couldn't be made on the other computer")?;
        if !good { return Err("it didn't arrive whole; it will be synced next time".into()); }
        let before = open.listed.get(path);
        let fail = |why: String| { let _ = std::fs::remove_file(&part); why };
        if before.is_some_and(|entry| entry.dir) || !tree::unchanged(&target, before) { return Err(fail(MOVED.to_string())); }
        if before.is_some() { tree::keep(&open.kept, path, &target).map_err(fail)?; }
        tree::install(&part, &target, mtime).map_err(fail)?;
        let entry = tree::entry_of(&target, hash).ok_or("it couldn't be saved on the other computer")?;
        open.cache.insert(path.to_string(), (entry.size, entry.mtime, entry.hash.clone()));
        open.listed.insert(path.to_string(), entry);
        open.changed.push(path.to_string());
        open.crossed.push((path.to_string(), Some(hash.to_string())));
        Ok(())
    })();
    answer(channel, saved)
}

fn delete(open: &mut Open, path: &str) -> Result<(), String> {
    let target = tree::resolve(&open.root, path)?;
    let before = open.listed.get(path).filter(|entry| !entry.dir);
    // already gone is as good as removed
    if before.is_none() && tree::unchanged(&target, None) { open.crossed.push((path.to_string(), None)); return Ok(()); }
    if before.is_none() || !tree::unchanged(&target, before) { return Err("it changed on the other computer during the sync; it was not removed".into()); }
    tree::keep(&open.kept, path, &target)?;
    open.listed.remove(path);
    open.cache.remove(path);
    open.changed.push(path.to_string());
    open.crossed.push((path.to_string(), None));
    Ok(())
}
