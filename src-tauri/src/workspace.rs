use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
use cap_std::ambient_authority;
use cap_std::fs::{Dir, OpenOptions};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use uuid::Uuid;

const IMAGE_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "svg"];

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ProjectFileEntry {
  path: String,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  text: Option<String>,
  /// Base64-encoded binary payload for image assets.
  #[serde(default, skip_serializing_if = "Option::is_none")]
  data: Option<String>,
}

#[derive(Serialize)]
pub struct NativeWorkspace {
  token: String,
  name: String,
  pub(crate) entries: Vec<ProjectFileEntry>,
}

pub struct Session {
  root: Dir,
  root_path: PathBuf,
  token: String,
  baseline: BTreeMap<String, Vec<u8>>,
}

fn err(context: &str, error: impl std::fmt::Display) -> String {
  format!("{context}: {error}")
}

fn valid_segment(segment: &str) -> bool {
  if segment.is_empty()
    || segment == "."
    || segment == ".."
    || segment.ends_with(['.', ' '])
    || segment
      .chars()
      .any(|c| c.is_control() || "<>:\"\\|?*".contains(c))
  {
    return false;
  }
  let stem = segment.split('.').next().unwrap_or("").to_ascii_uppercase();
  !matches!(
    stem.as_str(),
    "CON"
      | "PRN"
      | "AUX"
      | "NUL"
      | "COM1"
      | "COM2"
      | "COM3"
      | "COM4"
      | "COM5"
      | "COM6"
      | "COM7"
      | "COM8"
      | "COM9"
      | "LPT1"
      | "LPT2"
      | "LPT3"
      | "LPT4"
      | "LPT5"
      | "LPT6"
      | "LPT7"
      | "LPT8"
      | "LPT9"
  )
}

fn document(path: &str) -> bool {
  let lower = path.to_ascii_lowercase();
  lower.ends_with(".md") || lower.ends_with(".markdown") || lower.ends_with(".txt")
}

fn image(path: &str) -> bool {
  let lower = path.to_ascii_lowercase();
  IMAGE_EXTENSIONS
    .iter()
    .any(|ext| lower.ends_with(&format!(".{ext}")))
}

fn validate_path(path: &str) -> Result<(), String> {
  if path == "project.json" {
    return Ok(());
  }
  let parts: Vec<_> = path.split('/').collect();
  if parts.len() < 2
    || parts.len() > 66
    || parts[0] != "docs"
    || !parts.iter().all(|p| valid_segment(p))
    || !(document(path) || image(path))
  {
    return Err(format!("Invalid project path: {path}"));
  }
  Ok(())
}

fn validate_metadata(text: &str) -> Result<(), String> {
  let value: serde_json::Value =
    serde_json::from_str(text).map_err(|e| err("Invalid project.json", e))?;
  let object = value
    .as_object()
    .ok_or("project.json must contain an object")?;
  if let Some(app) = object.get("app") {
    if app.as_str() != Some("docin") {
      return Err("project.json is not a Docin project".into());
    }
  }
  if let Some(version) = object.get("schemaVersion") {
    let version = version.as_u64().ok_or("Invalid project schema version")?;
    if version != 1 {
      return Err(format!("Unsupported project schema version {version}"));
    }
  }
  Ok(())
}

fn entry_bytes(entry: &ProjectFileEntry) -> Result<Vec<u8>, String> {
  let is_asset = entry.path != "project.json" && image(&entry.path);
  match (&entry.text, &entry.data) {
    (Some(text), None) if !is_asset => Ok(text.as_bytes().to_vec()),
    (None, Some(data)) if is_asset => BASE64
      .decode(data)
      .map_err(|e| format!("Invalid base64 payload for {}: {e}", entry.path)),
    _ => Err(format!(
      "{} must carry {} payload",
      entry.path,
      if is_asset { "binary" } else { "text" }
    )),
  }
}

