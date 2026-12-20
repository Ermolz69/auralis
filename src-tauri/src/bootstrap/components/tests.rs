use super::{
    media::inspect_tool, report::Status, runtime::probe_config, speech::inspect_voices,
    translation::inspect_package,
};
use adapters_translate::TranslationPackageService;
use std::fs;

#[test]
fn runtime_distinguishes_missing_broken_ready_and_restart() -> Result<(), std::io::Error> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("config.json");
    let probe = || Ok("Ready");
    assert_eq!(
        probe_config("tts", &path, None, false, probe).status,
        Status::Missing
    );
    fs::write(&path, "old configuration")?;
    let initial = super::runtime::fingerprint(&path)?;
    assert_eq!(
        probe_config("tts", &path, initial, true, || Err("Broken")).status,
        Status::Broken
    );
    assert_eq!(
        probe_config("tts", &path, initial, true, probe).status,
        Status::Ready
    );
    fs::write(&path, "new configuration")?;
    assert_eq!(
        probe_config("tts", &path, initial, true, probe).status,
        Status::RestartRequired
    );
    assert_eq!(
        probe_config("tts", &path, initial, false, probe).status,
        Status::RestartRequired
    );
    Ok(())
}

#[test]
fn reports_empty_voice_store_and_damaged_files() -> Result<(), std::io::Error> {
    let dir = tempfile::tempdir()?;
    assert_eq!(inspect_voices(dir.path()).status, Status::Missing);
    let voice = dir.path().join("voice.pvoice");
    fs::write(&voice, [])?;
    assert_eq!(inspect_voices(dir.path()).status, Status::Broken);
    fs::write(voice, "fixture")?;
    assert_eq!(inspect_voices(dir.path()).status, Status::Installed);
    let binary = dir.path().join("ffmpeg");
    assert_eq!(
        inspect_tool("ffmpeg", std::slice::from_ref(&binary)).status,
        Status::Missing
    );
    fs::write(&binary, [])?;
    assert_eq!(inspect_tool("ffmpeg", &[binary]).status, Status::Broken);
    Ok(())
}

#[test]
#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
fn distinguishes_an_absent_translation_package_from_a_damaged_one()
-> Result<(), Box<dyn std::error::Error>> {
    let dir = tempfile::tempdir()?;
    let packages = dir.path().join("packages");
    let service = TranslationPackageService::new(
        packages.clone(),
        dir.path().join("cache"),
        dir.path().join("selection.json"),
    );
    assert_eq!(inspect_package(&service).0.status, Status::Missing);
    let release = service.status()?.release_id;
    fs::create_dir_all(packages.join(release).join("cpu"))?;
    let (row, package) = inspect_package(&service);
    assert_eq!(row.status, Status::Broken);
    assert!(package.is_some_and(|package| package.supported && !package.installed));
    Ok(())
}
