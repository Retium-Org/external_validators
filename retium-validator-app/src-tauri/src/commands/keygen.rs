use serde::Serialize;
use std::fs;
use std::io::Write;
use tauri::State;

use crate::pq::{self, Identity};
use crate::state::{AppState, ValidatorInstance};

#[derive(Serialize)]
pub struct KeypairResult {
    pub wallet_id: String,
    pub public_key_hex: String,
    /// The 32-byte secret (hex), returned ONLY by `generate_keypair` so the
    /// wizard can show it once for the user to back up. Never returned again.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub secret_hex: Option<String>,
}

/// Save `id` into its per-validator directory (and the legacy wizard path) and
/// make it the active validator in AppState.
fn install_identity(
    id: &Identity,
    app_handle: &tauri::AppHandle,
    state: &State<'_, AppState>,
) -> Result<KeypairResult, String> {
    let wallet_id = id.address();
    let public_key_hex = id.public_key_hex();
    let key_file = pq::encode_key_file(id);

    // validators/<wallet_id>/identity/validator.sk
    let app_dir = get_app_data_dir(app_handle)?;
    let identity_dir = app_dir.join("validators").join(&wallet_id).join("identity");
    fs::create_dir_all(&identity_dir)
        .map_err(|e| format!("Failed to create identity directory: {}", e))?;

    let sk_path = identity_dir.join("validator.sk");
    let mut file = fs::File::create(&sk_path)
        .map_err(|e| format!("Failed to create .sk file: {}", e))?;
    file.write_all(&key_file)
        .map_err(|e| format!("Failed to write .sk file: {}", e))?;

    // Copy genesis_validators.json to per-validator identity
    let root_genesis = app_dir.join("identity").join("genesis_validators.json");
    let val_genesis = identity_dir.join("genesis_validators.json");
    if root_genesis.exists() && !val_genesis.exists() {
        fs::copy(&root_genesis, &val_genesis).ok();
    }

    // Also save to legacy path for backward compat during wizard
    let legacy_identity_dir = app_dir.join("identity");
    fs::create_dir_all(&legacy_identity_dir).ok();
    fs::write(legacy_identity_dir.join("validator.sk"), &key_file).ok();

    let instance = ValidatorInstance {
        secret_key_bytes: id.seed(),
        wallet_id: wallet_id.clone(),
        public_key_hex: public_key_hex.clone(),
        node_process: None,
        node_started_at: None,
    };
    state.validators.lock().unwrap().insert(wallet_id.clone(), instance);
    *state.active_validator_id.lock().unwrap() = Some(wallet_id.clone());

    Ok(KeypairResult { wallet_id, public_key_hex, secret_hex: None })
}

/// Generate a new ML-DSA-44 identity. The result carries the secret once, for backup.
#[tauri::command]
pub fn generate_keypair(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<KeypairResult, String> {
    let id = Identity::generate();
    let mut result = install_identity(&id, &app_handle, &state)?;
    result.secret_hex = Some(hex::encode(id.seed()));
    Ok(result)
}

/// Load an existing identity from a .sk key file.
#[tauri::command]
pub fn load_keypair_from_file(
    path: String,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<KeypairResult, String> {
    let bytes = fs::read(&path)
        .map_err(|e| format!("Failed to read .sk file: {}", e))?;
    let id = pq::decode_key_file(&bytes)?;
    install_identity(&id, &app_handle, &state)
}

/// Restore an identity from the 64-hex secret the wizard showed at generation.
#[tauri::command]
pub fn load_keypair_from_secret(
    secret_hex: String,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<KeypairResult, String> {
    let s = secret_hex.trim();
    let s = s.strip_prefix("0x").unwrap_or(s);
    let mut seed = [0u8; pq::SEED_LEN];
    hex::decode_to_slice(s, &mut seed)
        .map_err(|_| "The secret key must be exactly 64 hex characters.".to_string())?;
    install_identity(&Identity::from_seed(&seed), &app_handle, &state)
}

/// Restore keypair for a specific validator from its per-validator directory.
/// If no validator_id provided, restores the active validator.
#[tauri::command]
pub fn restore_keypair(
    validator_id: Option<String>,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<KeypairResult, String> {
    let app_dir = get_app_data_dir(&app_handle)?;

    // Determine which validator to restore
    let target_id = validator_id
        .or_else(|| state.active_validator_id.lock().unwrap().clone());

    // Try per-validator path first, then legacy path
    let sk_path = if let Some(ref vid) = target_id {
        let per_val = app_dir.join("validators").join(vid).join("identity").join("validator.sk");
        if per_val.exists() {
            per_val
        } else {
            // Legacy path
            app_dir.join("identity").join("validator.sk")
        }
    } else {
        app_dir.join("identity").join("validator.sk")
    };

    if !sk_path.exists() {
        return Err("No saved keypair found. Generate or import a key first.".to_string());
    }

    let bytes = fs::read(&sk_path)
        .map_err(|e| format!("Failed to read .sk file: {}", e))?;

    let id = pq::decode_key_file(&bytes)?;
    let secret_bytes = id.seed();
    let wallet_id = id.address();
    let public_key_hex = id.public_key_hex();

    // Store in AppState. An existing entry is updated in place: replacing it
    // would drop its tokio::process::Child, and kill_on_drop(true) would stop
    // the running node.
    {
        let mut guard = state.validators.lock().unwrap();
        if let Some(existing) = guard.get_mut(&wallet_id) {
            // Validator already in state: update keypair but preserve running process
            existing.secret_key_bytes = secret_bytes;
            existing.public_key_hex = public_key_hex.clone();
        } else {
            // New validator: insert fresh instance
            let instance = ValidatorInstance {
                secret_key_bytes: secret_bytes,
                wallet_id: wallet_id.clone(),
                public_key_hex: public_key_hex.clone(),
                node_process: None,
                node_started_at: None,
            };
            guard.insert(wallet_id.clone(), instance);
        }
    }

    // Set as active if no active validator
    {
        let mut active = state.active_validator_id.lock().unwrap();
        if active.is_none() {
            *active = Some(wallet_id.clone());
        }
    }

    Ok(KeypairResult {
        wallet_id,
        public_key_hex,
        secret_hex: None,
    })
}

/// Restore all validators from config on app startup
#[tauri::command]
pub fn restore_all_keypairs(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<KeypairResult>, String> {
    let config = crate::commands::storage::load_config(app_handle.clone())?;
    let mut results = Vec::new();

    for entry in &config.validators {
        match restore_keypair(Some(entry.wallet_id.clone()), app_handle.clone(), state.clone()) {
            Ok(result) => results.push(result),
            Err(e) => {
                eprintln!("Failed to restore keypair for {}: {}", entry.wallet_id, e);
            }
        }
    }

    // Set active validator from config
    if let Some(ref active_id) = config.active_validator_id {
        *state.active_validator_id.lock().unwrap() = Some(active_id.clone());
    }

    Ok(results)
}

/// Get the application data directory (AppData\Roaming\RetiumValidator on Windows)
pub fn get_app_data_dir(_app_handle: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let base = dirs::data_dir()
        .ok_or_else(|| "Cannot determine AppData directory".to_string())?;
    Ok(base.join("RetiumValidator"))
}
