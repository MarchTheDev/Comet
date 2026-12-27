//! The files of the workspaces kept on this device.
//!
//! Every workspace is a folder directly inside one folder of the app's own
//! (`Home`). The window names a file by its full path, and every path is
//! checked to lie inside that folder before anything is done with it.

use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// The folder that holds the workspaces.
pub struct Home(pub PathBuf);

#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: String,
    dir: bool,
    size: u64,
    /// When it was last changed, in milliseconds since 1970.
    modified: u64,
}

#[derive(Serialize)]
pub struct Hit {
    path: String,
    /// The first line that has the words; empty when only the name has them.
    line: String,
}

/// Text larger than this is not opened for editing.
const MAX_TEXT: u64 = 16 * 1024 * 1024;
/// A picture larger than this is not handed to the window in one piece.
const MAX_SHOWN: u64 = 64 * 1024 * 1024;
const MAX_LISTED: usize = 20_000;
const MAX_HITS: usize = 200;
/// A note larger than this is not read when searching.
const MAX_SEARCHED: u64 = 2 * 1024 * 1024;

fn shown(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn failed(error: std::io::Error) -> String {
    error.to_string()
}

/// A path the window gave, checked to be the folder of the workspaces or to lie inside it.
fn within(home: &Path, path: &str) -> Result<PathBuf, String> {
    let wanted = Path::new(path);
    let plain = wanted.is_absolute() && wanted.components().all(|part| !matches!(part, Component::ParentDir | Component::CurDir));
    if !plain || !wanted.starts_with(home) {
        return Err("That file is not in a Comet workspace on this device.".into());
    }
    Ok(wanted.to_path_buf())
}

/// The same, for something that is changed: never the folder of the workspaces itself.
fn below(home: &Path, path: &str) -> Result<PathBuf, String> {
    let wanted = within(home, path)?;
    if wanted == home {
        return Err("That is the folder Comet keeps its workspaces in.".into());
    }
    Ok(wanted)
}

/// Not shown: Comet's own folder (`.comet`), and what the sync never sends. Anything else is shown,
/// as on a computer: a folder whose name starts with a dot is synced like any other, and one that is
/// here but can't be seen looks like one the sync missed.
fn hidden(name: &str) -> bool {
    name == ".comet" || comet_sync::never_synced(name)
}

/// A name that can exist on Windows, Linux and macOS alike, so the file can be synced to a computer.
fn name_error(name: &str) -> Option<&'static str> {
    let reserved = |stem: &str| {
        let stem = stem.to_ascii_uppercase();
        matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit() && stem.as_bytes()[3] != b'0')
    };
    if name.is_empty() || name == "." || name == ".." {
        return Some("Give it a name.");
    }
    if name.len() > 200 {
        return Some("That name is too long.");
    }
    if name.starts_with('.') {
        return Some("A name can't start with a dot.");
    }
    if name.ends_with('.') || name.ends_with(' ') || name.starts_with(' ') {
        return Some("A name can't start with a space, or end with a space or a dot.");
    }
    if name.chars().any(|c| c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')) {
        return Some("A name can't contain any of these: / \\ : * ? \" < > |");
    }
    if reserved(name.split('.').next().unwrap_or(name)) {
        return Some("Windows keeps that name for itself. Choose another.");
    }
    None
}

fn named(path: &Path) -> Result<String, String> {
    let name = path.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default();
    match name_error(&name) {
        Some(error) => Err(error.into()),
        None => Ok(name),
    }
}

fn entry(path: &Path, name: String, meta: &fs::Metadata) -> Entry {
    let modified = meta.modified().ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|since| since.as_millis() as u64)
        .unwrap_or(0);
    Entry { name, path: shown(path), dir: meta.is_dir(), size: if meta.is_dir() { 0 } else { meta.len() }, modified }
}

