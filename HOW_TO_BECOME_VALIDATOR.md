# How to Become a New Validator on the Retium Network

This guide walks you through every step to join the Retium network as a new validator, from scratch. It assumes the Retium chain is already running with its 30 genesis validators.

---

## Before You Start - What You Need

1. **A server or machine** that will run 24/7 (or as long as you want to validate)
   - Linux or Windows supported
   - Minimum: 4 CPU cores, 8GB RAM, 100GB SSD
   - A public IP address, with your node's port open for inbound TCP (the network calls your node on it)

2. **RTM tokens** to buy one seat for your role (plus about 1 RTM for gas):
   - **Worker seat** - 1,000 RTM
   - **Suit seat** - 10,000 RTM

   A seat is the right to run one node. Your wallet buys it once and holds it. A free seat can be transferred to another wallet.

3. **The official signed Retium binary** (`retium_node` or `retium_node.exe`)

4. **The `retium_keygen` tool** (comes with the Retium build)

5. **The `retium_sign.exe` signing tool** (included in the validator pack)

6. **Access to the public RPC**: `https://rpc.retium.org`

---

## The Three Roles Explained

Pick one role: Worker or Suit. Each node needs its own key and one free seat of its role.

### Worker (seat: 1,000 RTM)
- **What you do:** Validate transactions. When someone sends RTM or calls a smart contract, 5 random Workers are picked to check the transaction and vote YES or NO.
- **Hardware:** Lightweight. You don't store chain history - you receive exactly what you need for each assignment.
- **Activation:** Immediate. As soon as your registration transaction is confirmed, you can start receiving work.

### Suit (seat: 10,000 RTM)
- **What you do:** Vote on blocks. After a block is built and sealed, 5 random Suits are picked to verify it and vote YES or NO. Your votes determine whether the block becomes final.
- **Hardware:** Lightweight. Similar to Workers - you receive block data when assigned.
- **Activation:** Immediate.

### Keeper (not open)
- The ten Keepers are run by the Retium foundation. Nobody joins as a Keeper.

---

## Network Connection Info

### Public RPC

Everything goes through the public RPC: wallet, seat purchase, register, and your node's sign-up and sign-off.

```
https://rpc.retium.org
```

Your node gets this address with `--rpc-url`.

### Your Node's Port (Inbound)

Your node connects to no one. It signs up through the public RPC, and the network then calls it on the port in your registered endpoint. That port must be open for **inbound TCP** (firewall, router, port forwarding). Your node never needs the addresses of other nodes.

### API Key (Required for POST Requests)

All write operations (seat purchase, register, send TX) require an `X-API-Key` header. Read-only endpoints (wallet balance, block info, tick info) are public.

```
X-API-Key: retium_testnet_key_001
```

Include this header in every `curl -X POST` command shown in this guide.

---

## Step-by-Step Guide

### Step 1: Download the Retium Binary

Get the official signed `retium_node` binary and the `retium_keygen` tool. Every Retium node runs the exact same binary - there is no separate "genesis version" or "joiner version."

The binary verifies its own signature at startup. If it has been tampered with, it refuses to start.

### Step 2: Generate Your Identity (Keypair)

Run the keygen tool to create your validator's identity:

```bash
# Linux
./retium_keygen --out /path/to/my_validator.sk

# Windows
retium_keygen.exe --out C:\path\to\my_validator.sk
```

This creates a **`.sk` file** - your private key (37 bytes: the `RTSK` header, a version byte and your 32-byte seed; the node uses ML-DSA-44, a post-quantum signature scheme, and derives the whole keypair from that seed). Keep this safe. Anyone with this file can impersonate your validator.

**Already have a pre-migration `.sk` (32 raw bytes)?** Re-wrap it - same secret, new format, new address:

```bash
retium_keygen.exe --wrap-legacy old_validator.sk --out my_validator.sk
```

**Deriving your wallet ID and public key:** The `retium_keygen` tool prints your wallet ID and public key to the console. You can also verify your identity using the signing tool with your `.sk` file:

