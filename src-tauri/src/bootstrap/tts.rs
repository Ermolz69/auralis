use super::{paths::AppPaths, services::RuntimeServices};
use adapters_tts::{TtsRuntimeConfig, TtsWorkerClient};
use application::usecases::{
    speech::SpeechUseCases, speech_catalog::SpeechCatalogUseCase,
    translation::TranslationReviewUseCase,
};
use ports::{speech_catalog::SpeechCatalogPort, speech_workflow::SpeechExecutionPort};
use serde::Deserialize;
use std::{path::PathBuf, sync::Arc};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct InstalledTtsRuntime {
    version: u8,
    python_executable: PathBuf,
    pub(super) package_root: PathBuf,
    pub(super) voice_store: PathBuf,
    pub(super) profile_root: PathBuf,
    pub(super) model_cache: PathBuf,
    voxcpm_revision: String,
    pub(super) integrity_sha256: String,
}

pub(super) fn read_config(paths: &AppPaths) -> Result<InstalledTtsRuntime, String> {
    let bytes = std::fs::read(paths.tts_runtime_config())
        .map_err(|e| format!("tts-runtime.json unavailable: {e}; run task setup:tts:local"))?;
    let config: InstalledTtsRuntime =
        serde_json::from_slice(&bytes).map_err(|e| format!("tts-runtime.json is invalid: {e}"))?;
    if config.version != 1 {
        return Err("Unsupported TTS runtime version".into());
    }
    Ok(config)
}

pub(crate) fn load(paths: &AppPaths) -> Result<TtsWorkerClient, String> {
    read_config(paths)?.client(paths)
}

impl InstalledTtsRuntime {
    pub(super) fn client(&self, paths: &AppPaths) -> Result<TtsWorkerClient, String> {
        for (label, path, file) in [
            ("Python", &self.python_executable, true),
            ("TTS package", &self.package_root, false),
            ("Voice store", &self.voice_store, false),
            ("Profiles", &self.profile_root, false),
            ("Model cache", &self.model_cache, false),
        ] {
            if !path.is_absolute() || (file && !path.is_file()) || (!file && !path.is_dir()) {
                return Err(format!(
                    "{label} is missing or is not an absolute path: {}",
                    path.display()
                ));
            }
        }
        TtsWorkerClient::new(TtsRuntimeConfig {
            python_executable: self.python_executable.clone(),
            package_root: self.package_root.clone(),
            voice_store: self.voice_store.clone(),
            profile_root: self.profile_root.clone(),
            model_cache: self.model_cache.clone(),
            managed_root: paths
                .projects()
                .canonicalize()
                .map_err(|e| format!("TTS managed storage is unavailable: {e}"))?,
            voxcpm_revision: self.voxcpm_revision.clone(),
            integrity_sha256: self.integrity_sha256.clone(),
        })
        .map_err(|e| e.to_string())
    }
}

pub(super) fn load_marker(paths: &AppPaths) -> Result<adapters_tts::MarkerRuntimeConfig, String> {
    let bytes = std::fs::read(paths.marker_runtime_config())
        .map_err(|error| format!("Маркировщик не настроен: {error}"))?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

pub fn setup(
    paths: &AppPaths,
    services: &RuntimeServices,
    runtime: Arc<dyn ports::job_runtime_control::JobRuntimeControlPort>,
    review: Arc<TranslationReviewUseCase>,
    subtitles: Arc<application::usecases::translation::InspectTranslationSourceUseCase>,
    emitter: Arc<dyn Fn(ports::job_scheduler::JobLifecycleEvent) + Send + Sync>,
) -> (Arc<SpeechCatalogUseCase>, Arc<SpeechUseCases>) {
    let marker = load_marker(paths);
    let marker_error = marker.as_ref().err().cloned();
    let loaded = load(paths).map(Arc::new);
    let runtime_error = loaded.as_ref().err().cloned();
    let catalog = loaded
        .as_ref()
        .ok()
        .map(|client| client.clone() as Arc<dyn SpeechCatalogPort>);
    let engine = loaded
        .ok()
        .map(|client| client as Arc<dyn SpeechExecutionPort>);
    let contract = Arc::new(
        application::usecases::project::contract::ProjectContractUseCase {
            projects: services.project_repo.clone(),
            runtime: load(paths)
                .ok()
                .map(|client| Arc::new(client) as Arc<dyn ports::puza_contract::PuzaContractPort>),
            unavailable_reason: runtime_error
                .clone()
                .map(|error| format!("CONTRACT недоступен: {error}"))
                .unwrap_or_else(|| "CONTRACT недоступен".into()),
        },
    );
    let catalog_cases = SpeechCatalogUseCase::new(services.project_repo.clone(), catalog.clone())
        .with_contract(contract.clone())
        .with_unavailable_reason(
            runtime_error
                .clone()
                .unwrap_or_else(|| "TTS runtime unavailable".into()),
        );
    let cases = SpeechUseCases {
        marker: marker.ok().map(|config| {
            Arc::new(adapters_tts::MarkerClient { config }) as Arc<dyn ports::marker::MarkerPort>
        }),
        marker_error,
        contract: Some(contract),
        projects: services.project_repo.clone(),
        store: services.speech.clone(),
        engine,
        catalog,
        runtime_error,
        runtime,
        artifacts: services.artifact_store.clone(),
        index: services.artifact_index.clone(),
        translation_review: review,
        subtitles,
        emitter,
    };
    (Arc::new(catalog_cases), Arc::new(cases))
}