/// What is directly in a folder, folders first, then by name.
fn children(folder: &Path) -> Vec<Entry> {
    let mut found = Vec::new();
    let Ok(items) = fs::read_dir(folder) else { return found };
    for item in items.flatten() {
        let name = item.file_name().to_string_lossy().to_string();
        if hidden(&name) { continue; }
        // a link is never followed: it could lead out of the workspace
        let Ok(meta) = fs::symlink_metadata(item.path()) else { continue };
        if !meta.is_dir() && !meta.is_file() { continue; }
        found.push(entry(&item.path(), name, &meta));
    }
    found.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())).then_with(|| a.name.cmp(&b.name)));
    found
}

fn walk(folder: &Path, found: &mut Vec<Entry>) {
    for child in children(folder) {
        if found.len() >= MAX_LISTED { return; }
        let (dir, path) = (child.dir, PathBuf::from(&child.path));
        found.push(child);
        if dir { walk(&path, found); }
    }
}

/// Written beside, then renamed: never half a file, even if the app is closed in the middle.
/// The name it has meanwhile is one the sync never sends.
fn write_whole(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let folder = path.parent().ok_or("That file has no folder.")?;
    fs::create_dir_all(folder).map_err(failed)?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|since| since.as_nanos()).unwrap_or(0);
    let beside = folder.join(format!(".{stamp:x}.comet-sync-part"));
    if let Err(error) = fs::write(&beside, bytes).and_then(|_| fs::rename(&beside, path)) {
        let _ = fs::remove_file(&beside);
        return Err(failed(error));
    }
    Ok(())
}

fn is_note(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.ends_with(".md") || lower.ends_with(".markdown") || lower.ends_with(".txt")
}

// ---- what the window can ask for -------------------------------------------

/// The folder the workspaces are in.
#[tauri::command]
pub fn mobile_home(home: tauri::State<'_, Home>) -> String {
    shown(&home.0)
}

/// What is directly in a folder.
#[tauri::command]
pub async fn mobile_list(home: tauri::State<'_, Home>, folder: String) -> Result<Vec<Entry>, String> {
    let folder = within(&home.0, &folder)?;
    if !folder.is_dir() { return Err("That folder is no longer there.".into()); }
    Ok(children(&folder))
}

/// Everything in a folder, however deep, for finding a file by its name.
#[tauri::command]
pub async fn mobile_all(home: tauri::State<'_, Home>, folder: String) -> Result<Vec<Entry>, String> {
    let folder = within(&home.0, &folder)?;
    let mut found = Vec::new();
    walk(&folder, &mut found);
    Ok(found)
}

/// The text of a file; nothing when the file is not there.
#[tauri::command]
pub async fn mobile_read(home: tauri::State<'_, Home>, path: String) -> Result<Option<String>, String> {
    let path = within(&home.0, &path)?;
    // a link is never followed: it could lead out of the workspace
    let meta = match fs::symlink_metadata(&path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(failed(error)),
    };
    if !meta.is_file() { return Err("That is not a file.".into()); }
    if meta.len() > MAX_TEXT { return Err("This file is too large to open here.".into()); }
    let bytes = fs::read(&path).map_err(failed)?;
    String::from_utf8(bytes).map(Some).map_err(|_| "This file isn't text Comet can show.".to_string())
}

/// Replace the text of a file, or make it. Says when the file was changed, as the system has it.
#[tauri::command]
pub async fn mobile_write(home: tauri::State<'_, Home>, path: String, text: String) -> Result<u64, String> {
    let path = below(&home.0, &path)?;
    if text.len() as u64 > MAX_TEXT { return Err("Text files are limited to 16 MB.".into()); }
    if text.contains('\0') { return Err("This text contains a NUL character and can't be saved.".into()); }
    if path.is_dir() { return Err("A folder has that name.".into()); }
    write_whole(&path, text.as_bytes())?;
    let meta = fs::metadata(&path).map_err(failed)?;
    Ok(entry(&path, String::new(), &meta).modified)
}

