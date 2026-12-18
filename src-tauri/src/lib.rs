mod git;
mod workspace;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri_plugin_dialog::DialogExt;
use workspace::{NativeWorkspace, ProjectFileEntry, Session};

#[derive(Default)]
struct WorkspaceState(Arc<Mutex<Option<Session>>>);

fn main_window(window: &tauri::WebviewWindow) -> Result<(), String> {
  if window.label() != "main" {
    return Err("Workspace commands are only available to the main window".into());
  }
  Ok(())
}

fn workspace_root(state: &tauri::State<'_, WorkspaceState>) -> Result<PathBuf, String> {
  let guard = state.0.lock().map_err(|e| e.to_string())?;
  let session = guard
    .as_ref()
    .ok_or("Open a workspace folder before using Git.")?;
  Ok(session.root_path().to_path_buf())
}

#[tauri::command]
async fn open_workspace_folder(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
) -> Result<Option<NativeWorkspace>, String> {
  main_window(&window)?;
  let state = state.0.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let Some(folder) = window.dialog().file().blocking_pick_folder() else {
      return Ok(None);
    };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    let (session, workspace) = Session::open(&path)?;
    *state.lock().map_err(|e| e.to_string())? = Some(session);
    Ok(Some(workspace))
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn create_workspace_folder(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
  entries: Vec<ProjectFileEntry>,
) -> Result<Option<NativeWorkspace>, String> {
  main_window(&window)?;
  let state = state.0.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let Some(folder) = window.dialog().file().blocking_pick_folder() else {
      return Ok(None);
    };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    let (session, workspace) = Session::create(&path, entries)?;
    *state.lock().map_err(|e| e.to_string())? = Some(session);
    Ok(Some(workspace))
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_workspace(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
  token: String,
  entries: Vec<ProjectFileEntry>,
) -> Result<(), String> {
  main_window(&window)?;
  let state = state.0.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let mut guard = state.lock().map_err(|e| e.to_string())?;
    let session = guard.as_mut().ok_or("No folder is open")?;
    session.save_with_token(&token, entries)
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn reload_workspace(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
  token: String,
) -> Result<NativeWorkspace, String> {
  main_window(&window)?;
  let state = state.0.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let guard = state.lock().map_err(|e| e.to_string())?;
    let session = guard.as_ref().ok_or("No folder is open")?;
    session.snapshot_with_token(&token)
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_project_folder(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
) -> Result<Option<NativeWorkspace>, String> {
  main_window(&window)?;
  let state = state.0.clone();
  tauri::async_runtime::spawn_blocking(move || {
    let Some(folder) = window.dialog().file().blocking_pick_folder() else {
      return Ok(None);
    };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    let (session, workspace) = Session::open(&path)?;
    *state.lock().map_err(|e| e.to_string())? = Some(session);
    Ok(Some(workspace))
  })
  .await
  .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_status(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
) -> Result<git::GitStatus, String> {
  main_window(&window)?;
  let root = workspace_root(&state)?;
  tauri::async_runtime::spawn_blocking(move || git::status(&root))
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_fetch(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
) -> Result<git::GitStatus, String> {
  main_window(&window)?;
  let root = workspace_root(&state)?;
  tauri::async_runtime::spawn_blocking(move || git::fetch(&root))
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_commit(
  window: tauri::WebviewWindow,
  state: tauri::State<'_, WorkspaceState>,
  message: String,
) -> Result<git::GitCommitResult, String> {
  main_window(&window)?;
  let root = workspace_root(&state)?;
  tauri::async_runtime::spawn_blocking(move || git::commit(&root, &message))
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .manage(WorkspaceState::default())
    .plugin(tauri_plugin_dialog::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      open_workspace_folder,
      create_workspace_folder,
      save_workspace,
      reload_workspace,
      import_project_folder,
      git_status,
      git_fetch,
      git_commit
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
