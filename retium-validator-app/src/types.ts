// Validator app types

// Multi-validator config (new)

export interface ValidatorEntry {
  wallet_id: string;
  public_key_hex: string;
  role: string;
  port: number;
  setup_complete: boolean;
}

export interface AppConfig {
  validators: ValidatorEntry[];
  active_validator_id: string | null;
  wizard_validator_id: string | null;
  wizard_step: number | null;
}

// Legacy single-validator config (kept for migration compat)

export interface ValidatorConfig {
  role: string | null;
  port: number | null;
  wallet_id: string | null;
  public_key_hex: string | null;
  setup_complete: boolean;
  wizard_step: number | null;
}

// Shared types

export interface KeypairResult {
  wallet_id: string;
  public_key_hex: string;
  /** Only present right after generation: shown once for backup, never stored. */
  secret_hex?: string;
}

export interface NodeStatus {
  running: boolean;
  pid: number | null;
  uptime_secs: number | null;
  validator_id: string | null;
  role: string | null;
  port: number | null;
}

/** The node signs itself up on start and off on a clean stop; this is
 *  its state as its own log says (`get_duty_state`). */
export interface DutyView {
  state: 'Off' | 'Waiting' | 'Ready' | 'Down' | 'Port closed' | 'Binary refused' | 'Refused' | 'No connection' | 'Connection blocked';
  endpoint: string | null;
}

export const dutyColor = (state: DutyView['state']): string => {
  switch (state) {
    case 'Ready': return '#4ade80';
    case 'Waiting': return '#facc15';
    case 'Port closed':
    case 'Binary refused':
    case 'Refused':
    case 'No connection':
    case 'Connection blocked': return '#f87171';
    default: return '#9ca3af';
  }
};

export interface AllNodeStatuses {
  statuses: NodeStatus[];
  running_count: number;
  total_count: number;
}

export interface RewardEvent {
  event_id: string;
  block_id: number;
  tick: number;
  recipient: string;
  reward_type: string;
  amount: string;
  amount_rtm: string;
  timestamp: number;
  timestamp_readable: string;
  tx_validations: number | null;
  tx_ids: string[] | null;
}

export interface WalletRewardsResponse {
  wallet_id: string;
  rewards: RewardEvent[];
  count: number;
  total_count: number;
  limit: number;
  offset: number;
}

export type WizardStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;
