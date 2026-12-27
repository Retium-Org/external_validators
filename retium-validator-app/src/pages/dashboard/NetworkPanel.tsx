import { useState, useEffect } from 'react';
import { getNetworkHealth } from '../../api/rpc';
import type { NetworkHealth } from '../../api/rpc';

// The per-validator status list (with peer addresses) is not published on the
// public front; the full validator list lives on the Retium explorer.

export default function NetworkPanel() {
  const [health, setHealth] = useState<NetworkHealth | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setHealth(await getNetworkHealth());
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to reach the Retium network.');
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 10000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div>
      {health && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: '12px',
          marginBottom: '20px',
        }}>
          <StatCard title="Network" value={health.status.toUpperCase()} color={health.status === 'ok' ? '#4ade80' : '#facc15'} />
          <StatCard title="Current Tick" value={health.tick.toString()} color="#4ade80" />
          <StatCard title="Version" value={health.version} color="#60a5fa" />
        </div>
      )}

      <div style={{
        padding: '14px',
        backgroundColor: '#0a0a0a',
        borderRadius: '8px',
        border: '1px solid #374151',
        color: '#9ca3af',
        fontSize: '13px',
      }}>
        The full validator list, blocks and rewards are on the Retium explorer.
      </div>

      {error && (
        <div style={{
          padding: '12px',
          backgroundColor: '#7f1d1d',
          borderRadius: '6px',
          color: '#fca5a5',
          marginTop: '16px',
          fontSize: '13px',
        }}>
          {error}
        </div>
      )}
    </div>
  );
}

function StatCard({ title, value, color }: { title: string; value: string; color: string }) {
  return (
    <div style={{
      backgroundColor: '#0a0a0a',
      borderRadius: '8px',
      padding: '14px',
      border: '1px solid #374151',
    }}>
      <div style={{ color: '#6b7280', fontSize: '11px', marginBottom: '4px' }}>{title}</div>
      <div style={{ fontSize: '24px', fontWeight: 'bold', color }}>{value}</div>
    </div>
  );
}