fn validate_entries(entries: Vec<ProjectFileEntry>) -> Result<BTreeMap<String, Vec<u8>>, String> {
  let mut result = BTreeMap::new();
  let mut aliases = HashSet::new();
  let mut components = BTreeMap::<String, String>::new();
  for entry in entries {
    validate_path(&entry.path)?;
    let segments: Vec<_> = entry.path.split('/').collect();
    for end in 1..=segments.len() {
      let component = segments[..end].join("/");
      let key = component.to_lowercase();
      if let Some(previous) = components.insert(key, component.clone()) {
        if previous != component {
          return Err(format!("Case-conflicting path: {component}"));
        }
      }
    }
    let payload = entry_bytes(&entry)?;
    if entry.path == "project.json" {
      let text = String::from_utf8(payload.clone())
        .map_err(|e| format!("project.json is not UTF-8: {e}"))?;
      validate_metadata(&text)?;
    }
    if !aliases.insert(entry.path.to_lowercase())
      || result.insert(entry.path.clone(), payload).is_some()
    {
      return Err(format!(
        "Duplicate or case-alias project path: {}",
        entry.path
      ));
    }
  }
  Ok(result)
}

fn read_bytes(dir: &Dir, name: &str) -> Result<Vec<u8>, String> {
  let mut options = OpenOptions::new();
  options.read(true).follow(FollowSymlinks::No);
  let mut file = dir.open_with(name, &options).map_err(|e| err(name, e))?;
  if !file.metadata().map_err(|e| err(name, e))?.is_file() {
    return Err(format!("{name} is not a regular file"));
  }
  let mut bytes = Vec::new();
  file.read_to_end(&mut bytes).map_err(|e| err(name, e))?;
  Ok(bytes)
}

fn read_file(dir: &Dir, name: &str) -> Result<String, String> {
  let bytes = read_bytes(dir, name)?;
  String::from_utf8(bytes).map_err(|e| err(&format!("{name} is not UTF-8"), e))
}

fn exact_name(dir: &Dir, name: &str) -> Result<bool, String> {
  let mut found = false;
  for entry in dir.entries().map_err(|e| err("Reading directory", e))? {
    let entry = entry.map_err(|e| err("Reading directory entry", e))?;
    let other = entry
      .file_name()
      .into_string()
      .map_err(|_| "Non-UTF-8 filename in project folder")?;
    if other == name {
      found = true;
    } else if other.to_lowercase() == name.to_lowercase() {
      return Err(format!("Case-conflicting path: {name}"));
    }
  }
  Ok(found)
}

fn parent_dir(root: &Dir, path: &str, create: bool) -> Result<(Dir, String), String> {
  let mut parts: Vec<_> = path.split('/').collect();
  let name = parts.pop().ok_or("Missing filename")?.to_owned();
  let mut dir = root
    .try_clone()
    .map_err(|e| err("Cloning folder handle", e))?;
  for part in parts {
    if !exact_name(&dir, part)? {
      if !create {
        return Err(format!("Missing directory: {part}"));
      }
      dir
        .create_dir(part)
        .map_err(|e| err(&format!("Creating {part}"), e))?;
    }
    dir = dir
      .open_dir_nofollow(part)
      .map_err(|e| err(&format!("Opening directory {part}"), e))?;
  }
  Ok((dir, name))
}

fn scan_docs(
  dir: &Dir,
  prefix: &str,
  output: &mut Vec<ProjectFileEntry>,
  depth: usize,
) -> Result<(), String> {
  if depth > 64 {
    return Err("Project directory nesting is too deep".into());
  }
  for item in dir.entries().map_err(|e| err("Reading docs", e))? {
    let item = item.map_err(|e| err("Reading docs entry", e))?;
    let name = item
      .file_name()
      .into_string()
      .map_err(|_| "Non-UTF-8 filename under docs")?;
    let kind = item.file_type().map_err(|e| err(&name, e))?;
    if kind.is_symlink() {
      return Err(format!("Symbolic links are not allowed under docs: {name}"));
    }
    let path = format!("{prefix}/{name}");
    if kind.is_dir() {
      if !valid_segment(&name) {
        return Err(format!("Invalid directory name: {path}"));
      }
      let child = dir.open_dir_nofollow(&name).map_err(|e| err(&path, e))?;
      scan_docs(&child, &path, output, depth + 1)?;
    } else if document(&name) || image(&name) {
      validate_path(&path)?;
      let entry = if image(&name) {
        let payload = read_bytes(dir, &name)?;
        ProjectFileEntry {
          path,
          text: None,
          data: Some(BASE64.encode(payload)),
        }
      } else {
        let text = read_file(dir, &name)?;
        ProjectFileEntry {
          path,
          text: Some(text),
          data: None,
        }
      };
      output.push(entry);
    }
  }
  Ok(())
}

