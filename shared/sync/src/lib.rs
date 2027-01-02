//! Sync between a person's own devices on the same network.
//!
//! This crate is the whole engine, and it is shared: the desktop app
//! (`desktop/src-tauri`) and Comet Mobile (`mobile/src-tauri`) are both built
//! from it, so a computer and a phone speak exactly the same protocol and
//! treat a file the same way. It knows nothing of windows or of Tauri; each
//! app has a few lines of its own that let its window ask things of an
//! `Engine`. A change here changes both apps.
//!
//! Two computers are paired once, by typing on one a code the other shows.
//! From then on they hold a key nobody else has; everything they send each
//! other is sealed with it (crypto.rs). There is no account and no server:
//! a workspace travels directly from one computer to the other, and only
//! while both are on and can reach each other.
//!
//! A sync compares the files on both sides with what they agreed on last time
//! (plan.rs), so a file changed on one computer replaces the old one on the
//! other, a file removed on one is removed on the other, and a file changed
//! on both is kept twice. Whatever a sync replaces or removes is first put in
//! a folder of its own on this computer, and stays there for thirty days.

mod crypto;
mod plan;
mod serve;
mod session;
mod tree;
mod wire;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, ToSocketAddrs, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use wire::Channel;

pub const PORT: u16 = 47820;
pub const DISCOVERY_PORT: u16 = 47821;
const ANNOUNCE: Duration = Duration::from_secs(4);
const ONLINE: Duration = Duration::from_secs(15);
/// How often an iPhone that sees no computer looks for one, address by address.
const SEARCH: Duration = Duration::from_secs(20);
const PAIRING: Duration = Duration::from_secs(600);
const CONNECT: Duration = Duration::from_secs(4);
/// How long one side waits for the other's next message.
const PATIENCE: Duration = Duration::from_secs(120);
/// Replaced and removed files are put aside for this long, and up to this much, unless the person chose otherwise.
const KEEP_DAYS: u64 = 30;
const KEEP_MB: u64 = 500;
/// How long a computer that waits for word of a change is kept waiting before it is told "nothing yet".
const WATCH_WAIT: Duration = Duration::from_secs(10);
/// A change is told once the typing has paused this long, as a sync started here would wait.
const SETTLE: Duration = Duration::from_millis(1200);
/// How long a computer that waits for word is given to come and fetch a change, before it is taken to it.
const GRACE: Duration = Duration::from_secs(3);
/// Letters and digits that are hard to mistake for one another.
const CODE_LETTERS: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH: usize = 12;

#[derive(Clone, Serialize, Deserialize)]
struct Peer {
    id: String,
    name: String,
    /// The key the two computers share, as hex.
    key: String,
    #[serde(default)]
    address: String,
    #[serde(default)]
    synced: u64,
}

#[derive(Clone, Serialize, Deserialize)]
struct Share {
    id: String,
    name: String,
    path: String,
}

#[derive(Clone, Default, Serialize, Deserialize)]
struct Config {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    peers: Vec<Peer>,
    #[serde(default)]
    shares: Vec<Share>,
    /// For how many days, and up to how many megabytes, replaced files are kept. 0: the usual.
    #[serde(default)]
    keep_days: u64,
    #[serde(default)]
    keep_mb: u64,
}

struct Seen {
    name: String,
    address: String,
    at: Instant,
}

struct Pairing {
    code: String,
    until: Instant,
    misses: u32,
}

#[derive(Clone, Default)]
struct Progress {
    /// "idle", "syncing" or "error".
    state: String,
    message: String,
    notes: Vec<String>,
    synced: u64,
}

struct Services {
    stop: Arc<AtomicBool>,
    port: u16,
    discovery: bool,
    threads: Vec<std::thread::JoinHandle<()>>,
}

#[derive(Default)]
struct State {
    config: Config,
    seen: HashMap<String, Seen>,
    pairing: Option<Pairing>,
    /// Workspaces in the middle of a sync.
    busy: HashSet<String>,
    progress: HashMap<String, Progress>,
    /// When each workspace was last tried with each computer.
    tried: HashMap<(String, String), Instant>,
    /// Workspaces to sync soon, and from when.
    poked: HashMap<String, Instant>,
    services: Option<Services>,
    /// Goes up each time the connections are opened, so that what belonged to the ones before can tell.
    generation: u64,
    /// Goes up whenever something changes in a workspace here; see `Inner::stirred`.
    stir: u64,
    /// Of those changes, the ones each paired computer brought itself.
    stir_by: HashMap<String, u64>,
    stir_at: Option<Instant>,
    /// The paired computers that are waiting to be told of a change here, and when each last asked.
    watching: HashMap<String, Instant>,
    /// Workspaces whose request to sync soon is this computer's own to carry out,
    /// whoever is waiting: a first sync, or one that is tried again.
    urgent: HashSet<String>,
    /// Changes kept back a moment for a computer that waits for word of them, and until when.
    deferred: HashMap<(String, String), Instant>,
    flush: u64,
    /// Minutes east of UTC, for the names of conflict copies.
    zone: i32,
}

#[derive(Clone)]
pub struct Options {
    pub port: u16,
    pub discovery: bool,
    /// Sync by itself, without being asked.
    pub schedule: bool,
    /// How hard a pairing code is to guess: rounds of PBKDF2.
    pub rounds: u32,
    /// How long to wait for the window to save what is being typed.
    pub flush_wait: Duration,
    pub period: Duration,
    /// Wait at each paired computer for word of a change there, and fetch it
    /// when it comes. A change then reaches this device even when nothing can
    /// connect to it, which is how it often is for a phone.
    pub watch: bool,
    /// Given the settings each time they are saved, to keep a copy where the
    /// app being removed doesn't reach. `restore` takes that copy back.
    pub keep: Option<fn(&[u8])>,
}

impl Default for Options {
    fn default() -> Options {
        Options { port: PORT, discovery: true, schedule: true, rounds: 200_000, flush_wait: Duration::from_millis(1500), period: Duration::from_secs(30), watch: true, keep: None }
    }
}

type Emit = Box<dyn Fn(&str, Value) + Send + Sync>;

/// How a wait at another computer ended.
enum Watched {
    /// It answered, and told of changes for as long as the connection lasted.
    Heard,
    /// It answered, but its Comet is an older one that can't tell of changes.
    Deaf,
    Unreachable,
}

pub(crate) struct Inner {
    dir: PathBuf,
    /// Made anew each time the app starts: a count from before means nothing now.
    epoch: String,
    options: Options,
    emit: Emit,
    state: Mutex<State>,
    flushed: Mutex<u64>,
    flush_signal: Condvar,
}

/// While this lives, no other sync of the same workspace starts.
struct Held {
    inner: Arc<Inner>,
    share: String,
}

