//! The files of a workspace as the sync sees them, and the few careful ways
//! it touches them: nothing outside the workspace, nothing through a link,
//! and whatever is replaced or removed is first put aside, not destroyed.

use super::crypto;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// A file on its way in. Never synced, never shown.
pub const PART: &str = ".comet-sync-part";
const MAX_ENTRIES: usize = 200_000;
const MAX_DEPTH: usize = 48;
const DAY: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub dir: bool,
    pub size: u64,
    /// Milliseconds since 1970.
    pub mtime: u64,
    /// SHA-256 of the content; "dir" for a folder.
    pub hash: String,
}

/// What a file's content was the last time it was read: size, time, hash.
pub type Cache = HashMap<String, (u64, u64, String)>;

#[derive(Default, Debug, Serialize, Deserialize)]
pub struct Scan {
    pub entries: BTreeMap<String, Entry>,
    /// Paths that could not be read just now. Nothing is decided about them,
    /// or about anything inside them.
    #[serde(default)]
    pub unknown: Vec<String>,
    /// Paths whose names cannot exist on every computer. They stay where they are.
    #[serde(default)]
    pub unnamed: Vec<String>,
}

impl Scan {
    pub fn is_unknown(&self, path: &str) -> bool {
        self.unknown.iter().any(|unknown| unknown.is_empty() || path == unknown || (path.starts_with(unknown.as_str()) && path.as_bytes().get(unknown.len()) == Some(&b'/')))
    }
    pub fn files(&self) -> usize { self.entries.values().filter(|entry| !entry.dir).count() }
}

/// Never synced: other programs' own folders, the system's litter, files on their way in.
pub fn ignored(name: &str) -> bool {
    matches!(name, ".git" | ".DS_Store" | "Thumbs.db" | "desktop.ini" | ".Trash" | ".Trashes" | "$RECYCLE.BIN" | "System Volume Information")
        || name.ends_with(PART)
        // a file being added to the workspace that has not wholly arrived yet
        || upload_in_progress(name)
}

/// The name the desktop app gives a file while it is still being added to a workspace
/// (`.comet-upload-<32 hex digits>.part`, see `is_stage_name` in the desktop's `upload.rs`,
/// whose tests check that the two agree).
fn upload_in_progress(name: &str) -> bool {
    name.strip_prefix(".comet-upload-").and_then(|rest| rest.strip_suffix(".part"))
        .is_some_and(|middle| middle.len() == 32 && middle.bytes().all(|c| c.is_ascii_hexdigit()))
}

/// A name that can exist on Windows, Linux and macOS alike.
pub fn portable(name: &str) -> bool {
    if name.is_empty() || name.len() > 255 || name == "." || name == ".." { return false; }
    if name.chars().any(|c| c < ' ' || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')) { return false; }
    if name.ends_with(' ') || name.ends_with('.') { return false; }
    let stem = name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && matches!(stem.as_bytes()[3], b'1'..=b'9'));
    !device
}

/// A name with the characters no computer accepts replaced, for folders Comet makes itself.
pub fn plain(name: &str) -> String {
    let name: String = name.chars().map(|c| if c < ' ' || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') { '-' } else { c }).collect();
    name.trim().trim_end_matches('.').trim().to_string()
}

/// A path inside a workspace as the two computers name it: parts joined by "/".
pub fn valid_rel(rel: &str) -> bool {
    !rel.is_empty() && rel.len() <= 2000 && rel.split('/').all(|part| portable(part) && !ignored(part))
}

pub fn mtime_of(meta: &std::fs::Metadata) -> u64 {
    meta.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok()).map(|since| since.as_millis() as u64).unwrap_or(0)
}

pub fn hash_file(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 { break; }
        hasher.update(&buffer[..read]);
    }
    Ok(crypto::hex(&hasher.finalize()))
}

/// Every file and folder of a workspace. `cache` saves reading files that
/// have not changed, and comes back holding only what is there now.
pub fn scan(root: &Path, cache: &mut Cache) -> Result<Scan, String> {
    let meta = std::fs::symlink_metadata(root).map_err(|_| "The workspace folder can't be found on this computer.".to_string())?;
    if !meta.is_dir() { return Err("The workspace folder can't be found on this computer.".into()); }
    let mut walk = Walk { scan: Scan::default(), old: std::mem::take(cache), fresh: Cache::new(), lower: HashSet::new() };
    walk.folder(root, "", 0)?;
    *cache = walk.fresh;
    Ok(walk.scan)
}

