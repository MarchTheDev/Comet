//! One sync of one workspace with one other computer, seen from the computer
//! that started it. It compares, then asks the other side for one small thing
//! at a time; the other side (serve.rs) checks each of them again for itself.

use super::crypto;
use super::plan::{self, Base, Folder, Step};
use super::tree::{self, Cache, Entry, Scan};
use super::wire::{Channel, PIECE};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::Path;

pub struct Job<'a> {
    pub root: &'a Path,
    pub share: &'a str,
    /// Where replaced and removed files of this sync are put.
    pub kept: &'a Path,
    /// The names of the two computers, for the names of conflict copies.
    pub mine: &'a str,
    pub theirs: &'a str,
    /// What the two computers agreed on last time.
    pub memory: &'a Path,
    pub cache: &'a Path,
    /// The date and time, for the names of conflict copies.
    pub stamp: &'a str,
}

#[derive(Default, Debug)]
pub struct Outcome {
    /// The other computer does not have this workspace.
    pub absent: bool,
    /// The other computer is in the middle of a sync of this workspace.
    pub busy: bool,
    pub pulled: usize,
    pub pushed: usize,
    pub removed: usize,
    pub clashes: usize,
    /// What was left alone, in words for the person.
    pub notes: Vec<String>,
    /// Paths that changed on this computer.
    pub changed: Vec<String>,
}

pub fn load<T: DeserializeOwned + Default>(path: &Path) -> T {
    std::fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

/// Written beside, then renamed: never half a file.
pub fn store<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|error| error.to_string())?;
    if let Some(parent) = path.parent() { std::fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
    let part = path.with_extension("part");
    // on the disk before it takes the old one's place: a device switched off right after keeps one of the two
    std::fs::File::create(&part).and_then(|mut file| { file.write_all(&bytes)?; file.sync_all() }).map_err(|error| error.to_string())?;
    std::fs::rename(&part, path).map_err(|error| error.to_string())
}

/// Send a file in pieces. The last message says whether what went out is the
/// content that was promised; false when the file changed or couldn't be read.
pub fn send_file(channel: &mut Channel, path: &Path, hash: &str) -> Result<bool, String> {
    let mut hasher = Sha256::new();
    let mut good = true;
    match std::fs::File::open(path) {
        Err(_) => good = false,
        Ok(mut file) => {
            let mut buffer = vec![0u8; PIECE];
            loop {
                let mut filled = 0;
                while filled < buffer.len() {
                    match file.read(&mut buffer[filled..]) {
                        Ok(0) => break,
                        Ok(read) => filled += read,
                        Err(_) => { good = false; break; }
                    }
                }
                if filled == 0 || !good { break; }
                hasher.update(&buffer[..filled]);
                channel.send(&json!({ "more": true }), &buffer[..filled])?;
                if filled < buffer.len() { break; }
            }
        }
    }
    good = good && crypto::hex(&hasher.finalize()) == hash;
    channel.send(&json!({ "more": false, "ok": good }), &[])?;
    Ok(good)
}

/// Receive a file sent by `send_file` into `part`. Every piece is read off
/// the wire whatever happens to the file, so the conversation stays in step.
pub fn receive_file(channel: &mut Channel, part: Option<&Path>, hash: &str) -> Result<bool, String> {
    let mut file = part.and_then(|path| std::fs::File::create(path).ok());
    let mut good = file.is_some();
    let mut hasher = Sha256::new();
    loop {
        let (head, data) = channel.recv()?;
        if head["more"] != true {
            good = good && head["ok"] == true;
            break;
        }
        hasher.update(&data);
        if let Some(open) = file.as_mut() {
            if open.write_all(&data).is_err() { good = false; file = None; }
        }
    }
    if let Some(open) = file.as_mut() {
        if open.flush().is_err() || open.sync_all().is_err() { good = false; }
    }
    drop(file);
    good = good && crypto::hex(&hasher.finalize()) == hash;
    if !good { if let Some(path) = part { let _ = std::fs::remove_file(path); } }
    Ok(good)
}

