//! What a sync has to do, worked out from three lists: the files here, the
//! files on the other computer, and what both had the last time they agreed.
//! Nothing here touches a disk or a network.

use super::tree::{Entry, Scan};
use std::collections::{BTreeMap, BTreeSet};

/// What both computers had after their last sync: path → content hash ("dir" for a folder).
pub type Base = BTreeMap<String, String>;

#[derive(Clone, Debug, PartialEq)]
pub enum Step {
    /// Changed there, not here: bring it.
    Pull,
    /// Changed here, not there: send it.
    Push,
    /// Removed there, untouched here: remove it here.
    DropLocal,
    /// Removed here, untouched there: remove it there.
    DropRemote,
    /// Changed on both: the newer keeps the name, the other is kept beside it.
    Clash { keep_local: bool },
}

#[derive(Clone, Debug, PartialEq)]
pub enum Folder {
    MakeLocal,
    MakeRemote,
    /// Removed there: remove here if it is empty by then.
    DropLocal,
    /// Removed here: remove there if it is empty by then.
    DropRemote,
}

#[derive(Default, Debug)]
pub struct Plan {
    pub steps: Vec<(String, Step)>,
    pub folders: Vec<(String, Folder)>,
    /// The same on both sides already: what the next base starts from.
    pub agreed: Base,
    /// Left alone this time, with the reason.
    pub left: Vec<(String, &'static str)>,
}

fn file<'a>(scan: &'a Scan, path: &str) -> Option<&'a Entry> {
    scan.entries.get(path).filter(|entry| !entry.dir)
}

fn folder(scan: &Scan, path: &str) -> bool {
    scan.entries.get(path).is_some_and(|entry| entry.dir)
}

