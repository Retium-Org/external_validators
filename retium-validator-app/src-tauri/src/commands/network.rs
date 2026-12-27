// Every call to the public RPC front is made here, on the Rust side, never from
// the web view: the web view is a browser and its CORS rule would block the
// calls, and the API key never has to leave Rust. The page names a path only;
// the host always comes from `network_config`.

use serde::Serialize;
use serde_json::Value;
use std::sync::OnceLock;
use std::time::Duration;

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(c) = CLIENT.get() {
        return Ok(c);
    }
    let c = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))?;
    Ok(CLIENT.get_or_init(|| c))
}

/// A path on the RPC front, e.g. `/api/wallet/abc`. Anything that could steer
/// the request to another host is refused.
fn url_for(path: &str) -> Result<String, String> {
    if !path.starts_with('/') || path.starts_with("//") || path.contains("://") || path.contains('\\') {
        return Err(format!("Refused RPC path: {}", path));
    }
    Ok(format!("{}{}", crate::network_config::current().rpc_url, path))
}

/// Check that the public RPC front answers (`/health` needs no key).
#[tauri::command]
pub async fn check_network_connectivity() -> Result<bool, String> {
    let url = url_for("/health")?;
    match client()?.get(&url).send().await {
        Ok(resp) => Ok(resp.status().is_success()),
        Err(_) => Ok(false),
    }
}

#[derive(Serialize)]
pub struct RpcGetResult {
    status: u16,
    /// Parsed JSON for 2xx and 404 answers, otherwise null.
    body: Option<Value>,
}

/// GET a path on the RPC front.
#[tauri::command]
pub async fn rpc_get(path: String) -> Result<RpcGetResult, String> {
    let url = url_for(&path)?;
    let resp = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Network unreachable: {}", e))?;
    let status = resp.status();
    let body = if status.is_success() || status.as_u16() == 404 {
        resp.json::<Value>().await.ok()
    } else {
        None
    };
    Ok(RpcGetResult { status: status.as_u16(), body })
}

/// POST a signed transaction to the RPC front with the API key. On a non-2xx
/// answer the error is the node's own message.
#[tauri::command]
pub async fn rpc_post(path: String, payload: Value) -> Result<Value, String> {
    let url = url_for(&path)?;
    let resp = client()?
        .post(&url)
        .header("X-API-Key", crate::network_config::current().api_key)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Network unreachable: {}", e))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let msg = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|j| {
                j.get("error")
                    .or_else(|| j.get("message"))
                    .and_then(|m| m.as_str())
                    .map(str::to_string)
            })
            .unwrap_or(text);
        return Err(if msg.is_empty() { format!("HTTP {}", status.as_u16()) } else { msg });
    }
    serde_json::from_str(&text).map_err(|e| format!("Bad answer from the network: {}", e))
}

#[cfg(test)]
mod tests {
    use super::url_for;

    #[test]
    fn only_paths_on_the_rpc_front() {
        assert!(url_for("/api/wallet/abc").unwrap().ends_with("/api/wallet/abc"));
        for bad in ["api/x", "//evil.com/x", "/x?u=http://evil.com", "\\evil", "http://evil.com"] {
            assert!(url_for(bad).is_err(), "{bad}");
        }
    }
}