impl Session {
  fn from_root(root: Dir, root_path: PathBuf) -> Self {
    Self {
      root,
      root_path,
      token: Uuid::new_v4().to_string(),
      baseline: BTreeMap::new(),
    }
  }

  pub fn root_path(&self) -> &Path {
    &self.root_path
  }

  fn read_baseline(root: &Dir) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let mut entries = Vec::new();
    if exact_name(root, "project.json")? {
      entries.push(ProjectFileEntry {
        path: "project.json".into(),
        text: Some(read_file(root, "project.json")?),
        data: None,
      });
    }
    if !exact_name(root, "docs")? {
      return Err("This folder has no docs directory. Create a workspace folder instead.".into());
    }
    let docs = root
      .open_dir_nofollow("docs")
      .map_err(|e| err("Opening docs directory", e))?;
    scan_docs(&docs, "docs", &mut entries, 0)?;
    validate_entries(entries)
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::fs;
  use tempfile::{Builder, TempDir};

  fn folder() -> TempDir {
    Builder::new()
      .prefix("native-workspace-test-")
      .tempdir_in(".")
      .unwrap()
  }

  fn entry(path: &str, text: &str) -> ProjectFileEntry {
    ProjectFileEntry {
      path: path.into(),
      text: Some(text.into()),
      data: None,
    }
  }

  fn image_entry(path: &str, bytes: &[u8]) -> ProjectFileEntry {
    ProjectFileEntry {
      path: path.into(),
      text: None,
      data: Some(BASE64.encode(bytes)),
    }
  }