pub fn plan(local: &Scan, remote: &Scan, base: &Base) -> Plan {
    let mut plan = Plan::default();
    let paths: BTreeSet<&str> = local.entries.keys().chain(remote.entries.keys()).chain(base.keys()).map(String::as_str).collect();
    for path in paths {
        let was = base.get(path);
        let carry = |plan: &mut Plan, reason: &'static str| {
            if let Some(hash) = was { plan.agreed.insert(path.to_string(), hash.clone()); }
            if !reason.is_empty() { plan.left.push((path.to_string(), reason)); }
        };
        if local.is_unknown(path) { carry(&mut plan, "it couldn't be read on this computer"); continue; }
        if remote.is_unknown(path) { carry(&mut plan, "it couldn't be read on the other computer"); continue; }
        let (here, there) = (folder(local, path), folder(remote, path));
        let (mine, theirs) = (file(local, path), file(remote, path));
        if (here && theirs.is_some()) || (there && mine.is_some()) {
            carry(&mut plan, "it is a folder on one computer and a file on the other");
            continue;
        }
        if here || there {
            let was_folder = was.is_some_and(|hash| hash == "dir");
            match (here, there) {
                (true, true) => { plan.agreed.insert(path.to_string(), "dir".into()); }
                (true, false) => plan.folders.push((path.to_string(), if was_folder { Folder::DropLocal } else { Folder::MakeRemote })),
                _ => plan.folders.push((path.to_string(), if was_folder { Folder::DropRemote } else { Folder::MakeLocal })),
            }
            continue;
        }
        // from here on the path is a file, or nothing, on both sides
        let was = was.filter(|hash| hash.as_str() != "dir");
        let (l, r) = (mine.map(|entry| &entry.hash), theirs.map(|entry| &entry.hash));
        if l == r {
            if let Some(hash) = l { plan.agreed.insert(path.to_string(), hash.clone()); }
            continue;
        }
        let step = if was == l {
            if r.is_some() { Step::Pull } else { Step::DropLocal }
        } else if was == r {
            if l.is_some() { Step::Push } else { Step::DropRemote }
        } else {
            match (mine, theirs) {
                // removed on one side, changed on the other: the change wins
                (None, _) => Step::Pull,
                (_, None) => Step::Push,
                (Some(mine), Some(theirs)) => Step::Clash { keep_local: (mine.mtime, &mine.hash) > (theirs.mtime, &theirs.hash) },
            }
        };
        plan.steps.push((path.to_string(), step));
    }
    plan
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(hash: &str, mtime: u64) -> Entry { Entry { dir: false, size: 1, mtime, hash: hash.into() } }
    fn dir() -> Entry { Entry { dir: true, size: 0, mtime: 0, hash: "dir".into() } }
    fn scan(items: &[(&str, Entry)]) -> Scan {
        Scan { entries: items.iter().map(|(path, entry)| (path.to_string(), entry.clone())).collect(), ..Scan::default() }
    }
    fn base(items: &[(&str, &str)]) -> Base { items.iter().map(|(path, hash)| (path.to_string(), hash.to_string())).collect() }
    fn only(plan: &Plan) -> Step {
        assert_eq!(plan.steps.len(), 1, "{plan:?}");
        plan.steps[0].1.clone()
    }

    #[test]
    fn nothing_to_do_when_both_sides_are_the_same() {
        let both = scan(&[("a.md", entry("1", 5)), ("d", dir())]);
        let plan = plan(&both, &both, &Base::new());
        assert!(plan.steps.is_empty() && plan.folders.is_empty() && plan.left.is_empty());
        assert_eq!(plan.agreed, base(&[("a.md", "1"), ("d", "dir")]));
    }

    #[test]
    fn a_change_on_one_side_goes_to_the_other() {
        let was = base(&[("a.md", "1")]);
        assert_eq!(only(&plan(&scan(&[("a.md", entry("2", 9))]), &scan(&[("a.md", entry("1", 5))]), &was)), Step::Push);
        assert_eq!(only(&plan(&scan(&[("a.md", entry("1", 5))]), &scan(&[("a.md", entry("2", 9))]), &was)), Step::Pull);
        // even when the changed one carries the older time
        assert_eq!(only(&plan(&scan(&[("a.md", entry("1", 9))]), &scan(&[("a.md", entry("2", 1))]), &was)), Step::Pull);
    }

    #[test]
    fn a_new_file_goes_to_the_side_that_lacks_it() {
        assert_eq!(only(&plan(&scan(&[("a.md", entry("1", 5))]), &scan(&[]), &Base::new())), Step::Push);
        assert_eq!(only(&plan(&scan(&[]), &scan(&[("a.md", entry("1", 5))]), &Base::new())), Step::Pull);
    }

    #[test]
    fn a_removal_travels_only_when_the_other_side_did_not_change_the_file() {
        let was = base(&[("a.md", "1")]);
        assert_eq!(only(&plan(&scan(&[]), &scan(&[("a.md", entry("1", 5))]), &was)), Step::DropRemote);
        assert_eq!(only(&plan(&scan(&[("a.md", entry("1", 5))]), &scan(&[]), &was)), Step::DropLocal);
        // removed here, changed there: the change wins and the file comes back
        assert_eq!(only(&plan(&scan(&[]), &scan(&[("a.md", entry("2", 5))]), &was)), Step::Pull);
        assert_eq!(only(&plan(&scan(&[("a.md", entry("2", 5))]), &scan(&[]), &was)), Step::Push);
        // removed on both: nothing to do, and it leaves the base
        let plan = plan(&scan(&[]), &scan(&[]), &was);
        assert!(plan.steps.is_empty() && plan.agreed.is_empty());
    }

    #[test]
    fn without_a_base_nothing_is_ever_removed() {
        let local = scan(&[("mine.md", entry("1", 5)), ("both.md", entry("2", 5)), ("differs.md", entry("3", 9))]);
        let remote = scan(&[("theirs.md", entry("4", 5)), ("both.md", entry("2", 7)), ("differs.md", entry("5", 1))]);
        let plan = plan(&local, &remote, &Base::new());
        assert_eq!(plan.steps, vec![
            ("differs.md".to_string(), Step::Clash { keep_local: true }),
            ("mine.md".to_string(), Step::Push),
            ("theirs.md".to_string(), Step::Pull),
        ]);
        assert_eq!(plan.agreed, base(&[("both.md", "2")]));
    }

    #[test]
    fn when_both_changed_the_newer_keeps_the_name_and_both_sides_agree_on_which() {
        let was = base(&[("a.md", "1")]);
        let older = entry("2", 100);
        let newer = entry("3", 200);
        assert_eq!(only(&plan(&scan(&[("a.md", newer.clone())]), &scan(&[("a.md", older.clone())]), &was)), Step::Clash { keep_local: true });
        assert_eq!(only(&plan(&scan(&[("a.md", older.clone())]), &scan(&[("a.md", newer.clone())]), &was)), Step::Clash { keep_local: false });
        // the same time: still one winner, the same one whichever computer decides
        let (x, y) = (entry("aaa", 100), entry("bbb", 100));
        assert_eq!(only(&plan(&scan(&[("a.md", x.clone())]), &scan(&[("a.md", y.clone())]), &was)), Step::Clash { keep_local: false });
        assert_eq!(only(&plan(&scan(&[("a.md", y)]), &scan(&[("a.md", x)]), &was)), Step::Clash { keep_local: true });
    }

    #[test]
    fn both_making_the_same_change_is_not_a_conflict() {
        let was = base(&[("a.md", "1")]);
        let plan = plan(&scan(&[("a.md", entry("2", 5))]), &scan(&[("a.md", entry("2", 9))]), &was);
        assert!(plan.steps.is_empty());
        assert_eq!(plan.agreed, base(&[("a.md", "2")]));
    }

    #[test]
    fn what_could_not_be_read_is_left_alone_and_remembered() {
        let was = base(&[("locked/a.md", "1"), ("b.md", "2")]);
        let mut local = scan(&[("b.md", entry("2", 5))]);
        local.unknown.push("locked".into());
        let remote = scan(&[("locked", dir()), ("locked/a.md", entry("1", 5)), ("locked/new.md", entry("9", 5)), ("b.md", entry("2", 5))]);
        let plan = plan(&local, &remote, &was);
        // not seen here does not mean removed here
        assert!(plan.steps.is_empty() && plan.folders.is_empty(), "{plan:?}");
        assert_eq!(plan.agreed, base(&[("locked/a.md", "1"), ("b.md", "2")]));
        assert_eq!(plan.left.len(), 3);

        let mut remote = scan(&[]);
        remote.unknown.push("b.md".into());
        let plan = super::plan(&scan(&[]), &remote, &base(&[("b.md", "2")]));
        assert!(plan.steps.is_empty());
        assert_eq!(plan.agreed, base(&[("b.md", "2")]));
    }

    #[test]
    fn folders_are_made_where_missing_and_removed_only_when_they_were_agreed() {
        let plan = plan(&scan(&[("new", dir()), ("old", dir())]), &scan(&[("theirs", dir()), ("gone", dir())]), &base(&[("old", "dir"), ("gone", "dir")]));
        assert_eq!(plan.folders, vec![
            ("gone".to_string(), Folder::DropRemote),
            ("new".to_string(), Folder::MakeRemote),
            ("old".to_string(), Folder::DropLocal),
            ("theirs".to_string(), Folder::MakeLocal),
        ]);
    }

    #[test]
    fn a_file_on_one_side_and_a_folder_on_the_other_is_left_alone() {
        let plan = plan(&scan(&[("x", entry("1", 5))]), &scan(&[("x", dir()), ("x/y.md", entry("2", 5))]), &Base::new());
        assert_eq!(plan.left, vec![("x".to_string(), "it is a folder on one computer and a file on the other")]);
        // the file inside is still asked for; saving it fails later and is reported there
        assert_eq!(plan.steps, vec![("x/y.md".to_string(), Step::Pull)]);
    }

    #[test]
    fn a_folder_that_became_a_file_is_treated_as_a_new_file() {
        let plan = plan(&scan(&[("x", entry("1", 5))]), &scan(&[]), &base(&[("x", "dir")]));
        assert_eq!(only(&plan), Step::Push);
    }
}
