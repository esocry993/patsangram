// New versions from GitHub Releases. Only a build made by GitHub Actions or with
// local/updates.txt knows its repository, any other never asks anybody. The request carries nothing
// about the user: it is the same for everybody.
use crate::{update, web};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

const REPO: Option<&str> = option_env!("UPDATE_REPO");
const LIMIT: usize = 200 * 1024 * 1024;

#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct Release {
    version: String,
    notes: String,
    size: u64,
    #[serde(skip)]
    path: String,
    #[serde(skip)]
    sum: String,
}
// Whether this build may ask GitHub for anything at all.
pub fn asks() -> bool {
    REPO.is_some_and(|repo| !repo.is_empty())
}
// The last answer, so that many looks are one request.
static KNOWN: Mutex<Option<(Instant, Option<Release>)>> = Mutex::new(None);

fn number(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.trim_start_matches('v').split('.');
    let mut next = || parts.next()?.parse().ok();
    let found = [next()?, next()?, next()?];
    parts.next().is_none().then_some(found)
}
// How this program is called for people, the same rule as in src/version.ts: 0.9.201 is 0.9.2.1.
pub fn called(version: &str) -> String {
    match number(version) {
        Some([a, b, c]) if c >= 100 && c % 100 > 0 => format!("{a}.{b}.{}.{}", c / 100, c % 100),
        Some([a, b, c]) if c >= 100 => format!("{a}.{b}.{}", c / 100),
        _ => version.into(),
    }
}
fn file(version: &str) -> String {
    format!("Potsangram-{version}-windows-x64.zip")
}
// What the answer of GitHub offers, if it is newer than this program.
fn newer(answer: &Value, repo: &str, current: &str) -> Option<Release> {
    let version = answer["tag_name"].as_str()?.trim_start_matches('v');
    if answer["draft"] != false
        || answer["prerelease"] != false
        || number(version)? <= number(current)?
    {
        return None;
    }
    let name = file(version);
    let asset = answer["assets"]
        .as_array()?
        .iter()
        .find(|a| a["name"] == name.as_str())?;
    // GitHub counts the sum itself when a file is uploaded. Without it nothing is taken.
    let sum = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    let path = asset["browser_download_url"]
        .as_str()?
        .strip_prefix("https://github.com")?;
    let size = asset["size"].as_u64()?;
    if sum.len() != 64
        || path != format!("/{repo}/releases/download/v{version}/{name}")
        || size as usize > LIMIT
    {
        return None;
    }
    Some(Release {
        version: version.into(),
        notes: answer["body"]
            .as_str()
            .unwrap_or_default()
            .chars()
            // As long as GitHub allows: the news of all languages lie one after another.
            .take(125_000)
            .collect(),
        size,
        path: path.into(),
        sum: sum.to_lowercase(),
    })
}
// `again` is a look by hand: it does not want an answer of half an hour ago, but a hand that
// presses all the time does not ask GitHub more than once in ten seconds.
fn look(again: bool) -> Result<Option<Release>, ()> {
    let Some(repo) = REPO.filter(|r| !r.is_empty()) else {
        return Ok(None);
    };
    if let Some((at, known)) = &*KNOWN.lock().map_err(|_| ())? {
        if at.elapsed() < Duration::from_secs(if again { 10 } else { 1800 }) {
            return Ok(known.clone());
        }
    }
    let mut body = vec![];
    let status = web::send(
        &web::Ask {
            method: "GET",
            host: "api.github.com",
            path: &format!("/repos/{repo}/releases/latest"),
            headers: "Accept: application/vnd.github+json\r\nX-GitHub-Api-Version: 2022-11-28\r\n",
            body: &[],
            follow: true,
        },
        &mut |part| {
            body.extend_from_slice(part);
            body.len() <= 1024 * 1024
        },
    )
    .ok_or(())?;
    // 404: nothing has been released yet.
    let found = match status {
        200 => {
            let answer = serde_json::from_slice(&body).map_err(|_| ())?;
            newer(&answer, repo, env!("CARGO_PKG_VERSION"))
        }
        404 => None,
        _ => return Err(()),
    };
    *KNOWN.lock().map_err(|_| ())? = Some((Instant::now(), found.clone()));
    Ok(found)
}
#[tauri::command]
pub async fn release(again: Option<bool>) -> Result<Option<Release>, &'static str> {
    let again = again == Some(true);
    if again && REPO.is_none_or(str::is_empty) {
        return Err("own");
    }
    tauri::async_runtime::spawn_blocking(move || look(again))
        .await
        .map_err(|_| "network")?
        .map_err(|_| "network")
}

