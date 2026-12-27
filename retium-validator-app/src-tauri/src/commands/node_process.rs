use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
use tokio::process::Command;
use std::process::Stdio;

use crate::commands::keygen::get_app_data_dir;
use crate::state::AppState;

#[derive(Serialize, Clone)]
pub struct NodeStatus {
    pub running: bool,
    pub pid: Option<u32>,
    pub uptime_secs: Option<u64>,
    pub validator_id: Option<String>,
    pub role: Option<String>,
    pub port: Option<u16>,
}

#[derive(Serialize)]
pub struct AllNodeStatuses {
    pub statuses: Vec<NodeStatus>,
    pub running_count: usize,
    pub total_count: usize,
}

/// Start a specific validator's node process.
/// Working directory is set to validators/<wallet_id>/ so the node finds identity/*.sk
#[tauri::command]
pub async fn start_node(
    role: String,
    port: u16,
    validator_id: Option<String>,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let app_dir = get_app_data_dir(&app_handle)?;
    // The node takes the role in lowercase; only Worker and Suit may join.
    let role = crate::commands::signing::joinable_role(&role)?.to_lowercase();

    // Determine which validator to start
    let wallet_id = validator_id.clone()
        .or_else(|| state.active_validator_id.lock().unwrap().clone())
        .ok_or_else(|| "No validator selected".to_string())?;

    // Auto-restore keypair into AppState if not loaded yet
    {
        let guard = state.validators.lock().unwrap();
        if !guard.contains_key(&wallet_id) {
            drop(guard);
            // Try to restore from disk
            match crate::commands::keygen::restore_keypair(
                Some(wallet_id.clone()),
                app_handle.clone(),
                state.clone(),
            ) {
                Ok(_) => {},
                Err(e) => {
                    return Err(format!("Failed to load keypair for {}: {}", wallet_id, e));
                }
            }
        }
    }

    // Check if this validator is already running
    {
        let guard = state.validators.lock().unwrap();
        if let Some(instance) = guard.get(&wallet_id) {
            if instance.node_process.is_some() {
                return Err(format!("Validator {} is already running", wallet_id));
            }
        }
    }

    // Determine working directory: per-validator if exists, otherwise app root
    let validator_dir = app_dir.join("validators").join(&wallet_id);
    let working_dir = if validator_dir.join("identity").exists() {
        validator_dir.clone()
    } else {
        app_dir.clone()
    };

    let node_binary = app_dir.join("retium_node.exe");
    if !node_binary.exists() {
        return Err(format!(
            "retium_node.exe not found at {}. Run setup first.",
            node_binary.display()
        ));
    }

    // Ensure the .sk file exists in the validator's working directory
    let sk_path = working_dir.join("identity").join("validator.sk");
    if !sk_path.exists() {
        // Try to write the .sk from AppState, or find it at the legacy path
        let guard = state.validators.lock().unwrap();
        if guard.contains_key(&wallet_id) {
            drop(guard);
            std::fs::create_dir_all(sk_path.parent().unwrap())
                .map_err(|e| format!("Failed to create identity dir: {}", e))?;
            let guard2 = state.validators.lock().unwrap();
            let inst = guard2.get(&wallet_id).unwrap();
            let id = crate::pq::Identity::from_seed(&inst.secret_key_bytes);
            std::fs::write(&sk_path, crate::pq::encode_key_file(&id))
                .map_err(|e| format!("Failed to write .sk file: {}", e))?;
        } else {
            drop(guard);
            // Last resort: check legacy path
            let legacy_sk = app_dir.join("identity").join("validator.sk");
            if legacy_sk.exists() {
                std::fs::create_dir_all(sk_path.parent().unwrap()).ok();
                std::fs::copy(&legacy_sk, &sk_path)
                    .map_err(|e| format!("Failed to copy .sk file: {}", e))?;
            } else {
                return Err("No keypair found for this validator. Go back to Identity step.".to_string());
            }
        }
    }

    // Also ensure genesis_validators.json exists in working directory
    let genesis_path = working_dir.join("identity").join("genesis_validators.json");
    if !genesis_path.exists() {
        let root_genesis = app_dir.join("identity").join("genesis_validators.json");
        if root_genesis.exists() {
            std::fs::create_dir_all(genesis_path.parent().unwrap()).ok();
            std::fs::copy(&root_genesis, &genesis_path).ok();
        }
    }

    // Redirect stdout+stderr to per-validator log files
    let stdout_log_path = working_dir.join("node_stdout.log");
    let stderr_log_path = working_dir.join("node_stderr.log");
    let stdout_file = std::fs::File::create(&stdout_log_path)
        .map_err(|e| format!("Failed to create stdout log: {}", e))?;
    let stderr_file = std::fs::File::create(&stderr_log_path)
        .map_err(|e| format!("Failed to create stderr log: {}", e))?;

    // A worker or suit dials no one. It signs itself up through the
    // public RPC front (`--rpc-url`) once started, and off on a clean stop.
    let rpc_url = crate::network_config::current().rpc_url;
    let mut cmd = Command::new(&node_binary);
    cmd.args([
            "--join-network",
            "--role", &role,
            "--port", &port.to_string(),
            "--rpc-url", &rpc_url,
        ])
        .current_dir(&working_dir)
        // No input for the node. Without this the child inherits the app's own
        // input handle, which is no longer valid once the app has stopped a node
        // (the Ctrl-C stop detaches the app from its console), and every later
        // start failed with "The handle is invalid. (os error 6)".
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file))
        .kill_on_drop(true);
    // Its own console without a window: the app stops it with Ctrl-C.
    #[cfg(windows)]
    cmd.creation_flags(crate::commands::duty::CREATE_NO_WINDOW);
    crate::commands::duty::begin(&state.duty, &wallet_id, &working_dir);
    let child = {
        let _guard = crate::commands::duty::spawn_guard();
        cmd.spawn().map_err(|e| format!("Failed to start node: {}", e))?
    };

    let pid = child.id().unwrap_or(0);

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();

    // Store process in the validator instance
    let mut guard = state.validators.lock().unwrap();
    if let Some(instance) = guard.get_mut(&wallet_id) {
        instance.node_process = Some(child);
        instance.node_started_at = Some(now);
    } else {
        // Validator not in state yet: this shouldn't happen normally
        // but handle it gracefully
        drop(guard);
        return Err("Validator not loaded in state. Restore keypair first.".to_string());
    }

    Ok(format!("Validator {} started with PID {}", wallet_id, pid))
}

