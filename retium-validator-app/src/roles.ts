// Roles a validator can join as. Keepers are the 10 foundation genesis
// validators and are never offered here.
//
// A node needs one free seat of its role on the wallet that registers it:
// Worker 1,000 RTM, Suit 10,000 RTM, bought once with `seat_buy`.
// The node checks the seat at registration (`logic/validator_rules.rs`).

export type JoinRole = 'worker' | 'suit';

export interface RoleInfo {
  id: JoinRole;
  /** Spelling the node expects in register_validator. */
  label: 'Worker' | 'Suit';
  /** Price of one seat of this role, whole RTM. */
  seatPriceRtm: number;
  desc: string;
  color: string;
}

export const ROLES: RoleInfo[] = [
  {
    id: 'worker',
    label: 'Worker',
    seatPriceRtm: 1000,
    desc: 'Validate transactions before they become final or rejected. Workers independently check that each transaction is legitimate, correctly formed, and safe to execute. Most accessible role.',
    color: '#34d399',
  },
  {
    id: 'suit',
    label: 'Suit',
    seatPriceRtm: 10000,
    desc: "Coordinate block finality, verify deterministic Keeper consensus, and synchronise the network on each block's verdict.",
    color: '#a78bfa',
  },
];

export function roleInfo(id: string | null | undefined): RoleInfo {
  return ROLES.find(r => r.id === (id || '').toLowerCase()) ?? ROLES[0];
}

/** Roughly what the seat purchase and registration gas cost (weight 2 about 0.05 RTM each); kept as headroom. */
export const GAS_HEADROOM_RTM = 1;