impl Drop for Held {
    fn drop(&mut self) {
        self.inner.lock().busy.remove(&self.share);
    }
}

#[derive(Clone)]
pub struct Engine(Arc<Inner>);

/// Two ways of writing the same folder ("C:\\Notes" and "C:/Notes/") are one folder.
fn same_folder(a: &str, b: &str) -> bool { Path::new(a) == Path::new(b) }

/// Names the sync never sends: other programs' own folders, and files still arriving.
pub fn never_synced(name: &str) -> bool { tree::ignored(name) }

/// A file name that Windows, Linux, macOS and phones all accept.
pub fn portable_name(name: &str) -> bool { tree::portable(name) }

/// A phone keeps an app's files in a folder of the app's own, and the system
/// may move that folder when the app is updated: the place a workspace was
/// shared from stops existing, while the workspace has only moved with
/// everything else. Called before `Engine::new`, this points every workspace
/// whose folder is gone, and which is found under the same folder name inside
/// `home`, at where it is now, and says how many it moved.
///
/// A workspace that is still where it was is never touched, and one that is
/// found nowhere is left as it was. The desktop app does not call this.
pub fn rehome(dir: &Path, home: &Path) -> usize {
    let file = dir.join("sync.json");
    if !file.is_file() { return 0; }
    let mut config: Config = session::load(&file);
    let mut moved = 0;
    for share in &mut config.shares {
        let old = Path::new(&share.path);
        if old.is_dir() { continue; }
        let Some(name) = old.file_name() else { continue };
        let now = home.join(name);
        if now.is_dir() {
            share.path = now.to_string_lossy().to_string();
            moved += 1;
        }
    }
    if moved > 0 { let _ = write_config(&file, &config); }
    moved
}

/// A phone loses everything an app had when the app is removed, or is installed
/// anew instead of over the old one. With the settings gone, this puts back the
/// copy that `Options::keep` was given, so that this is still the same device to
/// the computers it was paired with. The folders of its workspaces are made
/// again, empty: nothing is remembered of an earlier sync, so the next one
/// fetches the files and removes none. Settings that are there are left alone.
/// Called before `Engine::new`; true when the copy was put back.
pub fn restore(dir: &Path, home: &Path, kept: &[u8]) -> bool {
    let file = dir.join("sync.json");
    let here: Config = session::load(&file);
    if valid_id(&here.id) { return false; }
    let Ok(mut config) = serde_json::from_slice::<Config>(kept) else { return false; };
    if !valid_id(&config.id) { return false; }
    for share in &mut config.shares {
        let Some(name) = Path::new(&share.path).file_name() else { continue };
        let folder = home.join(name);
        let _ = std::fs::create_dir_all(&folder);
        share.path = folder.to_string_lossy().to_string();
    }
    write_config(&file, &config).is_ok()
}

/// The keys of the paired devices are in this file: it is for this person only.
fn write_config(file: &Path, config: &Config) -> Result<(), String> {
    session::store(file, config)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// Every other address of the home network this one is on.
fn neighbours(own: Ipv4Addr) -> impl Iterator<Item = Ipv4Addr> {
    let [a, b, c, d] = own.octets();
    (1..255).filter(move |last| *last != d).map(move |last| Ipv4Addr::new(a, b, c, last))
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|since| since.as_millis() as u64).unwrap_or(0)
}

fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn clean_name(name: &str) -> String {
    let name: String = name.chars().filter(|c| !c.is_control()).take(60).collect();
    name.trim().to_string()
}

fn host_name() -> String {
    let named = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).ok()
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok())
        .map(|name| clean_name(&name)).unwrap_or_default();
    if named.is_empty() { "My computer".into() } else { named }
}

/// The address this computer has on the network it uses to reach others.
fn own_address() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    // nothing is sent: connecting only asks the system which address it would use
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(address) if !address.is_unspecified() && !address.is_loopback() => Some(address),
        _ => None,
    }
}

/// Only computers on the same network: home and office ranges, and this computer itself.
fn nearby(address: &IpAddr) -> bool {
    match address {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local() || (v4.octets()[0] == 100 && (v4.octets()[1] & 0xc0) == 64),
        IpAddr::V6(v6) => v6.is_loopback() || (v6.segments()[0] & 0xffc0) == 0xfe80 || (v6.segments()[0] & 0xfe00) == 0xfc00 || v6.to_ipv4_mapped().is_some_and(|v4| nearby(&IpAddr::V4(v4))),
    }
}

fn normal_code(code: &str) -> String {
    code.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect()
}

fn socket_address(address: &str) -> Result<SocketAddr, String> {
    let address = address.trim();
    if address.is_empty() { return Err("Enter the other computer's address.".into()); }
    let with_port = if address.contains(':') { address.to_string() } else { format!("{address}:{PORT}") };
    let found = with_port.to_socket_addrs().ok().and_then(|mut all| all.find(|candidate| candidate.is_ipv4()));
    let found = found.ok_or_else(|| format!("\"{address}\" is not an address Comet can reach."))?;
    if !nearby(&found.ip()) { return Err("That address is not on your network. Comet syncs only between computers on the same network.".into()); }
    Ok(found)
}

fn open(address: &str) -> Result<TcpStream, String> {
    let stream = TcpStream::connect_timeout(&socket_address(address)?, CONNECT).map_err(|_| "offline".to_string())?;
    let _ = stream.set_read_timeout(Some(PATIENCE));
    let _ = stream.set_write_timeout(Some(PATIENCE));
    let _ = stream.set_nodelay(true);
    Ok(stream)
}

impl Inner {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn config_file(&self) -> PathBuf { self.dir.join("sync.json") }
    fn memory_file(&self, share: &str, peer: &str) -> PathBuf { self.dir.join("sync-state").join(format!("{share}-{peer}.json")) }
    fn cache_file(&self, share: &str) -> PathBuf { self.dir.join("sync-state").join(format!("{share}.cache.json")) }
    fn kept_root(&self) -> PathBuf { self.dir.join("sync-replaced") }

    /// For how many days and up to how many megabytes replaced files are kept.
    fn keeping(&self) -> (u64, u64) {
        let state = self.lock();
        let (days, mb) = (state.config.keep_days, state.config.keep_mb);
        (if days == 0 { KEEP_DAYS } else { days.min(365) }, if mb == 0 { KEEP_MB } else { mb.min(100_000) })
    }

    /// Forget what was put aside too long ago, or beyond what may be kept.
    fn prune_kept(&self) {
        let (days, mb) = self.keeping();
        tree::prune(&self.kept_root(), days, mb.saturating_mul(1024 * 1024));
    }

    /// Where one sync puts what it replaces or removes.
    fn kept_for(&self, share: &Share, stamp: &str) -> PathBuf {
        let name: String = tree::plain(&share.name).chars().take(40).collect();
        self.kept_root().join(format!("{} {}", name.trim(), &share.id[..8.min(share.id.len())])).join(stamp)
    }

