# Retium Validator Pack (Windows)

Version 3.0.51. The node file in this pack must be the same version as the running chain. Signatures are ML-DSA-44. Addresses are `rete` followed by 68 hex characters (72 in total, with a checksum).

## Contents

| File | Description |
|------|-------------|
| `Retium Validator.exe` | The validator app. Double-click it and follow the steps (key, fund, seat, register, start) |
| `Open port 9500 in Windows.bat` | Allows the node's port in Windows Firewall (asks for administrator rights) |
| `retium_node.exe` | Signed Retium node binary |
| `retium_keygen.exe` | Keypair generator tool (`--out` new key, `--wrap-legacy` re-wrap a pre-migration key, `--from-seed-hex` print an address) |
| `retium_sign.exe` | Transaction signing tool |
| `genesis_validators.json` | Network genesis configuration (required at runtime) |
| `HOW_TO_BECOME_VALIDATOR.md` | Full step-by-step guide to join the network |
| `HOW_TO_UPDATE_VALIDATOR.md` | Guide for updating binary on running validators |

## Quick start with the app

1. Double-click `Open port 9500 in Windows.bat` and click Yes.
2. In your router, forward TCP port 9500 to this computer.
3. Double-click `Retium Validator.exe` and follow the steps.

The app needs `retium_node.exe`, `retium_sign.exe` and `genesis_validators.json` beside it, as they are in this folder. The steps by hand are in `HOW_TO_BECOME_VALIDATOR.md`.

## Prerequisites

- Windows 10/11 or Windows Server 2019+
- 4 CPU cores, 8GB RAM, 100GB SSD
- A public IP address, with your node's port open for inbound TCP (the network calls your node on it)
- RTM tokens for one seat (1,000 Worker / 10,000 Suit), plus about 1 RTM for gas

## Network Connection

### Public RPC
```
https://rpc.retium.org
```
Wallet, seat purchase, register and your node's sign-up all go through this address. Your node gets it as `--rpc-url`.

### API Key (required for all POST requests)
```
X-API-Key: retium_testnet_key_001
```

### Your node's port
Your node connects to no one. It signs up through the public RPC and the network then calls it on the port you registered (`--port`, the port in your `endpoint`). Open that port for inbound TCP in your firewall and router. If it is closed, sign-up is refused with `endpoint <ip:port> not reachable from the network (open the port)`; the node keeps trying, so it is taken as soon as the port is open.

### Sign-up and sign-off
- The node signs up by itself when it starts, and is picked for work only after that.
- Ctrl+C stops it cleanly: it signs off first, then exits. Killing the process (`taskkill /F`) skips the sign-off; the network then takes the node down when it misses its next call.
- If the network takes your node down while it is still running (it missed a call), the node signs up again by itself within 10 minutes.

## Quick Start

```
1. Generate your identity:
   retium_keygen.exe --out identity\my_validator.sk

2. Derive your wallet ID and public key (see HOW_TO_BECOME_VALIDATOR.md Step 2)

3. Fund your wallet with RTM tokens

4. Buy a seat (Worker 1,000 RTM, Suit 10,000 RTM); send the body the tool prints, unchanged:
   retium_sign.exe --action seat_buy --sender <wallet> --role Worker --nonce 0 --balance <whole RTM> --key identity\my_validator.sk
   curl -X POST https://rpc.retium.org/api/seat/buy ...

5. Sign and submit registration TX:
   retium_sign.exe --action register --sender <wallet> --role Worker --endpoint <ip:port> --nonce 1 --balance <whole RTM> --key identity\my_validator.sk
   curl -X POST https://rpc.retium.org/api/validator/register ...

6. Create identity folder and copy genesis file:
   mkdir identity
   copy genesis_validators.json identity\

7. Open your node's port (9500 here) for inbound TCP.

8. Start your node (it signs up by itself):
   retium_node.exe --join-network --role worker --port 9500 --rpc-url https://rpc.retium.org
   or: .\start_validator.ps1 -Role worker -Port 9500

9. Stop: Ctrl+C (the node signs off, then exits).
```

See `HOW_TO_BECOME_VALIDATOR.md` for detailed instructions including the signing protocol.

## Binary Signature

The `retium_node.exe` binary is cryptographically signed. It verifies its own signature at startup. If the binary has been modified or corrupted, it will refuse to start.

## Support

Contact the Retium team for onboarding assistance.