struct Walk {
    scan: Scan,
    old: Cache,
    fresh: Cache,
    lower: HashSet<String>,
}

impl Walk {
    fn folder(&mut self, dir: &Path, prefix: &str, depth: usize) -> Result<(), String> {
        let unreadable = |walk: &mut Walk| -> Result<(), String> {
            if prefix.is_empty() { return Err("The workspace folder can't be read.".into()); }
            walk.scan.unknown.push(prefix.to_string());
            Ok(())
        };
        let Ok(reader) = std::fs::read_dir(dir) else { return unreadable(self); };
        let mut found: Vec<(String, std::fs::Metadata)> = Vec::new();
        for item in reader {
            let Ok(item) = item else { return unreadable(self); };
            let Ok(name) = item.file_name().into_string() else {
                self.scan.unnamed.push(if prefix.is_empty() { "?".to_string() } else { format!("{prefix}/?") });
                continue;
            };
            let rel = if prefix.is_empty() { name.clone() } else { format!("{prefix}/{name}") };
            if ignored(&name) {
                // a file left behind by a transfer that was cut off
                if name.ends_with(PART) {
                    let old = item.metadata().ok().and_then(|meta| meta.modified().ok()).and_then(|time| time.elapsed().ok()).is_some_and(|age| age > DAY);
                    if old { let _ = std::fs::remove_file(item.path()); }
                }
                continue;
            }
            if !portable(&name) { self.scan.unnamed.push(rel); continue; }
            match std::fs::symlink_metadata(item.path()) {
                Ok(meta) => found.push((name, meta)),
                Err(_) => self.scan.unknown.push(rel),
            }
        }
        found.sort_by(|a, b| a.0.cmp(&b.0));
        for (name, meta) in found {
            let rel = if prefix.is_empty() { name.clone() } else { format!("{prefix}/{name}") };
            // links are not followed and not synced
            if meta.file_type().is_symlink() { continue; }
            // "Notes.md" and "notes.md" are one file on Windows: only the first travels
            if !self.lower.insert(rel.to_lowercase()) { self.scan.unnamed.push(rel); continue; }
            if self.scan.entries.len() >= MAX_ENTRIES { return Err("This workspace has more files than Comet can sync (200,000).".into()); }
            if meta.is_dir() {
                self.scan.entries.insert(rel.clone(), Entry { dir: true, size: 0, mtime: 0, hash: "dir".into() });
                if depth >= MAX_DEPTH { self.scan.unknown.push(rel); continue; }
                self.folder(&dir.join(&name), &rel, depth + 1)?;
            } else if meta.is_file() {
                let (size, mtime) = (meta.len(), mtime_of(&meta));
                let known = match self.old.get(&rel) {
                    Some((old_size, old_mtime, hash)) if *old_size == size && *old_mtime == mtime => Some(hash.clone()),
                    _ => None,
                };
                let hash = match known {
                    Some(hash) => hash,
                    None => match hash_file(&dir.join(&name)) {
                        Ok(hash) => hash,
                        Err(_) => { self.scan.unknown.push(rel); continue; }
                    },
                };
                self.fresh.insert(rel.clone(), (size, mtime, hash.clone()));
                self.scan.entries.insert(rel, Entry { dir: false, size, mtime, hash });
            }
        }
        Ok(())
    }
}

/// Where a path the other computer named is on this one. Refuses anything
/// that is not a plain path inside the workspace, or that passes through a link.
pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    if !valid_rel(rel) { return Err(format!("\"{rel}\" has a name that can't be used on every computer.")); }
    let mut path = root.to_path_buf();
    for part in rel.split('/') {
        path.push(part);
        if let Ok(meta) = std::fs::symlink_metadata(&path) {
            if meta.file_type().is_symlink() { return Err(format!("\"{rel}\" goes through a link, which is not synced.")); }
        }
    }
    Ok(path)
}

/// Is the file still what it was when the workspace was scanned?
pub fn unchanged(path: &Path, expected: Option<&Entry>) -> bool {
    match (std::fs::symlink_metadata(path), expected) {
        (Err(error), None) => error.kind() == std::io::ErrorKind::NotFound,
        (Ok(meta), Some(entry)) => !entry.dir && meta.is_file() && meta.len() == entry.size && mtime_of(&meta) == entry.mtime,
        _ => false,
    }
}