    fn save(&self, config: &Config) {
        let _ = write_config(&self.config_file(), config);
        if let Some(keep) = self.options.keep {
            if let Ok(bytes) = serde_json::to_vec(config) { keep(&bytes); }
        }
    }

    fn tell(&self) {
        (self.emit)("lan-sync", self.status());
    }

    /// The date and time where the person is, for names.
    fn stamp(&self) -> String {
        let zone = self.lock().zone as i64;
        tree::stamp((now_ms() / 1000) as i64 + zone * 60)
    }

    fn status(&self) -> Value {
        let state = self.lock();
        let online = |id: &str| state.seen.get(id).is_some_and(|seen| seen.at.elapsed() < ONLINE);
        let peers: Vec<Value> = state.config.peers.iter().map(|peer| {
            let reachable = online(&peer.id);
            json!({ "id": peer.id, "name": peer.name, "online": reachable, "address": peer.address, "synced": peer.synced })
        }).collect();
        let mut found: Vec<Value> = state.seen.iter()
            .filter(|(id, seen)| seen.at.elapsed() < ONLINE && !state.config.peers.iter().any(|peer| &peer.id == *id))
            .map(|(id, seen)| json!({ "id": id, "name": seen.name, "address": seen.address })).collect();
        found.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
        let shares: Vec<Value> = state.config.shares.iter().map(|share| {
            let progress = state.progress.get(&share.id).cloned().unwrap_or_default();
            let shown = if state.busy.contains(&share.id) { "syncing" } else if progress.state.is_empty() { "idle" } else { progress.state.as_str() };
            json!({
                "id": share.id, "name": share.name, "path": share.path, "state": shown,
                "message": progress.message, "notes": progress.notes, "synced": progress.synced,
            })
        }).collect();
        let pairing = state.pairing.as_ref().filter(|pairing| pairing.until > Instant::now()).map(|pairing| {
            let code = &pairing.code;
            let shown = format!("{}-{}-{}", &code[..4], &code[4..8], &code[8..]);
            let seconds = pairing.until.saturating_duration_since(Instant::now()).as_secs();
            json!({ "code": shown, "seconds": seconds })
        });
        let running = state.services.is_some();
        let discovery = state.services.as_ref().is_some_and(|services| services.discovery);
        let port = state.services.as_ref().map(|services| services.port).unwrap_or(self.options.port);
        let address = own_address().map(|address| address.to_string()).unwrap_or_default();
        let replaced = self.kept_root().to_string_lossy().to_string();
        json!({
            "enabled": state.config.enabled,
            "running": running,
            "discovery": discovery,
            "id": state.config.id,
            "name": state.config.name,
            "address": address,
            "port": port,
            "peers": peers,
            "found": found,
            "shares": shares,
            "pairing": pairing,
            "replaced": replaced,
        })
    }

    // ---- services -------------------------------------------------------