/// Stop a specific validator's node process cleanly: Ctrl-C, the node signs
/// off by itself and exits; killed after `duty::STOP_WAIT_SECS` if it does not.
#[tauri::command]
pub async fn stop_node(
    validator_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let wallet_id = validator_id
        .or_else(|| state.active_validator_id.lock().unwrap().clone())
        .ok_or_else(|| "No validator selected".to_string())?;

    // Take child out of the instance
    let child_opt = {
        let mut guard = state.validators.lock().unwrap();
        if let Some(instance) = guard.get_mut(&wallet_id) {
            let child = instance.node_process.take();
            instance.node_started_at = None;
            child
        } else {
            None
        }
    };

    match child_opt {
        Some(child) => {
            if crate::commands::duty::stop_child(child).await? {
                Ok(format!("Validator {} signed off", wallet_id))
            } else {
                Ok(format!("Validator {} stopped", wallet_id))
            }
        }
        None => Err(format!("Validator {} is not running", wallet_id)),
    }
}

/// Get the status of a specific validator's node process
#[tauri::command]
pub fn get_node_status(
    validator_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<NodeStatus, String> {
    let wallet_id = validator_id
        .or_else(|| state.active_validator_id.lock().unwrap().clone());

    let wallet_id = match wallet_id {
        Some(id) => id,
        None => return Ok(NodeStatus {
            running: false,
            pid: None,
            uptime_secs: None,
            validator_id: None,
            role: None,
            port: None,
        }),
    };

    let mut guard = state.validators.lock().unwrap();
    if let Some(instance) = guard.get_mut(&wallet_id) {
        match instance.node_process.as_mut() {
            Some(child) => {
                match child.try_wait() {
                    Ok(Some(_exit_status)) => {
                        // Process has exited: clean up
                        instance.node_process = None;
                        instance.node_started_at = None;
                        Ok(NodeStatus {
                            running: false,
                            pid: None,
                            uptime_secs: None,
                            validator_id: Some(wallet_id),
                            role: None,
                            port: None,
                        })
                    }
                    Ok(None) => {
                        let pid = child.id();
                        let uptime = instance.node_started_at.map(|t| {
                            SystemTime::now()
                                .duration_since(UNIX_EPOCH)
                                .unwrap()
                                .as_secs()
                                .saturating_sub(t)
                        });
                        Ok(NodeStatus {
                            running: true,
                            pid,
                            uptime_secs: uptime,
                            validator_id: Some(wallet_id),
                            role: None,
                            port: None,
                        })
                    }
                    Err(e) => Err(format!("Failed to check node status: {}", e)),
                }
            }
            None => Ok(NodeStatus {
                running: false,
                pid: None,
                uptime_secs: None,
                validator_id: Some(wallet_id),
                role: None,
                port: None,
            }),
        }
    } else {
        Ok(NodeStatus {
            running: false,
            pid: None,
            uptime_secs: None,
            validator_id: Some(wallet_id),
            role: None,
            port: None,
        })
    }
}

/// Get status of ALL validators
#[tauri::command]
pub fn get_all_node_statuses(
    state: State<'_, AppState>,
) -> Result<AllNodeStatuses, String> {
    let mut statuses = Vec::new();
    let mut guard = state.validators.lock().unwrap();

    for (wallet_id, instance) in guard.iter_mut() {
        let status = match instance.node_process.as_mut() {
            Some(child) => {
                match child.try_wait() {
                    Ok(Some(_)) => {
                        instance.node_process = None;
                        instance.node_started_at = None;
                        NodeStatus {
                            running: false,
                            pid: None,
                            uptime_secs: None,
                            validator_id: Some(wallet_id.clone()),
                            role: None,
                            port: None,
                        }
                    }
                    Ok(None) => {
                        let pid = child.id();
                        let uptime = instance.node_started_at.map(|t| {
                            SystemTime::now()
                                .duration_since(UNIX_EPOCH)
                                .unwrap()
                                .as_secs()
                                .saturating_sub(t)
                        });
                        NodeStatus {
                            running: true,
                            pid,
                            uptime_secs: uptime,
                            validator_id: Some(wallet_id.clone()),
                            role: None,
                            port: None,
                        }
                    }
                    Err(_) => NodeStatus {
                        running: false,
                        pid: None,
                        uptime_secs: None,
                        validator_id: Some(wallet_id.clone()),
                        role: None,
                        port: None,
                    },
                }
            }
            None => NodeStatus {
                running: false,
                pid: None,
                uptime_secs: None,
                validator_id: Some(wallet_id.clone()),
                role: None,
                port: None,
            },
        };
        statuses.push(status);
    }

    let running_count = statuses.iter().filter(|s| s.running).count();
    let total_count = statuses.len();

    Ok(AllNodeStatuses {
        statuses,
        running_count,
        total_count,
    })
}

/// Start all validators
#[tauri::command]
pub async fn start_all_nodes(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let config = crate::commands::storage::load_config(app_handle.clone())?;
    let mut started = 0;
    let mut errors = Vec::new();

    for entry in &config.validators {
        if !entry.setup_complete {
            continue;
        }

        // Check if already running
        {
            let guard = state.validators.lock().unwrap();
            if let Some(instance) = guard.get(&entry.wallet_id) {
                if instance.node_process.is_some() {
                    continue; // already running
                }
            }
        }

        match start_node(
            entry.role.clone(),
            entry.port,
            Some(entry.wallet_id.clone()),
            app_handle.clone(),
            state.clone(),
        ).await {
            Ok(_) => started += 1,
            Err(e) => errors.push(format!("{}: {}", entry.wallet_id, e)),
        }
    }

    if errors.is_empty() {
        Ok(format!("Started {} validators", started))
    } else {
        Ok(format!("Started {} validators. Errors: {}", started, errors.join("; ")))
    }
}

/// Stop all running validators
#[tauri::command]
pub async fn stop_all_nodes(
    state: State<'_, AppState>,
) -> Result<String, String> {
    // Take every running node out, ask all to stop (each signs off by itself),
    // then wait for them together; a node still running at the deadline is killed.
    let mut children: Vec<tokio::process::Child> = {
        let mut guard = state.validators.lock().unwrap();
        guard.values_mut()
            .filter_map(|v| {
                v.node_started_at = None;
                v.node_process.take()
            })
            .collect()
    };
    let deadline = tokio::time::Instant::now()
        + std::time::Duration::from_secs(crate::commands::duty::STOP_WAIT_SECS);
    let mut asked = Vec::with_capacity(children.len());
    for child in &children {
        asked.push(crate::commands::duty::ask_to_stop(child).await.is_ok());
    }
    let mut stopped = 0;
    for (child, asked) in children.iter_mut().zip(asked) {
        let done = if asked {
            crate::commands::duty::wait_or_kill(child, deadline).await
        } else {
            child.kill().await.map(|_| false).map_err(|e| e.to_string())
        };
        if done.is_ok() {
            stopped += 1;
        }
    }

    Ok(format!("Stopped {} validators", stopped))
}

/// Read the node crash/output logs for a specific validator
#[tauri::command]
pub fn read_node_crash_log(
    validator_id: Option<String>,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let app_dir = get_app_data_dir(&app_handle)?;

    let wallet_id = validator_id
        .or_else(|| state.active_validator_id.lock().unwrap().clone())
        .unwrap_or_default();

    let mut all_lines: Vec<String> = Vec::new();

    // Try per-validator logs first, then legacy
    let base_dirs = if !wallet_id.is_empty() {
        vec![
            app_dir.join("validators").join(&wallet_id),
            app_dir.clone(),
        ]
    } else {
        vec![app_dir.clone()]
    };

    for base in &base_dirs {
        for filename in &["node_stdout.log", "node_stderr.log"] {
            let log_path = base.join(filename);
            if log_path.exists() {
                if let Ok(content) = std::fs::read_to_string(&log_path) {
                    for line in content.lines() {
                        if !line.trim().is_empty() {
                            all_lines.push(line.to_string());
                        }
                    }
                }
            }
        }
        if !all_lines.is_empty() {
            break; // Found logs in this directory
        }
    }

    if all_lines.is_empty() {
        return Ok(vec!["No crash log found".to_string()]);
    }

    let start = if all_lines.len() > 30 { all_lines.len() - 30 } else { 0 };
    Ok(all_lines[start..].to_vec())
}

/// Stop and restart a specific validator's node.
#[tauri::command]
pub async fn restart_node(
    role: String,
    port: u16,
    validator_id: Option<String>,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let wallet_id = validator_id.clone()
        .or_else(|| state.active_validator_id.lock().unwrap().clone())
        .ok_or_else(|| "No validator selected".to_string())?;

    // Stop if running
    let _ = stop_node(Some(wallet_id.clone()), state.clone()).await;

    // Short delay to let OS release the port
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;

    start_node(role, port, Some(wallet_id), app_handle, state).await
}
