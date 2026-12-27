use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use tauri::{Manager, State};

use crate::commands::keygen::get_app_data_dir;
use crate::state::AppState;

// Legacy single-validator config (for migration)

#[derive(Serialize, Deserialize, Clone)]
pub struct LegacyValidatorConfig {
    pub role: Option<String>,
    pub port: Option<u16>,
    pub wallet_id: Option<String>,
    pub public_key_hex: Option<String>,
    pub setup_complete: bool,
    #[serde(default)]
    pub wizard_step: Option<u8>,
}

// New multi-validator config

#[derive(Serialize, Deserialize, Clone)]
pub struct ValidatorEntry {
    pub wallet_id: String,
    pub public_key_hex: String,
    pub role: String,
    pub port: u16,
    pub setup_complete: bool,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct AppConfig {
    pub validators: Vec<ValidatorEntry>,
    pub active_validator_id: Option<String>,
    /// Wizard state: which validator is being set up and which step
    #[serde(default)]
    pub wizard_validator_id: Option<String>,
    #[serde(default)]
    pub wizard_step: Option<u8>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            validators: Vec::new(),
            active_validator_id: None,
            wizard_validator_id: None,
            wizard_step: None,
        }
    }
}

// Keep the old ValidatorConfig type as an alias for frontend compatibility
pub type ValidatorConfig = LegacyValidatorConfig;

/// Set up the application directory structure and copy bundled resources.
#[tauri::command]
pub fn setup_app_directory(
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    let app_dir = get_app_data_dir(&app_handle)?;
    let identity_dir = app_dir.join("identity");
    let validators_dir = app_dir.join("validators");

    fs::create_dir_all(&identity_dir)
        .map_err(|e| format!("Failed to create directories: {}", e))?;
    fs::create_dir_all(&validators_dir)
        .map_err(|e| format!("Failed to create validators directory: {}", e))?;

    // Refresh the bundled files whenever the app ships a different copy: a node
    // binary or genesis copied once and never updated leaves the validator on a
    // stale network forever.
    let resource_path = app_handle.path()
        .resource_dir()
        .map_err(|e| format!("Failed to get resource dir: {}", e))?;
    let pack_dir = pack_dir();
    let net = crate::network_config::current();

    // retium_node.exe at the app root (shared by all validators)
    refresh_bundled_file(
        &[net.node_exe.clone(), Some(resource_path.join("retium_node.exe")), Some(pack_dir.join("retium_node.exe"))]
            .into_iter().flatten().collect::<Vec<_>>(),
        &app_dir.join("retium_node.exe"),
    )?;

    // retium_sign.exe beside it: the app signs every transaction with the pack's
    // own tool, so it must be the copy that ships with this node binary.
    refresh_bundled_file(
        &[net.sign_exe.clone(), Some(resource_path.join("retium_sign.exe")), Some(pack_dir.join("retium_sign.exe"))]
            .into_iter().flatten().collect::<Vec<_>>(),
        &app_dir.join("retium_sign.exe"),
    )?;

    // genesis_validators.json at the root identity dir, then every validator's copy
    let genesis_dst = identity_dir.join("genesis_validators.json");
    let genesis_changed = refresh_bundled_file(
        &[net.genesis_file.clone(), Some(resource_path.join("genesis_validators.json")), Some(pack_dir.join("genesis_validators.json"))]
            .into_iter().flatten().collect::<Vec<_>>(),
        &genesis_dst,
    )?;
    if genesis_changed {
        if let Ok(entries) = fs::read_dir(&validators_dir) {
            for entry in entries.filter_map(|e| e.ok()) {
                let per_val = entry.path().join("identity").join("genesis_validators.json");
                if per_val.exists() {
                    fs::copy(&genesis_dst, &per_val)
                        .map_err(|e| format!("Failed to refresh {}: {}", per_val.display(), e))?;
                }
            }
        }
    }

    // Auto-migrate legacy config if it exists
    migrate_legacy_config(&app_dir).ok();

    Ok(app_dir.to_string_lossy().to_string())
}