/// The file as it is now on disk.
pub fn entry_of(path: &Path, hash: &str) -> Option<Entry> {
    let meta = std::fs::symlink_metadata(path).ok()?;
    if !meta.is_file() { return None; }
    Some(Entry { dir: false, size: meta.len(), mtime: mtime_of(&meta), hash: hash.to_string() })
}

/// Put a file aside instead of destroying it.
pub fn keep(kept: &Path, rel: &str, path: &Path) -> Result<(), String> {
    let mut target = kept.to_path_buf();
    for part in rel.split('/') { target.push(part); }
    let name = target.file_name().and_then(|name| name.to_str()).unwrap_or("file").to_string();
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("Couldn't make the folder for replaced files: {error}"))?;
    }
    let mut number = 1;
    while std::fs::symlink_metadata(&target).is_ok() {
        number += 1;
        target.set_file_name(format!("{name} ({number})"));
    }
    if std::fs::rename(path, &target).is_ok() { return Ok(()); }
    // another disk: copy, then remove
    std::fs::copy(path, &target).map_err(|error| format!("Couldn't put \"{rel}\" aside: {error}"))?;
    std::fs::remove_file(path).map_err(|error| format!("Couldn't put \"{rel}\" aside: {error}"))
}

/// Where a file is written while it arrives: beside where it will be, so the
/// last step is a rename and the file is never seen half written.
pub fn part_for(target: &Path) -> Result<PathBuf, String> {
    let parent = target.parent().ok_or("That file has no folder.")?;
    std::fs::create_dir_all(parent).map_err(|error| format!("Couldn't make a folder: {error}"))?;
    let salt: [u8; 6] = crypto::random()?;
    Ok(parent.join(format!(".{}{PART}", crypto::hex(&salt))))
}

/// Give an arrived file its place and its time.
pub fn install(part: &Path, target: &Path, mtime: u64) -> Result<(), String> {
    if mtime > 0 {
        if let Ok(file) = std::fs::File::options().write(true).open(part) {
            let _ = file.set_modified(UNIX_EPOCH + Duration::from_millis(mtime));
        }
    }
    std::fs::rename(part, target).map_err(|error| format!("Couldn't save a file: {error}"))
}

/// How much there is below a folder: bytes, and files.
pub fn weight(folder: &Path) -> (u64, u64) {
    let mut total = (0u64, 0u64);
    let Ok(items) = std::fs::read_dir(folder) else { return total; };
    for item in items.flatten() {
        let Ok(meta) = std::fs::symlink_metadata(item.path()) else { continue; };
        if meta.is_dir() {
            let inside = weight(&item.path());
            total = (total.0.saturating_add(inside.0), total.1.saturating_add(inside.1));
        } else {
            total = (total.0.saturating_add(meta.len()), total.1 + 1);
        }
    }
    total
}

/// Forget what was put aside more than `days` ago, and the oldest of the rest
/// until no more than `most` bytes are kept. What the latest sync put aside
/// stays whatever its size: it is the one thing a person may still want back.
pub fn prune(kept_root: &Path, days: u64, most: u64) {
    let Ok(shares) = std::fs::read_dir(kept_root) else { return; };
    let now = SystemTime::now();
    let mut sets: Vec<(SystemTime, PathBuf, u64)> = Vec::new();
    for share in shares.flatten() {
        let Ok(stamps) = std::fs::read_dir(share.path()) else { continue; };
        for stamp in stamps.flatten() {
            let made = stamp.metadata().ok().and_then(|meta| meta.modified().ok()).unwrap_or(now);
            let old = now.duration_since(made).ok().is_some_and(|age| age > DAY * days.min(3650) as u32);
            if old { let _ = std::fs::remove_dir_all(stamp.path()); continue; }
            let size = weight(&stamp.path()).0;
            sets.push((made, stamp.path(), size));
        }
        // a workspace of which nothing is kept any more needs no folder here
        let _ = std::fs::remove_dir(share.path());
    }
    sets.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    let (mut total, mut full) = (0u64, false);
    for (index, (_, path, size)) in sets.iter().enumerate() {
        total = total.saturating_add(*size);
        if index > 0 && total > most { full = true; }
        if full {
            let _ = std::fs::remove_dir_all(path);
            if let Some(share) = path.parent() { let _ = std::fs::remove_dir(share); }
        }
    }
}

