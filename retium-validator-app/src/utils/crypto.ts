// Utility functions copied from Explorer: only pure helpers used here.
// Signing is done by the pack's retium_sign.exe, run from the Rust side.

/**
 * Convert atomic units string to human-readable RTM amount.
 * "1500000000000000000" -> "1.5"
 */
export function fromAtomicUnits(atomicStr: string, decimals = 18): string {
  if (!atomicStr || atomicStr === '0') return '0';

  const padded = atomicStr.padStart(decimals + 1, '0');
  const whole = padded.slice(0, padded.length - decimals) || '0';
  const fraction = padded.slice(padded.length - decimals).replace(/0+$/, '');

  return fraction ? `${whole}.${fraction}` : whole;
}

/**
 * Format uptime seconds to human-readable string
 */
export function formatUptime(secs: number): string {
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ${secs % 60}s`;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return `${h}h ${m}m`;
}
