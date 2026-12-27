//! Two computers in one test: each a whole engine with its own settings
//! folder, talking over this machine's own network address.

use super::tree::testing::{Folder, listing};
use super::*;
use std::path::Path;

type Heard = Arc<Mutex<Vec<(String, Value)>>>;

struct Computer {
    engine: Engine,
    heard: Heard,
    _settings: Folder,
}

impl Computer {
    /// A computer that syncs only when the test tells it to.
    fn new(name: &str) -> Computer { Computer::with(name, false) }
    /// A computer as it runs in the app: it syncs by itself, and waits at the
    /// computers it is paired with for word of their changes.
    fn waiting(name: &str) -> Computer { Computer::with(name, true) }
    fn with(name: &str, by_itself: bool) -> Computer {
        let settings = Folder::new(name);
        let heard: Heard = Arc::new(Mutex::new(Vec::new()));
        let log = heard.clone();
        let options = Options { port: 0, discovery: false, schedule: by_itself, rounds: 100, flush_wait: Duration::ZERO, period: Duration::from_secs(3600), watch: by_itself, keep: None };
        let engine = Engine::new(settings.0.clone(), options, Box::new(move |event: &str, payload: Value| log.lock().unwrap().push((event.to_string(), payload))));
        engine.set_name(name).unwrap();
        engine.set_enabled(true).unwrap();
        Computer { engine, heard, _settings: settings }
    }
    fn id(&self) -> String { self.engine.status()["id"].as_str().unwrap().to_string() }
    fn address(&self) -> String { format!("127.0.0.1:{}", self.engine.status()["port"]) }
    fn share(&self, index: usize) -> Value { self.engine.status()["shares"][index].clone() }
    /// The files a sync changed here, as the window was told.
    fn told_changed(&self) -> Vec<String> {
        self.heard.lock().unwrap().iter().filter(|(event, _)| event == "lan-sync-changed")
            .flat_map(|(_, payload)| payload["paths"].as_array().cloned().unwrap_or_default())
            .filter_map(|path| path.as_str().map(str::to_string)).collect()
    }
}

/// What the other side does after it has answered happens a moment later.
fn wait(what: &str, ready: impl Fn() -> bool) {
    let start = Instant::now();
    while !ready() {
        assert!(start.elapsed() < Duration::from_secs(10), "waited too long for: {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn pair(shows: &Computer, types: &Computer) {
    let code = shows.engine.pair_start().unwrap();
    assert_eq!(code.len(), 12);
    let name = types.engine.pair(&shows.address(), &code).unwrap();
    assert_eq!(name, shows.engine.status()["name"].as_str().unwrap());
    wait("the pairing to be remembered", || shows.engine.status()["peers"].as_array().unwrap().len() == 1);
    assert_eq!(types.engine.status()["peers"][0]["id"], shows.id());
    assert_eq!(shows.engine.status()["peers"][0]["id"], types.id());
    assert!(shows.engine.status()["pairing"].is_null(), "a code works once");
}

/// A workspace on `a`, and the copy `b` gets of it.
fn shared(a: &Computer, b: &Computer, files: &[(&str, &str)]) -> (Folder, Folder, String) {
    let here = Folder::new("workspace");
    for (path, text) in files { here.write(path, text); }
    a.engine.share(&here.0.to_string_lossy(), true).unwrap();
    let offered = b.engine.remote_shares(&a.id()).unwrap();
    assert_eq!(offered.as_array().unwrap().len(), 1);
    assert!(offered[0]["here"].is_null());
    let place = Folder::new("place");
    let there = b.engine.join(offered[0]["id"].as_str().unwrap(), offered[0]["name"].as_str().unwrap(), &place.0.to_string_lossy(), false).unwrap();
    quiet(a, b);
    assert_eq!(b.engine.sync_now(), 1);
    (here, place, there)
}

/// Neither computer is in the middle of a sync. The one that answered a sync is
/// still busy for a moment after the one that asked is done, and a workspace
/// that is busy is left for the next round.
fn quiet(a: &Computer, b: &Computer) {
    settled(a);
    settled(b);
}

fn settled(computer: &Computer) {
    wait("the sync to be over", || computer.share(0)["state"] != "syncing");
}

#[test]
fn a_workspace_travels_to_a_paired_computer_and_changes_travel_both_ways() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[("a.md", "one"), ("sub/b.md", "two"), (".comet/subscriptions.json", "{}")]);
    std::fs::create_dir_all(here.0.join("empty")).unwrap();
    let there = Path::new(&there);
    assert_eq!(listing(there), vec![".comet/", ".comet/subscriptions.json={}", "a.md=one", "sub/", "sub/b.md=two"]);
    assert_eq!(b.share(0)["state"], "idle");
    assert!(b.share(0)["synced"].as_u64().unwrap() > 0);
    assert!(b.told_changed().iter().any(|path| path.ends_with("a.md")), "{:?}", b.told_changed());

    // changes on the laptop, sent by the laptop
    std::fs::write(there.join("a.md"), "one, changed on the laptop").unwrap();
    std::fs::write(there.join("new.md"), "made on the laptop").unwrap();
    std::fs::remove_file(there.join("sub/b.md")).unwrap();
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    settled(&a);
    assert_eq!(here.all(), vec![".comet/", ".comet/subscriptions.json={}", "a.md=one, changed on the laptop", "empty/", "new.md=made on the laptop", "sub/"]);
    assert_eq!(listing(there), here.all());
    wait("the desk's window to be told", || a.told_changed().iter().any(|path| path.ends_with("new.md")));

    // what the sync replaced and removed on the desk was put aside, not destroyed
    let replaced = a.engine.replaced_folder();
    let kept: Vec<String> = listing(&replaced).into_iter().filter(|line| line.contains('=')).map(|line| line.rsplit('/').next().unwrap().to_string()).collect();
    assert_eq!(kept, vec!["a.md=one", "b.md=two"]);

    // changes on the desk, sent by the desk
    here.write("a.md", "one, changed again, on the desk");
    here.remove("empty");
    here.remove("sub");
    here.write("deep/er/c.md", "three");
    quiet(&a, &b);
    assert_eq!(a.engine.sync_now(), 1);
    assert_eq!(here.all(), vec![".comet/", ".comet/subscriptions.json={}", "a.md=one, changed again, on the desk", "deep/", "deep/er/", "deep/er/c.md=three", "new.md=made on the laptop"]);
    assert_eq!(listing(there), here.all());

    // nothing left to do: another sync changes nothing on either side
    quiet(&a, &b);
    let before = (a.told_changed().len(), b.told_changed().len());
    assert_eq!(a.engine.sync_now(), 1);
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    settled(&a);
    settled(&b);
    assert_eq!(listing(there), here.all());
    assert_eq!((a.told_changed().len(), b.told_changed().len()), before);
    assert_eq!(a.share(0)["notes"].as_array().unwrap().len(), 0);
}

