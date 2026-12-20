use super::report::{Component, Status};
use crate::bootstrap::paths::AppPaths;
use sha2::{Digest, Sha256};
use std::{io::Read, path::Path};

const MAX_CONFIG_BYTES: u64 = 64 * 1024;
type Fingerprint = [u8; 32];

#[derive(Clone)]
pub struct RuntimeConfigs {
    pub(super) translation: Option<Fingerprint>,
    pub(super) tts: Option<Fingerprint>,
    pub(super) marker: Option<Fingerprint>,
    pub(super) caster: Option<Fingerprint>,
    pub(super) media_contract: Option<Fingerprint>,
}

impl RuntimeConfigs {
    pub fn capture(paths: &AppPaths) -> Self {
        Self {
            translation: fingerprint(&paths.translation_runtime_config())
                .ok()
                .flatten(),
            tts: fingerprint(&paths.tts_runtime_config()).ok().flatten(),
            marker: fingerprint(&paths.marker_runtime_config()).ok().flatten(),
            caster: fingerprint(&paths.caster_runtime_config()).ok().flatten(),
            media_contract: fingerprint(&paths.media_contract_config()).ok().flatten(),
        }
    }
}

#[derive(Clone, Copy)]
pub struct ConfiguredRuntimes {
    pub manual_translation: bool,
    pub tts: bool,
    pub caster: bool,
    pub media_contract: bool,
}

pub(super) fn fingerprint(path: &Path) -> std::io::Result<Option<Fingerprint>> {
    let metadata = match path.metadata() {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    if !metadata.is_file() || metadata.len() > MAX_CONFIG_BYTES {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Invalid runtime configuration file",
        ));
    }
    let mut bytes = Vec::new();
    std::fs::File::open(path)?
        .take(MAX_CONFIG_BYTES + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_CONFIG_BYTES {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Runtime configuration is too large",
        ));
    }
    Ok(Some(Sha256::digest(bytes).into()))
}

pub(super) fn probe_config(
    id: &'static str,
    path: &Path,
    startup: Option<Fingerprint>,
    configured: bool,
    probe: impl FnOnce() -> Result<&'static str, &'static str>,
) -> Component {
    match fingerprint(path) {
        Ok(None) => Component::new(id, Status::Missing, "Файл конфигурации отсутствует."),
        Err(_) => Component::new(
            id,
            Status::Broken,
            "Файл конфигурации недоступен или повреждён.",
        ),
        Ok(current) => match probe() {
            Err(reason) => Component::new(id, Status::Broken, reason),
            Ok(_) if !configured || current != startup => Component::new(
                id,
                Status::RestartRequired,
                "Локальные файлы доступны. Перезапустите Auralis, чтобы применить настройку.",
            ),
            Ok(detail) => Component::new(id, Status::Ready, detail),
        },
    }
}