/// A file as it is, for showing a picture.
#[tauri::command]
pub async fn mobile_bytes(home: tauri::State<'_, Home>, path: String) -> Result<tauri::ipc::Response, String> {
    let path = within(&home.0, &path)?;
    let meta = fs::symlink_metadata(&path).map_err(failed)?;
    if !meta.is_file() { return Err("That is not a file.".into()); }
    if meta.len() > MAX_SHOWN { return Err("This file is too large to show here.".into()); }
    Ok(tauri::ipc::Response::new(fs::read(&path).map_err(failed)?))
}

/// A new note. Nothing is replaced: it fails when something has that name already.
#[tauri::command]
pub async fn mobile_create_note(home: tauri::State<'_, Home>, path: String, text: String) -> Result<(), String> {
    let path = below(&home.0, &path)?;
    named(&path)?;
    if path.exists() { return Err("There is already something with that name here.".into()); }
    write_whole(&path, text.as_bytes())
}

/// A new folder; a new workspace when it is made directly in the folder of the workspaces.
/// Bring a file of any kind into a workspace: a photo, a film, a document picked on the phone. It comes in pieces:
/// `at` is where this one goes, and with the last one the file gets its name. `part` tells it from others on their way.
/// ponytail: the bytes come as a list of numbers, which is slow; a raw request body once Android passes one on.
#[tauri::command]
pub async fn mobile_add_file(home: tauri::State<'_, Home>, path: String, bytes: Vec<u8>, part: u32, at: u64, last: bool) -> Result<(), String> {
    add_piece(&below(&home.0, &path)?, &bytes, part, at, last)
}

fn add_piece(path: &Path, bytes: &[u8], part: u32, at: u64, last: bool) -> Result<(), String> {
    named(path)?;
    let folder = path.parent().ok_or("That file has no folder.")?;
    // Until it is whole it has a name the sync never sends.
    let beside = folder.join(format!(".{part:x}.comet-sync-part"));
    let put = || -> Result<(), String> {
        if path.exists() { return Err("There is already something with that name here.".into()); }
        if at == 0 { fs::create_dir_all(folder).map_err(failed)?; }
        let mut file = if at == 0 { fs::File::create(&beside) } else { fs::OpenOptions::new().append(true).open(&beside) }.map_err(failed)?;
        if file.metadata().map_err(failed)?.len() != at { return Err("That file didn't arrive whole. Try it again.".into()); }
        file.write_all(bytes).map_err(failed)?;
        if last { file.sync_all().map_err(failed)?; fs::rename(&beside, path).map_err(failed)?; }
        Ok(())
    };
    put().inspect_err(|_| { let _ = fs::remove_file(&beside); })
}

#[tauri::command]
pub async fn mobile_create_folder(home: tauri::State<'_, Home>, path: String) -> Result<(), String> {
    let path = below(&home.0, &path)?;
    named(&path)?;
    if path.exists() { return Err("There is already something with that name here.".into()); }
    fs::create_dir_all(&path).map_err(failed)
}

/// Give a file or folder another name, in the folder it is in.
#[tauri::command]
pub async fn mobile_rename(home: tauri::State<'_, Home>, path: String, name: String) -> Result<String, String> {
    let from = below(&home.0, &path)?;
    if let Some(error) = name_error(&name) { return Err(error.into()); }
    let to = from.parent().ok_or("That file has no folder.")?.join(&name);
    if to == from { return Ok(shown(&to)); }
    // on a system that takes "Note.md" and "note.md" for one file, changing only the capitals is still a rename
    let same_file = to.to_string_lossy().to_lowercase() == from.to_string_lossy().to_lowercase();
    if to.exists() && !same_file { return Err("There is already something with that name here.".into()); }
    fs::rename(&from, &to).map_err(failed)?;
    Ok(shown(&to))
}