#[test]
fn a_file_changed_on_both_computers_is_kept_twice() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[("plan.md", "the plan"), ("other.md", "x")]);
    let there = Path::new(&there);
    here.write("plan.md", "the plan, as the desk has it");
    std::fs::write(there.join("plan.md"), "the plan, as the laptop sees it now").unwrap();
    quiet(&a, &b);
    assert_eq!(a.engine.sync_now(), 1);
    settled(&b);

    let files = here.all();
    assert_eq!(listing(there), files);
    assert_eq!(files.len(), 3, "{files:?}");
    let texts: Vec<&str> = files.iter().filter(|line| line.starts_with("plan")).map(|line| line.split('=').nth(1).unwrap()).collect();
    assert!(texts.contains(&"the plan, as the desk has it") && texts.contains(&"the plan, as the laptop sees it now"), "{files:?}");
    assert!(files.iter().any(|line| line.starts_with("plan (conflict from ")), "{files:?}");

    // and that is the end of it: no copy of the copy the next time
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    quiet(&a, &b);
    assert_eq!(a.engine.sync_now(), 1);
    settled(&a);
    settled(&b);
    assert_eq!(here.all(), files);
    assert_eq!(listing(there), files);
}

#[test]
fn comets_own_merged_files_changed_on_both_computers_leave_no_copy() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[(".comet/calendar.json", "start"), (".comet/subscriptions.json", "start"), ("note.md", "x")]);
    let there = Path::new(&there);
    here.write(".comet/calendar.json", "as the desk has it");
    here.write(".comet/subscriptions.json", "as the desk has it");
    // the laptop's files are the later ones
    std::thread::sleep(Duration::from_millis(1100));
    std::fs::write(there.join(".comet/calendar.json"), "as the laptop has it").unwrap();
    std::fs::write(there.join(".comet/subscriptions.json"), "as the laptop has it").unwrap();
    quiet(&a, &b);
    assert_eq!(a.engine.sync_now(), 1);
    settled(&b);

    let files = here.all();
    assert_eq!(listing(there), files);
    // the later calendar file is on both, with no second copy; the desk is told so it can add what it knows
    assert!(files.contains(&".comet/calendar.json=as the laptop has it".to_string()), "{files:?}");
    assert_eq!(files.iter().filter(|line| line.contains("calendar")).count(), 1, "{files:?}");
    assert!(a.told_changed().iter().any(|path| path.ends_with("calendar.json")), "{:?}", a.told_changed());
    // a file Comet does not merge itself is still kept twice
    assert_eq!(files.iter().filter(|line| line.contains("subscriptions")).count(), 2, "{files:?}");

    // the other way round: the computer that starts the sync has the later file
    let told = |computer: &Computer| computer.told_changed().iter().filter(|path| path.ends_with("calendar.json")).count();
    let before = told(&b);
    std::fs::write(there.join(".comet/calendar.json"), "laptop again").unwrap();
    std::thread::sleep(Duration::from_millis(1100));
    here.write(".comet/calendar.json", "desk again, later");
    quiet(&a, &b);
    assert_eq!(a.engine.sync_now(), 1);
    settled(&b);
    let files = here.all();
    assert_eq!(listing(there), files);
    assert!(files.contains(&".comet/calendar.json=desk again, later".to_string()), "{files:?}");
    assert_eq!(files.iter().filter(|line| line.contains("calendar")).count(), 1, "{files:?}");
    wait("the laptop to be told its calendar file changed", || told(&b) > before);
}