  #[test]
  fn round_trip_and_preserve_unrelated_files() {
    let dir = folder();
    fs::write(dir.path().join("unrelated.bin"), "keep").unwrap();
    let (mut session, workspace) = Session::create(
      dir.path(),
      vec![
        entry("project.json", r#"{"app":"docin","schemaVersion":1}"#),
        entry("docs/old.md", "old"),
        entry("docs/nested/keep.txt", "keep"),
        image_entry("docs/images/pic.png", b"\x89PNG"),
      ],
    )
    .unwrap();
    fs::write(dir.path().join("docs/unrelated.png"), "image").unwrap();
    let (_, reopened) = Session::open(dir.path()).unwrap();
    assert_eq!(reopened.entries.len(), 5);
    session
      .save_with_token(
        &workspace.token,
        vec![
          entry("docs/new.md", "new"),
          entry("docs/nested/keep.txt", "changed"),
        ],
      )
      .unwrap();
    assert!(!dir.path().join("docs/old.md").exists());
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/new.md")).unwrap(),
      "new"
    );
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/nested/keep.txt")).unwrap(),
      "changed"
    );
    assert!(dir.path().join("project.json").exists());
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/unrelated.png")).unwrap(),
      "image"
    );
    assert_eq!(
      fs::read_to_string(dir.path().join("unrelated.bin")).unwrap(),
      "keep"
    );
  }

  #[test]
  fn image_bytes_round_trip_through_save_and_reopen() {
    let dir = folder();
    let png = b"\x89PNG\x00\x01\x02\xff";
    let (mut session, workspace) = Session::create(
      dir.path(),
      vec![
        entry("project.json", r#"{"app":"docin","schemaVersion":1}"#),
        entry("docs/intro.md", "# Intro"),
        image_entry("docs/images/pic.png", png),
      ],
    )
    .unwrap();
    assert_eq!(
      fs::read(dir.path().join("docs/images/pic.png")).unwrap(),
      png
    );
    let updated = b"\x89PNG\x00\x09\x08\xfe";
    session
      .save_with_token(
        &workspace.token,
        vec![
          entry("docs/intro.md", "# Intro edited"),
          image_entry("docs/images/pic.png", updated),
        ],
      )
      .unwrap();
    assert_eq!(
      fs::read(dir.path().join("docs/images/pic.png")).unwrap(),
      updated
    );
    let (_, reopened) = Session::open(dir.path()).unwrap();
    let saved = reopened
      .entries
      .iter()
      .find(|e| e.path == "docs/images/pic.png")
      .expect("image entry");
    assert_eq!(
      BASE64.decode(saved.data.as_deref().unwrap()).unwrap(),
      updated
    );
  }

  #[test]
  fn rejects_traversal_and_aliases() {
    for path in [
      "",
      "/docs/x.md",
      "C:/docs/x.md",
      "docs//x.md",
      "docs/../x.md",
      "docs/./x.md",
      "docs\\x.md",
      "docs/NUL.md",
      "docs/x.md.",
      "docs/a:x.md",
    ] {
      assert!(validate_path(path).is_err(), "accepted {path}");
    }
    assert!(validate_entries(vec![entry("docs/A.md", ""), entry("docs/a.md", "")]).is_err());
  }

  #[test]
  fn conflicts_and_stale_tokens_do_not_overwrite() {
    let dir = folder();
    let (mut session, workspace) =
      Session::create(dir.path(), vec![entry("docs/a.md", "original")]).unwrap();
    assert!(session
      .save_with_token("stale", vec![entry("docs/a.md", "bad")])
      .is_err());
    fs::write(dir.path().join("docs/a.md"), "external").unwrap();
    assert!(session
      .save_with_token(&workspace.token, vec![entry("docs/a.md", "bad")])
      .is_err());
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/a.md")).unwrap(),
      "external"
    );
  }

  #[test]
  fn replacing_a_hard_link_does_not_modify_the_other_link() {
    let dir = folder();
    let outside = folder();
    let original = outside.path().join("original.md");
    fs::write(&original, "shared").unwrap();
    fs::create_dir(dir.path().join("docs")).unwrap();
    fs::hard_link(&original, dir.path().join("docs/linked.md")).unwrap();
    let (mut session, workspace) = Session::open(dir.path()).unwrap();
    session
      .save_with_token(&workspace.token, vec![entry("docs/linked.md", "updated")])
      .unwrap();
    assert_eq!(fs::read_to_string(original).unwrap(), "shared");
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/linked.md")).unwrap(),
      "updated"
    );
  }

  #[test]
  fn save_adopts_external_modification_and_deletion_already_in_snapshot() {
    let dir = folder();
    let (mut session, workspace) = Session::create(
      dir.path(),
      vec![entry("docs/a.md", "original"), entry("docs/gone.md", "old")],
    )
    .unwrap();
    fs::write(dir.path().join("docs/a.md"), "external").unwrap();
    fs::remove_file(dir.path().join("docs/gone.md")).unwrap();
    fs::write(dir.path().join("docs/new.md"), "created outside").unwrap();
    let refreshed = session.snapshot_with_token(&workspace.token).unwrap();
    assert_eq!(refreshed.entries.len(), 2);
    session
      .save_with_token(
        &workspace.token,
        vec![
          entry("docs/a.md", "external"),
          entry("docs/new.md", "created outside"),
        ],
      )
      .unwrap();
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/a.md")).unwrap(),
      "external"
    );
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/new.md")).unwrap(),
      "created outside"
    );
    assert!(!dir.path().join("docs/gone.md").exists());
  }

  #[test]
  fn save_keeps_rejecting_dirty_external_conflicts() {
    let dir = folder();
    let (mut session, workspace) =
      Session::create(dir.path(), vec![entry("docs/a.md", "original")]).unwrap();
    fs::write(dir.path().join("docs/a.md"), "external").unwrap();
    assert!(session
      .save_with_token(&workspace.token, vec![entry("docs/a.md", "local edit")])
      .is_err());
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/a.md")).unwrap(),
      "external"
    );
  }

  #[test]
  fn failed_partial_save_updates_baseline_for_retry() {
    let dir = folder();
    let (mut session, workspace) = Session::create(dir.path(), vec![]).unwrap();
    fs::write(dir.path().join("docs/z.md"), "untracked").unwrap();
    let snapshot = vec![entry("docs/a.md", "saved"), entry("docs/z.md", "desired")];
    let error = session
      .save_with_token(&workspace.token, snapshot.clone())
      .unwrap_err();
    assert!(error.contains("some files may already"));
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/a.md")).unwrap(),
      "saved"
    );
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/z.md")).unwrap(),
      "untracked"
    );
    fs::remove_file(dir.path().join("docs/z.md")).unwrap();
    session.save_with_token(&workspace.token, snapshot).unwrap();
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/z.md")).unwrap(),
      "desired"
    );
  }

  #[test]
  fn invalid_utf8_and_metadata_reject_entire_open() {
    let dir = folder();
    fs::create_dir(dir.path().join("docs")).unwrap();
    fs::write(dir.path().join("docs/a.md"), [0xff]).unwrap();
    assert!(Session::open(dir.path()).is_err());
    fs::write(dir.path().join("docs/a.md"), "ok").unwrap();
    fs::write(dir.path().join("project.json"), r#"{"schemaVersion":2}"#).unwrap();
    assert!(Session::open(dir.path()).is_err());
    fs::write(dir.path().join("project.json"), "{").unwrap();
    assert!(Session::open(dir.path()).is_err());
  }

  #[test]
  fn large_projects_are_accepted_without_size_or_count_limits() {
    let dir = folder();
    let docs = dir.path().join("docs");
    fs::create_dir(&docs).unwrap();
    let contents = vec![b'x'; 5_100_000];
    fs::write(docs.join("large.md"), &contents).unwrap();
    let (session, workspace) = Session::open(dir.path()).unwrap();
    assert_eq!(workspace.entries.len(), 1);
    assert_eq!(
      session.baseline.get("docs/large.md").unwrap().len(),
      contents.len()
    );

    let entries: Vec<_> = (0..501)
      .map(|i| entry(&format!("docs/{i}.md"), ""))
      .collect();
    assert_eq!(validate_entries(entries).unwrap().len(), 501);
  }

  #[test]
  fn unlisted_documents_are_loaded_and_empty_folder_is_valid() {
    let dir = folder();
    fs::create_dir(dir.path().join("docs")).unwrap();
    assert_eq!(Session::open(dir.path()).unwrap().1.entries.len(), 0);
    fs::write(dir.path().join("project.json"), r#"{"files":[]}"#).unwrap();
    fs::write(dir.path().join("docs/unlisted.md"), "visible").unwrap();
    assert_eq!(Session::open(dir.path()).unwrap().1.entries.len(), 2);
  }

  #[test]
  fn creation_refuses_existing_project_and_save_refuses_untracked() {
    let dir = folder();
    fs::create_dir(dir.path().join("docs")).unwrap();
    fs::write(dir.path().join("docs/existing.md"), "keep").unwrap();
    assert!(Session::create(dir.path(), vec![]).is_err());
    let (mut session, workspace) = Session::open(dir.path()).unwrap();
    fs::write(dir.path().join("docs/new.md"), "external").unwrap();
    assert!(session
      .save_with_token(
        &workspace.token,
        vec![
          entry("docs/existing.md", "keep"),
          entry("docs/new.md", "wrong")
        ]
      )
      .is_err());
    assert_eq!(
      fs::read_to_string(dir.path().join("docs/new.md")).unwrap(),
      "external"
    );
  }

  #[cfg(any(unix, windows))]
  #[test]
  fn symlink_escape_is_rejected() {
    let dir = folder();
    let outside = folder();
    fs::create_dir(dir.path().join("docs")).unwrap();
    fs::write(outside.path().join("outside.md"), "outside").unwrap();
    #[cfg(unix)]
    let linked = std::os::unix::fs::symlink(
      outside.path().join("outside.md"),
      dir.path().join("docs/link.md"),
    );
    #[cfg(windows)]
    let linked = std::os::windows::fs::symlink_file(
      outside.path().join("outside.md"),
      dir.path().join("docs/link.md"),
    );
    if linked.is_err() {
      return;
    }
    assert!(Session::open(dir.path()).is_err());
    assert_eq!(
      fs::read_to_string(outside.path().join("outside.md")).unwrap(),
      "outside"
    );
  }
}

impl Session {
  fn open_root(path: &Path) -> Result<Dir, String> {
    let parent = path.parent().ok_or("Selected folder has no parent")?;
    let name = path.file_name().ok_or("Selected folder has no name")?;
    let parent = Dir::open_ambient_dir(parent, ambient_authority())
      .map_err(|e| err("Opening selected folder parent", e))?;
    parent
      .open_dir_nofollow(name)
      .map_err(|e| err("Opening selected folder without following links", e))
  }

  fn name(path: &Path) -> Result<String, String> {
    path
      .file_name()
      .and_then(|n| n.to_str())
      .map(str::to_owned)
      .ok_or("Selected folder has no UTF-8 name".into())
  }

  pub fn open(path: &Path) -> Result<(Self, NativeWorkspace), String> {
    let root = Self::open_root(path)?;
    let baseline = Self::read_baseline(&root)?;
    let session = Self {
      root,
      root_path: path.to_path_buf(),
      token: Uuid::new_v4().to_string(),
      baseline,
    };
    let workspace = session.workspace(Self::name(path)?);
    Ok((session, workspace))
  }

  pub fn create(
    path: &Path,
    entries: Vec<ProjectFileEntry>,
  ) -> Result<(Self, NativeWorkspace), String> {
    let snapshot = validate_entries(entries)?;
    let root = Self::open_root(path)?;
    if exact_name(&root, "docs")? || exact_name(&root, "project.json")? {
      return Err(
        "This folder already contains docs or project.json; choose an empty project folder".into(),
      );
    }
    root
      .create_dir("docs")
      .map_err(|e| err("Creating docs directory", e))?;
    let mut session = Self::from_root(root, path.to_path_buf());
    session.save_snapshot(snapshot)?;
    let workspace = session.workspace(Self::name(path)?);
    Ok((session, workspace))
  }

  fn workspace(&self, name: String) -> NativeWorkspace {
    Self::workspace_from(&self.baseline, self.token.clone(), name)
  }

  fn workspace_from(
    baseline: &BTreeMap<String, Vec<u8>>,
    token: String,
    name: String,
  ) -> NativeWorkspace {
    NativeWorkspace {
      token,
      name,
      entries: baseline
        .iter()
        .map(|(path, bytes)| {
          if image(path) {
            ProjectFileEntry {
              path: path.clone(),
              text: None,
              data: Some(BASE64.encode(bytes)),
            }
          } else {
            ProjectFileEntry {
              path: path.clone(),
              text: Some(String::from_utf8_lossy(bytes).into_owned()),
              data: None,
            }
          }
        })
        .collect(),
    }
  }

  pub fn snapshot_with_token(&self, token: &str) -> Result<NativeWorkspace, String> {
    if token != self.token {
      return Err("This workspace session is no longer active".into());
    }
    let baseline = Self::read_baseline(&self.root)?;
    Ok(Self::workspace_from(
      &baseline,
      self.token.clone(),
      Self::name(&self.root_path)?,
    ))
  }

  pub fn save_with_token(
    &mut self,
    token: &str,
    entries: Vec<ProjectFileEntry>,
  ) -> Result<(), String> {
    if token != self.token {
      return Err("This workspace session is no longer active".into());
    }
    self.save_snapshot(validate_entries(entries)?)
  }

  fn verify(&self, path: &str, expected: &[u8]) -> Result<(), String> {
    let (parent, name) = parent_dir(&self.root, path, false)?;
    if !exact_name(&parent, &name)? {
      return Err(format!("External change detected: {path} is missing"));
    }
    let current = read_bytes(&parent, &name)?;
    if current != expected {
      return Err(format!("External change detected: {path}"));
    }
    Ok(())
  }

  fn current_file(&self, path: &str) -> Result<Option<Vec<u8>>, String> {
    let mut parts: Vec<_> = path.split('/').collect();
    let name = parts.pop().ok_or("Missing filename")?;
    let mut dir = self
      .root
      .try_clone()
      .map_err(|e| err("Cloning folder handle", e))?;
    for part in parts {
      if !exact_name(&dir, part)? {
        return Ok(None);
      }
      dir = dir
        .open_dir_nofollow(part)
        .map_err(|e| err(&format!("Opening directory {part}"), e))?;
    }
    if !exact_name(&dir, name)? {
      return Ok(None);
    }
    read_bytes(&dir, name).map(Some)
  }

  fn reconcile_external(&mut self, snapshot: &BTreeMap<String, Vec<u8>>) -> Result<(), String> {
    let baseline = self.baseline.clone();
    for (path, expected) in &baseline {
      if !path.starts_with("docs/") {
        self.verify(path, expected)?;
        continue;
      }
      let current = self.current_file(path)?;
      if current.as_deref() == Some(expected.as_slice()) {
        continue;
      }
      match current {
        Some(bytes) if snapshot.get(path) == Some(&bytes) => {
          self.baseline.insert(path.clone(), bytes);
        }
        Some(_) => return Err(format!("External change detected: {path}")),
        None if snapshot.contains_key(path) => {
          return Err(format!("External change detected: {path} is missing"));
        }
        None => {
          self.baseline.remove(path);
        }
      }
    }
    let baseline = self.baseline.clone();
    for (path, bytes) in snapshot {
      if !path.starts_with("docs/") || baseline.contains_key(path) {
        continue;
      }
      if let Some(current) = self.current_file(path)? {
        if current == *bytes {
          self.baseline.insert(path.clone(), current);
        }
      }
    }
    Ok(())
  }

  fn save_snapshot(&mut self, snapshot: BTreeMap<String, Vec<u8>>) -> Result<(), String> {
    self.reconcile_external(&snapshot)?;
    let result = self.apply_snapshot(snapshot);
    result.map_err(|e| {
      format!(
        "Save failed; some files may already have been saved. Retry or reopen the folder. {e}"
      )
    })
  }

  fn apply_snapshot(&mut self, snapshot: BTreeMap<String, Vec<u8>>) -> Result<(), String> {
    for (path, bytes) in &snapshot {
      if self.baseline.get(path) == Some(bytes) {
        continue;
      }
      if let Some(old) = self.baseline.get(path) {
        self.verify(path, old)?;
      }
      let (parent, name) = parent_dir(&self.root, path, true)?;
      let exists = exact_name(&parent, &name)?;
      if exists != self.baseline.contains_key(path) {
        return Err(format!("Destination is occupied or changed: {path}"));
      }
      let temp = format!(".docin-{}.tmp", Uuid::new_v4());
      let mut options = OpenOptions::new();
      options
        .write(true)
        .create_new(true)
        .follow(FollowSymlinks::No);
      let mut file = parent
        .open_with(&temp, &options)
        .map_err(|e| err("Creating temporary file", e))?;
      let mut linked = false;
      let write_result = (|| -> Result<(), String> {
        file
          .write_all(bytes)
          .map_err(|e| err("Writing temporary file", e))?;
        file
          .sync_all()
          .map_err(|e| err("Syncing temporary file", e))?;
        drop(file);
        if exists {
          self.verify(path, self.baseline.get(path).unwrap())?;
          parent
            .rename(&temp, &parent, &name)
            .map_err(|e| err(&format!("Replacing {path}"), e))?;
        } else {
          parent
            .hard_link(&temp, &parent, &name)
            .map_err(|e| err(&format!("Creating {path}"), e))?;
          linked = true;
          parent
            .remove_file(&temp)
            .map_err(|e| err("Removing temporary link", e))?;
        }
        Ok(())
      })();
      if write_result.is_err() {
        let _ = parent.remove_file(&temp);
      }
      if linked {
        self.baseline.insert(path.clone(), bytes.clone());
      }
      write_result?;
      self.baseline.insert(path.clone(), bytes.clone());
    }
    let deleted: Vec<_> = self
      .baseline
      .keys()
      .filter(|path| path.starts_with("docs/") && !snapshot.contains_key(*path))
      .cloned()
      .collect();
    for path in deleted {
      self.verify(&path, self.baseline.get(&path).unwrap())?;
      let (parent, name) = parent_dir(&self.root, &path, false)?;
      parent
        .remove_file(name)
        .map_err(|e| err(&format!("Deleting {path}"), e))?;
      self.baseline.remove(&path);
    }
    Ok(())
  }
}