/// Where a file or folder lands in another folder: under its own name, over nothing, and never inside itself.
fn landing(from: &Path, folder: &Path) -> Result<PathBuf, String> {
    if folder.starts_with(from) { return Err("A folder can't be moved into itself.".into()); }
    if !folder.is_dir() { return Err("That folder is no longer there.".into()); }
    let to = folder.join(from.file_name().ok_or("That file has no name.")?);
    if to != from && to.exists() { return Err("There is already something with that name there.".into()); }
    Ok(to)
}

/// Put a file or folder into another folder.
#[tauri::command]
pub async fn mobile_move(home: tauri::State<'_, Home>, path: String, folder: String) -> Result<String, String> {
    let from = below(&home.0, &path)?;
    let to = landing(&from, &below(&home.0, &folder)?)?;
    if to != from { fs::rename(&from, &to).map_err(failed)?; }
    Ok(shown(&to))
}

/// Remove a file, or a folder with everything in it.
#[tauri::command]
pub async fn mobile_delete(home: tauri::State<'_, Home>, path: String) -> Result<(), String> {
    let path = below(&home.0, &path)?;
    let meta = fs::symlink_metadata(&path).map_err(failed)?;
    if meta.is_dir() { fs::remove_dir_all(&path).map_err(failed) } else { fs::remove_file(&path).map_err(failed) }
}