#[test]
fn a_removal_does_not_win_over_a_change() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[("keep.md", "first"), ("x.md", "x")]);
    let there = Path::new(&there);
    here.remove("keep.md");
    std::fs::write(there.join("keep.md"), "changed on the laptop meanwhile").unwrap();
    quiet(&a, &b);
    assert_eq!(a.engine.sync_now(), 1);
    assert_eq!(here.read("keep.md").as_deref(), Some("changed on the laptop meanwhile"));
    assert_eq!(listing(there), here.all());
}

#[test]
fn two_folders_that_already_have_files_are_joined_without_losing_any() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let here = Folder::new("workspace");
    here.write("only-desk.md", "desk");
    here.write("same.md", "same");
    here.write("differs.md", "the desk's");
    let there = Folder::new("existing");
    there.write("only-laptop.md", "laptop");
    there.write("same.md", "same");
    there.write("differs.md", "the laptop's, longer");
    a.engine.share(&here.0.to_string_lossy(), true).unwrap();
    let offered = b.engine.remote_shares(&a.id()).unwrap();
    let path = b.engine.join(offered[0]["id"].as_str().unwrap(), "Notes", &there.0.to_string_lossy(), true).unwrap();
    assert_eq!(Path::new(&path), there.0.as_path());
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    let files = here.all();
    assert_eq!(there.all(), files);
    assert_eq!(files.len(), 5, "{files:?}");
    for text in ["=desk", "=laptop", "=same", "=the desk's", "=the laptop's, longer"] {
        assert!(files.iter().any(|line| line.ends_with(text)), "{text} in {files:?}");
    }
    // the workspace now shows as being here
    assert_eq!(b.engine.remote_shares(&a.id()).unwrap()[0]["here"], path.as_str());
    // and cannot be joined a second time, or into a folder inside it
    assert!(b.engine.join(offered[0]["id"].as_str().unwrap(), "Notes", &there.0.to_string_lossy(), true).is_err());
}

#[test]
fn a_folder_that_is_suddenly_empty_removes_nothing_on_the_other_computer() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[("a.md", "one"), ("b.md", "two")]);
    let there = Path::new(&there);
    // as when a disk is not connected: the folder is there, the files are not
    std::fs::remove_file(there.join("a.md")).unwrap();
    std::fs::remove_file(there.join("b.md")).unwrap();
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    assert_eq!(b.share(0)["state"], "error");
    assert!(b.share(0)["message"].as_str().unwrap().contains("empty"));
    assert_eq!(here.all(), vec!["a.md=one", "b.md=two"]);
    // the same when the desk is the one that asks
    quiet(&a, &b);
    assert_eq!(a.engine.sync_now(), 1);
    assert_eq!(a.share(0)["state"], "error");
    assert_eq!(here.all(), vec!["a.md=one", "b.md=two"]);
    // once the folder holds something again the sync goes on. From here the two
    // files look removed on purpose, so they leave the desk too (put aside, not destroyed)
    std::fs::write(there.join("c.md"), "three").unwrap();
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    assert_eq!(b.share(0)["state"], "idle");
    assert_eq!(here.all(), vec!["c.md=three"]);
}

#[test]
fn a_wrong_code_pairs_nothing_and_the_code_is_withdrawn_after_five() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    let code = a.engine.pair_start().unwrap();
    for attempt in 0..5 {
        let wrong = b.engine.pair(&a.address(), "AAAA-AAAA-AAAA").unwrap_err();
        assert!(wrong.contains("didn't match"), "attempt {attempt}: {wrong}");
    }
    let late = b.engine.pair(&a.address(), &code).unwrap_err();
    assert!(late.contains("isn't showing a code"), "{late}");
    assert_eq!(a.engine.status()["peers"].as_array().unwrap().len(), 0);
    assert_eq!(b.engine.status()["peers"].as_array().unwrap().len(), 0);
    assert!(b.engine.pair(&a.address(), "short").unwrap_err().contains("12"));
}

#[test]
fn a_code_is_typed_with_or_without_dashes_and_in_any_case() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    let code = a.engine.pair_start().unwrap();
    let shown = a.engine.status()["pairing"]["code"].as_str().unwrap().to_string();
    assert_eq!(shown.replace('-', ""), code);
    assert_eq!(shown.len(), 14);
    b.engine.pair(&a.address(), &format!(" {} ", shown.to_lowercase())).unwrap();
    wait("the pairing to be remembered", || a.engine.status()["peers"].as_array().unwrap().len() == 1);
}