    fn start(self: &Arc<Self>) {
        let mut state = self.lock();
        if state.services.is_some() { return; }
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, self.options.port)).or_else(|_| TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)));
        let Ok(listener) = listener else { return; };
        let port = listener.local_addr().map(|address| address.port()).unwrap_or(self.options.port);
        let _ = listener.set_nonblocking(true);
        let stop = Arc::new(AtomicBool::new(false));
        let mut threads = Vec::new();

        let (inner, flag) = (self.clone(), stop.clone());
        threads.push(std::thread::spawn(move || {
            let mut listener = Some(listener);
            let mut failures = 0u32;
            while !flag.load(Ordering::Relaxed) {
                let Some(open) = listener.as_ref() else {
                    // The system closed it. A phone does that to an app that is not in front; open it again.
                    match TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)) {
                        Ok(fresh) => { let _ = fresh.set_nonblocking(true); listener = Some(fresh); }
                        Err(_) => std::thread::sleep(Duration::from_millis(500)),
                    }
                    continue;
                };
                match open.accept() {
                    Ok((stream, from)) => {
                        failures = 0;
                        let inner = inner.clone();
                        std::thread::spawn(move || inner.answer(stream, from));
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => { failures = 0; std::thread::sleep(Duration::from_millis(120)); }
                    Err(_) => {
                        failures += 1;
                        if failures >= 3 { failures = 0; listener = None; } else { std::thread::sleep(Duration::from_millis(500)); }
                    }
                }
            }
        }));

        let socket = if self.options.discovery { UdpSocket::bind((Ipv4Addr::UNSPECIFIED, DISCOVERY_PORT)).ok() } else { None };
        let discovery = socket.is_some();
        if let Some(socket) = socket {
            let (inner, flag) = (self.clone(), stop.clone());
            threads.push(std::thread::spawn(move || inner.discover(socket, flag, port)));
        }
        if self.options.schedule {
            let (inner, flag) = (self.clone(), stop.clone());
            // not joined when stopping: it may be in the middle of a long sync
            std::thread::spawn(move || {
                while !flag.load(Ordering::Relaxed) {
                    std::thread::sleep(Duration::from_millis(700));
                    if !flag.load(Ordering::Relaxed) { inner.round(false); }
                }
            });
        }
        if self.options.watch {
            let (inner, flag) = (self.clone(), stop.clone());
            // One thread per paired computer waits there. They are not joined either: each ends by itself.
            std::thread::spawn(move || {
                let mut waiting: HashMap<String, Arc<AtomicBool>> = HashMap::new();
                while !flag.load(Ordering::Relaxed) {
                    let peers: Vec<String> = inner.lock().config.peers.iter().map(|peer| peer.id.clone()).collect();
                    waiting.retain(|_, alive| alive.load(Ordering::Relaxed));
                    for id in peers {
                        if waiting.contains_key(&id) { continue; }
                        let alive = Arc::new(AtomicBool::new(true));
                        waiting.insert(id.clone(), alive.clone());
                        let (inner, flag) = (inner.clone(), flag.clone());
                        std::thread::spawn(move || {
                            inner.watch(&id, &flag);
                            alive.store(false, Ordering::Relaxed);
                        });
                    }
                    std::thread::sleep(Duration::from_millis(1000));
                }
            });
        }
        state.generation += 1;
        state.services = Some(Services { stop, port, discovery, threads });
    }

    fn stop(&self) {
        let services = {
            let mut state = self.lock();
            state.seen.clear();
            state.watching.clear();
            state.deferred.clear();
            state.pairing = None;
            state.services.take()
        };
        if let Some(services) = services {
            services.stop.store(true, Ordering::Relaxed);
            for thread in services.threads { let _ = thread.join(); }
        }
    }

    fn discover(self: Arc<Self>, socket: UdpSocket, stop: Arc<AtomicBool>, port: u16) {
        let ready = |socket: &UdpSocket| {
            let _ = socket.set_broadcast(true);
            let _ = socket.set_read_timeout(Some(Duration::from_millis(800)));
        };
        ready(&socket);
        let mut socket = Some(socket);
        let mut failures = 0u32;
        let mut announced: Option<Instant> = None;
        let mut searched: Option<Instant> = None;
        let mut buffer = [0u8; 1024];
        while !stop.load(Ordering::Relaxed) {
            let Some(open) = socket.as_ref() else {
                // closed by the system, as the listener can be: open it again
                match UdpSocket::bind((Ipv4Addr::UNSPECIFIED, DISCOVERY_PORT)) {
                    Ok(fresh) => { ready(&fresh); socket = Some(fresh); }
                    Err(_) => std::thread::sleep(Duration::from_millis(800)),
                }
                continue;
            };
            if announced.is_none_or(|at| at.elapsed() >= ANNOUNCE) {
                self.announce(open, port);
                announced = Some(Instant::now());
                // An iPhone lets an app neither send nor hear a broadcast without a permission only
                // Apple gives, so a computer whose address changed would never be found again. While
                // none is in sight each address is asked by itself, which is allowed.
                if cfg!(target_os = "ios") && searched.is_none_or(|at| at.elapsed() >= SEARCH) && !self.in_sight() {
                    searched = Some(Instant::now());
                    // ponytail: the 254 addresses of a home network; a larger one needs its real mask
                    if let Some(own) = own_address() { self.greet(open, port, neighbours(own)); }
                }
            }
            match open.recv_from(&mut buffer) {
                Ok((length, from)) => {
                    failures = 0;
                    // whoever is new is answered at once: it may not hear what is said to everyone
                    if let (true, IpAddr::V4(newcomer)) = (self.heard(&buffer[..length], from), from.ip()) { self.greet(open, port, [newcomer]); }
                }
                Err(error) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => { failures = 0; }
                Err(_) => {
                    failures += 1;
                    if failures >= 3 { failures = 0; socket = None; } else { std::thread::sleep(Duration::from_millis(300)); }
                }
            }
        }
    }

    /// Say "I am here" to the network. Nothing private is in it: a name, and where to connect.
    fn announce(&self, socket: &UdpSocket, port: u16) {
        let known: Vec<String> = self.lock().config.peers.iter().map(|peer| peer.address.clone()).collect();
        let mut targets: Vec<Ipv4Addr> = vec![Ipv4Addr::BROADCAST];
        if let Some(own) = own_address() {
            let [a, b, c, _] = own.octets();
            targets.push(Ipv4Addr::new(a, b, c, 255));
        }
        // and straight to the computers already paired, for networks that drop broadcasts
        for address in known {
            if let Some(IpAddr::V4(v4)) = address.parse::<SocketAddr>().ok().map(|parsed| parsed.ip()) {
                if !targets.contains(&v4) { targets.push(v4); }
            }
        }
        self.greet(socket, port, targets);
    }

    fn greet(&self, socket: &UdpSocket, port: u16, targets: impl IntoIterator<Item = Ipv4Addr>) {
        let message = {
            let state = self.lock();
            json!({ "comet": "sync", "v": 1, "id": state.config.id, "name": state.config.name, "port": port }).to_string()
        };
        for target in targets { let _ = socket.send_to(message.as_bytes(), (target, DISCOVERY_PORT)); }
    }

    /// Is any paired device, or before there is one any device at all, on the network now?
    fn in_sight(&self) -> bool {
        let state = self.lock();
        state.seen.iter().any(|(id, seen)| seen.at.elapsed() < ONLINE && (state.config.peers.is_empty() || state.config.peers.iter().any(|peer| &peer.id == id)))
    }

    /// Another device said it is here. True when that is news.
    fn heard(&self, bytes: &[u8], from: SocketAddr) -> bool {
        if !nearby(&from.ip()) { return false; }
        let Ok(message) = serde_json::from_slice::<Value>(bytes) else { return false; };
        if message["comet"] != "sync" || message["v"] != 1 { return false; }
        let (Some(id), Some(port)) = (message["id"].as_str(), message["port"].as_u64()) else { return false; };
        if !valid_id(id) || port == 0 || port > 65535 { return false; }
        let name = clean_name(message["name"].as_str().unwrap_or(""));
        let address = SocketAddr::new(from.ip(), port as u16).to_string();
        let news = self.met(id, &name, &address, false);
        if news { self.tell(); }
        news
    }

    /// Remember that a computer is reachable. True when that is news.
    /// `proven`: it has shown it holds the shared key, so its name can be trusted.
    fn met(&self, id: &str, name: &str, address: &str, proven: bool) -> bool {
        let mut state = self.lock();
        if id == state.config.id { return false; }
        let news = !state.seen.get(id).is_some_and(|seen| seen.at.elapsed() < ONLINE && seen.address == address);
        state.seen.insert(id.to_string(), Seen { name: name.to_string(), address: address.to_string(), at: Instant::now() });
        let mut paired = false;
        let mut changed = false;
        if let Some(peer) = state.config.peers.iter_mut().find(|peer| peer.id == id) {
            paired = true;
            if peer.address != address || (proven && !name.is_empty() && peer.name != name) {
                peer.address = address.to_string();
                if proven && !name.is_empty() { peer.name = name.to_string(); }
                changed = true;
            }
        }
        if paired && news {
            // a paired computer has just appeared: sync with it now
            let shares: Vec<String> = state.config.shares.iter().map(|share| share.id.clone()).collect();
            for share in shares { state.tried.remove(&(share, id.to_string())); }
        }
        let config = state.config.clone();
        drop(state);
        if changed { self.save(&config); }
        news
    }

    // ---- the window ------------------------------------------------------

    /// Ask the window to save what is being typed, and wait a moment for it.
    fn ask_flush(&self) {
        if self.options.flush_wait.is_zero() { return; }
        let id = {
            let mut state = self.lock();
            state.flush += 1;
            state.flush
        };
        (self.emit)("lan-sync-flush", json!({ "id": id }));
        let deadline = Instant::now() + self.options.flush_wait;
        let mut done = self.flushed.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        while *done < id {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() { break; }
            done = self.flush_signal.wait_timeout(done, left).unwrap_or_else(|poisoned| poisoned.into_inner()).0;
        }
    }

    fn flushed(&self, id: u64) {
        let mut done = self.flushed.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if id > *done { *done = id; }
        self.flush_signal.notify_all();
    }

    /// Tell the window which files a sync changed here.
    fn changed(&self, share: &Share, paths: &[String], by: &str) {
        if paths.is_empty() { return; }
        // any other computer that waits for word hears of it; the one that brought it does not
        self.stirred(Some(by));
        let root = Path::new(&share.path);
        let full: Vec<String> = paths.iter().map(|rel| {
            let mut path = root.to_path_buf();
            for part in rel.split('/') { path.push(part); }
            path.to_string_lossy().to_string()
        }).collect();
        (self.emit)("lan-sync-changed", json!({ "vault": share.path, "paths": full }));
    }

    fn hold(self: &Arc<Self>, share: &str) -> Option<Held> {
        if !self.lock().busy.insert(share.to_string()) { return None; }
        Some(Held { inner: self.clone(), share: share.to_string() })
    }

    fn progress(&self, share: &str, state: &str, message: &str, notes: Option<Vec<String>>, synced: bool) {
        let mut all = self.lock();
        let progress = all.progress.entry(share.to_string()).or_default();
        progress.state = state.to_string();
        progress.message = message.to_string();
        if let Some(notes) = notes { progress.notes = notes; }
        if synced { progress.synced = now_ms(); }
    }

    // ---- syncing -----------------------------------------------------------

    /// Sync whatever is due. With `all`, everything that can be reached.
    fn round(self: &Arc<Self>, all: bool) -> usize {
        let jobs: Vec<(Share, Peer, String)> = {
            let mut state = self.lock();
            if !state.config.enabled { return 0; }
            let now = Instant::now();
            let mut jobs = Vec::new();
            let mut poked_done = Vec::new();
            for share in state.config.shares.clone() {
                // a workspace in the middle of a sync keeps its request for the next round
                if state.busy.contains(&share.id) { continue; }
                let poked = state.poked.get(&share.id).is_some_and(|from| *from <= now);
                if poked { poked_done.push(share.id.clone()); }
                for peer in state.config.peers.clone() {
                    let fresh = state.seen.get(&peer.id).filter(|seen| seen.at.elapsed() < ONLINE).map(|seen| seen.address.clone());
                    let wait = if fresh.is_some() { self.options.period } else { self.options.period * 4 };
                    let Some(address) = fresh.or_else(|| Some(peer.address.clone()).filter(|address| !address.is_empty())) else { continue; };
                    let key = (share.id.clone(), peer.id.clone());
                    let mut due = all || state.tried.get(&key).is_none_or(|at| at.elapsed() >= wait) || state.deferred.get(&key).is_some_and(|until| *until <= now);
                    if poked && !due {
                        // A computer that waits for word of changes is told of this one and comes for it
                        // itself; it may be one that can't be connected to. Only if it has not come after
                        // a moment is the change taken to it.
                        if !state.urgent.contains(&share.id) && Inner::watching(&state, &peer.id) { state.deferred.entry(key.clone()).or_insert(now + GRACE); } else { due = true; }
                    }
                    if !due { continue; }
                    state.deferred.remove(&key);
                    state.tried.insert(key, now);
                    jobs.push((share.clone(), peer, address));
                }
            }
            for share in poked_done { state.poked.remove(&share); state.urgent.remove(&share); }
            jobs
        };
        let count = jobs.len();
        for (share, peer, address) in jobs { self.run(&share, &peer, &address); }
        count
    }

    /// Sync this workspace again in a moment; this computer does it itself.
    fn poke(&self, share: &str, after: Duration) {
        let mut state = self.lock();
        state.poked.insert(share.to_string(), Instant::now() + after);
        state.urgent.insert(share.to_string());
    }

    // ---- telling the computers that wait for word ----------------------------
    //
    // A phone can connect to a computer, but a computer often can't connect to a
    // phone: the phone's system closes what an app listens on whenever the app
    // is not in front. So a device also waits at each computer it is paired
    // with ("watch"), on a connection it opened itself, and is told there when
    // a workspace changes. It then syncs as it would have anyway.

    /// Something changed in a workspace here. `by`: the paired computer whose
    /// own sync brought the change, which need not be told of it.
    fn stirred(&self, by: Option<&str>) {
        let mut state = self.lock();
        state.stir += 1;
        state.stir_at = Some(Instant::now());
        if let Some(by) = by { *state.stir_by.entry(by.to_string()).or_insert(0) += 1; }
    }

    /// What a waiting computer is told. It is different from the last time
    /// whenever there is something for that computer to fetch.
    fn token_for(&self, state: &State, peer: &str) -> String {
        format!("{}-{}", self.epoch, state.stir.saturating_sub(state.stir_by.get(peer).copied().unwrap_or(0)))
    }

    /// Is this paired computer waiting here for word of a change?
    fn watching(state: &State, peer: &str) -> bool {
        state.watching.get(peer).is_some_and(|at| at.elapsed() < WATCH_WAIT + Duration::from_secs(3))
    }

    /// A paired computer has just answered, so it is on the network, at this
    /// address. True when it was not known to be.
    fn reached(&self, id: &str, name: &str, address: &str) -> bool {
        let mut state = self.lock();
        let news = !state.seen.get(id).is_some_and(|seen| seen.at.elapsed() < ONLINE);
        state.seen.insert(id.to_string(), Seen { name: name.to_string(), address: address.to_string(), at: Instant::now() });
        news
    }

    /// Sync every workspace with this computer at the next round.
    fn due(&self, peer: &str) {
        self.lock().tried.retain(|(_, with), _| with != peer);
    }

    /// Wait at one paired computer for word of changes, for as long as it stays paired.
    fn watch(self: &Arc<Self>, id: &str, stop: &AtomicBool) {
        let mut token = String::new();
        let mut pause = Duration::from_secs(2);
        while !stop.load(Ordering::Relaxed) {
            let target = {
                let state = self.lock();
                let Some(peer) = state.config.peers.iter().find(|peer| peer.id == id).cloned() else { return; };
                let fresh = state.seen.get(id).filter(|seen| seen.at.elapsed() < ONLINE).map(|seen| seen.address.clone());
                fresh.or_else(|| Some(peer.address.clone()).filter(|address| !address.is_empty())).map(|address| (peer, address))
            };
            let outcome = match target {
                Some((peer, address)) => self.watch_at(&peer, &address, &mut token, stop),
                None => Watched::Unreachable,
            };
            pause = match outcome {
                Watched::Heard => Duration::from_secs(2),
                // An older Comet can't tell of its changes: look for them every so often instead.
                Watched::Deaf => { self.due(id); Duration::from_secs(10) }
                Watched::Unreachable => (pause * 2).min(Duration::from_secs(20)),
            };
            let until = Instant::now() + pause;
            while Instant::now() < until && !stop.load(Ordering::Relaxed) { std::thread::sleep(Duration::from_millis(200)); }
        }
    }

    fn watch_at(self: &Arc<Self>, peer: &Peer, address: &str, token: &mut String, stop: &AtomicBool) -> Watched {
        let Ok(mut channel) = self.connect(peer, address) else { return Watched::Unreachable; };
        // an answer comes at least every WATCH_WAIT; silence for longer means the connection is gone
        channel.patience(WATCH_WAIT + Duration::from_secs(8));
        let mut heard = false;
        while !stop.load(Ordering::Relaxed) {
            let Ok((reply, _)) = channel.ask(&json!({ "op": "watch", "since": token.as_str() }), &[]) else { break; };
            if reply["ok"] != true { return if heard { Watched::Heard } else { Watched::Deaf }; }
            heard = true;
            let news = self.reached(&peer.id, &peer.name, address);
            let now = reply["token"].as_str().unwrap_or("").to_string();
            // The first answer ever is always news: whatever changed there before this device began
            // to wait is fetched now. After that, the same answer means nothing has changed since.
            let changed = now != *token;
            *token = now;
            // it has just appeared, or something changed there: sync with it now
            if news || changed { self.due(&peer.id); }
            if news { self.tell(); }
        }
        if heard { Watched::Heard } else { Watched::Unreachable }
    }

    fn run(self: &Arc<Self>, share: &Share, peer: &Peer, address: &str) {
        let Some(held) = self.hold(&share.id) else { return; };
        self.tell();
        let result = self.sync(share, peer, address);
        drop(held);
        // it answered: it is on the network, whether or not it announces itself
        if result.is_ok() { self.reached(&peer.id, &peer.name, address); }
        match result {
            Ok(outcome) if outcome.busy => {
                // both started at once: the two wait different times, so one goes first
                let mine = self.lock().config.id.clone();
                self.poke(&share.id, Duration::from_millis(if mine < peer.id { 1500 } else { 4000 }));
            }
            Ok(outcome) if outcome.absent => {
                self.progress(&share.id, "idle", &format!("{} doesn't have this workspace yet.", peer.name), Some(Vec::new()), false);
            }
            Ok(outcome) => {
                let stamp = now_ms();
                let config = {
                    let mut state = self.lock();
                    if let Some(known) = state.config.peers.iter_mut().find(|known| known.id == peer.id) { known.synced = stamp; }
                    state.config.clone()
                };
                self.save(&config);
                self.progress(&share.id, "idle", "", Some(outcome.notes.clone()), true);
                self.changed(share, &outcome.changed, &peer.id);
            }
            Err(message) if message == "offline" => {
                let (was_error, comes_itself) = {
                    let state = self.lock();
                    (state.progress.get(&share.id).is_some_and(|progress| progress.state == "error"), Inner::watching(&state, &peer.id))
                };
                // a device that can't be connected to but waits here for word is not being waited for
                if !was_error && !comes_itself { self.progress(&share.id, "idle", &format!("Waiting for {}.", peer.name), None, false); }
            }
            Err(message) => self.progress(&share.id, "error", &message, None, false),
        }
        self.tell();
    }

    /// Connect to a paired computer and prove, both ways, that the key is shared.
    fn connect(&self, peer: &Peer, address: &str) -> Result<Channel, String> {
        let key = crypto::unhex32(&peer.key).ok_or("This computer's record of the other one is damaged. Pair them again.")?;
        let mut stream = open(address)?;
        let (id, name, port) = {
            let state = self.lock();
            (state.config.id.clone(), state.config.name.clone(), state.services.as_ref().map(|services| services.port).unwrap_or(0))
        };
        let nonce: [u8; 32] = crypto::random()?;
        wire::write_greeting(&mut stream, &json!({ "comet": "sync", "v": 1, "kind": "sync", "from": id, "name": name, "port": port, "nonce": crypto::hex(&nonce) }))?;
        let welcome = wire::read_greeting(&mut stream)?;
        if welcome["ok"] != true {
            return Err(match welcome["reason"].as_str() {
                Some("unknown") => format!("{} no longer has this computer paired. Pair them again.", peer.name),
                Some("version") => "The other computer runs a version of Comet that syncs differently. Update Comet on both.".to_string(),
                _ => "The other computer refused to sync.".to_string(),
            });
        }
        let theirs = welcome["nonce"].as_str().and_then(crypto::unhex32).ok_or("The other computer is not speaking Comet's sync.")?;
        Ok(Channel::client(stream, &wire::session_key(&key, &nonce, &theirs)))
    }

    fn sync(self: &Arc<Self>, share: &Share, peer: &Peer, address: &str) -> Result<session::Outcome, String> {
        self.ask_flush();
        let mut channel = self.connect(peer, address)?;
        let stamp = self.stamp();
        let mine = self.lock().config.name.clone();
        self.prune_kept();
        let kept = self.kept_for(share, &stamp);
        let memory = self.memory_file(&share.id, &peer.id);
        let cache = self.cache_file(&share.id);
        let job = session::Job { root: Path::new(&share.path), share: &share.id, kept: &kept, mine: &mine, theirs: &peer.name, memory: &memory, cache: &cache, stamp: &stamp };
        session::drive(&mut channel, &job)
    }

    // ---- pairing -----------------------------------------------------------

    fn pair_start(&self) -> Result<String, String> {
        let bytes: [u8; CODE_LENGTH] = crypto::random()?;
        let code: String = bytes.iter().map(|byte| CODE_LETTERS[(byte & 31) as usize] as char).collect();
        let mut state = self.lock();
        if state.services.is_none() { return Err("Turn sync on first.".into()); }
        state.pairing = Some(Pairing { code: code.clone(), until: Instant::now() + PAIRING, misses: 0 });
        Ok(code)
    }

    fn pair(self: &Arc<Self>, address: &str, code: &str) -> Result<String, String> {
        let code = normal_code(code);
        if code.len() != CODE_LENGTH { return Err("The code has 12 letters and digits.".into()); }
        let mut stream = open(address).map_err(|why| if why == "offline" { "Comet couldn't reach that computer. Check that Comet is open there with sync turned on, and that both are on the same network.".to_string() } else { why })?;
        let peer_address = stream.peer_addr().map(|address| address.ip()).map_err(|error| error.to_string())?;
        let (id, name, port) = {
            let state = self.lock();
            (state.config.id.clone(), state.config.name.clone(), state.services.as_ref().map(|services| services.port).unwrap_or(0))
        };
        let nonce: [u8; 32] = crypto::random()?;
        wire::write_greeting(&mut stream, &json!({ "comet": "sync", "v": 1, "kind": "pair", "from": id, "port": port, "nonce": crypto::hex(&nonce) }))?;
        let welcome = wire::read_greeting(&mut stream)?;
        if welcome["ok"] != true {
            return Err(match welcome["reason"].as_str() {
                Some("nopair") => "That computer isn't showing a code right now. Choose \"Show a code\" there first.".to_string(),
                Some("version") => "The other computer runs a version of Comet that syncs differently. Update Comet on both.".to_string(),
                _ => "The other computer refused to pair.".to_string(),
            });
        }
        let theirs = welcome["nonce"].as_str().and_then(crypto::unhex32).ok_or("The other computer is not speaking Comet's sync.")?;
        let their_id = welcome["id"].as_str().filter(|id| valid_id(id)).ok_or("The other computer is not speaking Comet's sync.")?.to_string();
        let their_port = welcome["port"].as_u64().filter(|port| *port > 0 && *port < 65536).unwrap_or(PORT as u64) as u16;
        if their_id == id { return Err("That is this computer.".into()); }
        let mut salt = [0u8; 64];
        salt[..32].copy_from_slice(&nonce);
        salt[32..].copy_from_slice(&theirs);
        let session = wire::session_key(&crypto::pbkdf2(code.as_bytes(), &salt, self.options.rounds), &nonce, &theirs);
        let mut channel = Channel::client(stream, &session);
        let secret: [u8; 32] = crypto::random()?;
        let wrong = "That code didn't match. Check it and try again.";
        let (reply, _) = channel.ask(&json!({ "op": "pair", "id": id, "name": name, "secret": crypto::hex(&secret) }), &[]).map_err(|_| wrong.to_string())?;
        if reply["ok"] != true { return Err(wrong.into()); }
        let their_secret = reply["secret"].as_str().and_then(crypto::unhex32).ok_or(wrong)?;
        let their_name = clean_name(reply["name"].as_str().unwrap_or(""));
        let their_name = if their_name.is_empty() { "Another computer".to_string() } else { their_name };
        let address = SocketAddr::new(peer_address, their_port).to_string();
        self.paired(&their_id, &their_name, &serve::peer_key(&session, &secret, &their_secret), &address);
        Ok(their_name)
    }

    /// Remember a computer that has just been paired, and sync with it.
    fn paired(&self, id: &str, name: &str, key: &[u8; 32], address: &str) {
        let config = {
            let mut state = self.lock();
            state.config.peers.retain(|peer| peer.id != id);
            state.config.peers.push(Peer { id: id.to_string(), name: name.to_string(), key: crypto::hex(key), address: address.to_string(), synced: 0 });
            state.seen.insert(id.to_string(), Seen { name: name.to_string(), address: address.to_string(), at: Instant::now() });
            state.pairing = None;
            let shares: Vec<String> = state.config.shares.iter().map(|share| share.id.clone()).collect();
            for share in shares { state.tried.remove(&(share, id.to_string())); }
            state.config.clone()
        };
        self.save(&config);
        self.tell();
    }

    fn forget(&self, id: &str) {
        let config = {
            let mut state = self.lock();
            state.config.peers.retain(|peer| peer.id != id);
            state.tried.retain(|key, _| key.1 != id);
            state.config.clone()
        };
        for share in &config.shares { let _ = std::fs::remove_file(self.memory_file(&share.id, id)); }
        self.save(&config);
        self.tell();
    }

    // ---- workspaces --------------------------------------------------------

    fn share_of(&self, path: &str) -> Option<Share> {
        self.lock().config.shares.iter().find(|share| same_folder(&share.path, path)).cloned()
    }

    fn add_share(&self, id: &str, name: &str, path: &str) -> Result<(), String> {
        let folder = Path::new(path);
        if !folder.is_absolute() || !folder.is_dir() { return Err("That workspace folder can't be found on this computer.".into()); }
        let config = {
            let mut state = self.lock();
            if let Some(existing) = state.config.shares.iter().find(|share| share.id == id) {
                return Err(format!("This workspace is already on this computer, in {}.", existing.path));
            }
            if state.config.shares.iter().any(|share| same_folder(&share.path, path)) { return Err("That folder already syncs as another workspace.".into()); }
            let inside = |a: &str, b: &str| Path::new(a).starts_with(Path::new(b));
            if state.config.shares.iter().any(|share| inside(path, &share.path) || inside(&share.path, path)) {
                return Err("That folder is inside another synced workspace, or holds one. Each synced workspace needs a folder of its own.".into());
            }
            state.config.shares.push(Share { id: id.to_string(), name: name.to_string(), path: path.to_string() });
            state.poked.insert(id.to_string(), Instant::now());
            state.urgent.insert(id.to_string());
            state.config.clone()
        };
        self.save(&config);
        self.tell();
        Ok(())
    }

    fn share(&self, path: &str, on: bool) -> Result<(), String> {
        if on {
            if self.share_of(path).is_some() { return Ok(()); }
            let id: [u8; 16] = crypto::random()?;
            let name = clean_name(&Path::new(path).file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default());
            return self.add_share(&crypto::hex(&id), if name.is_empty() { "Workspace" } else { &name }, path);
        }
        let (config, removed) = {
            let mut state = self.lock();
            let removed: Vec<Share> = state.config.shares.iter().filter(|share| same_folder(&share.path, path)).cloned().collect();
            state.config.shares.retain(|share| !same_folder(&share.path, path));
            for share in &removed { state.progress.remove(&share.id); state.poked.remove(&share.id); }
            state.tried.retain(|key, _| !removed.iter().any(|share| share.id == key.0));
            (state.config.clone(), removed)
        };
        // what the computers agreed on is forgotten: sharing again starts by comparing, never by removing
        for share in &removed {
            let _ = std::fs::remove_file(self.cache_file(&share.id));
            for peer in &config.peers { let _ = std::fs::remove_file(self.memory_file(&share.id, &peer.id)); }
        }
        self.save(&config);
        self.tell();
        Ok(())
    }

    /// The workspaces a paired computer syncs.
    fn remote_shares(self: &Arc<Self>, peer_id: &str) -> Result<Value, String> {
        let (peer, address, mine) = {
            let state = self.lock();
            let peer = state.config.peers.iter().find(|peer| peer.id == peer_id).cloned().ok_or("That computer is not paired.")?;
            let address = state.seen.get(peer_id).filter(|seen| seen.at.elapsed() < ONLINE).map(|seen| seen.address.clone()).unwrap_or_else(|| peer.address.clone());
            let mine: Vec<Share> = state.config.shares.clone();
            (peer, address, mine)
        };
        let mut channel = self.connect(&peer, &address).map_err(|why| if why == "offline" { format!("Comet couldn't reach {}. Check that Comet is open there with sync turned on.", peer.name) } else { why })?;
        let (reply, _) = channel.ask(&json!({ "op": "shares" }), &[])?;
        let list: Vec<Value> = reply["shares"].as_array().cloned().unwrap_or_default().into_iter().filter_map(|item| {
            let id = item["id"].as_str().filter(|id| valid_id(id))?;
            let name = clean_name(item["name"].as_str().unwrap_or(""));
            let here = mine.iter().find(|share| share.id == id).map(|share| share.path.clone());
            let name = if name.is_empty() { "Workspace".to_string() } else { name };
            Some(json!({ "id": id, "name": name, "here": here }))
        }).collect();
        Ok(json!(list))
    }

    /// Start keeping, on this computer, a workspace another computer syncs.
    /// `merge`: `folder` is the workspace itself; otherwise a new folder is made inside it.
    fn join(&self, share: &str, name: &str, folder: &str, merge: bool) -> Result<String, String> {
        if !valid_id(share) { return Err("That workspace can't be found on the other computer.".into()); }
        let name = clean_name(name);
        let base = Path::new(folder);
        if !base.is_absolute() || !base.is_dir() { return Err("Choose a folder on this computer.".into()); }
        let target = if merge { base.to_path_buf() } else {
            let safe = tree::plain(&name);
            let target = base.join(if tree::portable(&safe) { safe } else { "Workspace".to_string() });
            if target.exists() {
                let empty = target.is_dir() && std::fs::read_dir(&target).map(|mut items| items.next().is_none()).unwrap_or(false);
                if !empty { return Err(format!("There is already something called \"{}\" in that folder. Choose another place.", target.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default())); }
            } else {
                std::fs::create_dir(&target).map_err(|error| format!("Couldn't make the folder: {error}"))?;
            }
            target
        };
        let path = target.to_string_lossy().to_string();
        self.add_share(share, if name.is_empty() { "Workspace" } else { &name }, &path)?;
        Ok(path)
    }
}

