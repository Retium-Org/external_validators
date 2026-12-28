# How to Reset Your Validator (Full Wipe)

This guide explains how to completely reset the Retium Validator App back to a blank state, so you can go through the registration wizard again from scratch.

**Use this when:**
- The chain was restarted from genesis and your old registration no longer exists
- You want to register with a new identity (new keypair)
- Your local state is corrupted and you need a fresh start

---

## What Gets Deleted

| Location | Contents | Purpose |
|----------|----------|---------|
| `C:\Users\<YOU>\AppData\Roaming\RetiumValidator\` | config.json, identity/validator.sk, retium_node.exe (copy), genesis_validators.json (copy), data/, logs | Tauri app state - wizard progress, keypair, runtime databases |
| `external_validators\data\` | storage/, suit_cache/, logs/, heartbeat | Leftover runtime data if node was run directly from the pack folder |

---

## Step-by-Step Reset

### Step 1: Stop the Node

If your validator node is currently running, stop it first.

**From the Validator App:** Click the Stop button in the dashboard.

**From terminal / PowerShell:**
```powershell
taskkill /IM retium_node.exe /F
```

### Step 2: Delete the App Data Folder

Open PowerShell or Command Prompt and run:

```powershell
# PowerShell
Remove-Item -Recurse -Force "$env:APPDATA\RetiumValidator"
```

Or manually:
1. Press `Win + R`
2. Type `%APPDATA%` and press Enter
3. Find the `RetiumValidator` folder
4. Delete it

### Step 3: Delete Leftover Runtime Data in the Pack Folder

If the node was ever run directly from the pack folder (via `start_validator.ps1`), also delete the `data\` folder:

```powershell
# PowerShell - adjust path if your pack is in a different location
Remove-Item -Recurse -Force "C:\path\to\external_validators\data"
```

Or manually navigate to your `external_validators\` folder and delete the `data\` folder if it exists.

### Step 4: Launch the App

Start the Validator App again. It will detect no config and start the wizard from Step 1 (Welcome).

You will go through:
1. **Welcome** - connectivity check to keeper network
2. **Role** - pick Worker or Suit
3. **Identity** - generate a new keypair (new wallet address)
4. **Fund** - send RTM tokens to your new wallet address
5. **Seat** - buy a seat for the new wallet, or transfer your free seat to it
6. **Register** - register on-chain as a validator
7. **Start** - launch the node

---

## Important Notes

- **On-chain state is separate.** Deleting local files does NOT remove an existing on-chain registration. However, if the chain was restarted from genesis, all previous registrations are already gone.
- **Your old keypair is permanently lost** after deleting the AppData folder. If you need to keep the same identity, see the partial reset option below.
- **A new key is a new wallet.** It needs its own seat (bought, or transferred from the old wallet after the old node is deregistered) and a little RTM for gas.

---

## Partial Reset (Keep Same Keypair)

If you want to keep your existing identity but re-run the wizard:

1. Navigate to `%APPDATA%\RetiumValidator\`
2. Delete `config.json` only (or edit it: set `"setup_complete": false` and `"wizard_step": 1`)
3. Delete the `data\` folder (runtime databases)
4. Keep the `identity\` folder (contains your `validator.sk`)
5. Relaunch the app - wizard starts over but can reuse your existing keypair at Step 3

---

## Quick Reference

```
1. Stop the node:          taskkill /IM retium_node.exe /F
2. Delete app state:       Remove-Item -Recurse -Force "$env:APPDATA\RetiumValidator"
3. Delete pack runtime:    Remove-Item -Recurse -Force "path\to\external_validators\data"
4. Launch app:             Wizard starts from scratch
```
