use super::{
    media::MediaCandidates,
    report::ComponentSnapshot,
    runtime::{ConfiguredRuntimes, RuntimeConfigs, probe_config},
    speech, translation,
};
use crate::bootstrap::{caster, paths::AppPaths, tts};
use adapters_translate::TranslationPackageService;
use adapters_tts::media_contract::MediaContractRuntime;

pub struct ComponentInventory {
    paths: AppPaths,
    startup: RuntimeConfigs,
    configured: ConfiguredRuntimes,
    media: MediaCandidates,
}

impl ComponentInventory {
    pub fn new(
        paths: AppPaths,
        startup: RuntimeConfigs,
        configured: ConfiguredRuntimes,
        media: MediaCandidates,
    ) -> Self {
        Self {
            paths,
            startup,
            configured,
            media,
        }
    }

    pub fn inspect(&self, packages: &TranslationPackageService) -> ComponentSnapshot {
        let paths = &self.paths;
        let (package, translation_package) = translation::inspect_package(packages);
        let mut components = vec![package];
        components.extend(translation::inspect_manual(
            paths,
            &self.startup,
            self.configured.manual_translation,
            translation_package
                .as_ref()
                .is_some_and(|package| package.selected),
        ));
        components.extend(speech::inspect(paths, &self.startup, self.configured.tts));
        components.push(probe_config(
            "marker",
            &paths.marker_runtime_config(),
            self.startup.marker,
            true,
            || {
                let config = tts::load_marker(paths)
                    .map_err(|_| "Некорректный файл настройки маркировщика.")?;
                config.verify_installation().map_err(
                    |_| "Не найден Node.js или файлы Normalizer не прошли проверку целостности.",
                )?;
                Ok("Файлы Normalizer проверены. Готов к подготовке текста.")
            },
        ));
        components.push(probe_config(
            "caster",
            &paths.caster_runtime_config(),
            self.startup.caster,
            self.configured.caster,
            || {
                let config = caster::load(paths)
                    .ok_or("Некорректная версия, Python или реестр пакетов CASTER.")?;
                if !config.voice_store.is_dir() {
                    return Err("Каталог голосов CASTER отсутствует или недоступен.");
                }
                Ok("Локальная среда и каталог голосов CASTER подключены.")
            },
        ));
        components.push(probe_config(
            "mediaContract",
            &paths.media_contract_config(),
            self.startup.media_contract,
            self.configured.media_contract,
            || {
                let contract = MediaContractRuntime::load(&paths.media_contract_config()).map_err(
                    |_| "Настройка или установленные файлы CONTRACT не прошли проверку.",
                )?;
                if !contract.python_executable.is_file() {
                    return Err("Исполняемый файл Python для CONTRACT отсутствует.");
                }
                Ok("CONTRACT 0.3.0 подключён для проверки медиапроектов.")
            },
        ));
        components.extend(self.media.inspect());
        ComponentSnapshot {
            components,
            translation_package,
        }
    }
}