/// Destroy everything that was put aside.
pub fn forget_kept(kept_root: &Path) -> Result<(), String> {
    let Ok(shares) = std::fs::read_dir(kept_root) else { return Ok(()); };
    let mut failed = None;
    for share in shares.flatten() {
        let gone = match std::fs::symlink_metadata(share.path()) {
            Ok(meta) if meta.is_dir() => std::fs::remove_dir_all(share.path()),
            Ok(_) => std::fs::remove_file(share.path()),
            Err(_) => Ok(()),
        };
        if let Err(error) = gone { failed = Some(error.to_string()); }
    }
    match failed {
        Some(error) => Err(format!("Some replaced files couldn't be removed: {error}")),
        None => Ok(()),
    }
}

/// A date and time for names: "2026-12-21 14.30.05".
pub fn stamp(seconds: i64) -> String {
    let days = seconds.div_euclid(86_400);
    let rest = seconds.rem_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era = (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted + 2) / 5 + 1;
    let month = if shifted < 10 { shifted + 3 } else { shifted - 9 };
    let year = year_of_era + era * 400 + if month <= 2 { 1 } else { 0 };
    format!("{year:04}-{month:02}-{day:02} {:02}.{:02}.{:02}", rest / 3600, rest % 3600 / 60, rest % 60)
}

/// The files in which Comet keeps what travels with a workspace besides the notes: tags, pins and
/// favorites, calendar events, RSS feeds, positions in the brain view, keyboard shortcuts, kept currencies, callout types. Every record
/// in them carries the time it changed, and Comet merges two versions itself; see `utils/portable.ts`.
pub const MERGED_BY_APP: [&str; 7] = [".comet/organization.json", ".comet/calendar.json", ".comet/feeds.json", ".comet/layout.json", ".comet/shortcuts.json", ".comet/currencies.json", ".comet/callouts.json"];

/// True for a file whose two versions Comet merges itself, so that no conflict copy is needed.
pub fn merged_by_app(path: &str) -> bool { MERGED_BY_APP.contains(&path) }

/// A name for the version that lost when both computers changed a file.
pub fn conflict_name(path: &str, device: &str, stamp: &str, taken: &dyn Fn(&str) -> bool) -> String {
    let (folder, name) = match path.rfind('/') { Some(at) => (&path[..=at], &path[at + 1..]), None => ("", path) };
    let (stem, ext) = match name.rfind('.') { Some(at) if at > 0 => (&name[..at], &name[at..]), _ => (name, "") };
    let mut device: String = device.chars().map(|c| if c < ' ' || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '(' | ')' | ',') { '-' } else { c }).take(40).collect();
    device = device.trim().trim_end_matches('.').to_string();
    if device.is_empty() { device = "another computer".into(); }
    let mut number = 1;
    loop {
        let extra = if number == 1 { String::new() } else { format!(" {number}") };
        let label = format!(" (conflict from {device}, {stamp}{extra})");
        let room = 255usize.saturating_sub(label.len() + ext.len());
        let mut cut = stem.len().min(room);
        while cut > 0 && !stem.is_char_boundary(cut) { cut -= 1; }
        let candidate = format!("{folder}{}{label}{ext}", &stem[..cut]);
        if !taken(&candidate) { return candidate; }
        number += 1;
    }
}

#[cfg(test)]
pub mod testing {
    use std::path::PathBuf;

