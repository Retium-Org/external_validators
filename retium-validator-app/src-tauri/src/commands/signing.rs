// Transaction signing for the validator app.
//
// The app does not build or sign transactions itself. It runs the pack's
// `retium_sign.exe`, which is built from the node's own code at every release,
// and sends the request that tool prints. The transaction format, the one-time
// key per transaction and the node's key root are therefore always the chain's.

use serde::Serialize;
use std::path::PathBuf;
use std::process::Stdio;
use tauri::State;

use crate::commands::keygen::get_app_data_dir;
use crate::state::AppState;

/// Roles a joining validator may take. Keepers are the 10 foundation genesis
/// validators and never join through this app.
const JOINABLE_ROLES: &[&str] = &["Worker", "Suit"];

/// What the page may ask to be signed, and the tool's name for it.
const ACTIONS: &[(&str, &str)] = &[
    ("seat_buy", "seat_buy"),
    ("register", "register"),
    ("deregister", "deregister"),
    ("transfer", "transfer"),
];

/// A signed request, ready to POST: the path on the public RPC and its body.
#[derive(Serialize)]
pub struct SignedRequest {
    pub path: String,
    pub body: serde_json::Value,
}

/// Canonical role spelling ("worker" -> "Worker"); refuses anything but the joinable roles.
pub fn joinable_role(role: &str) -> Result<&'static str, String> {
    JOINABLE_ROLES
        .iter()
        .copied()
        .find(|r| r.eq_ignore_ascii_case(role.trim()))
        .ok_or_else(|| format!("Role '{}' cannot join the network: only Worker or Suit", role))
}

/// The wallet a request is signed for: the named validator, else the active one.
fn sender_of(validator_id: Option<&str>, state: &State<'_, AppState>) -> Result<String, String> {
    validator_id
        .map(|s| s.to_string())
        .or_else(|| state.active_validator_id.lock().unwrap().clone())
        .ok_or_else(|| "No validator selected. Generate or import a key first.".to_string())
}

/// `key_utils.rs` `is_valid_address`: exact length, prefix, lowercase hex, checksum.
fn is_valid_address(s: &str) -> bool {
    if s.len() != 72 || !s.starts_with("rete") {
        return false;
    }
    let body = &s[4..];
    if !body.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return false;
    }
    let mut hash = [0u8; 32];
    if hex::decode_to_slice(&body[..64], &mut hash).is_err() {
        return false;
    }
    crate::pq::address_from_hash(&hash) == s
}

/// Whole RTM of a decimal balance string ("4.95" -> 4). The tool takes the
/// balance claim in whole RTM; a claim below the real balance is accepted.
fn whole_rtm(balance: &str) -> Result<u64, String> {
    let whole = balance.trim().split('.').next().unwrap_or("");
    if whole.is_empty() {
        return Ok(0);
    }
    whole.parse::<u64>().map_err(|_| format!("Invalid balance: {}", balance))
}

/// The arguments for `retium_sign.exe`, without the key path.
#[allow(clippy::too_many_arguments)]
fn tool_args(
    action: &str,
    sender: &str,
    nonce: u64,
    balance_rtm: &str,
    role: Option<&str>,
    endpoint: Option<&str>,
    recipient: Option<&str>,
    amount_rtm: Option<u64>,
    key_root: Option<&str>,
) -> Result<Vec<String>, String> {
    let tool_action = ACTIONS
        .iter()
        .find(|(a, _)| *a == action)
        .map(|(_, t)| *t)
        .ok_or_else(|| format!("Unknown action '{}'", action))?;
    let mut args: Vec<String> = vec![
        "--json".into(),
        "--action".into(), tool_action.into(),
        "--sender".into(), sender.into(),
        "--nonce".into(), nonce.to_string(),
        "--balance".into(), whole_rtm(balance_rtm)?.to_string(),
    ];
    match action {
        "seat_buy" => {
            let role = joinable_role(role.ok_or("A seat purchase needs a role")?)?;
            args.extend(["--role".into(), role.into()]);
        }
        "register" => {
            let role = joinable_role(role.ok_or("Registration needs a role")?)?;
            let endpoint = endpoint.map(str::trim).filter(|e| !e.is_empty()).ok_or("Registration needs an endpoint (ip:port)")?;
            args.extend(["--role".into(), role.into(), "--endpoint".into(), endpoint.into()]);
            if let Some(root) = key_root {
                args.extend(["--key-root".into(), root.into()]);
            }
        }
        "transfer" => {
            let to = recipient.ok_or("A transfer needs a recipient")?;
            if !is_valid_address(to) {
                return Err(format!("Not a valid Retium address: '{}'", to));
            }
            let amount = amount_rtm.filter(|a| *a > 0).ok_or("A transfer needs a whole RTM amount")?;
            args.extend(["--recipient".into(), to.into(), "--amount".into(), amount.to_string()]);
        }
        _ => {}
    }
    Ok(args)
}

/// Where the node's key root is kept once the tool has built it (the tree takes
/// about a minute; the root never changes for a key).
fn key_root_file(validator_dir: &std::path::Path) -> PathBuf {
    validator_dir.join("identity").join("key_root.txt")
}

fn stored_key_root(validator_dir: &std::path::Path) -> Option<String> {
    let s = std::fs::read_to_string(key_root_file(validator_dir)).ok()?;
    let s = s.trim().to_string();
    (s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())).then_some(s)
}

