fn main() {
  let attributes =
    tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
      "open_workspace_folder",
      "create_workspace_folder",
      "save_workspace",
      "reload_workspace",
      "import_project_folder",
      "git_status",
      "git_fetch",
      "git_commit",
    ]));
  tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
