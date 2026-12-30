//! Comet Mobile: what the phone or tablet itself does for the app's window.
//!
//! Besides the small taps that are felt (a plugin), two things: the files of the workspaces kept on this device (files.rs),
//! and the sync with this person's other devices (sync.rs), which is the same
//! engine the desktop app uses, from `shared/sync`.

mod files;
#[cfg(target_os = "ios")]
mod keychain;
mod player;
mod sync;
mod web;

use tauri::{Emitter, Manager};

/// Where the workspaces are kept: the app's own documents folder. On an iPhone
/// or iPad that is what the Files app shows under Comet; on Android it is the
/// app's folder on the shared storage. No permission is needed for either, and
/// no other app's files are ever looked at.
///
/// Run in a window on a computer while working on the app, it must not be the
/// person's real Documents folder, so there it is a folder among the app's own data.
fn workspaces_folder(app: &tauri::App) -> std::path::PathBuf {
    let own = app.path().app_data_dir().map(|dir| dir.join("Workspaces"));
    #[cfg(mobile)]
    let found = app.path().document_dir().or(own);
    #[cfg(not(mobile))]
    let found = own;
    found.unwrap_or_else(|_| std::env::temp_dir().join("comet-mobile-workspaces"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_haptics::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let home = workspaces_folder(app);
            let _ = std::fs::create_dir_all(&home);

            let settings = app.path().app_config_dir().unwrap_or_else(|_| std::env::temp_dir().join("comet-mobile"));
            #[allow(unused_mut)]
            let mut options = comet_sync::Options::default();
            // Removing the app takes its settings with it, but not what is in the keychain.
            #[cfg(target_os = "ios")]
            {
                options.keep = Some(keychain::keep);
                if let Some(kept) = keychain::kept() { comet_sync::restore(&settings, &home, &kept); }
            }
            // The system may have moved the app's folder since last time.
            comet_sync::rehome(&settings, &home);
            // The sync opens no connection until it is turned on in the app.
            let events = app.handle().clone();
            app.manage(comet_sync::Engine::new(settings, options, Box::new(move |event: &str, payload: serde_json::Value| {
                let _ = events.emit(event, payload);
            })));
            // Films and music are played straight from their files, and from nowhere but the workspaces.
            let scope = app.asset_protocol_scope();
            scope.allow_directory(&home, true)?;
            if let Ok(resolved) = home.canonicalize() { scope.allow_directory(resolved, true)?; }
            app.manage(files::Home(home));

            // The window is made here and not from the configuration, so that an iPhone can be told to leave out the
            // strip with "Done" it puts over its keyboard: the note's own row of buttons is there.
            let config = app.config().app.windows.first().ok_or("the window is not described")?.clone();
            let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?;
            #[cfg(target_os = "ios")]
            let window = window.with_input_accessory_view_builder(|_webview| None);
            window.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            files::mobile_home,
            files::mobile_list,
            files::mobile_all,
            files::mobile_read,
            files::mobile_write,
            files::mobile_bytes,
            files::mobile_create_note,
            files::mobile_create_folder,
            files::mobile_add_file,
            files::mobile_rename,
            files::mobile_move,
            files::mobile_delete,
            files::mobile_search,
            sync::lan_sync_status,
            sync::lan_sync_set_enabled,
            sync::lan_sync_set_name,
            sync::lan_sync_pair_start,
            sync::lan_sync_pair_stop,
            sync::lan_sync_pair,
            sync::lan_sync_forget,
            sync::lan_sync_share,
            sync::lan_sync_remote,
            sync::lan_sync_join,
            sync::lan_sync_now,
            sync::lan_sync_poke,
            sync::lan_sync_flushed,
            sync::lan_sync_wake,
            sync::lan_sync_replaced,
            sync::lan_sync_set_replaced,
            sync::lan_sync_clear_replaced,
            web::mobile_fetch_text,
            web::mobile_fetch_image,
            player::mobile_player
        ])
        .run(tauri::generate_context!())
        .expect("error while running Comet Mobile");
}