#[test]
fn a_computer_that_was_forgotten_is_refused() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[("a.md", "one")]);
    a.engine.forget(&b.id());
    std::fs::write(Path::new(&there).join("a.md"), "changed after being forgotten").unwrap();
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    assert_eq!(b.share(0)["state"], "error");
    assert!(b.share(0)["message"].as_str().unwrap().contains("no longer has this computer paired"));
    assert_eq!(here.read("a.md").as_deref(), Some("one"));
    assert!(b.engine.remote_shares(&a.id()).is_err());
}

#[test]
fn a_stranger_with_the_wrong_key_gets_nothing() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, _there) = shared(&a, &b, &[("a.md", "one")]);
    // the laptop's record of the key is replaced by another key
    let peer = {
        let mut state = b.engine.0.lock();
        state.config.peers[0].key = crypto::hex(&[9u8; 32]);
        state.config.peers[0].clone()
    };
    let mut channel = b.engine.0.connect(&peer, &a.address()).unwrap();
    // the desk cannot open what is sealed with another key, and hangs up without answering
    assert!(channel.ask(&json!({ "op": "shares" }), &[]).is_err());
    assert_eq!(here.all(), vec!["a.md=one"]);
}

#[test]
fn paths_that_leave_the_workspace_are_refused_by_the_computer_that_is_asked() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, _there) = shared(&a, &b, &[("a.md", "one")]);
    let outside = here.0.parent().unwrap().join("comet-sync-escaped.md");
    let _ = std::fs::remove_file(&outside);
    let peer = b.engine.0.lock().config.peers[0].clone();
    let share = a.share(0)["id"].as_str().unwrap().to_string();
    let mut channel = b.engine.0.connect(&peer, &a.address()).unwrap();
    let (reply, _) = channel.ask(&json!({ "op": "begin", "share": share }), &[]).unwrap();
    assert_eq!(reply["ok"], true);
    for path in ["../comet-sync-escaped.md", "/tmp/comet-sync-escaped.md", "sub/../../comet-sync-escaped.md", ".git/hooks/x", "a\\b"] {
        channel.send(&json!({ "op": "put", "path": path, "hash": "7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed", "mtime": 0 }), &[]).unwrap();
        channel.send(&json!({ "more": true }), b"one").unwrap();
        channel.send(&json!({ "more": false, "ok": true }), &[]).unwrap();
        let (reply, _) = channel.recv().unwrap();
        assert_eq!(reply["ok"], false, "{path}");
        let (reply, _) = channel.ask(&json!({ "op": "delete", "path": path }), &[]).unwrap();
        assert_eq!(reply["ok"], false, "{path}");
        let (reply, _) = channel.ask(&json!({ "op": "get", "path": path }), &[]).unwrap();
        assert_eq!(reply["ok"], false, "{path}");
        let (reply, _) = channel.ask(&json!({ "op": "mkdir", "path": path }), &[]).unwrap();
        assert_eq!(reply["ok"], false, "{path}");
    }
    assert!(!outside.exists());
    // a file that was not in the list when the sync began is not replaced or removed either
    here.write("late.md", "written during the sync");
    channel.send(&json!({ "op": "put", "path": "late.md", "hash": "7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed", "mtime": 0 }), &[]).unwrap();
    channel.send(&json!({ "more": true }), b"one").unwrap();
    channel.send(&json!({ "more": false, "ok": true }), &[]).unwrap();
    assert_eq!(channel.recv().unwrap().0["ok"], false);
    assert_eq!(channel.ask(&json!({ "op": "delete", "path": "late.md" }), &[]).unwrap().0["ok"], false);
    // and one that changed since the list is not sent, replaced or removed
    here.write("a.md", "changed during the sync");
    assert_eq!(channel.ask(&json!({ "op": "get", "path": "a.md" }), &[]).unwrap().0["ok"], false);
    assert_eq!(channel.ask(&json!({ "op": "delete", "path": "a.md" }), &[]).unwrap().0["ok"], false);
    assert_eq!(here.all(), vec!["a.md=changed during the sync", "late.md=written during the sync"]);
}

#[test]
fn sync_turned_off_answers_nobody_and_a_workspace_no_longer_shared_stays_as_it_is() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[("a.md", "one")]);
    let there = Path::new(&there);

    // the desk stops sharing the workspace: the laptop keeps its copy and is told the desk doesn't have it
    a.engine.share(&here.0.to_string_lossy(), false).unwrap();
    assert_eq!(a.engine.status()["shares"].as_array().unwrap().len(), 0);
    std::fs::write(there.join("a.md"), "changed on the laptop").unwrap();
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    assert_eq!(b.share(0)["state"], "idle");
    assert!(b.share(0)["message"].as_str().unwrap().contains("doesn't have this workspace"));
    assert_eq!(here.read("a.md").as_deref(), Some("one"));

    a.engine.set_enabled(false).unwrap();
    assert_eq!(a.engine.status()["running"], false);
    quiet(&a, &b);
    assert_eq!(b.engine.sync_now(), 1);
    assert!(b.share(0)["message"].as_str().unwrap().contains("Waiting for Desk"));
    assert!(a.engine.pair_start().is_err());
}