/// The folder the pack files sit in: the nearest folder at or above the running
/// exe that holds `retium_node.exe`. Covers a run from the pack folder and a
/// development run from the build folder.
fn pack_dir() -> std::path::PathBuf {
    let exe = std::env::current_exe().unwrap_or_default();
    exe.ancestors()
        .skip(1)
        .find(|dir| dir.join("retium_node.exe").exists())
        .unwrap_or_else(|| std::path::Path::new("."))
        .to_path_buf()
}

/// Copy the first existing source over `dst` when `dst` is missing or differs.
/// Returns whether `dst` was written.
fn refresh_bundled_file(sources: &[std::path::PathBuf], dst: &std::path::Path) -> Result<bool, String> {
    let Some(src) = sources.iter().find(|p| p.exists()) else {
        return Ok(false);
    };
    let src_bytes = fs::read(src).map_err(|e| format!("Failed to read {}: {}", src.display(), e))?;
    if let Ok(dst_bytes) = fs::read(dst) {
        if blake3::hash(&dst_bytes) == blake3::hash(&src_bytes) {
            return Ok(false);
        }
    }
    fs::write(dst, &src_bytes).map_err(|e| format!("Failed to write {}: {}", dst.display(), e))?;
    Ok(true)
}

/// Migrate old single-validator config.json to new multi-validator format.
/// Also moves identity/ files into validators/<wallet_id>/ subdirectory.
fn migrate_legacy_config(app_dir: &std::path::Path) -> Result<(), String> {
    let config_path = app_dir.join("config.json");
    if !config_path.exists() {
        return Ok(());
    }

    let content = fs::read_to_string(&config_path)
        .map_err(|e| format!("Failed to read config: {}", e))?;

    // Try to parse as new AppConfig first: if it works, already migrated
    if serde_json::from_str::<AppConfig>(&content).is_ok() {
        return Ok(());
    }

    // Parse as legacy config
    let legacy: LegacyValidatorConfig = serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse legacy config: {}", e))?;

    if let Some(ref wallet_id) = legacy.wallet_id {
        let validator_dir = app_dir.join("validators").join(wallet_id);
        let val_identity_dir = validator_dir.join("identity");
        fs::create_dir_all(&val_identity_dir).ok();

        // Move identity/validator.sk -> validators/<wallet_id>/identity/validator.sk
        let old_sk = app_dir.join("identity").join("validator.sk");
        let new_sk = val_identity_dir.join("validator.sk");
        if old_sk.exists() && !new_sk.exists() {
            fs::copy(&old_sk, &new_sk).ok();
        }

        // Copy genesis_validators.json to per-validator identity
        let old_genesis = app_dir.join("identity").join("genesis_validators.json");
        let new_genesis = val_identity_dir.join("genesis_validators.json");
        if old_genesis.exists() && !new_genesis.exists() {
            fs::copy(&old_genesis, &new_genesis).ok();
        }

        // Build new config
        let entry = ValidatorEntry {
            wallet_id: wallet_id.clone(),
            public_key_hex: legacy.public_key_hex.unwrap_or_default(),
            role: legacy.role.unwrap_or_else(|| "worker".to_string()),
            port: legacy.port.unwrap_or(9500),
            setup_complete: legacy.setup_complete,
        };

        let new_config = AppConfig {
            validators: vec![entry],
            active_validator_id: Some(wallet_id.clone()),
            wizard_validator_id: None,
            wizard_step: None,
        };

        let json = serde_json::to_string_pretty(&new_config)
            .map_err(|e| format!("Failed to serialize config: {}", e))?;
        fs::write(&config_path, json)
            .map_err(|e| format!("Failed to write config: {}", e))?;
    }

    Ok(())
}

/// The last `n_lines` lines of a log file, read from its end only (the node's
/// log grows without limit while it runs). `None` when the file can not be read.
fn tail_of(path: &std::path::Path, n_lines: usize) -> Option<Vec<String>> {
    use std::io::{Read, Seek, SeekFrom};
    const WINDOW: u64 = 256 * 1024;
    let mut file = fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let from = len.saturating_sub(WINDOW);
    file.seek(SeekFrom::Start(from)).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let mut lines: Vec<String> = text.lines().map(|l| l.to_string()).collect();
    // A read that begins inside the file begins inside a line.
    if from > 0 && !lines.is_empty() {
        lines.remove(0);
    }
    let start = lines.len().saturating_sub(n_lines);
    Some(lines[start..].to_vec())
}

