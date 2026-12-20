use super::report::{Component, Status};
use crate::bootstrap::media_tools;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[derive(Clone)]
pub struct MediaCandidates {
    tools: [(&'static str, Vec<PathBuf>); 3],
}

impl MediaCandidates {
    pub fn resolve(app: &AppHandle) -> Self {
        Self {
            tools: [
                ("ffmpeg", media_tools::resolve_ffmpeg_candidates(app)),
                ("ffprobe", media_tools::resolve_ffprobe_candidates(app)),
                ("ytDlp", media_tools::resolve_ytdlp_candidates(app)),
            ],
        }
    }

    pub(super) fn inspect(&self) -> impl Iterator<Item = Component> + '_ {
        self.tools
            .iter()
            .map(|(id, candidates)| inspect_tool(id, candidates))
    }
}

pub(super) fn inspect_tool(id: &'static str, candidates: &[PathBuf]) -> Component {
    let mut damaged = false;
    for candidate in candidates {
        if candidate.components().count() > 1 {
            match executable(candidate) {
                Some(true) => {
                    return Component::new(
                        id,
                        Status::Installed,
                        "Найден исполняемый файл в комплекте Auralis.",
                    );
                }
                Some(false) => damaged = true,
                None => {}
            }
            continue;
        }
        for directory in std::env::var_os("PATH")
            .as_deref()
            .into_iter()
            .flat_map(std::env::split_paths)
        {
            match executable(&directory.join(candidate)) {
                Some(true) => {
                    return Component::new(
                        id,
                        Status::Installed,
                        "Найден исполняемый файл в системном PATH.",
                    );
                }
                Some(false) => damaged = true,
                None => {}
            }
        }
    }
    if damaged {
        Component::new(
            id,
            Status::Broken,
            "Файл найден, но недоступен для запуска или пуст.",
        )
    } else {
        Component::new(
            id,
            Status::Missing,
            "Исполняемый файл отсутствует в комплекте Auralis и в PATH.",
        )
    }
}

fn executable(path: &Path) -> Option<bool> {
    match path.metadata() {
        Ok(file) => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if file.permissions().mode() & 0o111 == 0 {
                    return Some(false);
                }
            }
            Some(file.is_file() && file.len() > 0)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => Some(false),
    }
}
