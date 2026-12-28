// On a phone the system starts the library (see `run` in lib.rs); this is the
// entry point for running the same app in a window on a computer while working on it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    comet_mobile_lib::run()
}
