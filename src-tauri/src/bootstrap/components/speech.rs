use super::{
    report::{Component, Status},
    runtime::{RuntimeConfigs, fingerprint, probe_config},
};
use crate::bootstrap::{paths::AppPaths, tts};
use adapters_tts::{InstalledFiles, TtsInstallation};
use std::path::Path;

pub(super) fn inspect(
    paths: &AppPaths,
    startup: &RuntimeConfigs,
    configured: bool,
) -> Vec<Component> {
    let path = paths.tts_runtime_config();
    let config = fingerprint(&path)
        .ok()
        .flatten()
        .and_then(|_| tts::read_config(paths).ok());
    let installation = config.as_ref().map(|config| {
        TtsInstallation::inspect(
            &config.package_root,
            &config.profile_root,
            &config.model_cache,
            &config.integrity_sha256,
        )
    });
    let runtime = probe_config("tts", &path, startup.tts, configured, || {
        let config = config
            .as_ref()
            .ok_or("Некорректная конфигурация PUZA TTS.")?;
        config
            .client(paths)
            .map_err(|_| "Недоступен Python, пакет TTS или одна из настроенных папок.")?;
        match &installation {
            Some(Ok(report)) if report.runtime == InstalledFiles::Present => {
                Ok("Среда подключена. Файлы пакета и зависимостей найдены.")
            }
            Some(Ok(_)) => Err("Отсутствуют файлы пакета или зависимости Python."),
            _ => Err("Реестр установленной среды отсутствует или не прошёл проверку."),
        }
    });
    let voice_report = config.as_ref().map_or_else(
        || needs_tts("ttsVoices", runtime.status),
        |config| inspect_voices(&config.voice_store),
    );
    let model = |id, files: fn(&TtsInstallation) -> InstalledFiles| match &installation {
        Some(Ok(report)) => model_report(id, files(report)),
        _ => needs_tts(id, runtime.status),
    };
    let vox = model("voxcpm2", |report: &TtsInstallation| report.voxcpm2);
    let espeech = model("espeech", |report: &TtsInstallation| report.espeech);
    vec![runtime, vox, espeech, voice_report]
}

fn needs_tts(id: &'static str, runtime: Status) -> Component {
    if runtime == Status::Missing {
        Component::new(
            id,
            Status::Missing,
            "Каталог станет доступен после настройки PUZA TTS.",
        )
    } else {
        Component::new(id, Status::Blocked, "Сначала исправьте установку PUZA TTS.")
    }
}

fn model_report(id: &'static str, state: InstalledFiles) -> Component {
    let (status, detail) = match state {
        InstalledFiles::Present => (
            Status::Installed,
            "Файлы закреплённой версии и профиль найдены.",
        ),
        InstalledFiles::Missing => (
            Status::Missing,
            "В локальном кэше нет файлов закреплённой версии модели.",
        ),
        InstalledFiles::Damaged => (
            Status::Broken,
            "Часть файлов модели отсутствует, пуста или недоступна либо не найден профиль.",
        ),
    };
    Component::new(id, status, detail)
}

pub(super) fn inspect_voices(path: &Path) -> Component {
    const ID: &str = "ttsVoices";
    if !path.is_absolute() {
        return Component::new(
            ID,
            Status::Broken,
            "Путь к каталогу голосов должен быть абсолютным.",
        );
    }
    let entries = match std::fs::read_dir(path) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Component::new(ID, Status::Missing, "Каталог голосов отсутствует.");
        }
        Err(_) => return Component::new(ID, Status::Broken, "Каталог голосов недоступен."),
    };
    let mut found = 0;
    let mut damaged = 0;
    for entry in entries {
        let Ok(entry) = entry else {
            damaged += 1;
            continue;
        };
        let path = entry.path();
        let manifest = if path
            .extension()
            .is_some_and(|extension| extension == "pvoice")
        {
            path
        } else if path.is_dir() {
            let manifest = path.join("voice.json");
            if !manifest.exists() {
                continue;
            }
            manifest
        } else {
            continue;
        };
        if manifest
            .metadata()
            .is_ok_and(|file| file.is_file() && file.len() > 0)
        {
            found += 1;
        } else {
            damaged += 1;
        }
    }
    if damaged > 0 {
        Component::new(
            ID,
            Status::Broken,
            format!("Найдено пакетов: {found}. Пустых или недоступных записей: {damaged}."),
        )
    } else if found == 0 {
        Component::new(
            ID,
            Status::Missing,
            "В каталоге нет .pvoice или папок с voice.json.",
        )
    } else {
        Component::new(
            ID,
            Status::Installed,
            format!(
                "Найдено голосовых пакетов: {found}. Список пригодных голосов доступен в инструменте озвучки."
            ),
        )
    }
}
