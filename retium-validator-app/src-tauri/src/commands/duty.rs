// A worker or suit node signs itself up with the network when it starts
// and signs itself off when it is stopped cleanly (Ctrl-C). The app therefore
// has no sign-up button of its own:
// - the node's duty state comes from the node's own `[DUTY]` log lines;
// - "Sign off" is a clean stop: the app sends Ctrl-C to the node's console,
//   the node signs off and exits; a node that has not exited after
//   `STOP_WAIT_SECS` is killed (the network then takes it down at its next
//   missed answer).

use serde::Serialize;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};
use tauri::State;
use tokio::process::Child;

use crate::state::AppState;

/// The node's sign-off waits at most 5 s for its answer; then it exits.
pub const STOP_WAIT_SECS: u64 = 10;

/// Windows: the node runs with a console of its own but no window, so the app
/// can send Ctrl-C to it.
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Held around every node spawn and every Ctrl-C send: while a Ctrl-C is sent
/// the app ignores Ctrl-C itself, and a child spawned in that moment would
/// inherit "ignore Ctrl-C" and could never be stopped cleanly.
static CONSOLE_LOCK: Mutex<()> = Mutex::new(());

/// Take the lock and make sure a child spawned under it takes Ctrl-C (the
/// "ignore Ctrl-C" mark is inherited; the app may have been started with it).
pub fn spawn_guard() -> std::sync::MutexGuard<'static, ()> {
    let guard = CONSOLE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    #[cfg(windows)]
    console::take_ctrl_c();
    guard
}

// Clean stop

#[cfg(windows)]
mod console {
    type Handler = Option<unsafe extern "system" fn(u32) -> i32>;
    #[link(name = "kernel32")]
    extern "system" {
        fn AttachConsole(pid: u32) -> i32;
        fn FreeConsole() -> i32;
        fn GetConsoleWindow() -> *mut core::ffi::c_void;
        fn SetConsoleCtrlHandler(handler: Handler, add: i32) -> i32;
        fn GenerateConsoleCtrlEvent(event: u32, group: u32) -> i32;
    }
    const CTRL_C_EVENT: u32 = 0;

    /// Clear this process's "ignore Ctrl-C" mark (inherited by its children).
    pub fn take_ctrl_c() {
        unsafe {
            SetConsoleCtrlHandler(None, 0);
        }
    }
    const ATTACH_PARENT_PROCESS: u32 = u32::MAX;

    /// Send Ctrl-C to the console of process `pid` (and only it: the app
    /// itself ignores it while it is attached).
    pub fn ctrl_c(pid: u32) -> Result<(), String> {
        let _guard = super::CONSOLE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        unsafe {
            let had_console = !GetConsoleWindow().is_null();
            FreeConsole();
            if AttachConsole(pid) == 0 {
                let e = std::io::Error::last_os_error();
                if had_console {
                    AttachConsole(ATTACH_PARENT_PROCESS);
                }
                return Err(format!("console of process {} not reached: {}", pid, e));
            }
            SetConsoleCtrlHandler(None, 1);
            let sent = GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0) != 0;
            let e = std::io::Error::last_os_error();
            FreeConsole();
            // The event reaches each attached process on a thread of its own;
            // keep ignoring it until it has surely passed here.
            std::thread::sleep(std::time::Duration::from_millis(500));
            SetConsoleCtrlHandler(None, 0);
            if had_console {
                AttachConsole(ATTACH_PARENT_PROCESS);
            }
            if sent {
                Ok(())
            } else {
                Err(format!("Ctrl-C not sent to process {}: {}", pid, e))
            }
        }
    }
}

#[cfg(windows)]
fn send_stop(pid: u32) -> Result<(), String> {
    console::ctrl_c(pid)
}

#[cfg(not(windows))]
fn send_stop(pid: u32) -> Result<(), String> {
    let ok = std::process::Command::new("kill")
        .args(["-TERM", &pid.to_string()])
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if ok { Ok(()) } else { Err(format!("SIGTERM not sent to process {}", pid)) }
}

/// Ask a node to stop cleanly (it signs off by itself). Err = the request
/// could not be delivered; the caller then kills the node.
pub async fn ask_to_stop(child: &Child) -> Result<(), String> {
    let pid = child.id().ok_or_else(|| "node already exited".to_string())?;
    tokio::task::spawn_blocking(move || send_stop(pid))
        .await
        .map_err(|e| format!("stop task failed: {}", e))?
}

