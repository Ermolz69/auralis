use super::{
    report::{Component, Status},
    runtime::{RuntimeConfigs, fingerprint, probe_config},
};
use crate::bootstrap::{paths::AppPaths, translation_runtime};
use adapters_translate::{
    PackageInstallation, TranslationPackageError, TranslationPackageService,
    TranslationPackageStatus,
};

pub(super) fn inspect_package(
    service: &TranslationPackageService,
) -> (Component, Option<TranslationPackageStatus>) {
    const ID: &str = "translationPackage";
    let (package, installation) = match service.inspect() {
        Ok(result) => result,
        Err(TranslationPackageError::Busy) => {
            return (
                Component::new(
                    ID,
                    Status::Installing,
                    "Идёт установка или восстановление пакета.",
                ),
                None,
            );
        }
        Err(_) => {
            return (
                Component::new(
                    ID,
                    Status::Broken,
                    "Не удалось прочитать сведения о пакете перевода.",
                ),
                None,
            );
        }
    };
    let (status, detail) = match installation {
        _ if !package.supported => (
            Status::Unsupported,
            "Встроенный пакет доступен на Windows x64.",
        ),
        PackageInstallation::Missing => (
            Status::Missing,
            "Пакет модели и llama.cpp отсутствует. Объём загрузки — около 1,2 ГБ.",
        ),
        PackageInstallation::Damaged if package.installed => (
            Status::Broken,
            "Файлы пакета найдены. Выбор модели нужно сохранить повторно.",
        ),
        PackageInstallation::Damaged => (
            Status::Broken,
            "Пакет неполный, изменён или недоступен. Его можно восстановить.",
        ),
        PackageInstallation::Installed if package.selected => (
            Status::Ready,
            "Модель выбрана для новых переводов. Целостность проверяется перед запуском.",
        ),
        PackageInstallation::Installed => (
            Status::Installed,
            "Пакет проверен по структуре. Выберите модель для новых переводов.",
        ),
    };
    (Component::new(ID, status, detail), Some(package))
}

pub(super) fn inspect_manual(
    paths: &AppPaths,
    startup: &RuntimeConfigs,
    configured: bool,
    package_selected: bool,
) -> Option<Component> {
    let path = paths.translation_runtime_config();
    if matches!(fingerprint(&path), Ok(None)) {
        return None;
    }
    let mut row = probe_config(
        "translationManual",
        &path,
        startup.translation,
        configured,
        || {
            let config = translation_runtime::read_config(paths)
                .ok()
                .flatten()
                .ok_or("Настройка перевода в translation-runtime.json недействительна.")?;
            config
                .validate()
                .map_err(|_| "Параметры запуска модели недействительны.")?;
            config
                .validate_files()
                .map_err(|_| "Не найден GGUF-файл модели или исполняемый файл llama.cpp.")?;
            Ok("Локальные файлы модели и llama.cpp найдены. Применена ручная конфигурация.")
        },
    );
    if package_selected && matches!(row.status, Status::Ready | Status::RestartRequired) {
        row.status = Status::Installed;
        row.detail = "Локальные файлы найдены. Для перевода выбран встроенный пакет.".into();
    }
    Some(row)
}