struct Driver<'a, 'b> {
    channel: &'a mut Channel,
    job: &'a Job<'b>,
    cache: Cache,
    outcome: Outcome,
}

impl Driver<'_, '_> {
    fn note(&mut self, path: &str, why: &str) {
        if self.outcome.notes.len() < 200 { self.outcome.notes.push(format!("{path}: {why}")); }
    }

    /// Bring `theirs` from the other computer to `to` here. `expected` is
    /// what is at `to` now; the file is left alone if that is no longer so.
    fn pull(&mut self, from: &str, theirs: &Entry, to: &str, expected: Option<&Entry>) -> Result<Option<Entry>, String> {
        let (reply, _) = self.channel.ask(&json!({ "op": "get", "path": from }), &[])?;
        if reply["ok"] != true {
            self.note(from, "it changed on the other computer during the sync; it will be synced next time");
            return Ok(None);
        }
        // the pieces are on their way: they are read even if they can't be saved
        let target = tree::resolve(self.job.root, to);
        let part = target.as_ref().ok().and_then(|target| tree::part_for(target).ok());
        let good = receive_file(self.channel, part.as_deref(), &theirs.hash)?;
        let (target, part) = match (target, part) {
            (Ok(target), Some(part)) => (target, part),
            (Err(why), _) => { self.note(to, &why); return Ok(None); }
            (Ok(_), None) => { self.note(to, "its folder couldn't be made on this computer"); return Ok(None); }
        };
        if !good {
            self.note(from, "it didn't arrive whole; it will be synced next time");
            return Ok(None);
        }
        if !tree::unchanged(&target, expected) {
            let _ = std::fs::remove_file(&part);
            self.note(to, "it changed on this computer during the sync; it will be synced next time");
            return Ok(None);
        }
        if expected.is_some() {
            if let Err(why) = tree::keep(self.job.kept, to, &target) {
                let _ = std::fs::remove_file(&part);
                self.note(to, &why);
                return Ok(None);
            }
        }
        if let Err(why) = tree::install(&part, &target, theirs.mtime) {
            let _ = std::fs::remove_file(&part);
            self.note(to, &why);
            return Ok(None);
        }
        let Some(entry) = tree::entry_of(&target, &theirs.hash) else { return Ok(None); };
        self.cache.insert(to.to_string(), (entry.size, entry.mtime, entry.hash.clone()));
        self.outcome.changed.push(to.to_string());
        // The other computer is told that its file has arrived here, so it remembers that too if
        // the sync breaks off before the end. An older Comet does not know this and says so.
        if from == to { let _ = self.channel.ask(&json!({ "op": "have", "path": to, "hash": theirs.hash }), &[])?; }
        Ok(Some(entry))
    }

    /// Send the file at `from` here to `to` on the other computer.
    fn push(&mut self, from: &str, mine: &Entry, to: &str) -> Result<bool, String> {
        let path = match tree::resolve(self.job.root, from) {
            Ok(path) => path,
            Err(why) => { self.note(from, &why); return Ok(false); }
        };
        if !tree::unchanged(&path, Some(mine)) {
            self.note(from, "it changed on this computer during the sync; it will be synced next time");
            return Ok(false);
        }
        self.channel.send(&json!({ "op": "put", "path": to, "hash": mine.hash, "mtime": mine.mtime }), &[])?;
        let sent = send_file(self.channel, &path, &mine.hash)?;
        let (reply, _) = self.channel.recv()?;
        if !sent {
            self.note(from, "it changed on this computer during the sync; it will be synced next time");
            return Ok(false);
        }
        if reply["ok"] != true {
            let why = reply["reason"].as_str().unwrap_or("the other computer couldn't save it").to_string();
            self.note(to, &why);
            return Ok(false);
        }
        Ok(true)
    }