/// Wait for a node asked to stop; kill it at `deadline`. Ok(true) = it
/// stopped by itself (signed off), Ok(false) = it had to be killed.
pub async fn wait_or_kill(child: &mut Child, deadline: tokio::time::Instant) -> Result<bool, String> {
    match tokio::time::timeout_at(deadline, child.wait()).await {
        Ok(Ok(_)) => Ok(true),
        _ => {
            child.kill().await.map_err(|e| format!("Failed to kill node: {}", e))?;
            Ok(false)
        }
    }
}

/// Stop one node: Ctrl-C, wait, kill if it does not exit.
pub async fn stop_child(mut child: Child) -> Result<bool, String> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(STOP_WAIT_SECS);
    if ask_to_stop(&child).await.is_err() {
        child.kill().await.map_err(|e| format!("Failed to kill node: {}", e))?;
        return Ok(false);
    }
    wait_or_kill(&mut child, deadline).await
}

// Duty state from the node's log

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Duty {
    Waiting,
    Ready,
    Down,
    PortClosed,
    BinaryRefused,
    Refused,
    /// The node cannot reach the public RPC at all.
    NoConnection,
    /// Something on this computer answers in the RPC's place with its own
    /// certificate (antivirus HTTPS scanning, a proxy); the node refuses it.
    Blocked,
    Off,
}

impl Duty {
    fn label(self) -> &'static str {
        match self {
            Duty::Waiting => "Waiting",
            Duty::Ready => "Ready",
            Duty::Down => "Down",
            Duty::PortClosed => "Port closed",
            Duty::BinaryRefused => "Binary refused",
            Duty::Refused => "Refused",
            Duty::NoConnection => "No connection",
            Duty::Blocked => "Connection blocked",
            Duty::Off => "Off",
        }
    }
}

#[derive(Serialize)]
pub struct DutyView {
    pub state: &'static str,
    /// The node's registered endpoint, when the network named it (port closed,
    /// binary refused).
    pub endpoint: Option<String>,
}

/// Where the app is in one node's log file.
#[derive(Default)]
pub struct DutyTrack {
    created: Option<SystemTime>,
    offset: u64,
    last: Option<(Duty, Option<String>)>,
}

pub type DutyBook = Mutex<HashMap<String, DutyTrack>>;

/// The node writes its log to `<log dir>/<wallet id>_rCURRENT.log` (a fresh
/// file at every start; the old one is renamed).
pub(crate) fn log_path(wallet_id: &str, working_dir: &std::path::Path) -> PathBuf {
    let name = format!("{}_rCURRENT.log", wallet_id);
    if cfg!(windows) {
        PathBuf::from("C:/Retium_Logs").join(name)
    } else {
        working_dir.join("logs").join(name)
    }
}

fn endpoint_in(msg: &str) -> Option<String> {
    let at = msg.find("endpoint ")? + "endpoint ".len();
    let ep: String = msg[at..].chars().take_while(|c| !c.is_whitespace()).collect();
    if ep.is_empty() { None } else { Some(ep) }
}

/// Pure: the duty state a node's `[DUTY]` log line says, if any.
pub fn parse_line(line: &str) -> Option<(Duty, Option<String>)> {
    // Before it signs anything the node asks the public RPC which of its
    // one-time keys are used. Until that answer comes there is no [DUTY] line.
    if line.contains("[NODE-KEYS] used slots not learned") {
        let blocked = line.contains("invalid peer certificate");
        return Some((if blocked { Duty::Blocked } else { Duty::NoConnection }, None));
    }
    let at = line.find("[DUTY] ")?;
    let msg = &line[at + "[DUTY] ".len()..];
    if msg.starts_with("signed up through") {
        Some((Duty::Ready, None))
    } else if msg.starts_with("sign-up refused: port not reachable") {
        Some((Duty::PortClosed, endpoint_in(msg)))
    } else if msg.starts_with("sign-up not taken") {
        if msg.contains("binary did not pass") {
            Some((Duty::BinaryRefused, endpoint_in(msg)))
        } else if msg.starts_with("sign-up not taken (400 ") {
            Some((Duty::Refused, None))
        } else {
            Some((Duty::Waiting, None))
        }
    } else if msg.starts_with("waiting for the node key") {
        Some((Duty::Waiting, None))
    } else if msg.starts_with("this node was taken down")
        || msg.contains("signing off")
        || msg.starts_with("signed off through")
        || msg.starts_with("sign-off not taken")
    {
        Some((Duty::Down, None))
    } else {
        None
    }
}

/// A node is about to start: read its log from the current end on (the node
/// renames the old file at start; that is noticed by the size or creation time).
pub fn begin(book: &DutyBook, wallet_id: &str, working_dir: &std::path::Path) {
    let meta = std::fs::metadata(log_path(wallet_id, working_dir)).ok();
    let track = DutyTrack {
        created: meta.as_ref().and_then(|m| m.created().ok()),
        offset: meta.map(|m| m.len()).unwrap_or(0),
        last: None,
    };
    book.lock().unwrap_or_else(|p| p.into_inner()).insert(wallet_id.to_string(), track);
}