    /// A folder of its own for one test, removed when the test is over.
    pub struct Folder(pub PathBuf);
    impl Folder {
        pub fn new(label: &str) -> Folder {
            let salt: [u8; 8] = super::crypto::random().unwrap();
            let path = std::env::temp_dir().join(format!("comet-sync-{label}-{}", super::crypto::hex(&salt)));
            std::fs::create_dir_all(&path).unwrap();
            Folder(path)
        }
        pub fn write(&self, rel: &str, text: &str) {
            let path = self.0.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        pub fn read(&self, rel: &str) -> Option<String> { std::fs::read_to_string(self.0.join(rel)).ok() }
        pub fn has(&self, rel: &str) -> bool { self.0.join(rel).exists() }
        pub fn remove(&self, rel: &str) {
            let path = self.0.join(rel);
            if path.is_dir() { std::fs::remove_dir_all(path).unwrap(); } else { std::fs::remove_file(path).unwrap(); }
        }
        pub fn all(&self) -> Vec<String> { listing(&self.0) }
    }
    /// Every file and folder below, as "path=content" or "path/", sorted.
    pub fn listing(root: &std::path::Path) -> Vec<String> {
        let mut cache = super::Cache::new();
        let scan = super::scan(root, &mut cache).unwrap();
        scan.entries.iter().map(|(path, entry)| if entry.dir { format!("{path}/") } else { format!("{path}={}", std::fs::read_to_string(root.join(path)).unwrap_or_default()) }).collect()
    }
    impl Drop for Folder {
        fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
    }
}

#[cfg(test)]
mod tests {
    use super::testing::Folder;
    use super::*;

    #[test]
    fn names_that_cannot_travel_are_told_apart() {
        for good in ["Notes.md", ".comet", "a b", "über.txt", "COM0", "CONSOLE.md", "x.tar.gz", "日記.md"] {
            assert!(portable(good), "{good}");
        }
        for bad in ["", ".", "..", "a/b", "a\\b", "what?.md", "a:b", "tab\there", "ends.", "ends ", "CON", "con.txt", "NUL", "COM1", "lpt9.md", "a*b", "a|b", "<x>", "q\"q"] {
            assert!(!portable(bad), "{bad}");
        }
        assert!(!portable(&"a".repeat(256)));
        assert!(portable(&"a".repeat(255)));
    }

    #[test]
    fn names_for_folders_comet_makes_are_made_safe() {
        assert_eq!(plain("My notes"), "My notes");
        assert_eq!(plain(" a/b:c? "), "a-b-c-");
        assert_eq!(plain("ends. "), "ends");
        assert!(portable(&plain("what?*.")));
        assert_eq!(plain("..."), "");
    }

    #[test]
    fn only_plain_paths_inside_the_workspace_are_accepted() {
        for good in ["a.md", "folder/a.md", ".comet/subscriptions.json", "a/b/c/d.txt"] {
            assert!(valid_rel(good), "{good}");
        }
        for bad in ["", "/a.md", "a//b", "../a.md", "a/../b", "a/./b", "a\\b", "a/", ".git/config", "x/.git/y", "a/Thumbs.db", "a/.DS_Store", "a/.0011.comet-sync-part", "C:/x"] {
            assert!(!valid_rel(bad), "{bad}");
        }
    }

    #[test]
    fn a_scan_lists_files_and_folders_and_skips_what_is_not_synced() {
        let folder = Folder::new("scan");
        folder.write("a.md", "one");
        folder.write("sub/b.md", "two");
        folder.write(".comet/subscriptions.json", "{}");
        folder.write(".git/config", "x");
        folder.write("sub/.DS_Store", "x");
        folder.write("sub/.0a0b.comet-sync-part", "x");
        std::fs::create_dir_all(folder.0.join("empty")).unwrap();
        let mut cache = Cache::new();
        let scan = scan(&folder.0, &mut cache).unwrap();
        let paths: Vec<&str> = scan.entries.keys().map(String::as_str).collect();
        assert_eq!(paths, vec![".comet", ".comet/subscriptions.json", "a.md", "empty", "sub", "sub/b.md"]);
        assert!(scan.entries["sub"].dir && scan.entries["empty"].dir);
        assert_eq!(scan.entries["a.md"].size, 3);
        // SHA-256 of "one"
        assert_eq!(scan.entries["a.md"].hash, "7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed");
        assert_eq!(scan.files(), 3);
        assert!(scan.unknown.is_empty() && scan.unnamed.is_empty());
        assert_eq!(cache.len(), 3);
    }

    #[test]
    fn the_cache_is_used_only_while_size_and_time_are_the_same() {
        let folder = Folder::new("cache");
        folder.write("a.md", "one");
        let mut cache = Cache::new();
        let first = scan(&folder.0, &mut cache).unwrap();
        // a wrong remembered hash is believed while nothing about the file changed
        let (size, mtime, _) = cache["a.md"].clone();
        cache.insert("a.md".into(), (size, mtime, "remembered".into()));
        cache.insert("gone.md".into(), (1, 1, "x".into()));
        let second = scan(&folder.0, &mut cache).unwrap();
        assert_eq!(second.entries["a.md"].hash, "remembered");
        assert!(!cache.contains_key("gone.md"));
        // and thrown away when the size changes
        folder.write("a.md", "longer than before");
        let third = scan(&folder.0, &mut cache).unwrap();
        assert_ne!(third.entries["a.md"].hash, "remembered");
        assert_ne!(third.entries["a.md"].hash, first.entries["a.md"].hash);
    }

