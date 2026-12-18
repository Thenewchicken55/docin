use serde::Serialize;
use std::path::Path;
use std::process::{Command, Output};

#[derive(Clone, Debug, Default, Serialize)]
pub struct GitStatus {
  pub is_repo: bool,
  pub branch: Option<String>,
  pub detached: bool,
  pub dirty: bool,
  pub changes: Vec<String>,
  pub upstream: Option<String>,
  pub ahead: u32,
  pub behind: u32,
}

#[derive(Clone, Debug, Serialize)]
pub struct GitCommitResult {
  pub hash: Option<String>,
  pub status: GitStatus,
}

fn git(root: &Path, args: &[&str]) -> Result<Output, String> {
  Command::new("git")
    .arg("-C")
    .arg(root)
    .args(args)
    .env("GIT_TERMINAL_PROMPT", "0")
    .output()
    .map_err(|error| {
      if error.kind() == std::io::ErrorKind::NotFound {
        "Git is not installed or not on PATH.".into()
      } else {
        format!("Git could not be started: {error}")
      }
    })
}

fn output_error(output: &Output) -> String {
  let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
  let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
  let detail = if !stderr.is_empty() {
    stderr
  } else if !stdout.is_empty() {
    stdout
  } else {
    format!("exit status {}", output.status)
  };
  detail.chars().take(4000).collect()
}

fn git_text(root: &Path, args: &[&str]) -> Result<String, String> {
  let output = git(root, args)?;
  if output.status.success() {
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
  } else {
    Err(output_error(&output))
  }
}

fn is_work_tree(root: &Path) -> Result<bool, String> {
  let output = git(root, &["rev-parse", "--is-inside-work-tree"])?;
  Ok(output.status.success() && String::from_utf8_lossy(&output.stdout).trim() == "true")
}

fn require_repo(root: &Path) -> Result<(), String> {
  if is_work_tree(root)? {
    Ok(())
  } else {
    Err("This workspace folder is not inside a Git repository.".into())
  }
}

fn parse_status(text: &str) -> GitStatus {
  let mut status = GitStatus {
    is_repo: true,
    ..GitStatus::default()
  };
  for line in text.lines() {
    if let Some(header) = line.strip_prefix("## ") {
      if header.starts_with("HEAD (no branch)") {
        status.detached = true;
        continue;
      }
      let header = header
        .strip_prefix("Initial commit on ")
        .or_else(|| header.strip_prefix("No commits yet on "))
        .unwrap_or(header);
      let (branch_part, rest) = header.split_once("...").unwrap_or((header, ""));
      let branch_name = branch_part.split(' ').next().unwrap_or(branch_part).trim();
      if !branch_name.is_empty() && !status.detached {
        status.branch = Some(branch_name.to_string());
      }
      if !rest.is_empty() {
        let upstream_name = rest.split(' ').next().unwrap_or(rest).trim();
        if !upstream_name.is_empty() && upstream_name != "[gone]" {
          status.upstream = Some(upstream_name.to_string());
        }
        if let Some(bracket) = rest.find('[') {
          let details = rest[bracket + 1..].trim_end_matches(']');
          for part in details.split(',') {
            let part = part.trim();
            if let Some(value) = part.strip_prefix("ahead ") {
              status.ahead = value.trim().parse().unwrap_or(0);
            } else if let Some(value) = part.strip_prefix("behind ") {
              status.behind = value.trim().parse().unwrap_or(0);
            }
          }
        }
      }
      continue;
    }
    if line.trim().is_empty() {
      continue;
    }
    let code = line.get(..2).unwrap_or("").trim();
    let path = line.get(3..).unwrap_or("").trim();
    let change = if path.is_empty() {
      line.trim().to_string()
    } else if code.is_empty() {
      path.to_string()
    } else {
      format!("{code} {path}")
    };
    if !change.is_empty() {
      status.changes.push(change);
    }
  }
  status.dirty = !status.changes.is_empty();
  status
}

pub fn status(root: &Path) -> Result<GitStatus, String> {
  if !is_work_tree(root)? {
    return Ok(GitStatus::default());
  }
  let text = git_text(root, &["status", "--porcelain=v1", "-b", "--", "."])?;
  Ok(parse_status(&text))
}

pub fn fetch(root: &Path) -> Result<GitStatus, String> {
  require_repo(root)?;
  let output = git(root, &["fetch", "--prune"])?;
  if !output.status.success() {
    return Err(output_error(&output));
  }
  status(root)
}

pub fn commit(root: &Path, message: &str) -> Result<GitCommitResult, String> {
  require_repo(root)?;
  let message = message.trim();
  if message.is_empty() {
    return Err("Enter a commit message.".into());
  }
  if message.contains('\0') {
    return Err("Commit message contains invalid characters.".into());
  }
  let add = git(root, &["add", "-A", "--", "."])?;
  if !add.status.success() {
    return Err(output_error(&add));
  }
  let output = git(root, &["commit", "-m", message, "--", "."])?;
  if !output.status.success() {
    return Err(output_error(&output));
  }
  let hash = git_text(root, &["rev-parse", "--short", "HEAD"]).ok();
  Ok(GitCommitResult {
    hash,
    status: status(root)?,
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn parses_porcelain_branch_and_changes() {
    let status = parse_status(
      "## main...origin/main [ahead 2, behind 1]\n M docs/intro.md\n?? docs/new.md\n",
    );
    assert!(status.is_repo);
    assert_eq!(status.branch.as_deref(), Some("main"));
    assert_eq!(status.upstream.as_deref(), Some("origin/main"));
    assert_eq!(status.ahead, 2);
    assert_eq!(status.behind, 1);
    assert!(status.dirty);
    assert_eq!(status.changes, vec!["M docs/intro.md", "?? docs/new.md"]);
  }

  #[test]
  fn parses_detached_and_unborn_headers() {
    let detached = parse_status("## HEAD (no branch)\n");
    assert!(detached.detached);
    assert_eq!(detached.branch, None);
    assert!(!detached.dirty);
    let unborn = parse_status("## Initial commit on main\n");
    assert_eq!(unborn.branch.as_deref(), Some("main"));
  }
}
