// Public RPC client: every network call the app makes goes through the public
// front (rpc.retium.org). Keepers are never addressed directly. The calls are
// made on the Rust side (`rpc_get` / `rpc_post`): the web view's CORS rule would
// block them here, and the API key stays in Rust. The page passes a path only.

import { invoke } from '@tauri-apps/api/core';

async function get<T>(path: string): Promise<{ status: number; body: T | null }> {
  return invoke<{ status: number; body: T | null }>('rpc_get', { path });
}

/** POST a signed transaction. Throws with the node's own error text on a non-2xx. */
async function post<T>(path: string, payload: unknown): Promise<T> {
  try {
    return await invoke<T>('rpc_post', { path, payload });
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : String(e));
  }
}

export interface SeatCount {
  held: number;
  in_use: number;
  free: number;
}

export interface WalletInfo {
  address: string;
  /** Confirmed RTM, decimal string. */
  balance_rtm: string;
  /** Seats per role: held, in use by nodes, free. */
  seats?: Record<string, SeatCount>;
  /** The next nonce to sign. */
  nonce: number;
}

/** Free seats of `role` ("Worker" / "Suit") the wallet holds. */
export function freeSeats(wallet: WalletInfo | null, role: string): number {
  return wallet?.seats?.[role]?.free ?? 0;
}

/** GET /api/wallet/{addr}: null when the wallet has never been seen. */
export async function getWalletInfo(walletId: string): Promise<WalletInfo | null> {
  const { status, body } = await get<WalletInfo>(`/api/wallet/${walletId}`);
  if (status === 404) return null;
  if (!body) throw new Error(`Failed to fetch wallet (HTTP ${status})`);
  return body;
}

export async function getWalletRewards<T>(walletId: string, limit = 20, offset = 0): Promise<T> {
  const { status, body } = await get<T>(`/api/wallet/${walletId}/rewards?limit=${limit}&offset=${offset}`);
  if (!body) throw new Error(`Failed to fetch rewards (HTTP ${status})`);
  return body;
}

/** GET /api/transaction/{id}: `finality` is e.g. "SoftFinal", "HardFinal", "Rejected". */
export async function getTransactionFinality(txId: string): Promise<string | null> {
  const { body } = await get<{ finality?: string }>(`/api/transaction/${txId}`);
  return body?.finality ?? null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getBlockValidators(blockId: number): Promise<any> {
  return (await get(`/api/block/${blockId}/validators`)).body;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getBlock(blockId: number): Promise<any> {
  return (await get(`/api/block/${blockId}`)).body;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getTransaction(txId: string): Promise<any> {
  return (await get(`/api/transaction/${txId}`)).body;
}

export interface NetworkHealth {
  status: string;
  tick: number;
  peers: number;
  version: string;
}

/** GET /health on the public front: no key needed. */
export async function getNetworkHealth(): Promise<NetworkHealth> {
  const { status, body } = await get<NetworkHealth>('/health');
  if (!body) throw new Error(`Network unreachable (HTTP ${status})`);
  return body;
}

/** GET /api/my-ip: this machine's public IP as the RPC front sees it. */
export async function getMyIp(): Promise<string> {
  const { status, body } = await get<{ ip?: string }>('/api/my-ip');
  if (!body?.ip) throw new Error(`Could not detect your IP (HTTP ${status})`);
  return body.ip;
}

export interface SubmitResult {
  tx_id: string;
  status?: string;
}

/** What the app can sign. The pack's signing tool builds and signs the request. */
export interface TxRequest {
  action: 'seat_buy' | 'register' | 'deregister' | 'transfer';
  /** "Worker" or "Suit" (seat_buy, register). */
  role?: string;
  /** ip:port (register). */
  endpoint?: string;
  recipient?: string;
  /** Whole RTM (transfer). */
  amountRtm?: number;
}

/**
 * Sign one transaction for `walletId` with the pack's signing tool and send it.
 * The nonce and the balance claim are read from the network just before signing.
 */
export async function signAndSend(walletId: string, tx: TxRequest): Promise<SubmitResult> {
  const wallet = await getWalletInfo(walletId);
  if (!wallet) throw new Error('Wallet not found on the network yet. Fund it first.');
  let signed: { path: string; body: unknown };
  try {
    signed = await invoke<{ path: string; body: unknown }>('sign_tx', {
      action: tx.action,
      nonce: wallet.nonce,
      balanceRtm: wallet.balance_rtm || '0',
      role: tx.role ?? null,
      endpoint: tx.endpoint ?? null,
      recipient: tx.recipient ?? null,
      amountRtm: tx.amountRtm ?? null,
      validatorId: walletId,
    });
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : String(e));
  }
  return post<SubmitResult>(signed.path, signed.body);
}

/** Poll a transaction until it is HardFinal (resolves) or Rejected (throws). */
export async function waitForHardFinal(txId: string, onTick?: (finality: string | null) => void, timeoutMs = 10 * 60_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const f = await getTransactionFinality(txId).catch(() => null);
    onTick?.(f);
    if (f === 'HardFinal') return;
    if (f === 'Rejected') throw new Error(`Transaction ${txId} was rejected by the network`);
    await new Promise(r => setTimeout(r, 3000));
  }
  throw new Error(`Transaction ${txId} did not reach HardFinal within ${Math.round(timeoutMs / 60000)} minutes`);
}
