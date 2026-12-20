use crate::bootstrap::components::{ComponentInventory, ComponentSnapshot};
use crate::dto::error::CommandError;
use adapters_translate::TranslationPackageService;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn get_component_inventory_cmd(
    inventory: State<'_, Arc<ComponentInventory>>,
    packages: State<'_, Arc<TranslationPackageService>>,
) -> Result<ComponentSnapshot, CommandError> {
    let inventory = inventory.inner().clone();
    let packages = packages.inner().clone();
    tokio::task::spawn_blocking(move || inventory.inspect(&packages))
        .await
        .map_err(|_| CommandError::Internal("Не удалось проверить компоненты Auralis.".into()))
}