impl Engine {
    /// `dir` holds this computer's sync settings. `emit` tells the window things.
    pub fn new(dir: PathBuf, options: Options, emit: Emit) -> Engine {
        let mut config: Config = session::load(&dir.join("sync.json"));
        if !valid_id(&config.id) {
            config.id = crypto::random::<16>().map(|bytes| crypto::hex(&bytes)).unwrap_or_default();
        }
        if clean_name(&config.name).is_empty() { config.name = host_name(); }
        config.peers.retain(|peer| valid_id(&peer.id) && crypto::unhex32(&peer.key).is_some());
        config.shares.retain(|share| valid_id(&share.id));
        let enabled = config.enabled && valid_id(&config.id);
        let epoch = crypto::random::<8>().map(|bytes| crypto::hex(&bytes)).unwrap_or_else(|_| now_ms().to_string());
        let inner = Arc::new(Inner { dir, epoch, options, emit, state: Mutex::new(State { config: config.clone(), ..State::default() }), flushed: Mutex::new(0), flush_signal: Condvar::new() });
        // also when nothing is new: settings from before there was a copy get one now
        if valid_id(&config.id) && (enabled || !config.peers.is_empty()) { inner.save(&config); }
        if enabled { inner.start(); }
        Engine(inner)
    }

    pub fn status(&self) -> Value { self.0.status() }

