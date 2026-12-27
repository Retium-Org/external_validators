mod commands;
mod network_config;
mod pq;
mod state;

use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            // keygen
            commands::keygen::generate_keypair,
            commands::keygen::load_keypair_from_file,
            commands::keygen::load_keypair_from_secret,
            commands::keygen::restore_keypair,
            commands::keygen::restore_all_keypairs,
            // signing
            commands::signing::sign_tx,
            // node process
            commands::node_process::start_node,
            commands::node_process::stop_node,
            commands::node_process::get_node_status,
            commands::node_process::restart_node,
            commands::node_process::read_node_crash_log,
            commands::node_process::get_all_node_statuses,
            commands::node_process::start_all_nodes,
            commands::node_process::stop_all_nodes,
            // duty
            commands::duty::get_duty_state,
            // storage
            commands::storage::setup_app_directory,
            commands::storage::read_log_tail,
            commands::storage::load_config,
            commands::storage::save_config,
            commands::storage::add_validator_entry,
            commands::storage::remove_validator_entry,
            commands::storage::set_active_validator,
            commands::storage::get_next_port,
            commands::storage::setup_validator_directory,
            // network
            commands::network::check_network_connectivity,
            commands::network::rpc_get,
            commands::network::rpc_post,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
