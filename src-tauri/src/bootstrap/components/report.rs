use adapters_translate::TranslationPackageStatus;
use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Status {
    Ready,
    Installed,
    Missing,
    Broken,
    Blocked,
    RestartRequired,
    Unsupported,
    Installing,
}

#[derive(Serialize)]
pub(super) struct Component {
    pub id: &'static str,
    pub status: Status,
    pub detail: String,
}

impl Component {
    pub fn new(id: &'static str, status: Status, detail: impl Into<String>) -> Self {
        Self {
            id,
            status,
            detail: detail.into(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentSnapshot {
    pub(super) components: Vec<Component>,
    pub(super) translation_package: Option<TranslationPackageStatus>,
}