```bash
# Use the signing tool to verify - if --sender doesn't match, it prints your actual wallet ID
retium_sign.exe --action deregister --sender test --nonce 0 --balance 0 --key my_validator.sk
```

Write down your **wallet ID**, **public key**, and **secret key** (hex). You'll need all three.

### Step 3: Fund Your Wallet

You need RTM tokens in your wallet before you can buy a seat. Transfer RTM to your wallet address (`rete…`, 72 characters, checksummed - a mistyped address is refused rather than paid to) using:
- The Retium Explorer wallet interface (send from another wallet)
- A direct transfer from someone who has RTM
- Any other method that creates a standard transfer transaction

**Verify your balance:**
```bash
curl https://rpc.retium.org/api/wallet/<your-wallet-id>
```

You should see your `balance_rtm` field showing your available RTM.

### Step 4: Buy a Seat

Your wallet needs one free seat of your role before it can register a node: 1,000 RTM for a Worker seat, 10,000 RTM for a Suit seat.

**Via the validator app:** the "Seat" step does this for you.

**Via the signing tool + curl:**

First, get your current nonce and balance:
```bash
curl https://rpc.retium.org/api/wallet/<your-wallet-id>
# Look for "nonce" and "balance_rtm" in the response
```

Then sign the seat purchase (`--balance` is your balance in whole RTM, rounded down):
```bash
retium_sign.exe --action seat_buy --sender <your-wallet-id> --role Worker --nonce 0 --balance 1005 --key <path-to-.sk-or-hex>
```

The tool prints the request: the address to POST to and the complete body. Send that body unchanged (every field in it is covered by the signature).
```bash
curl -X POST https://rpc.retium.org/api/seat/buy \
  -H "Content-Type: application/json" \
  -H "X-API-Key: retium_testnet_key_001" \
  -d '<the body the tool printed>'
```

**Verify your seat:**
```bash
curl https://rpc.retium.org/api/wallet/<your-wallet-id>
```

Check `seats`: your role must show `"free": 1`.

### Step 5: Register as a Validator

This is the key step. You submit a registration transaction that tells the network "I want to be a Worker/Suit/Keeper at this IP address."

**Important:** Register BEFORE starting your node. The network takes a sign-up only from a registered node.

**Via the signing tool + curl:**

First, get your current nonce (it should be 1 after the seat purchase):
```bash
curl https://rpc.retium.org/api/wallet/<your-wallet-id>
# Look for "nonce": 1 in the response
```

Sign the registration transaction:
```bash
retium_sign.exe --action register --sender <your-wallet-id> --role Worker --endpoint <your-public-ip>:<your-port> --nonce 1 --balance 4 --key <path-to-.sk-or-hex>
```

The tool builds your node's key root the first time (about a minute), or pass `--key-root <hex>` with the Key Root `retium_keygen` printed.

The tool prints the request: the address to POST to and the complete body. Send that body unchanged (every field in it is covered by the signature).

Submit:
```bash
curl -X POST https://rpc.retium.org/api/validator/register \
  -H "Content-Type: application/json" \
  -H "X-API-Key: retium_testnet_key_001" \
  -d '{
    "address": "<your-wallet-id>",
    "role": "Worker",
    "endpoint": "<your-public-ip>:<your-port>",
    "nonce": 1,
    "signature": "<signature-from-tool>",
    "public_key": "<public-key-from-tool>"
  }'
```

**Fields:**
| Field | What to put | Example |
|-------|------------|---------|
| `address` | Your wallet ID (from Step 2) | `"rete0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123"` (72 chars) |
| `role` | Exactly one of: `Worker`, `Suit`, `Keeper` (capitalized, case-sensitive) | `"Worker"` |
| `endpoint` | Your public IP and the port your node listens on (open for inbound TCP) | `"203.0.113.50:9500"` |
| `nonce` | Your wallet's current nonce (query `/api/wallet/<address>` to get it) | `1` |
| `signature` | ML-DSA-44 signature from `retium_sign.exe` | (4,842-char hex string: version byte `02` + 2,420 bytes) |
| `public_key` | Your 64-character hex public key (from Step 2) | `"a1b2c3d4..."` |