    fn drop_local(&mut self, path: &str, mine: &Entry) -> bool {
        let target = match tree::resolve(self.job.root, path) {
            Ok(target) => target,
            Err(why) => { self.note(path, &why); return false; }
        };
        if !tree::unchanged(&target, Some(mine)) {
            self.note(path, "it changed on this computer during the sync; it was not removed");
            return false;
        }
        if let Err(why) = tree::keep(self.job.kept, path, &target) {
            self.note(path, &why);
            return false;
        }
        self.cache.remove(path);
        self.outcome.changed.push(path.to_string());
        true
    }

    fn drop_remote(&mut self, path: &str) -> Result<bool, String> {
        let (reply, _) = self.channel.ask(&json!({ "op": "delete", "path": path }), &[])?;
        if reply["ok"] != true {
            let why = reply["reason"].as_str().unwrap_or("the other computer couldn't remove it").to_string();
            self.note(path, &why);
        }
        Ok(reply["ok"] == true)
    }
}

/// Run one sync over a channel that is already open and sealed.
/// What a sync has settled so far: what both computers hold alike now, and
/// which paths that was decided for.
#[derive(Default)]
struct Settled {
    next: Base,
    touched: Vec<String>,
}

/// What is remembered of a sync that broke off: what was agreed before it,
/// with every file that did cross as it is now on both computers.
fn remembered(base: &Base, settled: &Settled) -> Base {
    let mut partial = base.clone();
    for path in &settled.touched {
        match settled.next.get(path) {
            Some(hash) => { partial.insert(path.clone(), hash.clone()); }
            None => { partial.remove(path); }
        }
    }
    partial
}

pub fn drive(channel: &mut Channel, job: &Job) -> Result<Outcome, String> {
    let before: Base = load(job.memory);
    let mut base = before.clone();
    let mut settled = Settled::default();
    let result = drive_on(channel, job, &mut base, &mut settled);
    if result.is_err() {
        // A sync that breaks off half way (a phone put aside, a network that drops) has still
        // carried some files across. Forgetting that would make the next change to one of them
        // look like a change on both computers, and a conflict copy would be made of it.
        let partial = remembered(&base, &settled);
        if partial != before { let _ = store(job.memory, &partial); }
    }
    result
}