    pub fn set_enabled(&self, on: bool) -> Result<(), String> {
        let config = {
            let mut state = self.0.lock();
            if !valid_id(&state.config.id) { return Err("This computer could not make the random numbers that keep the sync private.".into()); }
            state.config.enabled = on;
            state.config.clone()
        };
        self.0.save(&config);
        if on {
            self.0.start();
            if self.0.lock().services.is_none() { return Err("Comet couldn't open a connection for other computers. Another program may be using it, or a firewall may be blocking Comet.".into()); }
        } else {
            self.0.stop();
        }
        self.0.tell();
        Ok(())
    }

    pub fn set_name(&self, name: &str) -> Result<(), String> {
        let name = clean_name(name);
        if name.is_empty() { return Err("Give this computer a name.".into()); }
        let config = {
            let mut state = self.0.lock();
            state.config.name = name;
            state.config.clone()
        };
        self.0.save(&config);
        self.0.tell();
        Ok(())
    }

    pub fn set_zone(&self, minutes: i32) { self.0.lock().zone = minutes.clamp(-14 * 60, 14 * 60); }
    pub fn pair_start(&self) -> Result<String, String> { let code = self.0.pair_start()?; self.0.tell(); Ok(code) }
    pub fn pair_stop(&self) { self.0.lock().pairing = None; self.0.tell(); }
    pub fn pair(&self, address: &str, code: &str) -> Result<String, String> { self.0.pair(address, code) }
    pub fn forget(&self, id: &str) { self.0.forget(id) }
    pub fn share(&self, path: &str, on: bool) -> Result<(), String> { self.0.share(path, on) }
    pub fn remote_shares(&self, peer: &str) -> Result<Value, String> { self.0.remote_shares(peer) }
    pub fn join(&self, share: &str, name: &str, folder: &str, merge: bool) -> Result<String, String> { self.0.join(share, name, folder, merge) }
    pub fn flushed(&self, id: u64) { self.0.flushed(id) }
    pub fn replaced_folder(&self) -> PathBuf { self.0.kept_root() }