**Successful response:**
```json
{
  "tx_id": "abc123...",
  "status": "pending",
  "action": "register_validator",
  "role": "Worker",
  "endpoint": "203.0.113.50:9500",
  "block_id": 12345,
  "workers": ["rete...", "rete...", "rete...", "rete...", "rete..."]
}
```

**Wait for confirmation.** Your registration goes through the normal Retium transaction pipeline - Workers validate it, it gets assigned to a block, Suits vote on the block, and eventually it reaches HardFinal (permanent confirmation). This usually takes a few seconds to a couple of minutes depending on network activity.

**When your registration is confirmed** every node of the network knows your node: its key, its role and its endpoint. From then on your node can sign up.

### Step 6: Open Your Port and Start Your Node

First open the port of your registered endpoint (9500 below) for inbound TCP in your firewall and router.

Then start the node:

```bash
# Linux
./retium_node --join-network \
  --role worker \
  --port 9500 \
  --rpc-url https://rpc.retium.org

# Windows
retium_node.exe --join-network ^
  --role worker ^
  --port 9500 ^
  --rpc-url https://rpc.retium.org
```

On Windows you can also use the startup script (logs, auto-restart): `.\start_validator.ps1 -Role worker -Port 9500`.

**CLI flags:**
| Flag | Required | What it means |
|------|----------|---------------|
| `--join-network` | Yes | Tells the node to use the dynamic joining path (not the genesis path) |
| `--role worker\|suit` | Yes | Your role (lowercase) - must match the role you registered in Step 5 |
| `--port 9500` | Yes | The port your node listens on - must match the port in your registered endpoint, open for inbound TCP |
| `--rpc-url https://rpc.retium.org` | Yes | The public RPC. Your node signs up and off through it. Without it the node never signs up and gets no work. |

There is no `--bootstrap-peers` any more: a worker or suit node given that flag refuses to start.

**Your node must also have your `.sk` file** in the same directory (or configured path). The node reads the `.sk` file to derive your validator ID and sign messages.

**What happens when your node starts:**