fn drive_on(channel: &mut Channel, job: &Job, base: &mut Base, settled: &mut Settled) -> Result<Outcome, String> {
    let mut cache: Cache = load(job.cache);
    let local = tree::scan(job.root, &mut cache)?;

    // Nothing remembered here: this computer starts anew with this workspace, and says so.
    let fresh = !job.memory.is_file();
    let (reply, data) = channel.ask(&json!({ "op": "begin", "share": job.share, "fresh": fresh }), &[])?;
    if reply["ok"] != true {
        return match reply["reason"].as_str() {
            Some("absent") => Ok(Outcome { absent: true, ..Outcome::default() }),
            Some("busy") => Ok(Outcome { busy: true, ..Outcome::default() }),
            _ => Err(reply["message"].as_str().unwrap_or("The other computer couldn't start the sync.").to_string()),
        };
    }
    let mut remote: Scan = serde_json::from_slice(&data).map_err(|_| "The other computer's list of files can't be read.".to_string())?;
    // a path this computer would refuse is never acted on
    remote.entries.retain(|path, _| tree::valid_rel(path));
    remote.unknown.retain(|path| tree::valid_rel(path));

    // What the two agreed on is only good while both remember it. The other computer remembers
    // nothing of this one (the workspace was removed there and fetched again, or it never finished
    // a first sync): everything is compared anew, so that a file it does not have yet is one to send,
    // never one it removed. An older Comet does not say, and is taken to remember.
    if reply["fresh"] == true { base.clear(); }
    let base: &Base = base;

    // An empty folder where there were files usually means a disk that is not
    // connected. Removing everything on the other computer is never right then.
    let had = base.values().filter(|hash| hash.as_str() != "dir").count();
    if had > 0 && local.files() == 0 {
        return Err("This workspace's folder is empty on this computer, so nothing was removed on the other one. If you emptied it on purpose, turn its sync off and on again.".into());
    }
    if had > 0 && remote.files() == 0 {
        return Err("This workspace's folder is empty on the other computer, so nothing was removed here. If it was emptied on purpose, turn its sync off and on again there.".into());
    }

    let planned = plan::plan(&local, &remote, base);
    settled.next = planned.agreed.clone();
    settled.touched = planned.agreed.keys().cloned().collect();
    let Settled { next, touched } = settled;
    let mut driver = Driver { channel, job, cache, outcome: Outcome::default() };
    for (path, why) in &planned.left { driver.note(path, why); }
    for path in local.unnamed.iter().chain(remote.unnamed.iter()) {
        driver.note(path, "its name can't be used on every computer, so it stays where it is");
    }
    let carry = |next: &mut Base, path: &str| {
        if let Some(hash) = base.get(path) { next.insert(path.to_string(), hash.clone()); }
    };
    let mut made: Vec<String> = Vec::new();

    for (path, step) in &planned.steps {
        // a test breaks a sync off at a file with this ending, as a dropped connection would
        if cfg!(test) && path.ends_with(".cut-the-sync") { return Err("the sync was cut off for a test".into()); }
        let mine = local.entries.get(path).filter(|entry| !entry.dir);
        let theirs = remote.entries.get(path).filter(|entry| !entry.dir);
        match (step, mine, theirs) {
            (Step::Pull, _, Some(theirs)) => {
                if driver.pull(path, theirs, path, mine)?.is_some() {
                    next.insert(path.clone(), theirs.hash.clone());
                    driver.outcome.pulled += 1;
                } else { carry(&mut *next, path); }
            }
            (Step::Push, Some(mine), _) => {
                if driver.push(path, mine, path)? {
                    next.insert(path.clone(), mine.hash.clone());
                    driver.outcome.pushed += 1;
                } else { carry(&mut *next, path); }
            }
            (Step::DropLocal, Some(mine), _) => {
                if driver.drop_local(path, mine) { driver.outcome.removed += 1; } else { carry(&mut *next, path); }
            }
            (Step::DropRemote, _, _) => {
                if driver.drop_remote(path)? { driver.outcome.removed += 1; } else { carry(&mut *next, path); }
            }
            (Step::Clash { keep_local }, Some(mine), Some(theirs)) if tree::merged_by_app(path) => {
                // Comet puts the two versions of these files together itself, record by record, from what
                // each computer remembers. The later file takes the place; the computer that had the other
                // one is told its file changed and writes back whatever the later one lacks. No second
                // copy is made: nobody would ever see it or clear it away.
                if *keep_local {
                    if driver.push(path, mine, path)? { next.insert(path.clone(), mine.hash.clone()); driver.outcome.pushed += 1; } else { carry(&mut *next, path); }
                } else if driver.pull(path, theirs, path, Some(mine))?.is_some() {
                    next.insert(path.clone(), theirs.hash.clone());
                    driver.outcome.pulled += 1;
                } else { carry(&mut *next, path); }
            }
            (Step::Clash { keep_local }, Some(mine), Some(theirs)) => {
                let owner = if *keep_local { job.theirs } else { job.mine };
                let copy = tree::conflict_name(path, owner, job.stamp, &|candidate| {
                    local.entries.contains_key(candidate) || remote.entries.contains_key(candidate) || made.iter().any(|name| name == candidate)
                });
                made.push(copy.clone());
                driver.outcome.clashes += 1;
                if *keep_local {
                    // their version arrives under the other name, then ours takes the place of theirs
                    let Some(arrived) = driver.pull(path, theirs, &copy, None)? else { carry(&mut *next, path); continue; };
                    if driver.push(path, mine, path)? { next.insert(path.clone(), mine.hash.clone()); } else { carry(&mut *next, path); }
                    if driver.push(&copy, &arrived, &copy)? { touched.push(copy.clone()); next.insert(copy, arrived.hash); }
                } else {
                    // ours steps aside under the other name, then theirs arrives
                    let moved = tree::resolve(job.root, path).and_then(|from| {
                        let to = tree::resolve(job.root, &copy)?;
                        if !tree::unchanged(&from, Some(mine)) || !tree::unchanged(&to, None) { return Err("it changed on this computer during the sync; it will be synced next time".to_string()); }
                        std::fs::rename(&from, &to).map_err(|error| format!("it couldn't be renamed: {error}"))?;
                        tree::entry_of(&to, &mine.hash).ok_or_else(|| "it couldn't be renamed".to_string())
                    });
                    let aside = match moved {
                        Ok(aside) => aside,
                        Err(why) => { driver.note(path, &why); carry(&mut *next, path); continue; }
                    };
                    driver.cache.remove(path);
                    driver.cache.insert(copy.clone(), (aside.size, aside.mtime, aside.hash.clone()));
                    driver.outcome.changed.push(path.clone());
                    driver.outcome.changed.push(copy.clone());
                    if driver.pull(path, theirs, path, None)?.is_some() { next.insert(path.clone(), theirs.hash.clone()); } else { carry(&mut *next, path); }
                    if driver.push(&copy, &aside, &copy)? { touched.push(copy.clone()); next.insert(copy, aside.hash); }
                }
            }
            _ => carry(&mut *next, path),
        }
        // This file is settled: what `next` says of it is what both computers hold from here on,
        // and is remembered even if the sync breaks off at a later file.
        touched.push(path.clone());
    }

    // Folders last: by now their files have come, gone, or stayed.
    let mut folders = planned.folders.clone();
    // a folder is removed after the folders inside it, and made before them
    folders.sort_by(|a, b| {
        let removal = |kind: &Folder| matches!(kind, Folder::DropLocal | Folder::DropRemote);
        match (removal(&a.1), removal(&b.1)) {
            (true, true) => b.0.len().cmp(&a.0.len()).then_with(|| a.0.cmp(&b.0)),
            (false, false) => a.0.cmp(&b.0),
            (true, false) => std::cmp::Ordering::Greater,
            (false, true) => std::cmp::Ordering::Less,
        }
    });
    for (path, kind) in &folders {
        let here = tree::resolve(job.root, path);
        let make_here = |driver: &mut Driver| -> bool {
            match &here {
                Ok(target) if std::fs::create_dir_all(target).is_ok() => { driver.outcome.changed.push(path.clone()); true }
                Ok(_) => { driver.note(path, "the folder couldn't be made on this computer"); false }
                Err(why) => { driver.note(path, why); false }
            }
        };
        let agreed = match kind {
            Folder::MakeLocal => make_here(&mut driver),
            Folder::MakeRemote => driver.channel.ask(&json!({ "op": "mkdir", "path": path }), &[])?.0["ok"] == true,
            Folder::DropLocal => {
                // removed there; if it is not empty here, it comes back there instead
                let removed = here.as_ref().is_ok_and(|target| std::fs::remove_dir(target).is_ok());
                if removed { driver.outcome.changed.push(path.clone()); false }
                else { driver.channel.ask(&json!({ "op": "mkdir", "path": path }), &[])?.0["ok"] == true }
            }
            Folder::DropRemote => {
                let removed = driver.channel.ask(&json!({ "op": "rmdir", "path": path }), &[])?.0["ok"] == true;
                if removed { false } else { make_here(&mut driver) }
            }
        };
        if agreed { next.insert(path.clone(), "dir".into()); } else if matches!(kind, Folder::MakeLocal | Folder::MakeRemote) { carry(&mut *next, path); }
    }

    let body = serde_json::to_vec(&*next).map_err(|error| error.to_string())?;
    let (reply, _) = driver.channel.ask(&json!({ "op": "commit" }), &body)?;
    if reply["ok"] != true { return Err("The other computer couldn't finish the sync.".into()); }
    store(job.memory, &*next)?;
    let _ = store(job.cache, &driver.cache);
    Ok(driver.outcome)
}