    /// What is put aside now and for how long it stays: `{ bytes, files, days, megabytes, folder }`.
    pub fn replaced(&self) -> Value {
        let (days, megabytes) = self.0.keeping();
        let (bytes, files) = tree::weight(&self.0.kept_root());
        json!({ "bytes": bytes, "files": files, "days": days, "megabytes": megabytes, "folder": self.0.kept_root().to_string_lossy() })
    }

    /// Choose for how long and up to how much replaced files are kept; what is beyond that goes now.
    pub fn set_replaced(&self, days: u64, megabytes: u64) -> Value {
        let config = {
            let mut state = self.0.lock();
            state.config.keep_days = days.clamp(1, 365);
            state.config.keep_mb = megabytes.clamp(1, 100_000);
            state.config.clone()
        };
        self.0.save(&config);
        self.0.prune_kept();
        self.replaced()
    }

    /// Destroy every replaced file that was put aside.
    pub fn clear_replaced(&self) -> Result<Value, String> {
        tree::forget_kept(&self.0.kept_root())?;
        Ok(self.replaced())
    }

    /// A file of this workspace was saved: sync it soon.
    pub fn poke(&self, path: &str) {
        if let Some(share) = self.0.share_of(path) {
            self.0.lock().poked.insert(share.id.clone(), Instant::now() + SETTLE);
            self.0.stirred(None);
        }
    }

    /// The app is in front of the person again. A phone stops an app that is
    /// not in front and may close its connections meanwhile, so they are
    /// opened anew, and everything is synced now instead of when its turn comes.
    pub fn wake(&self) {
        let pairing = {
            let mut state = self.0.lock();
            if !state.config.enabled { return; }
            // a code being shown stays good
            state.pairing.take()
        };
        self.0.stop();
        self.0.start();
        {
            let mut state = self.0.lock();
            state.pairing = pairing;
            state.tried.clear();
        }
        self.0.tell();
    }

    /// Sync everything that can be reached, now. Returns when it is done.
    pub fn sync_now(&self) -> usize { self.0.round(true) }
}

#[cfg(test)]
mod tests;