1. **Binary verification** - the node verifies its own signature. If tampered, it exits immediately.
2. **Load genesis configuration** - reads the genesis file (proves it's the right network).
3. **Load your identity** - reads your `.sk` file to get your keypair and wallet ID.
4. **Sign up** - the node tells the network, through the public RPC, that it is ready for work. The network first calls your node once on its registered endpoint to check that the port is open and that it runs the official binary. Only then is the sign-up taken.
5. **Wait for calls** - from now on the network calls your node when it is picked for work. Between calls your node sends nothing.

If the sign-up is not taken, the node keeps trying by itself (every 2 s at first, then up to every 60 s), so fixing the cause is enough; no restart is needed.

### Step 7: Verify You're Active

**Check the node log** (`C:\Retium_Logs\<your-wallet-id>_rCURRENT.log` on Windows, `logs/` on Linux):

| Log line | Meaning |
|----------|---------|
| `[DUTY] signed up through https://rpc.retium.org` | On duty: your node can be picked for work |
| `[DUTY] sign-up refused: port not reachable (... endpoint <ip:port> not reachable from the network (open the port))` | Your port is closed. Open it; the node keeps trying |
| `[DUTY] sign-up not taken (400 ... binary did not pass ...)` | Your node does not run the official binary. Download it again |
| `[DUTY] sign-up not taken (400 ...)` | Refused, the reason follows (for example not registered) |
| `[DUTY] this node was taken down (...) - signing up again` | Your node missed a call; it signs up again by itself |

The validator app shows the same as **Duty**: Ready, Waiting, Port closed, Binary refused, Refused, Down.

### Step 8: Earn Rewards

As an active validator, you earn RTM rewards for your work. Rewards are distributed among actual participants:
- Workers earn rewards for validating transactions
- Suits earn rewards for voting on blocks
- Keepers earn rewards for planning ticks and coordinating the chain

---

## Leaving the Network (Deregistration)

When you want to stop being a validator:

### Step 1: Submit a Deregistration Transaction

Sign with the tool:
```bash
retium_sign.exe --action deregister --sender <your-wallet-id> --nonce <nonce> --key <path-to-.sk-or-hex>
```

Submit:
```bash
curl -X POST https://rpc.retium.org/api/validator/deregister \
  -H "Content-Type: application/json" \
  -H "X-API-Key: retium_testnet_key_001" \
  -d '{
    "address": "<your-wallet-id>",
    "nonce": <your-current-nonce>,
    "signature": "<signature-from-tool>",
    "public_key": "<public-key-from-tool>"
  }'
```

### Step 2: Wait for Confirmation

The deregistration transaction goes through the normal finality process. Once confirmed:
- Your node is marked as `pending_exit`
- The matchmaker stops assigning you work
- No more Worker assignments, Suit assignments, or Keeper planning duties

### Step 3: Your Seat

After deregistration is confirmed your seat is free again. It stays on your wallet: use it for another node later, or move it to another wallet:

```bash
retium_sign.exe --action seat_transfer --sender <your-wallet-id> --role Worker --recipient <other-wallet-id> --amount 1 --nonce <nonce> --balance <whole RTM> --key <path-to-.sk-or-hex>
```

A seat in use by a registered node cannot be transferred. Deregister first.

### Step 4: Shut Down Your Node

Once deregistered, stop your node with Ctrl+C. You're free to go.

**Note:** Genesis validators (the original 30) cannot deregister. Only dynamic validators (31+) can leave.

### Stopping Without Leaving (Sign-off)

To go offline for a while without deregistering, stop your node with **Ctrl+C** (or **Sign off** in the validator app). The node signs off first, then exits; it gets no work while it is off. When you start it again it signs up again by itself.

Killing the process (`taskkill /F`, a crash, a power cut) skips the sign-off: the network takes your node down when it misses its next call. Start it again and it signs up as usual.

---

## Quick Reference

### Seats
| Role | Seat price | What You Do |
|------|-----------|-------------|
| Worker | 1,000 RTM | Validate transactions (5 per TX) |
| Suit | 10,000 RTM | Vote on blocks (5 per block) |

### API Endpoints
| Action | Method | URL |
|--------|--------|-----|
| Check wallet balance | GET | `/api/wallet/<address>` |
| Buy a seat | POST | `/api/seat/buy` |
| Transfer free seats | POST | `/api/seat/transfer` |
| Register as validator | POST | `/api/validator/register` |
| Deregister validator | POST | `/api/validator/deregister` |
| Sign up / sign off (sent by the node itself) | POST | `/api/validator/duty` |

All API endpoints are on the public RPC: `https://rpc.retium.org`. The validator list is on the Retium explorer.

All POST requests require the `X-API-Key: retium_testnet_key_001` header. GET requests are public.

### CLI Flags for Joining
```
--join-network                           Required. Enables dynamic join path.
--role <worker|suit>                     Required. Your registered role (lowercase).
--port <number>                          Required. Port to listen on (open for inbound TCP).
--rpc-url https://rpc.retium.org         Required. The public RPC; the node signs up and off through it.
```

**Note:** The `--role` CLI flag uses **lowercase** (`worker`, `suit`, `keeper`), while the `/api/validator/register` API uses **capitalized** (`Worker`, `Suit`, `Keeper`). Both are case-sensitive.

### The Complete Flow in Order

```
1. Download binary + keygen tool
2. Generate keypair:          retium_keygen --out my_validator.sk
3. Fund wallet:               Transfer RTM to your wallet address
4. Buy a seat:                POST /api/seat/buy
5. Register as validator:     POST /api/validator/register
6. Wait for HardFinal:        Registration confirmed on all nodes
7. Open your port:            Inbound TCP on the port of your endpoint
8. Start node:                retium_node --join-network --role worker --port 9500 --rpc-url https://rpc.retium.org
9. Verify active:             Log line [DUTY] signed up through ...
10. Earn rewards:             Automatic while running and signed up
11. (Optional) Sign off:      Ctrl+C (the node signs off, then exits)
12. (Optional) Deregister:    POST /api/validator/deregister
```

---

## Troubleshooting

### "Failed to route registration TX: No Open blocks"
The network is between ticks or all blocks are full. Wait 2 seconds and retry. The response includes `"retry_after_ms": 2000`.

### "Nonce mismatch: got X but expected Y"
Your nonce is out of sync. Query `GET /api/wallet/<address>` to get the current nonce and use that value.

### Node panics with "Unknown validator" on startup
You forgot to register (Step 5) before starting the node (Step 6). Register first, wait for confirmation, then start.

### "sign-up refused: port not reachable"
The network could not reach your node on its registered endpoint (shown in the line). Open that port for inbound TCP (firewall, NAT, port forwarding) and check that `--port` matches the endpoint you registered. The node keeps trying; no restart needed.

### "sign-up not taken (400 ... binary did not pass ...)"
Your port is open, but the node is not the official binary. Download the official signed binary again.

### Node runs but never receives work
- Check the log for a `[DUTY] signed up through` line (see Step 7)
- Check that `--rpc-url https://rpc.retium.org` is on the command line
- Check that your `--role` flag matches what you registered
- Check that your wallet holds a free seat of your role (`seats` in `/api/wallet/<address>`)

### "--bootstrap-peers is not taken by a Worker/Suit"
Remove `--bootstrap-peers` and pass `--rpc-url https://rpc.retium.org` instead.

### "Invalid role: XXX (must be Worker, Suit, or Keeper)"
The **API** (`/api/validator/register`) requires capitalized roles: `Worker`, `Suit`, or `Keeper`. The **CLI** flag (`--role`) requires lowercase: `worker`, `suit`, or `keeper`. Both are case-sensitive.

### Node exits with "BINARY SIGNATURE VERIFICATION FAILED"
You're running an unofficial or tampered binary. Download the official signed binary.

### "No free Worker seat" (or Suit) at registration
Your wallet holds no free seat of that role: buy one (Step 4), or deregister the node that uses it.

---

## Transaction Signing

Every transaction is signed with `retium_sign.exe` from this pack. Always use the copy that came with your `retium_node.exe`: the signed format belongs to the release (it has changed several times), and each transaction is signed with a one-time key that the tool derives from your secret key and the nonce. Do not rebuild the format by hand.

```bash
# Buy one Worker seat
retium_sign.exe --action seat_buy --sender <your-rete-address> --role Worker --nonce 0 --balance 1005 --key my_validator.sk

# Register as Worker
retium_sign.exe --action register --sender <your-rete-address> --role Worker --endpoint 1.2.3.4:9500 --nonce 1 --balance 4 --key my_validator.sk

# Transfer 500 RTM
retium_sign.exe --action transfer --sender <your-rete-address> --recipient <recipient-rete-address> --amount 500 --nonce 2 --balance 600 --key my_validator.sk

# Deregister
retium_sign.exe --action deregister --sender <your-rete-address> --nonce 3 --balance 4 --key my_validator.sk

# Move one free Worker seat to another wallet
retium_sign.exe --action seat_transfer --sender <your-rete-address> --role Worker --recipient <other-rete-address> --amount 1 --nonce 4 --balance 4 --key my_validator.sk
```

- `--key` takes the path to your `.sk` file or the 64-character hex secret key.
- `--nonce` and `--balance` come from `curl https://rpc.retium.org/api/wallet/<your-rete-address>` (`--balance` in whole RTM, rounded down).
- The tool prints **API Request**: the address to POST to and the complete JSON body. Send the body unchanged.
- `--json` prints that request as one line, `{"path": ..., "body": {...}}`, for scripts.