/// Sign one transaction with the pack's signing tool and return the request to send.
/// `balance_rtm` is the wallet's confirmed balance as the RPC gave it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn sign_tx(
    action: String,
    nonce: u64,
    balance_rtm: String,
    role: Option<String>,
    endpoint: Option<String>,
    recipient: Option<String>,
    amount_rtm: Option<u64>,
    validator_id: Option<String>,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<SignedRequest, String> {
    let sender = sender_of(validator_id.as_deref(), &state)?;
    let app_dir = get_app_data_dir(&app_handle)?;
    let tool = app_dir.join("retium_sign.exe");
    if !tool.exists() {
        return Err(format!("retium_sign.exe not found at {}. It ships in the validator pack beside retium_node.exe.", tool.display()));
    }
    let validator_dir = app_dir.join("validators").join(&sender);
    let key_path = validator_dir.join("identity").join("validator.sk");
    if !key_path.exists() {
        return Err("No key file for this validator. Go back to the Identity step.".to_string());
    }
    let key_root = stored_key_root(&validator_dir);
    let mut args = tool_args(&action, &sender, nonce, &balance_rtm, role.as_deref(), endpoint.as_deref(),
                             recipient.as_deref(), amount_rtm, key_root.as_deref())?;
    args.push("--key".into());
    args.push(key_path.to_string_lossy().to_string());

    let mut cmd = tokio::process::Command::new(&tool);
    cmd.args(&args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(crate::commands::duty::CREATE_NO_WINDOW);
    let out = cmd.output().await.map_err(|e| format!("Failed to run retium_sign.exe: {}", e))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        let line = err.lines().find(|l| l.contains("ERROR")).unwrap_or_else(|| err.lines().last().unwrap_or("no message"));
        return Err(format!("Signing failed: {}", line.trim()));
    }
    let request = parse_tool_output(&String::from_utf8_lossy(&out.stdout))?;
    if action == "register" && key_root.is_none() {
        if let Some(root) = request.body.get("key_root").and_then(|v| v.as_str()) {
            std::fs::write(key_root_file(&validator_dir), root).ok();
        }
    }
    Ok(request)
}

/// The tool's `--json` line: {"path": "/api/...", "body": {...}}.
fn parse_tool_output(stdout: &str) -> Result<SignedRequest, String> {
    let line = stdout.lines().rev().find(|l| l.trim_start().starts_with('{'))
        .ok_or("retium_sign.exe printed no request. The pack's retium_sign.exe is older than this app: update the pack.")?;
    let v: serde_json::Value = serde_json::from_str(line.trim()).map_err(|e| format!("Signing tool output not understood: {}", e))?;
    let path = v.get("path").and_then(|p| p.as_str()).filter(|p| p.starts_with("/api/"))
        .ok_or("Signing tool output has no request path")?.to_string();
    let body = v.get("body").filter(|b| b.is_object()).cloned().ok_or("Signing tool output has no request body")?;
    Ok(SignedRequest { path, body })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeper_role_refused() {
        assert!(joinable_role("keeper").is_err());
        assert_eq!(joinable_role("worker").unwrap(), "Worker");
        assert_eq!(joinable_role("SUIT").unwrap(), "Suit");
    }

    #[test]
    fn balance_claim_is_whole_rtm_rounded_down() {
        assert_eq!(whole_rtm("4.95").unwrap(), 4);
        assert_eq!(whole_rtm("1005").unwrap(), 1005);
        assert_eq!(whole_rtm("0.5").unwrap(), 0);
        assert_eq!(whole_rtm("").unwrap(), 0);
        assert!(whole_rtm("abc").is_err());
    }

    #[test]
    fn seat_buy_names_the_role_and_nothing_else() {
        let a = tool_args("seat_buy", "retex", 0, "1005", Some("worker"), None, None, None, None).unwrap();
        assert_eq!(a, ["--json", "--action", "seat_buy", "--sender", "retex", "--nonce", "0", "--balance", "1005", "--role", "Worker"]);
        assert!(tool_args("seat_buy", "retex", 0, "1005", Some("keeper"), None, None, None, None).is_err());
        assert!(tool_args("seat_buy", "retex", 0, "1005", None, None, None, None, None).is_err());
    }

    #[test]
    fn register_carries_endpoint_and_a_known_key_root() {
        let a = tool_args("register", "retex", 1, "4.95", Some("Suit"), Some("1.2.3.4:9500"), None, None, Some("ab")).unwrap();
        assert_eq!(&a[9..], ["--role", "Suit", "--endpoint", "1.2.3.4:9500", "--key-root", "ab"]);
        assert!(tool_args("register", "retex", 1, "4", Some("Suit"), Some(" "), None, None, None).is_err());
    }

    #[test]
    fn unknown_action_and_bad_recipient_refused() {
        assert!(tool_args("stake", "retex", 0, "1", None, None, None, None, None).is_err());
        assert!(tool_args("transfer", "retex", 0, "1", None, None, Some("not-an-address"), Some(1), None).is_err());
    }

    #[test]
    fn tool_output_gives_path_and_body() {
        let r = parse_tool_output("{\"path\":\"/api/seat/buy\",\"body\":{\"kind\":\"Worker\"}}\n").unwrap();
        assert_eq!(r.path, "/api/seat/buy");
        assert_eq!(r.body["kind"], "Worker");
        assert!(parse_tool_output("Retium Signed Transaction\n").is_err());
        assert!(parse_tool_output("{\"path\":\"http://x\",\"body\":{}}").is_err());
    }
}