#[test]
fn settings_survive_a_restart_and_keys_are_for_this_person_only() {
    let settings = Folder::new("settings");
    let options = Options { port: 0, discovery: false, schedule: false, rounds: 100, flush_wait: Duration::ZERO, period: Duration::from_secs(3600), watch: false, keep: None };
    let first = Engine::new(settings.0.clone(), options.clone(), Box::new(|_: &str, _: Value| {}));
    assert_eq!(first.status()["enabled"], false);
    assert_eq!(first.status()["running"], false);
    assert!(!settings.has("sync.json"), "nothing is written until sync is used");
    first.set_enabled(true).unwrap();
    first.set_name("  Study  ").unwrap();
    let other = Computer::new("Laptop");
    let code = first.pair_start().unwrap();
    other.engine.pair(&format!("127.0.0.1:{}", first.status()["port"]), &code).unwrap();
    wait("the pairing to be remembered", || first.status()["peers"].as_array().unwrap().len() == 1);
    let id = first.status()["id"].clone();
    first.set_enabled(false).unwrap();

    let second = Engine::new(settings.0.clone(), options, Box::new(|_: &str, _: Value| {}));
    assert_eq!(second.status()["id"], id);
    assert_eq!(second.status()["name"], "Study");
    assert_eq!(second.status()["peers"][0]["name"], "Laptop");
    assert_eq!(second.status()["enabled"], false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(settings.0.join("sync.json")).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}

#[test]
fn only_addresses_on_the_same_network_are_used() {
    for near in ["192.168.1.20", "10.0.0.5", "172.16.4.1", "127.0.0.1", "169.254.3.3", "100.100.1.1"] {
        assert!(nearby(&near.parse().unwrap()), "{near}");
        assert!(socket_address(near).is_ok(), "{near}");
    }
    for far in ["8.8.8.8", "172.32.0.1", "100.128.0.1", "1.1.1.1"] {
        assert!(!nearby(&far.parse().unwrap()), "{far}");
        assert!(socket_address(far).is_err(), "{far}");
    }
    assert_eq!(socket_address("192.168.1.20").unwrap().port(), PORT);
    assert_eq!(socket_address(" 192.168.1.20:5000 ").unwrap().port(), 5000);
    assert!(socket_address("").is_err());
    assert!(nearby(&"fe80::1".parse().unwrap()) && nearby(&"fd00::1".parse().unwrap()) && nearby(&"::1".parse().unwrap()));
    assert!(!nearby(&"2001:4860:4860::8888".parse().unwrap()));
}

#[test]
fn ids_names_and_codes_are_checked() {
    assert!(valid_id(&"0a".repeat(16)));
    assert!(!valid_id(&"0A".repeat(16)) && !valid_id("0a") && !valid_id(&"0g".repeat(16)));
    assert_eq!(clean_name("  My\tPC\n "), "MyPC");
    assert_eq!(clean_name(&"x".repeat(100)).len(), 60);
    assert_eq!(normal_code(" abcd-efgh 2345 "), "ABCDEFGH2345");
    // every letter of a code is one that is hard to misread
    for letter in CODE_LETTERS { assert!(!b"01IO".contains(letter)); }
}

#[test]
fn a_workspace_whose_folder_the_system_moved_is_found_again_by_its_name() {
    let settings = Folder::new("phone-settings");
    let before = Folder::new("phone-before");
    before.write("Notes/a.md", "one");
    before.write("Recipes/b.md", "two");
    let stays = Folder::new("phone-stays");
    stays.write("Work/c.md", "three");
    let options = Options { port: 0, discovery: false, schedule: false, rounds: 100, flush_wait: Duration::ZERO, period: Duration::from_secs(3600), watch: false, keep: None };
    let place = |folder: &Path, name: &str| folder.join(name).to_string_lossy().to_string();
    {
        let first = Engine::new(settings.0.clone(), options.clone(), Box::new(|_: &str, _: Value| {}));
        first.share(&place(&before.0, "Notes"), true).unwrap();
        first.share(&place(&before.0, "Recipes"), true).unwrap();
        first.share(&place(&stays.0, "Work"), true).unwrap();
    }
    assert!(settings.has("sync.json"));
    assert_eq!(rehome(&settings.0, &before.0), 0, "nothing moved, so nothing is changed");

    // the system moves the app's folder, as a phone does on an update; one workspace is nowhere any more
    let after = Folder::new("phone-after");
    std::fs::rename(before.0.join("Notes"), after.0.join("Notes")).unwrap();
    before.remove("Recipes");
    assert_eq!(rehome(&settings.0, &after.0), 1);

    let second = Engine::new(settings.0.clone(), options, Box::new(|_: &str, _: Value| {}));
    let status = second.status();
    let at = |name: &str| status["shares"].as_array().unwrap().iter()
        .find(|share| share["name"].as_str() == Some(name))
        .and_then(|share| share["path"].as_str()).unwrap_or_default().to_string();
    assert_eq!(at("Notes"), place(&after.0, "Notes"));
    assert_eq!(at("Recipes"), place(&before.0, "Recipes"), "a workspace found nowhere is left as it was");
    assert_eq!(at("Work"), place(&stays.0, "Work"), "a workspace that is where it was is left alone");
    assert_eq!(after.read("Notes/a.md").as_deref(), Some("one"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(settings.0.join("sync.json")).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600, "the keys stay for this person only");
    }

    // with no settings yet there is nothing to move, and none are made
    let empty = Folder::new("phone-empty");
    assert_eq!(rehome(&empty.0, &after.0), 0);
    assert!(!empty.has("sync.json"));
}

/// A workspace on `a`, and the copy `b` fetches of it by itself.
fn fetched(a: &Computer, b: &Computer, files: &[(&str, &str)]) -> (Folder, Folder, String) {
    let here = Folder::new("workspace");
    for (path, text) in files { here.write(path, text); }
    a.engine.share(&here.0.to_string_lossy(), true).unwrap();
    let offered = b.engine.remote_shares(&a.id()).unwrap();
    let place = Folder::new("place");
    let there = b.engine.join(offered[0]["id"].as_str().unwrap(), offered[0]["name"].as_str().unwrap(), &place.0.to_string_lossy(), false).unwrap();
    wait("the workspace to arrive", || listing(Path::new(&there)) == here.all());
    (here, place, there)
}

#[test]
fn a_sync_that_breaks_off_half_way_makes_no_conflict_of_the_next_change() {
    // A phone that is put aside in the middle of a sync, or a network that drops: the files that
    // crossed before that are on both computers, and a later change to one of them is one change.
    let (desk, phone) = (Computer::new("Desk"), Computer::new("Phone"));
    pair(&desk, &phone);
    let (here, _place, there) = shared(&desk, &phone, &[("a.md", "one")]);
    let there = Path::new(&there);
    quiet(&desk, &phone);

    // The desk sends a change; the sync breaks off after the note has crossed.
    here.write("a.md", "the second text");
    here.write("z.cut-the-sync", "the sync stops here");
    desk.engine.sync_now();
    quiet(&desk, &phone);
    assert_eq!(listing(there), vec!["a.md=the second text"], "the note crossed before the sync broke off");
    here.remove("z.cut-the-sync");
    // The note is changed again on the desk, and this time the phone comes for it.
    here.write("a.md", "a third text of it");
    assert_eq!(phone.engine.sync_now(), 1);
    quiet(&desk, &phone);
    assert_eq!(listing(there), vec!["a.md=a third text of it"], "one change, no conflict copy");
    assert_eq!(here.all(), vec!["a.md=a third text of it"]);

    // The other way round: the phone fetches a change and the sync breaks off; then the note is changed on the phone.
    here.write("a.md", "the fourth");
    here.write("z.cut-the-sync", "the sync stops here");
    phone.engine.sync_now();
    quiet(&desk, &phone);
    assert_eq!(listing(there), vec!["a.md=the fourth"]);
    here.remove("z.cut-the-sync");
    std::fs::write(there.join("a.md"), "fifth, written on the phone").unwrap();
    assert_eq!(desk.engine.sync_now(), 1);
    quiet(&desk, &phone);
    assert_eq!(here.all(), vec!["a.md=fifth, written on the phone"], "one change, no conflict copy");
    assert_eq!(listing(there), vec!["a.md=fifth, written on the phone"]);
}

#[test]
fn a_change_is_fetched_by_the_device_that_waits_for_word_of_it() {
    // The desk never starts a sync in this test, as when the phone can't be
    // connected to: whatever reaches the phone, the phone came for.
    let (desk, phone) = (Computer::new("Desk"), Computer::waiting("Phone"));
    pair(&desk, &phone);
    let (here, _place, there) = fetched(&desk, &phone, &[("a.md", "one")]);
    let there = Path::new(&there);
    wait("the desk to see the phone waiting", || desk.engine.status()["peers"][0]["online"] == true);
    assert_eq!(phone.engine.status()["peers"][0]["online"], true, "a computer that answers is on the network");

    here.write("a.md", "one, changed on the desk");
    here.write("new.md", "made on the desk");
    desk.engine.poke(&here.0.to_string_lossy());
    wait("the change to be fetched", || listing(there) == vec!["a.md=one, changed on the desk", "new.md=made on the desk"]);
    wait("the phone's window to be told", || phone.told_changed().iter().any(|path| path.ends_with("new.md")));

    // and again: each change is told, not only the first
    settled(&desk);
    here.write("a.md", "one, changed twice");
    desk.engine.poke(&here.0.to_string_lossy());
    wait("the second change to be fetched", || listing(there).contains(&"a.md=one, changed twice".to_string()));

    // what is changed on the phone still goes at once, sent by the phone
    std::fs::write(there.join("b.md"), "made on the phone").unwrap();
    phone.engine.poke(&there.to_string_lossy());
    wait("the phone's change to arrive", || here.all().contains(&"b.md=made on the phone".to_string()));
    settled(&desk);
    wait("both to hold the same", || listing(there) == here.all());
    assert!(!here.all().iter().any(|line| line.contains("conflict")), "{:?}", here.all());
}

#[test]
fn two_computers_that_both_wait_for_word_sync_each_way_and_keep_nothing_twice() {
    let (a, b) = (Computer::waiting("Desk"), Computer::waiting("Laptop"));
    pair(&a, &b);
    let (here, _place, there) = fetched(&a, &b, &[("a.md", "one")]);
    let there = Path::new(&there);

    here.write("a.md", "two, from the desk");
    a.engine.poke(&here.0.to_string_lossy());
    wait("the desk's change to arrive", || listing(there) == vec!["a.md=two, from the desk"]);
    quiet(&a, &b);

    std::fs::write(there.join("a.md"), "three, from the laptop").unwrap();
    b.engine.poke(&there.to_string_lossy());
    wait("the laptop's change to arrive", || here.all() == vec!["a.md=three, from the laptop"]);
    quiet(&a, &b);
    assert_eq!(listing(there), here.all());
}

#[test]
fn waking_opens_the_connections_again_and_forgets_nothing() {
    let (a, b) = (Computer::new("Desk"), Computer::new("Phone"));
    pair(&a, &b);
    let (here, _place, there) = shared(&a, &b, &[("a.md", "one")]);
    let there = Path::new(&there);
    quiet(&a, &b);
    let code = b.engine.pair_start().unwrap();
    b.engine.wake();
    let status = b.engine.status();
    assert_eq!(status["running"], true);
    assert_eq!(status["peers"].as_array().unwrap().len(), 1);
    assert_eq!(status["shares"].as_array().unwrap().len(), 1);
    assert_eq!(status["pairing"]["code"].as_str().unwrap().replace('-', ""), code, "a code being shown stays good");

    // it still syncs, and the desk finds it where it listens now
    here.write("a.md", "two");
    assert_eq!(b.engine.sync_now(), 1);
    assert_eq!(listing(there), vec!["a.md=two"]);
    quiet(&a, &b);
    here.write("a.md", "three");
    assert_eq!(a.engine.sync_now(), 1);
    assert_eq!(listing(there), vec!["a.md=three"]);

    // sync that is turned off stays off
    quiet(&a, &b);
    b.engine.set_enabled(false).unwrap();
    b.engine.wake();
    assert_eq!(b.engine.status()["running"], false);
}

#[test]
fn a_workspace_fetched_again_takes_nothing_away_when_its_first_sync_breaks_off() {
    // A workspace is removed from the phone and fetched again. The phone remembers nothing of it now,
    // the desk still remembers every file both had. The phone is put aside half way through fetching:
    // what it has not got yet must not look, to the desk, like something the phone removed.
    let (desk, phone) = (Computer::new("Desk"), Computer::new("Phone"));
    pair(&desk, &phone);
    let (here, _place, there) = shared(&desk, &phone, &[("a/one.md", "one"), ("z/last.md", "last")]);
    quiet(&desk, &phone);
    assert_eq!(listing(Path::new(&there)), here.all());

    phone.engine.share(&there, false).unwrap();
    std::fs::remove_dir_all(&there).unwrap();
    here.write("m.cut-the-sync", "the sync stops here");
    let offered = phone.engine.remote_shares(&desk.id()).unwrap();
    let again = Folder::new("again");
    let there = phone.engine.join(offered[0]["id"].as_str().unwrap(), offered[0]["name"].as_str().unwrap(), &again.0.to_string_lossy(), false).unwrap();
    let there = Path::new(&there);
    quiet(&desk, &phone);
    phone.engine.sync_now();
    quiet(&desk, &phone);
    assert_eq!(listing(there), vec!["a/", "a/one.md=one"], "the first folder arrived before the sync broke off");

    // Now the desk is the one that asks.
    here.remove("m.cut-the-sync");
    assert_eq!(desk.engine.sync_now(), 1);
    quiet(&desk, &phone);
    assert_eq!(here.all(), vec!["a/", "a/one.md=one", "z/", "z/last.md=last"], "nothing left the desk");
    assert_eq!(listing(there), here.all(), "and the rest arrived on the phone");
    assert_eq!(desk.engine.replaced()["files"], 0, "nothing was put aside on the desk");
}

#[test]
fn replaced_files_are_counted_limited_and_cleared() {
    let (desk, laptop) = (Computer::new("Desk"), Computer::new("Laptop"));
    pair(&desk, &laptop);
    let (here, _place, _there) = shared(&desk, &laptop, &[("a.md", "the first text")]);
    quiet(&desk, &laptop);
    assert_eq!(laptop.engine.replaced()["files"], 0);
    assert_eq!(laptop.engine.replaced()["days"], 30);
    assert_eq!(laptop.engine.replaced()["megabytes"], 500);

    // a change arrives: the version the laptop had is put aside
    here.write("a.md", "the second text, longer");
    assert_eq!(desk.engine.sync_now(), 1);
    quiet(&desk, &laptop);
    assert_eq!(laptop.engine.replaced()["files"], 1);
    assert_eq!(laptop.engine.replaced()["bytes"], "the first text".len());

    // the choice is remembered, and kept within what makes sense
    let chosen = laptop.engine.set_replaced(7, 100);
    assert_eq!((chosen["days"].as_u64(), chosen["megabytes"].as_u64()), (Some(7), Some(100)));
    assert_eq!(chosen["files"], 1, "what the latest sync put aside stays");
    let chosen = laptop.engine.set_replaced(0, 10_000_000);
    assert_eq!((chosen["days"].as_u64(), chosen["megabytes"].as_u64()), (Some(1), Some(100_000)));

    let cleared = laptop.engine.clear_replaced().unwrap();
    assert_eq!(cleared["files"], 0);
    assert_eq!(cleared["bytes"], 0);
}

/// What the phone keeps outside the app, in the test of an app that is removed.
static KEPT: Mutex<Vec<u8>> = Mutex::new(Vec::new());

#[test]
fn an_app_removed_and_installed_anew_is_still_the_same_device() {
    let desk = Computer::new("Desk");
    let options = Options { port: 0, discovery: false, schedule: false, rounds: 100, flush_wait: Duration::ZERO, period: Duration::from_secs(3600), watch: false, keep: Some(|bytes: &[u8]| *KEPT.lock().unwrap() = bytes.to_vec()) };
    let notes = Folder::new("workspace");
    notes.write("a.md", "one");
    notes.write("sub/b.md", "two");
    desk.engine.share(&notes.0.to_string_lossy(), true).unwrap();

    let (settings, home) = (Folder::new("phone-settings"), Folder::new("phone-home"));
    let phone = Engine::new(settings.0.clone(), options.clone(), Box::new(|_: &str, _: Value| {}));
    phone.set_enabled(true).unwrap();
    let code = desk.engine.pair_start().unwrap();
    phone.pair(&desk.address(), &code).unwrap();
    let offered = phone.remote_shares(&desk.id()).unwrap();
    phone.join(offered[0]["id"].as_str().unwrap(), "Notes", &home.0.to_string_lossy(), false).unwrap();
    settled(&desk);
    assert_eq!(phone.sync_now(), 1);
    settled(&desk);
    let id = phone.status()["id"].clone();
    phone.set_enabled(false).unwrap();
    phone.set_enabled(true).unwrap();
    phone.0.stop();
    let kept = KEPT.lock().unwrap().clone();
    assert!(!restore(&settings.0, &home.0, &kept), "settings that are there are left alone");

    // the app is removed with all it had, and installed anew in another place
    drop((phone, settings, home));
    let (settings, home) = (Folder::new("phone-settings-2"), Folder::new("phone-home-2"));
    assert!(!restore(&settings.0, &home.0, b"not settings"));
    assert!(restore(&settings.0, &home.0, &kept));
    let phone = Engine::new(settings.0.clone(), options, Box::new(|_: &str, _: Value| {}));
    assert_eq!(phone.status()["id"], id);
    assert_eq!(phone.status()["enabled"], true);
    assert_eq!(phone.status()["peers"][0]["id"], desk.id());
    assert_eq!(phone.sync_now(), 1);
    settled(&desk);
    assert_eq!(home.read("Notes/a.md").as_deref(), Some("one"));
    assert_eq!(home.read("Notes/sub/b.md").as_deref(), Some("two"));
    assert_eq!(notes.all(), vec!["a.md=one", "sub/", "sub/b.md=two"], "nothing is removed on the computer");
    assert_eq!(desk.engine.status()["peers"].as_array().unwrap().len(), 1, "no second device");
}

#[test]
fn a_paired_computer_whose_address_changed_is_found_again_when_it_says_hello() {
    let (phone, desk) = (Computer::new("Phone"), Computer::new("Desk"));
    pair(&desk, &phone);
    let hello = json!({ "comet": "sync", "v": 1, "id": desk.id(), "name": "Desk", "port": 47820 }).to_string();
    let from: SocketAddr = "192.168.1.77:47821".parse().unwrap();
    assert!(phone.engine.0.heard(hello.as_bytes(), from), "at a new address it is news, and is answered");
    assert!(!phone.engine.0.heard(hello.as_bytes(), from), "and only once");
    assert!(phone.engine.0.in_sight());
    assert_eq!(phone.engine.status()["peers"][0]["address"], "192.168.1.77:47820");

    let around: Vec<Ipv4Addr> = neighbours(Ipv4Addr::new(192, 168, 1, 20)).collect();
    assert_eq!(around.len(), 253);
    assert!(around.contains(&Ipv4Addr::new(192, 168, 1, 77)) && !around.contains(&Ipv4Addr::new(192, 168, 1, 20)));
}
