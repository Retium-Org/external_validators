use std::collections::HashMap;
use std::sync::Mutex;
use tokio::process::Child;

/// Per-validator runtime instance (not serialized: lives in memory only)
pub struct ValidatorInstance {
    pub secret_key_bytes: [u8; 32],
    pub wallet_id: String,
    pub public_key_hex: String,
    pub node_process: Option<Child>,
    pub node_started_at: Option<u64>,
}

/// Application state shared across Tauri commands: multi-validator
pub struct AppState {
    /// All loaded validators keyed by wallet_id
    pub validators: Mutex<HashMap<String, ValidatorInstance>>,
    /// Currently selected validator in the UI
    pub active_validator_id: Mutex<Option<String>>,
    /// Where the app is in each node's log, for its duty state
    pub duty: crate::commands::duty::DutyBook,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            validators: Mutex::new(HashMap::new()),
            active_validator_id: Mutex::new(None),
            duty: Mutex::new(HashMap::new()),
        }
    }
}