/// Read the last N lines from a validator's log file
#[tauri::command]
pub fn read_log_tail(
    n_lines: usize,
    validator_id: Option<String>,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let app_dir = get_app_data_dir(&app_handle)?;

    // Determine which validator's logs to read
    let wallet_id = validator_id
        .or_else(|| state.active_validator_id.lock().unwrap().clone())
        .unwrap_or_default();

    if wallet_id.is_empty() {
        return Ok(vec!["No validator selected".to_string()]);
    }

    // Try per-validator log directory first
    let validator_dir = app_dir.join("validators").join(&wallet_id);

    // The node's own log file comes first. It is the file the duty state is
    // read from, and the only one the node writes to once it has started.
    let node_log = crate::commands::duty::log_path(&wallet_id, &validator_dir);
    if let Some(lines) = tail_of(&node_log, n_lines) {
        if !lines.is_empty() {
            return Ok(lines);
        }
    }

    let log_candidates = [
        validator_dir.join("data").join(&wallet_id).join("logs"),
        app_dir.join("data").join(&wallet_id).join("logs"), // legacy path
    ];

    for log_dir in &log_candidates {
        if log_dir.exists() {
            let mut log_files: Vec<_> = fs::read_dir(log_dir)
                .map_err(|e| format!("Failed to read log directory: {}", e))?
                .filter_map(|entry| entry.ok())
                .filter(|entry| {
                    entry.file_name().to_string_lossy().starts_with("activity_")
                        || entry.file_name().to_string_lossy().ends_with(".log")
                })
                .collect();

            log_files.sort_by_key(|e| std::cmp::Reverse(e.metadata().and_then(|m| m.modified()).ok()));

            if let Some(p) = log_files.first().map(|f| f.path()) {
                let file = fs::File::open(&p)
                    .map_err(|e| format!("Failed to open log file: {}", e))?;
                let reader = BufReader::new(file);
                let all_lines: Vec<String> = reader.lines().filter_map(|l| l.ok()).collect();

                if all_lines.len() > 4 {
                    let start = if all_lines.len() > n_lines { all_lines.len() - n_lines } else { 0 };
                    return Ok(all_lines[start..].to_vec());
                }
            }
        }
    }

    // Fall back to per-validator stdout log
    let stdout_candidates = [
        validator_dir.join("node_stdout.log"),
        app_dir.join("node_stdout.log"), // legacy
    ];

    for stdout_log in &stdout_candidates {
        if stdout_log.exists() {
            let file = fs::File::open(stdout_log)
                .map_err(|e| format!("Failed to open log file: {}", e))?;
            let reader = BufReader::new(file);
            let all_lines: Vec<String> = reader.lines().filter_map(|l| l.ok()).collect();

            if !all_lines.is_empty() {
                let start = if all_lines.len() > n_lines { all_lines.len() - n_lines } else { 0 };
                return Ok(all_lines[start..].to_vec());
            }
        }
    }

    // Last resort: stderr
    let stderr_candidates = [
        validator_dir.join("node_stderr.log"),
        app_dir.join("node_stderr.log"),
    ];

    for stderr_log in &stderr_candidates {
        if stderr_log.exists() {
            let file = fs::File::open(stderr_log)
                .map_err(|e| format!("Failed to open log file: {}", e))?;
            let reader = BufReader::new(file);
            let all_lines: Vec<String> = reader.lines().filter_map(|l| l.ok()).collect();

            if !all_lines.is_empty() {
                let start = if all_lines.len() > n_lines { all_lines.len() - n_lines } else { 0 };
                return Ok(all_lines[start..].to_vec());
            }
        }
    }

    Ok(vec!["No log lines yet".to_string()])
}

/// Load multi-validator config
#[tauri::command]
pub fn load_config(
    app_handle: tauri::AppHandle,
) -> Result<AppConfig, String> {
    let app_dir = get_app_data_dir(&app_handle)?;
    let config_path = app_dir.join("config.json");

    if !config_path.exists() {
        return Ok(AppConfig::default());
    }

    let content = fs::read_to_string(&config_path)
        .map_err(|e| format!("Failed to read config: {}", e))?;

    // Try new format first
    if let Ok(config) = serde_json::from_str::<AppConfig>(&content) {
        return Ok(config);
    }

    // Legacy format: return empty (migration handles conversion)
    Ok(AppConfig::default())
}

