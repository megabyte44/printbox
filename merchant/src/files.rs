//! Per-job temp files: download via the access endpoint, cleanup on Done.

use crate::api::{Api, JobFile};
use futures_util::StreamExt;
use std::path::PathBuf;
use tokio::io::AsyncWriteExt;

/// Keep only characters safe for a path component (server ids are UUIDs).
fn safe(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect()
}

/// Temp root for downloaded jobs; follows the app identity so a dev build never prunes the
/// real app's files.
fn temp_root() -> PathBuf {
    std::env::temp_dir().join(crate::config::APP_DIR.to_lowercase())
}

pub fn job_dir(job_id: &str) -> PathBuf {
    temp_root().join(safe(job_id))
}

pub fn file_path(job_id: &str, file_id: &str) -> PathBuf {
    job_dir(job_id).join(format!("{}.pdf", safe(file_id)))
}

/// Download the file if it is not already cached; returns the local path.
pub async fn ensure_downloaded(api: &Api, job_id: &str, file: &JobFile) -> Result<PathBuf, String> {
    let dest = file_path(job_id, &file.file_id);
    if tokio::fs::metadata(&dest)
        .await
        .map(|m| m.len() > 0)
        .unwrap_or(false)
    {
        return Ok(dest);
    }
    let dir = job_dir(job_id);
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("Cannot create temp folder: {e}"))?;

    let access = api
        .file_access(job_id, &file.file_id)
        .await
        .map_err(|e| e.to_string())?;
    let resp = api
        .http()
        .get(&access.url)
        .header(reqwest::header::AUTHORIZATION, access.authorization)
        .timeout(crate::api::DOWNLOAD_TIMEOUT)
        .send()
        .await
        .map_err(|e| {
            crate::api::reset_client();
            format!("Download failed: {}", e.without_url())
        })?;
    if !resp.status().is_success() {
        return Err(format!("Download failed (HTTP {})", resp.status().as_u16()));
    }
    let part = dest.with_extension("part");
    let result = async {
        let mut out = tokio::fs::File::create(&part)
            .await
            .map_err(|e| format!("Cannot write file: {e}"))?;
        let mut stream = resp.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("Download interrupted: {}", e.without_url()))?;
            out.write_all(&chunk)
                .await
                .map_err(|e| format!("Cannot write file: {e}"))?;
        }
        out.flush()
            .await
            .map_err(|e| format!("Cannot write file: {e}"))?;
        Ok::<(), String>(())
    }
    .await;
    if let Err(e) = result {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(e);
    }
    tokio::fs::rename(&part, &dest)
        .await
        .map_err(|e| format!("Cannot save file: {e}"))?;
    Ok(dest)
}

/// Delete all local files of a job (best-effort).
pub async fn cleanup_job(job_id: &str) {
    let _ = tokio::fs::remove_dir_all(job_dir(job_id)).await;
}

/// Remove temp folders of jobs that are no longer in the queue (leftovers from a crash or
/// an earlier session). `keep` holds the job ids currently listed by the server.
pub async fn prune_except(keep: &std::collections::HashSet<String>) {
    let keep: std::collections::HashSet<String> = keep.iter().map(|k| safe(k)).collect();
    let root = temp_root();
    let Ok(mut rd) = tokio::fs::read_dir(&root).await else {
        return;
    };
    while let Ok(Some(e)) = rd.next_entry().await {
        let name = e.file_name().to_string_lossy().to_string();
        if !keep.contains(&name) {
            let p = e.path();
            let _ = if p.is_dir() {
                tokio::fs::remove_dir_all(&p).await
            } else {
                tokio::fs::remove_file(&p).await
            };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_are_sanitized() {
        let p = file_path("../../etc", "a/b");
        assert!(p.starts_with(temp_root()));
        assert!(!p.to_string_lossy().contains(".."));
    }
}