// Downloads the new version, compares its sum and leaves it where update.rs finds it.
#[tauri::command]
pub async fn fetch_release(progress: Channel<u8>) -> Result<(), &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        let release = look(false).map_err(|_| "network")?.ok_or("network")?;
        let mut body = Vec::with_capacity(release.size as usize);
        let mut told = 0;
        let status = web::send(
            &web::Ask {
                method: "GET",
                host: "github.com",
                path: &release.path,
                headers: "Accept: application/octet-stream\r\n",
                body: &[],
                follow: true,
            },
            &mut |part| {
                body.extend_from_slice(part);
                let now = (body.len() as u64 * 100 / release.size.max(1)).min(100) as u8;
                if now > told {
                    told = now;
                    let _ = progress.send(now);
                }
                body.len() as u64 <= release.size
            },
        );
        if status != Some(200) {
            return Err("network");
        }
        let sum: String = Sha256::digest(&body)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        if sum != release.sum {
            return Err("sum");
        }
        update::put(&unpack(&body).ok_or("sum")?).map_err(|_| "folder")
    })
    .await
    .map_err(|_| "network")?
}

// Reads a plain ZIP: stored or deflated files, no ZIP64, no passwords.
fn unpack(zip: &[u8]) -> Option<Vec<(String, Vec<u8>)>> {
    let two = |at: usize| Some(u16::from_le_bytes(zip.get(at..at + 2)?.try_into().ok()?) as usize);
    let four = |at: usize| Some(u32::from_le_bytes(zip.get(at..at + 4)?.try_into().ok()?) as usize);
    let end = (0..=zip.len().checked_sub(22)?)
        .rev()
        .take(66_000)
        .find(|&i| zip[i..].starts_with(b"PK\x05\x06"))?;
    let (count, mut at) = (two(end + 10)?, four(end + 16)?);
    let mut files = vec![];
    for _ in 0..count {
        if !zip.get(at..)?.starts_with(b"PK\x01\x02") {
            return None;
        }
        let (method, packed, size) = (two(at + 10)?, four(at + 20)?, four(at + 24)?);
        let (name, extra, comment) = (two(at + 28)?, two(at + 30)?, two(at + 32)?);
        let local = four(at + 42)?;
        let title = std::str::from_utf8(zip.get(at + 46..at + 46 + name)?).ok()?;
        at += 46 + name + extra + comment;
        if title.ends_with('/') {
            continue;
        }
        let from = local + 30 + two(local + 26)? + two(local + 28)?;
        let data = zip.get(from..from + packed)?;
        if size > LIMIT {
            return None;
        }
        let bytes = match method {
            0 => data.to_vec(),
            8 => miniz_oxide::inflate::decompress_to_vec_with_limit(data, size).ok()?,
            _ => return None,
        };
        if bytes.len() != size {
            return None;
        }
        files.push((title.to_owned(), bytes));
    }
    Some(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn answer(tag: &str) -> Value {
        let v = tag.trim_start_matches('v');
        json!({"tag_name":tag,"draft":false,"prerelease":false,"body":"- Новое","assets":[
            {"name":format!("Potsangram-Setup-{v}-x64.exe"),"size":5},
            {"name":file(v),"size":1000,"digest":format!("sha256:{}","aB".repeat(32)),
             "browser_download_url":format!("https://github.com/a/b/releases/download/v{v}/{}",file(v))}]})
    }
    #[test]
    fn only_a_newer_release_with_a_sum_is_offered() {
        let found = newer(&answer("v0.10.0"), "a/b", "0.9.9").unwrap();
        assert_eq!((found.version.as_str(), found.size), ("0.10.0", 1000));
        assert_eq!(found.sum, "ab".repeat(32));
        for tag in ["v0.9.9", "v0.9.1", "v1", "v1.0.0-beta", "next"] {
            assert_eq!(newer(&answer(tag), "a/b", "0.9.9"), None);
        }
        // Another repository, no sum, not ready yet.
        assert_eq!(newer(&answer("v0.10.0"), "c/d", "0.9.9"), None);
        let mut v = answer("v0.10.0");
        v["assets"][1]["digest"] = json!(null);
        assert_eq!(newer(&v, "a/b", "0.9.9"), None);
        let mut v = answer("v0.10.0");
        v["prerelease"] = json!(true);
        assert_eq!(newer(&v, "a/b", "0.9.9"), None);
    }
    #[test]
    fn a_small_update_is_found_by_copies_that_know_three_numbers() {
        assert!(newer(&answer("v0.9.201"), "a/b", "0.9.2").is_some());
        assert!(newer(&answer("v0.9.300"), "a/b", "0.9.212").is_some());
        assert!(newer(&answer("v0.9.2.1"), "a/b", "0.9.2").is_none());
        for (inner, shown) in [
            ("0.9.2", "0.9.2"),
            ("0.9.201", "0.9.2.1"),
            ("0.9.300", "0.9.3"),
            ("0.10.101", "0.10.1.1"),
        ] {
            assert_eq!(called(inner), shown);
        }
    }
    #[test]
    fn a_release_is_unpacked() {
        // Made with zip: one stored and one deflated file, and a folder.
        let zip = include_bytes!("releases/sample.zip");
        let files = unpack(zip).unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!(files[0], ("stored.txt".into(), b"as it is".to_vec()));
        assert_eq!(files[1], ("deep/packed.txt".into(), b"again ".repeat(400)));
        assert_eq!(unpack(&zip[..zip.len() - 30]), None);
        assert_eq!(unpack(b"PK"), None);
        let mut broken = zip.to_vec();
        broken[60..90].fill(0);
        let _ = unpack(&broken);
    }
}