/// Save multi-validator config
#[tauri::command]
pub fn save_config(
    config: AppConfig,
    app_handle: tauri::AppHandle,
) -> Result<(), String> {
    let app_dir = get_app_data_dir(&app_handle)?;
    fs::create_dir_all(&app_dir)
        .map_err(|e| format!("Failed to create app directory: {}", e))?;

    let config_path = app_dir.join("config.json");
    let content = serde_json::to_string_pretty(&config)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;

    fs::write(&config_path, content)
        .map_err(|e| format!("Failed to write config: {}", e))
}

/// Add a new validator entry to the config
#[tauri::command]
pub fn add_validator_entry(
    entry: ValidatorEntry,
    app_handle: tauri::AppHandle,
) -> Result<AppConfig, String> {
    let mut config = load_config(app_handle.clone())?;

    // Check for duplicate
    if config.validators.iter().any(|v| v.wallet_id == entry.wallet_id) {
        return Err(format!("Validator {} already exists", entry.wallet_id));
    }

    // Check for port conflict
    if config.validators.iter().any(|v| v.port == entry.port) {
        return Err(format!("Port {} is already in use by another validator", entry.port));
    }

    config.validators.push(entry);

    // If this is the first validator, make it active
    if config.validators.len() == 1 {
        config.active_validator_id = Some(config.validators[0].wallet_id.clone());
    }

    save_config(config.clone(), app_handle)?;
    Ok(config)
}

/// Remove a validator entry from the config
#[tauri::command]
pub fn remove_validator_entry(
    wallet_id: String,
    app_handle: tauri::AppHandle,
) -> Result<AppConfig, String> {
    let mut config = load_config(app_handle.clone())?;

    config.validators.retain(|v| v.wallet_id != wallet_id);

    // If we removed the active validator, select another
    if config.active_validator_id.as_deref() == Some(&wallet_id) {
        config.active_validator_id = config.validators.first().map(|v| v.wallet_id.clone());
    }

    save_config(config.clone(), app_handle)?;
    Ok(config)
}

/// Set the active validator
#[tauri::command]
pub fn set_active_validator(
    wallet_id: String,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut config = load_config(app_handle.clone())?;

    if !config.validators.iter().any(|v| v.wallet_id == wallet_id) {
        return Err(format!("Validator {} not found", wallet_id));
    }

    config.active_validator_id = Some(wallet_id.clone());
    save_config(config, app_handle)?;

    *state.active_validator_id.lock().unwrap() = Some(wallet_id);

    Ok(())
}

/// Get the next available port (auto-increment from 9500)
#[tauri::command]
pub fn get_next_port(
    app_handle: tauri::AppHandle,
) -> Result<u16, String> {
    let config = load_config(app_handle)?;
    let used_ports: Vec<u16> = config.validators.iter().map(|v| v.port).collect();

    // First port in range that no configured validator uses and nothing on
    // this machine is already listening on.
    (9500u16..=9600)
        .find(|p| !used_ports.contains(p) && std::net::TcpListener::bind(("0.0.0.0", *p)).is_ok())
        .ok_or_else(|| "No available ports in range 9500-9600".to_string())
}

/// Set up a per-validator directory with identity and genesis files
#[tauri::command]
pub fn setup_validator_directory(
    wallet_id: String,
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    let app_dir = get_app_data_dir(&app_handle)?;
    let validator_dir = app_dir.join("validators").join(&wallet_id);
    let identity_dir = validator_dir.join("identity");

    fs::create_dir_all(&identity_dir)
        .map_err(|e| format!("Failed to create validator directory: {}", e))?;

    // Copy genesis_validators.json from root identity dir
    let root_genesis = app_dir.join("identity").join("genesis_validators.json");
    let val_genesis = identity_dir.join("genesis_validators.json");
    if root_genesis.exists() && !val_genesis.exists() {
        fs::copy(&root_genesis, &val_genesis)
            .map_err(|e| format!("Failed to copy genesis file: {}", e))?;
    }

    Ok(validator_dir.to_string_lossy().to_string())
}