    #[cfg(unix)]
    #[test]
    fn links_are_not_followed_and_names_that_cannot_travel_stay() {
        let folder = Folder::new("links");
        let outside = Folder::new("outside");
        outside.write("secret.txt", "secret");
        folder.write("ok.md", "x");
        folder.write("what?.md", "x");
        folder.write("Same.md", "x");
        folder.write("same.md", "y");
        std::os::unix::fs::symlink(&outside.0, folder.0.join("link")).unwrap();
        std::os::unix::fs::symlink(outside.0.join("secret.txt"), folder.0.join("file-link.txt")).unwrap();
        let mut cache = Cache::new();
        let scan = scan(&folder.0, &mut cache).unwrap();
        let paths: Vec<&str> = scan.entries.keys().map(String::as_str).collect();
        assert_eq!(paths, vec!["Same.md", "ok.md"]);
        let mut unnamed = scan.unnamed.clone();
        unnamed.sort();
        assert_eq!(unnamed, vec!["same.md".to_string(), "what?.md".to_string()]);
        // nothing may be written through the link either
        assert!(resolve(&folder.0, "link/new.md").is_err());
        assert!(resolve(&folder.0, "file-link.txt").is_err());
        assert!(resolve(&folder.0, "ok.md").is_ok());
        assert!(resolve(&folder.0, "new/deeper/file.md").is_ok());
        assert!(resolve(&folder.0, "../outside.md").is_err());
    }

    #[test]
    fn unknown_covers_a_folder_and_everything_in_it() {
        let scan = Scan { unknown: vec!["locked".into(), "a/b.md".into()], ..Scan::default() };
        assert!(scan.is_unknown("locked"));
        assert!(scan.is_unknown("locked/x/y.md"));
        assert!(!scan.is_unknown("locked2/x.md"));
        assert!(scan.is_unknown("a/b.md"));
        assert!(!scan.is_unknown("a/b.md.bak"));
        assert!(!scan.is_unknown("a"));
    }

    #[test]
    fn a_file_is_unchanged_only_while_size_and_time_match() {
        let folder = Folder::new("unchanged");
        folder.write("a.md", "one");
        let path = folder.0.join("a.md");
        let entry = entry_of(&path, "h").unwrap();
        assert!(unchanged(&path, Some(&entry)));
        assert!(!unchanged(&path, None));
        assert!(unchanged(&folder.0.join("missing.md"), None));
        assert!(!unchanged(&folder.0.join("missing.md"), Some(&entry)));
        folder.write("a.md", "one more");
        assert!(!unchanged(&path, Some(&entry)));
        // a folder is never "the same file"
        assert!(!unchanged(&folder.0, Some(&entry)));
    }

    #[test]
    fn a_replaced_file_is_put_aside_not_destroyed() {
        let folder = Folder::new("keep");
        let kept = Folder::new("kept");
        folder.write("sub/a.md", "first");
        keep(&kept.0, "sub/a.md", &folder.0.join("sub/a.md")).unwrap();
        assert!(!folder.has("sub/a.md"));
        assert_eq!(kept.read("sub/a.md").as_deref(), Some("first"));
        // a second one with the same name does not replace the first
        folder.write("sub/a.md", "second");
        keep(&kept.0, "sub/a.md", &folder.0.join("sub/a.md")).unwrap();
        assert_eq!(kept.read("sub/a.md").as_deref(), Some("first"));
        assert_eq!(kept.read("sub/a.md (2)").as_deref(), Some("second"));
    }

    #[test]
    fn an_arriving_file_is_written_aside_then_given_its_place_and_time() {
        let folder = Folder::new("install");
        let target = folder.0.join("new/deep/a.md");
        let part = part_for(&target).unwrap();
        assert!(part.file_name().unwrap().to_str().unwrap().ends_with(PART));
        assert!(ignored(part.file_name().unwrap().to_str().unwrap()));
        std::fs::write(&part, "hello").unwrap();
        install(&part, &target, 1_700_000_000_000).unwrap();
        assert_eq!(folder.read("new/deep/a.md").as_deref(), Some("hello"));
        assert!(!part.exists());
        assert_eq!(mtime_of(&std::fs::metadata(&target).unwrap()), 1_700_000_000_000);
    }

