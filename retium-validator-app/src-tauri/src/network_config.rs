// Where the app talks to the network: the one place it is defined. Only the
// Rust side reads it: the page's RPC calls go through `commands::network`.
//
// Public front: https://rpc.retium.org (the master readers; stake, register,
// wallet, rewards and tx status all go through it: keepers are never addressed
// directly). The node gets the same address as `--rpc-url`: a worker or suit
// dials no one; it signs up and off through this front and the network calls
// it on its registered port.
//
// Local fleet testing: set RETIUM_RPC_URL / RETIUM_API_KEY (and
// RETIUM_GENESIS_FILE / RETIUM_NODE_EXE for the fleet's own genesis and node
// build) in the environment before starting the app.
// Test-only; a released app never sets them.

const DEFAULT_RPC_URL: &str = "https://rpc.retium.org";
/// POSTs need an API key. This is the public testnet key, the one printed in
/// the pack README.
const DEFAULT_API_KEY: &str = "retium_testnet_key_001";

#[derive(Clone)]
pub struct NetworkConfig {
    /// Base URL without the `/api` suffix; also the node's `--rpc-url`.
    pub rpc_url: String,
    pub api_key: String,
    /// Test-only: use this genesis / node binary instead of the bundled ones.
    pub genesis_file: Option<std::path::PathBuf>,
    pub node_exe: Option<std::path::PathBuf>,
    pub sign_exe: Option<std::path::PathBuf>,
}

pub fn current() -> NetworkConfig {
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
    NetworkConfig {
        rpc_url: env("RETIUM_RPC_URL")
            .unwrap_or_else(|| DEFAULT_RPC_URL.to_string())
            .trim_end_matches('/')
            .to_string(),
        api_key: env("RETIUM_API_KEY").unwrap_or_else(|| DEFAULT_API_KEY.to_string()),
        genesis_file: env("RETIUM_GENESIS_FILE").map(Into::into),
        node_exe: env("RETIUM_NODE_EXE").map(Into::into),
        sign_exe: env("RETIUM_SIGN_EXE").map(Into::into),
    }
}
