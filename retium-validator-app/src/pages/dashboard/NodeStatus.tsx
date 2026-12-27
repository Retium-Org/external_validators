import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useValidator } from '../../context/ValidatorContext';
import { getMyIp, getNetworkHealth, signAndSend, waitForHardFinal } from '../../api/rpc';
import { roleInfo } from '../../roles';
import type { NetworkHealth } from '../../api/rpc';
import { formatUptime } from '../../utils/crypto';
import { dutyColor } from '../../types';
import type { DutyView, NodeStatus } from '../../types';

export default function NodeStatusPanel() {
  const { activeValidator } = useValidator();
  const [nodeStatus, setNodeStatus] = useState<NodeStatus>({ running: false, pid: null, uptime_secs: null, validator_id: null, role: null, port: null });
  const [health, setHealth] = useState<NetworkHealth | null>(null);
  const [duty, setDuty] = useState<DutyView>({ state: 'Off', endpoint: null });
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Re-register: the node's address on the chain is replaced (a changed IP).
  const [reregOpen, setReregOpen] = useState(false);
  const [reregEndpoint, setReregEndpoint] = useState('');
  const [reregStatus, setReregStatus] = useState<'idle' | 'signing' | 'confirming' | 'done' | 'error'>('idle');
  const [reregError, setReregError] = useState<string | null>(null);

  const validatorId = activeValidator?.wallet_id || null;
  const role = activeValidator?.role || 'worker';
  const port = activeValidator?.port || 9500;

  useEffect(() => {
    if (!validatorId) return;

    const poll = async () => {
      try {
        const status = await invoke<NodeStatus>('get_node_status', { validatorId });
        setNodeStatus(status);
        setDuty(await invoke<DutyView>('get_duty_state', { validatorId }));

        if (status.running) {
          try {
            const h = await getNetworkHealth();
            setHealth(h);
            setError(null);
          } catch {
            setHealth(null);
          }
        }
      } catch (err) {
        setError(String(err));
      }
    };

    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [validatorId]);

  // Sign off = a clean stop: the node signs itself off, then exits.
  const handleStop = async () => {
    setStopping(true);
    try {
      await invoke('stop_node', { validatorId });
      setNodeStatus({ running: false, pid: null, uptime_secs: null, validator_id: validatorId, role: null, port: null });
      setDuty({ state: 'Off', endpoint: null });
      setHealth(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setStopping(false);
    }
  };

  const handleRestart = async () => {
    try {
      await invoke('restart_node', { role, port, validatorId });
      setNodeStatus({ running: true, pid: null, uptime_secs: 0, validator_id: validatorId, role: null, port: null });
    } catch (err) {
      setError(String(err));
    }
  };

  const openRereg = async () => {
    setReregOpen(true);
    setReregStatus('idle');
    setReregError(null);
    try {
      // Nodes are reached over IPv4. An IPv6 answer is left for the user to fill in.
      const ip = await getMyIp();
      setReregEndpoint(ip.includes(':') ? '' : `${ip}:${port}`);
    } catch {
      setReregEndpoint('');
    }
  };

  const handleRereg = async () => {
    if (!validatorId || !reregEndpoint) return;
    setReregError(null);
    setReregStatus('signing');
    try {
      // The chain keeps one address per live registration, so the node leaves
      // first and registers again with the new address. The seat stays.
      try {
        const left = await signAndSend(validatorId, { action: 'deregister' });
        setReregStatus('confirming');
        await waitForHardFinal(left.tx_id);
      } catch (err) {
        // Already left (an earlier try got this far) is not a failure.
        const msg = err instanceof Error ? err.message : String(err);
        if (!/pending exit|not registered|not a registered/i.test(msg)) throw err;
      }
      setReregStatus('signing');
      const result = await signAndSend(validatorId, { action: 'register', role: roleInfo(role).label, endpoint: reregEndpoint.trim() });
      setReregStatus('confirming');
      await waitForHardFinal(result.tx_id);
      // A running node signs up again from a clean start with the new address.
      if (nodeStatus.running) await invoke('restart_node', { role, port, validatorId });
      setReregStatus('done');
    } catch (err) {
      setReregError(err instanceof Error ? err.message : String(err));
      setReregStatus('error');
    }
  };

  const handleStart = async () => {
    try {
      await invoke('start_node', { role, port, validatorId });
      setNodeStatus({ running: true, pid: null, uptime_secs: 0, validator_id: validatorId, role: null, port: null });
    } catch (err) {
      setError(String(err));
    }
  };

  if (!activeValidator) {
    return <div style={{ color: '#6b7280', padding: '20px' }}>Select a validator from the sidebar.</div>;
  }

  return (
    <div>
      {/* Status card */}
      <div style={{
        backgroundColor: '#0a0a0a',
        borderRadius: '8px',
        padding: '20px',
        border: `1px solid ${nodeStatus.running ? '#065f46' : '#7f1d1d'}`,
        marginBottom: '20px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <div style={{
              fontSize: '20px',
              fontWeight: 'bold',
              color: nodeStatus.running ? '#4ade80' : '#f87171',
            }}>
              {nodeStatus.running ? 'ONLINE' : 'OFFLINE'}
            </div>
            {nodeStatus.pid && (
              <div style={{ color: '#6b7280', fontSize: '12px', marginTop: '4px' }}>
                PID: {nodeStatus.pid}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={openRereg} disabled={stopping || reregOpen} style={btnStyle('#1f2937')}>Re-register</button>
            {nodeStatus.running ? (
              <>
                <button onClick={handleRestart} disabled={stopping} style={btnStyle('#1f2937')}>Restart</button>
                <button onClick={handleStop} disabled={stopping} style={btnStyle('#7f1d1d')}>
                  {stopping ? 'Signing off...' : 'Sign off'}
                </button>
              </>
            ) : (
              <button onClick={handleStart} style={btnStyle('#059669')}>Start Node</button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap' }}>
          <Stat label="DUTY" value={duty.state} color={dutyColor(duty.state)} />
          {duty.endpoint && <Stat label="ENDPOINT" value={duty.endpoint} color={dutyColor(duty.state)} />}
          <Stat label="UPTIME" value={nodeStatus.uptime_secs != null ? formatUptime(nodeStatus.uptime_secs) : '-'} />
          <Stat label="ROLE" value={role} />
          <Stat label="PORT" value={port.toString()} />
          {health && (
            <>
              <Stat label="NETWORK TICK" value={health.tick.toString()} color="#4ade80" />
              <Stat label="NETWORK" value={health.status.toUpperCase()} color={health.status === 'ok' ? '#4ade80' : '#facc15'} />
              <Stat label="NETWORK VERSION" value={health.version} color="#60a5fa" />
            </>
          )}
        </div>
      </div>

      {reregOpen && (
        <div style={{
          backgroundColor: '#0a0a0a',
          borderRadius: '8px',
          padding: '16px',
          border: '1px solid #374151',
          marginBottom: '20px',
        }}>
          <div style={{ color: '#9ca3af', fontSize: '13px', marginBottom: '8px' }}>New address (IP:Port)</div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              value={reregEndpoint}
              onChange={(e) => setReregEndpoint(e.target.value)}
              placeholder="203.0.113.1:9500"
              disabled={reregStatus === 'signing' || reregStatus === 'confirming'}
              style={{
                flex: 1,
                padding: '8px 12px',
                backgroundColor: '#0a0a0a',
                border: '1px solid #374151',
                borderRadius: '6px',
                color: '#fff',
                fontFamily: 'Courier New, monospace',
                fontSize: '14px',
              }}
            />
            {reregStatus === 'done' ? (
              <button onClick={() => setReregOpen(false)} style={btnStyle('#059669')}>Close</button>
            ) : (
              <>
                <button
                  onClick={handleRereg}
                  disabled={!reregEndpoint || reregStatus === 'signing' || reregStatus === 'confirming'}
                  style={btnStyle(reregEndpoint && (reregStatus === 'idle' || reregStatus === 'error') ? '#059669' : '#374151')}
                >
                  Sign & Re-register
                </button>
                <button
                  onClick={() => setReregOpen(false)}
                  disabled={reregStatus === 'signing' || reregStatus === 'confirming'}
                  style={btnStyle('#1f2937')}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
          {reregStatus !== 'idle' && (
            <div style={{ color: reregStatus === 'error' ? '#fca5a5' : reregStatus === 'done' ? '#4ade80' : '#93c5fd', fontSize: '13px', marginTop: '10px' }}>
              {reregStatus === 'signing' && 'Signing...'}
              {reregStatus === 'confirming' && 'Waiting for the network...'}
              {reregStatus === 'done' && 'Registered'}
              {reregStatus === 'error' && reregError}
            </div>
          )}
        </div>
      )}

      {!nodeStatus.running && (
        <div style={{
          padding: '14px 16px',
          backgroundColor: '#1e3a5f20',
          borderRadius: '6px',
          border: '1px solid #1e3a5f',
          color: '#93c5fd',
          fontSize: '14px',
        }}>
          Your node is not running. Click "Start Node" to resume validation.
        </div>
      )}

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

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div style={{ color: '#6b7280', fontSize: '11px', marginBottom: '4px' }}>{label}</div>
      <div style={{ color: color || '#d1d5db', fontSize: '18px', fontWeight: 'bold', textTransform: 'capitalize' }}>
        {value}
      </div>
    </div>
  );
}

function btnStyle(bg: string): React.CSSProperties {
  return {
    padding: '8px 16px',
    backgroundColor: bg,
    border: 'none',
    borderRadius: '6px',
    color: '#fff',
    cursor: 'pointer',
    fontFamily: 'Courier New, monospace',
    fontSize: '13px',
  };
}
