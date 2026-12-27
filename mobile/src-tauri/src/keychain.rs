//! A copy of the sync settings in the iPhone's keychain: who this device is, and
//! the computers it is paired with. iOS leaves it there when the app is removed,
//! and gives it back to an app signed with the same Apple ID.

use security_framework::passwords::{get_generic_password, set_generic_password};

const SERVICE: &str = "com.comet.mobile";
const ACCOUNT: &str = "sync";

/// A copy that can't be written is no reason to stop: the settings themselves are in a file.
pub fn keep(settings: &[u8]) { let _ = set_generic_password(SERVICE, ACCOUNT, settings); }

pub fn kept() -> Option<Vec<u8>> { get_generic_password(SERVICE, ACCOUNT).ok() }
