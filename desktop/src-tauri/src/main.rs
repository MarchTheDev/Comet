// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Started by an AI assistant's app, to be asked for notes: no window then.
    if std::env::args().nth(1).as_deref() == Some("--mcp") { return comet_lib::mcp::serve(); }
    comet_lib::run()
}
