use crate::integrity::{Inventory, read_inventory, relative};
use ports::error::PortError;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InstalledFiles {
    Present,
    Missing,
    Damaged,
}

pub struct TtsInstallation {
    pub runtime: InstalledFiles,
    pub voxcpm2: InstalledFiles,
    pub espeech: InstalledFiles,
}

impl TtsInstallation {
    pub fn inspect(
        package: &Path,
        profiles: &Path,
        model_cache: &Path,
        inventory_sha256: &str,
    ) -> Result<Self, PortError> {
        if !package.is_absolute() || !profiles.is_absolute() || !model_cache.is_absolute() {
            return Err(PortError::InvalidSource {
                message: "TTS installation paths must be absolute".into(),
            });
        }
        let inventory = read_inventory(package, inventory_sha256)?;
        let package_present = inventory
            .package_files
            .iter()
            .all(|file| relative(package, &file.path).is_ok_and(|path| path.is_file()));
        let dependencies_present = inventory.dependencies.iter().all(|file| {
            let path = Path::new(&file.path);
            path.is_absolute() && path.is_file()
        });
        Ok(Self {
            runtime: if package_present && dependencies_present {
                InstalledFiles::Present
            } else {
                InstalledFiles::Damaged
            },
            voxcpm2: model_files(&inventory, profiles, model_cache, "voxcpm2"),
            espeech: model_files(&inventory, profiles, model_cache, "espeech"),
        })
    }
}

fn model_files(
    inventory: &Inventory,
    profiles: &Path,
    cache: &Path,
    engine: &str,
) -> InstalledFiles {
    let mut total = 0;
    let mut present = 0;
    let mut invalid = false;
    for file in inventory
        .model_files
        .iter()
        .filter(|file| file.engine == engine)
    {
        total += 1;
        let Ok(path) = relative(cache, &file.path) else {
            invalid = true;
            continue;
        };
        match path.metadata() {
            Ok(metadata) if metadata.is_file() && metadata.len() > 0 => present += 1,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            _ => invalid = true,
        }
    }
    if invalid {
        InstalledFiles::Damaged
    } else if present == 0 {
        InstalledFiles::Missing
    } else if present != total
        || !profiles
            .join(format!("native-plan-{engine}.json"))
            .is_file()
    {
        InstalledFiles::Damaged
    } else {
        InstalledFiles::Present
    }
}