/// Read the lines the node wrote since the last look; whole lines only.
fn advance(track: &mut DutyTrack, path: &std::path::Path) {
    let Ok(meta) = std::fs::metadata(path) else { return };
    let created = meta.created().ok();
    if created != track.created || meta.len() < track.offset {
        track.created = created;
        track.offset = 0;
    }
    if meta.len() == track.offset {
        return;
    }
    let Ok(mut file) = std::fs::File::open(path) else { return };
    if file.seek(SeekFrom::Start(track.offset)).is_err() {
        return;
    }
    let mut reader = BufReader::new(file);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if buf.last() != Some(&b'\n') {
                    break; // a line still being written: read it next time
                }
                track.offset += n as u64;
                if let Some(found) = parse_line(&String::from_utf8_lossy(&buf)) {
                    track.last = Some(found);
                }
            }
            Err(_) => break,
        }
    }
}

/// The duty state of a validator's node: Off when the app is not running it,
/// else the last `[DUTY]` line of this run (Waiting before the first one).
#[tauri::command]
pub fn get_duty_state(
    validator_id: Option<String>,
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<DutyView, String> {
    let wallet_id = validator_id
        .or_else(|| state.active_validator_id.lock().unwrap().clone())
        .ok_or_else(|| "No validator selected".to_string())?;
    let running = {
        let mut guard = state.validators.lock().unwrap();
        match guard.get_mut(&wallet_id).and_then(|v| v.node_process.as_mut()) {
            Some(child) => matches!(child.try_wait(), Ok(None)),
            None => false,
        }
    };
    if !running {
        return Ok(DutyView { state: Duty::Off.label(), endpoint: None });
    }
    let app_dir = crate::commands::keygen::get_app_data_dir(&app_handle)?;
    let working_dir = app_dir.join("validators").join(&wallet_id);
    let path = log_path(&wallet_id, &working_dir);
    let mut book = state.duty.lock().unwrap_or_else(|p| p.into_inner());
    let track = book.entry(wallet_id).or_default();
    advance(track, &path);
    let (duty, endpoint) = track.last.clone().unwrap_or((Duty::Waiting, None));
    Ok(DutyView { state: duty.label(), endpoint })
}

#[cfg(test)]
mod tests {
    use super::*;

    // Lines as the node writes them (flexi_logger detailed format).
    const P: &str = "[2026-12-09 10:00:00.000000 +00:00] INFO [retium::network::duty] src/network/duty.rs:867: ";

    #[test]
    fn duty_lines_map_to_states() {
        let l = |s: &str| parse_line(&format!("{}{}", P, s));
        assert_eq!(l("[DUTY] signed up through https://rpc.retium.org: {\"seq\":5}"), Some((Duty::Ready, None)));
        assert_eq!(
            l("[DUTY] sign-up refused: port not reachable (422 {\"error\":\"endpoint 203.0.113.5:9500 not reachable from the network (open the port)\"}) \u{2014} open the node's port; again in 4 s"),
            Some((Duty::PortClosed, Some("203.0.113.5:9500".into())))
        );
        assert_eq!(
            l("[DUTY] sign-up not taken (400 {\"error\":\"duty: endpoint 203.0.113.5:9500 answered but its binary did not pass: hash\"}) \u{2014} again in 8 s"),
            Some((Duty::BinaryRefused, Some("203.0.113.5:9500".into())))
        );
        assert_eq!(l("[DUTY] sign-up not taken (400 {\"error\":\"duty: not a registered validator\"}) \u{2014} again in 2 s"), Some((Duty::Refused, None)));
        assert_eq!(l("[DUTY] sign-up not taken (503 {\"error\":\"not_pin\"}) \u{2014} again in 2 s"), Some((Duty::Waiting, None)));
        assert_eq!(l("[DUTY] sign-up not taken (429 {\"error\":\"busy\"}) \u{2014} again in 2 s"), Some((Duty::Waiting, None)));
        assert_eq!(l("[DUTY] sign-up not taken (POST https://rpc.retium.org/api/validator/duty: timed out) \u{2014} again in 2 s"), Some((Duty::Waiting, None)));
        assert_eq!(l("[DUTY] waiting for the node key before signing up"), Some((Duty::Waiting, None)));
        assert_eq!(l("[DUTY] this node was taken down (NoAnswer) \u{2014} signing up again"), Some((Duty::Down, None)));
        assert_eq!(l("[DUTY] Ctrl-C \u{2014} signing off"), Some((Duty::Down, None)));
        assert_eq!(l("[DUTY] signed off through https://rpc.retium.org"), Some((Duty::Down, None)));
        assert_eq!(l("[DUTY] seq 12: 3 ranges closed, 15 of 15 named workers acked; 0 ready changes"), None);
        assert_eq!(parse_line("no duty here"), None);
    }

    #[test]
    fn the_log_is_read_from_the_start_point_and_a_new_file_from_zero() {
        let dir = std::env::temp_dir().join(format!("retium_duty_test_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("node_rCURRENT.log");
        std::fs::write(&path, format!("{}[DUTY] signed up through x\n", P)).unwrap();
        // Begin after the old run: its lines are not this run's state.
        let mut t = DutyTrack {
            created: std::fs::metadata(&path).unwrap().created().ok(),
            offset: std::fs::metadata(&path).unwrap().len(),
            last: None,
        };
        advance(&mut t, &path);
        assert_eq!(t.last, None);
        // A partial line is left for the next look.
        use std::io::Write;
        let mut f = std::fs::OpenOptions::new().append(true).open(&path).unwrap();
        write!(f, "{}[DUTY] sign-up refused: port not reachable (422 endpoint 1.2.3.4:9 not", P).unwrap();
        advance(&mut t, &path);
        assert_eq!(t.last, None);
        writeln!(f, " reachable)").unwrap();
        drop(f);
        advance(&mut t, &path);
        assert_eq!(t.last, Some((Duty::PortClosed, Some("1.2.3.4:9".into()))));
        // The node started a fresh, shorter file: read from zero.
        std::fs::write(&path, format!("{}[DUTY] signed up through x\n", P)).unwrap();
        advance(&mut t, &path);
        assert_eq!(t.last, Some((Duty::Ready, None)));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_node_that_cannot_reach_the_rpc_says_why() {
        let blocked = "WARN [retium::core::node_keys] [NODE-KEYS] used slots not learned (GET https://x/api/validator/key-use/rete1: error sending request: error trying to connect: invalid peer certificate: UnknownIssuer) \u{2014} nothing is signed before they are; again in 2 s";
        assert_eq!(parse_line(blocked), Some((Duty::Blocked, None)));
        let offline = "WARN [NODE-KEYS] used slots not learned (GET https://x/api/validator/key-use/rete1: error sending request: dns error) \u{2014} again in 2 s";
        assert_eq!(parse_line(offline), Some((Duty::NoConnection, None)));
        assert_eq!(Duty::Blocked.label(), "Connection blocked");
    }

    /// A console child started like the node (own console, no window) stops on
    /// the app's Ctrl-C. Run with the test output redirected to a file.
    #[cfg(windows)]
    #[test]
    fn ctrl_c_stops_a_console_child() {
        let _guard = spawn_guard();
        let mut child = std::process::Command::new("ping")
            .args(["-t", "127.0.0.1"])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags_no_window()
            .spawn()
            .unwrap();
        drop(_guard);
        std::thread::sleep(Duration::from_millis(1500));
        send_stop(child.id()).unwrap();
        let start = std::time::Instant::now();
        loop {
            if child.try_wait().unwrap().is_some() {
                break;
            }
            if start.elapsed() > Duration::from_secs(5) {
                child.kill().ok();
                panic!("child did not stop on Ctrl-C");
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }

    /// After a Ctrl-C stop a node can be started again (the start gives the
    /// child no input handle, so the app's own detached one is never inherited).
    #[cfg(windows)]
    #[test]
    fn a_child_starts_again_after_a_ctrl_c_stop() {
        let start = || {
            let _guard = spawn_guard();
            std::process::Command::new("ping")
                .args(["-t", "127.0.0.1"])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .creation_flags_no_window()
                .spawn()
        };
        for round in 0..2 {
            let mut child = start().unwrap_or_else(|e| panic!("start {} failed: {}", round, e));
            std::thread::sleep(Duration::from_millis(1500));
            send_stop(child.id()).unwrap();
            let t = std::time::Instant::now();
            while child.try_wait().unwrap().is_none() {
                if t.elapsed() > Duration::from_secs(5) {
                    child.kill().ok();
                    panic!("child {} did not stop on Ctrl-C", round);
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }

    #[cfg(windows)]
    trait NoWindow {
        fn creation_flags_no_window(&mut self) -> &mut Self;
    }
    #[cfg(windows)]
    impl NoWindow for std::process::Command {
        fn creation_flags_no_window(&mut self) -> &mut Self {
            use std::os::windows::process::CommandExt;
            self.creation_flags(CREATE_NO_WINDOW)
        }
    }
}
