//! Sync between this person's devices on the same network, as the desktop window sees it.
//!
//! The engine itself is the `comet-sync` crate in `shared/sync`, which Comet
//! Mobile is built from as well. Here is only what the desktop window can ask
//! of it; everything it does is written there.

pub use comet_sync::{Engine, Options};
use serde_json::Value;

// ---- what the window can ask for -------------------------------------------

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn lan_sync_status(engine: tauri::State<'_, Engine>, zone: Option<i32>) -> Value {
    if let Some(zone) = zone { engine.set_zone(zone); }
    engine.status()
}

#[tauri::command]
pub async fn lan_sync_set_enabled(engine: tauri::State<'_, Engine>, on: bool) -> Result<(), String> {
    let engine = engine.inner().clone();
    blocking(move || engine.set_enabled(on)).await
}

#[tauri::command]
pub fn lan_sync_set_name(engine: tauri::State<'_, Engine>, name: String) -> Result<(), String> { engine.set_name(&name) }

#[tauri::command]
pub fn lan_sync_pair_start(engine: tauri::State<'_, Engine>) -> Result<String, String> { engine.pair_start() }

#[tauri::command]
pub fn lan_sync_pair_stop(engine: tauri::State<'_, Engine>) { engine.pair_stop() }

#[tauri::command]
pub async fn lan_sync_pair(engine: tauri::State<'_, Engine>, address: String, code: String) -> Result<String, String> {
    let engine = engine.inner().clone();
    blocking(move || engine.pair(&address, &code)).await
}

#[tauri::command]
pub fn lan_sync_forget(engine: tauri::State<'_, Engine>, peer: String) { engine.forget(&peer) }

#[tauri::command]
pub fn lan_sync_share(engine: tauri::State<'_, Engine>, path: String, on: bool) -> Result<(), String> { engine.share(&path, on) }

#[tauri::command]
pub async fn lan_sync_remote(engine: tauri::State<'_, Engine>, peer: String) -> Result<Value, String> {
    let engine = engine.inner().clone();
    blocking(move || engine.remote_shares(&peer)).await
}

#[tauri::command]
pub async fn lan_sync_join(engine: tauri::State<'_, Engine>, share: String, name: String, folder: String, merge: bool) -> Result<String, String> {
    let engine = engine.inner().clone();
    blocking(move || engine.join(&share, &name, &folder, merge)).await
}

#[tauri::command]
pub async fn lan_sync_now(engine: tauri::State<'_, Engine>) -> Result<usize, String> {
    let engine = engine.inner().clone();
    blocking(move || Ok(engine.sync_now())).await
}

#[tauri::command]
pub fn lan_sync_poke(engine: tauri::State<'_, Engine>, path: String) { engine.poke(&path) }

#[tauri::command]
pub fn lan_sync_flushed(engine: tauri::State<'_, Engine>, id: u64) { engine.flushed(id) }

/// How much is put aside, and for how long it is kept.
#[tauri::command]
pub async fn lan_sync_replaced(engine: tauri::State<'_, Engine>) -> Result<Value, String> {
    let engine = engine.inner().clone();
    blocking(move || Ok(engine.replaced())).await
}

#[tauri::command]
pub async fn lan_sync_set_replaced(engine: tauri::State<'_, Engine>, days: u64, megabytes: u64) -> Result<Value, String> {
    let engine = engine.inner().clone();
    blocking(move || Ok(engine.set_replaced(days, megabytes))).await
}

#[tauri::command]
pub async fn lan_sync_clear_replaced(engine: tauri::State<'_, Engine>) -> Result<Value, String> {
    let engine = engine.inner().clone();
    blocking(move || engine.clear_replaced()).await
}

#[tauri::command]
pub fn lan_sync_open_replaced(app: tauri::AppHandle, engine: tauri::State<'_, Engine>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let folder = engine.replaced_folder();
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    app.opener().open_path(folder.to_string_lossy().to_string(), None::<&str>).map_err(|error| error.to_string())
}