/// Files whose name or, for notes, whose text has every word of what was typed.
#[tauri::command]
pub async fn mobile_search(home: tauri::State<'_, Home>, folder: String, query: String) -> Result<Vec<Hit>, String> {
    let folder = within(&home.0, &folder)?;
    let words: Vec<String> = query.to_lowercase().split_whitespace().map(str::to_string).collect();
    let mut hits = Vec::new();
    if words.is_empty() { return Ok(hits); }
    let mut all = Vec::new();
    walk(&folder, &mut all);
    for item in all.iter().filter(|item| !item.dir) {
        if hits.len() >= MAX_HITS { break; }
        let name = item.name.to_lowercase();
        if words.iter().all(|word| name.contains(word)) {
            hits.push(Hit { path: item.path.clone(), line: String::new() });
            continue;
        }
        if !is_note(&item.name) || item.size > MAX_SEARCHED { continue; }
        let Ok(text) = fs::read_to_string(&item.path) else { continue };
        let lower = text.to_lowercase();
        if !words.iter().all(|word| lower.contains(word)) { continue; }
        let line = text.lines()
            .find(|line| line.to_lowercase().contains(&words[0]))
            .map(|line| line.trim().chars().take(160).collect::<String>())
            .unwrap_or_default();
        hits.push(Hit { path: item.path.clone(), line });
    }
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(label: &str) -> PathBuf {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("comet-mobile-{label}-{stamp:x}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn only_paths_inside_the_folder_of_the_workspaces_are_accepted() {
        let home = folder("paths");
        let inside = |rest: &str| format!("{}/{rest}", shown(&home));
        assert!(within(&home, &shown(&home)).is_ok());
        assert!(within(&home, &inside("Notes/a.md")).is_ok());
        assert!(below(&home, &inside("Notes")).is_ok());
        assert!(below(&home, &shown(&home)).is_err(), "the folder itself is never changed");
        for bad in [inside("../other"), inside("Notes/../../other"), inside("Notes/.."), "Notes/a.md".to_string(), String::new(), format!("{}-other/a.md", shown(&home))] {
            assert!(within(&home, &bad).is_err(), "{bad}");
        }
        let outside = folder("outside");
        assert!(within(&home, &shown(&outside.join("a.md"))).is_err());
        let _ = fs::remove_dir_all(home);
        let _ = fs::remove_dir_all(outside);
    }

    #[test]
    fn a_file_is_moved_into_a_folder_but_never_over_another_or_into_itself() {
        let home = folder("move");
        write_whole(&home.join("Notes/a.md"), b"a").unwrap();
        write_whole(&home.join("Notes/Trips/Rome/b.md"), b"b").unwrap();
        write_whole(&home.join("Notes/Trips/a.md"), b"other").unwrap();
        assert_eq!(landing(&home.join("Notes/a.md"), &home.join("Notes/Trips/Rome")).unwrap(), home.join("Notes/Trips/Rome/a.md"));
        assert!(landing(&home.join("Notes/a.md"), &home.join("Notes/Trips")).is_err(), "something with that name is there");
        assert!(landing(&home.join("Notes/Trips"), &home.join("Notes/Trips/Rome")).is_err(), "a folder can't go into itself");
        assert!(landing(&home.join("Notes/a.md"), &home.join("Notes/Gone")).is_err());
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn a_file_that_comes_in_pieces_has_its_name_only_once_it_is_whole() {
        let home = folder("pieces");
        let film = home.join("Notes/film.mp4");
        add_piece(&film, b"one", 7, 0, false).unwrap();
        assert!(!film.exists());
        assert!(children(&home.join("Notes")).is_empty());
        add_piece(&film, b"two", 7, 3, true).unwrap();
        assert_eq!(fs::read(&film).unwrap(), b"onetwo");
        assert!(add_piece(&film, b"x", 8, 0, true).is_err());
        // a piece that is missing is noticed, and nothing is left behind
        let other = home.join("Notes/other.mp4");
        add_piece(&other, b"one", 9, 0, false).unwrap();
        assert!(add_piece(&other, b"three", 9, 6, true).is_err());
        assert_eq!(fs::read_dir(home.join("Notes")).unwrap().count(), 1);
    }

    #[test]
    fn names_that_could_not_be_synced_to_a_computer_are_refused() {
        for good in ["Note.md", "a b", "über.txt", "日記.md", "x.tar.gz", "COM0", "CONSOLE.md"] {
            assert_eq!(name_error(good), None, "{good}");
        }
        for bad in ["", ".", "..", ".hidden", "a/b", "a\\b", "a:b", "what?", "tab\there", "end.", "end ", " start", "CON", "con.txt", "LPT1", "com9.md"] {
            assert!(name_error(bad).is_some(), "{bad}");
        }
        assert!(name_error(&"x".repeat(201)).is_some());
    }

    #[test]
    fn a_folder_is_listed_without_what_is_hidden_and_a_file_is_written_whole() {
        let home = folder("list");
        let note = home.join("Notes/sub/b.md");
        write_whole(&note, b"second").unwrap();
        write_whole(&home.join("Notes/a.md"), b"first").unwrap();
        write_whole(&home.join("Notes/.comet/organization.json"), b"{}").unwrap();
        write_whole(&home.join("Notes/.0a.comet-sync-part"), b"x").unwrap();
        write_whole(&home.join("Notes/.archive/c.md"), b"third").unwrap();
        write_whole(&note, b"second, changed").unwrap();
        assert_eq!(fs::read_to_string(&note).unwrap(), "second, changed");

        let names: Vec<String> = children(&home.join("Notes")).into_iter().map(|item| item.name).collect();
        assert_eq!(names, [".archive", "sub", "a.md"], "folders first; Comet's own folder and unfinished files are not shown");
        let mut all = Vec::new();
        walk(&home.join("Notes"), &mut all);
        let paths: Vec<String> = all.iter().map(|item| item.path.replace(&shown(&home), "")).collect();
        assert_eq!(paths, ["/Notes/.archive", "/Notes/.archive/c.md", "/Notes/sub", "/Notes/sub/b.md", "/Notes/a.md"]);
        assert!(all.iter().all(|item| item.dir || item.modified > 0));
        // nothing is left beside the files that were written
        let left: Vec<String> = fs::read_dir(home.join("Notes/sub")).unwrap().flatten().map(|item| item.file_name().to_string_lossy().to_string()).collect();
        assert_eq!(left, ["b.md"]);
        let _ = fs::remove_dir_all(home);
    }
}
