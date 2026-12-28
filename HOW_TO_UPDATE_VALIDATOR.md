# How to Update Your Validator Binary

This guide is for validators who are **already running** on the Retium network (31+ validators) and need to update to a new binary version.

**You do NOT need to buy a seat again or re-register.** Your identity, seat, and registration are stored on-chain. Updating the binary just swaps the executable - everything else stays the same.

---

## When to Update

You need to update when:
- The Retium team announces a new binary release
- Your node fails to start with `BINARY SIGNATURE VERIFICATION FAILED` (you have an old or tampered binary)
- New features or bug fixes require all validators to run the same version

---

## Post-quantum migration (2026-09-14) - a FRESH GENESIS, not a rolling update

This release replaces the signature scheme (Ed25519 -> ML-DSA-44) and the address
format (`retee` + 12 hex -> `rete` + 68 hex with a checksum, 72 chars). It runs from a
new genesis; the old chain's data is not carried over. Every validator does this ONCE:

1. Stop your node (Step 2 below).
2. Re-wrap your key - same secret, new file format, new address:
   `retium_keygen.exe --wrap-legacy identity\my_validator.sk --out identity\my_validator.pq.sk`
   then replace the old file with the new one (keep a copy of the old file offline).
   The tool prints your NEW wallet ID; your validator id in the genesis is that address.
3. Delete your `data\` directory (old-chain state cannot be read by this binary).
4. Replace `retium_node.exe`, `retium_keygen.exe`, `retium_sign.exe` and
   `genesis_validators.json` with the ones from this pack.
5. Start the node (Step 4). The startup banner shows the version of this pack.

A node started with an old 32-byte `.sk` refuses to start and says to re-wrap it.

## Step-by-Step Update

### Step 1: Download the New Binary

Get the latest `retium_node.exe` from the official Retium validators repository:

```
https://github.com/Retium-Org/external_validators
```

Download or `git pull` to get the latest signed binary. Also grab `retium_sign.exe` and `retium_keygen.exe` if they were updated.

If you previously cloned the repo:
```bash
cd external_validators
git pull
```

If downloading fresh:
```bash
git clone https://github.com/Retium-Org/external_validators.git
```

### Step 2: Stop Your Running Node

Stop your validator node gracefully: a clean stop (Ctrl+C, or SIGTERM on Linux) signs your node off before it exits, so it gets no work while it is down. How you do this depends on how you started it:

**If running in a terminal (foreground) or with `start_validator.ps1`:**
- Press `Ctrl+C` to stop the node

**If running in the validator app:**
- Press **Sign off**

**If running as a background process (Windows):**
```bash
# Find the process
tasklist | findstr retium_node

# Stop it (a forced stop skips the sign-off; the network takes the node
# down at its next missed call)
taskkill /F /IM retium_node.exe
```

**If running as a service (Linux with supervisor):**
```bash
sudo supervisorctl stop retium:
```

**If running as a background process (Linux):**
```bash
# Find the process
ps aux | grep retium_node

# Stop it gracefully (SIGTERM: the node signs off, then exits)
kill <PID>

# If it doesn't stop after 30 seconds, force stop
kill -9 <PID>
```

### Step 3: Replace the Binary

Copy the new binary over the old one. Your `.sk` file, `genesis_validators.json`, and `data/` directory stay untouched.

**Windows:**
```bash
copy /Y retium_node.exe C:\path\to\your\validator\retium_node.exe
```

**Linux:**
```bash
cp retium_node /path/to/your/validator/retium_node
chmod +x /path/to/your/validator/retium_node
```

### Step 4: Start Your Node

Start with the same role and port you used before. Workers and suits no longer take `--bootstrap-peers` (a node given it refuses to start); they take `--rpc-url` with the public RPC instead.

```bash
# Windows
retium_node.exe --join-network --role <your-role> --port <your-port> --rpc-url https://rpc.retium.org

# Linux
./retium_node --join-network --role <your-role> --port <your-port> --rpc-url https://rpc.retium.org
```

Replace `<your-role>` and `<your-port>` with the same values you used originally (e.g., `worker` and `9500`). Your port must stay open for inbound TCP. The node signs up again by itself (log line `[DUTY] signed up through ...`).

### Step 5: Verify the Update

**Check the startup log.** You should see the new version in the signature verification block:

```
BINARY SIGNATURE VERIFIED
   Version:    <new-version>
   Git Hash:   <new-hash>
   Build Time: <new-timestamp>
   Role:       Universal
```

**Check you're on duty:** look for `[DUTY] signed up through https://rpc.retium.org` in the log (the validator app shows **Duty: Ready**).

---

## What You Keep (Nothing Changes)

| Item | Location | Preserved? |
|------|----------|-----------|
| Your private key (.sk file) | `identity/` folder | Yes - never changes |
| Your wallet ID | Derived from .sk | Yes - never changes |
| Your seat | On-chain | Yes - stored by all nodes |
| Your registration | On-chain | Yes - stored by all nodes |
| Your nonce | On-chain | Yes |
| Local database | `data/` folder | Yes - reused on restart |

## What Changes

| Item | What happens |
|------|-------------|
| `retium_node.exe` | Replaced with new signed binary |
| Binary version | Updated (visible at startup) |
| Git hash in signature | Updated to latest commit |

---

## Troubleshooting

### "BINARY SIGNATURE VERIFICATION FAILED"
You downloaded an unsigned, corrupted, or tampered binary. Re-download from the official repository.

### "sign-up refused: port not reachable"
- Check your firewall and router allow inbound TCP on your registered port
- Check your public IP hasn't changed - if it has, you need to deregister and re-register with the new endpoint
- The node keeps trying; it is taken as soon as the port is open

### Node runs but never receives work
- Check the log for `[DUTY] signed up through ...`
- Check that `--rpc-url https://rpc.retium.org` is on the command line, and that your `--role` and `--port` match your original registration

### "Unknown validator" panic at startup
Your registration may have been removed (slashing, deregistration, or chain reset). You need to re-register. See `HOW_TO_BECOME_VALIDATOR.md` Steps 4-5.

### Database corruption after update
If your node crashes on startup with database errors:
```bash
# Delete the local database (your on-chain state is safe)
# Windows
rmdir /s /q data

# Linux
rm -rf data/
```
Then restart - the node will re-sync state from existing peers.

---

## Quick Reference

```
1. git pull (or download new binary)
2. Stop your node
3. Replace retium_node.exe
4. Start: retium_node.exe --join-network --role <role> --port <port> --rpc-url https://rpc.retium.org
5. Verify: check startup log for new version
```

Total downtime: under 1 minute.