    #[test]
    fn dates_for_names() {
        assert_eq!(stamp(0), "1970-01-01 00.00.00");
        assert_eq!(stamp(951_782_400), "2000-02-29 00.00.00");
        assert_eq!(stamp(1_798_036_205), "2026-12-23 14.30.05");
        assert_eq!(stamp(1_709_251_199), "2024-02-29 23.59.59");
        assert_eq!(stamp(-1), "1969-12-31 23.59.59");
    }

    #[test]
    fn conflict_names_keep_the_folder_and_the_ending() {
        let none = |_: &str| false;
        assert_eq!(conflict_name("notes/Plan.md", "Marco-PC", "2026-12-21 14.30.05", &none), "notes/Plan (conflict from Marco-PC, 2026-12-21 14.30.05).md");
        assert_eq!(conflict_name("README", "laptop", "S", &none), "README (conflict from laptop, S)");
        assert_eq!(conflict_name(".hidden", "laptop", "S", &none), ".hidden (conflict from laptop, S)");
        assert_eq!(conflict_name("a.md", "bad:name/here?", "S", &none), "a (conflict from bad-name-here-, S).md");
        assert_eq!(conflict_name("a.md", "", "S", &none), "a (conflict from another computer, S).md");
        let taken = |candidate: &str| candidate == "a (conflict from pc, S).md";
        assert_eq!(conflict_name("a.md", "pc", "S", &taken), "a (conflict from pc, S 2).md");
        // a very long name is cut so the result is still a name every computer accepts
        let long = format!("{}.md", "ü".repeat(127));
        let name = conflict_name(&long, "pc", "S", &none);
        assert!(name.len() <= 255 && portable(&name), "{name}");
        assert!(name.ends_with(" (conflict from pc, S).md"));
    }

    #[test]
    fn what_is_put_aside_is_kept_only_up_to_a_size_and_the_latest_always() {
        let kept = Folder::new("kept");
        for (stamp, text) in [("2026-01-01 10.00.00", "ten bytes!"), ("2026-01-02 10.00.00", "ten bytes!"), ("2026-01-03 10.00.00", "ten bytes!")] {
            kept.write(&format!("Notes 1234abcd/{stamp}/folder/a.md"), text);
            // the folders are told apart by when they were made
            std::thread::sleep(Duration::from_millis(30));
        }
        kept.write("Other 99999999/2026-01-04 10.00.00/b.md", "a file of some thirty bytes...");
        assert_eq!(weight(&kept.0), (60, 4));

        // room for everything: nothing goes
        prune(&kept.0, 30, 60);
        assert_eq!(weight(&kept.0), (60, 4));
        // room for the two latest: the older ones go
        prune(&kept.0, 30, 45);
        assert_eq!(kept.all(), vec!["Notes 1234abcd/", "Notes 1234abcd/2026-01-03 10.00.00/", "Notes 1234abcd/2026-01-03 10.00.00/folder/", "Notes 1234abcd/2026-01-03 10.00.00/folder/a.md=ten bytes!", "Other 99999999/", "Other 99999999/2026-01-04 10.00.00/", "Other 99999999/2026-01-04 10.00.00/b.md=a file of some thirty bytes..."]);
        // room for nothing: what the latest sync put aside stays all the same, and an emptied workspace folder goes
        prune(&kept.0, 30, 0);
        assert_eq!(kept.all(), vec!["Other 99999999/", "Other 99999999/2026-01-04 10.00.00/", "Other 99999999/2026-01-04 10.00.00/b.md=a file of some thirty bytes..."]);
        assert_eq!(weight(&kept.0), (30, 1));

        forget_kept(&kept.0).unwrap();
        assert_eq!(weight(&kept.0), (0, 0));
        assert!(kept.0.is_dir(), "the folder itself stays");
        // a folder that is not there is nothing to forget
        forget_kept(&kept.0.join("nowhere")).unwrap();
        prune(&kept.0.join("nowhere"), 30, 0);
    }
}
