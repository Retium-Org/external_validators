import { useState, useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useValidator } from '../../context/ValidatorContext';
import { dutyColor } from '../../types';
import type { DutyView, NodeStatus, ValidatorEntry } from '../../types';

export default function StartNode() {
  const { config, walletId, publicKeyHex, addValidatorEntry, updateConfig, setWizardStep } = useValidator();
  const [nodeStatus, setNodeStatus] = useState<NodeStatus>({ running: false, pid: null, uptime_secs: null, validator_id: null, role: null, port: null });
  const [logs, setLogs] = useState<string[]>([]);
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [crashLog, setCrashLog] = useState<string[]>([]);
  const [duty, setDuty] = useState<DutyView>({ state: 'Off', endpoint: null });
  const logRef = useRef<HTMLDivElement>(null);
  const pollRef = useRef<number | null>(null);

  // Get role/port from sessionStorage (set by RolePicker)
  const role = sessionStorage.getItem('wizard_role') || 'worker';
  const port = parseInt(sessionStorage.getItem('wizard_port') || '9500');

  // Poll node status + logs when running
  useEffect(() => {
    if (!nodeStatus.running) {
      if (launched) {
        invoke<string[]>('read_node_crash_log', { validatorId: walletId }).then(setCrashLog).catch(() => {});
      }
      return;
    }

    const poll = async () => {
      try {
        const status = await invoke<NodeStatus>('get_node_status', { validatorId: walletId });
        setNodeStatus(status);

        setDuty(await invoke<DutyView>('get_duty_state', { validatorId: walletId }));
        if (status.running) {
          const tail = await invoke<string[]>('read_log_tail', { nLines: 30, validatorId: walletId });
          setLogs(tail);
        } else if (launched) {
          const crash = await invoke<string[]>('read_node_crash_log', { validatorId: walletId });
          setCrashLog(crash);
        }
      } catch {
        // ignore polling errors
      }
    };

    pollRef.current = window.setInterval(poll, 2000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [nodeStatus.running, launched, walletId]);

  // Auto-scroll log viewer
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs]);

  const handleLaunch = async () => {
    setLaunching(true);
    setError(null);
    try {
      await invoke('start_node', { role, port, validatorId: walletId });
      setLaunched(true);
      setNodeStatus({ running: true, pid: null, uptime_secs: 0, validator_id: walletId, role: null, port: null });

      setTimeout(async () => {
        const status = await invoke<NodeStatus>('get_node_status', { validatorId: walletId });
        setNodeStatus(status);
      }, 1000);
    } catch (err) {
      setError(String(err));
    } finally {
      setLaunching(false);
    }
  };

  const handleFinish = async () => {
    if (!walletId || !publicKeyHex) return;

    // Add the validator entry to config with setup_complete=true
    const entry: ValidatorEntry = {
      wallet_id: walletId,
      public_key_hex: publicKeyHex,
      role,
      port,
      setup_complete: true,
    };

    try {
      await addValidatorEntry(entry);
    } catch {
      // Entry might already exist: just mark it complete
      const updatedConfig = { ...config };
      const existing = updatedConfig.validators.find(v => v.wallet_id === walletId);
      if (existing) {
        existing.setup_complete = true;
        await updateConfig(updatedConfig);
      }
    }
  };

  // Pre-flight checklist
  const checks = [
    { label: 'Role selected', ok: !!role },
    { label: 'Identity generated', ok: !!walletId },
    { label: 'Port configured', ok: !!port },
  ];

  return (
    <div>
      <h2 style={{ color: '#4ade80', marginBottom: '8px' }}>Launch Your Node</h2>
      <p style={{ color: '#6b7280', marginBottom: '20px', fontSize: '14px' }}>
        Everything is ready. Launch your validator node.
      </p>

      {/* Pre-flight checklist */}
      <div style={{
        padding: '16px',
        backgroundColor: '#0a0a0a',
        borderRadius: '8px',
        border: '1px solid #374151',
        marginBottom: '20px',
      }}>
        <div style={{ color: '#9ca3af', fontSize: '12px', marginBottom: '10px' }}>PRE-FLIGHT CHECKLIST</div>
        {checks.map(({ label, ok }, i) => (
          <div key={i} style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '6px 0',
            color: ok ? '#4ade80' : '#f87171',
            fontSize: '14px',
          }}>
            <span>{ok ? '[OK]' : '[--]'}</span>
            <span>{label}</span>
          </div>
        ))}
      </div>

      {/* Launch / Status */}
      {!nodeStatus.running ? (
        <button
          onClick={handleLaunch}
          disabled={launching}
          style={{
            width: '100%',
            padding: '16px',
            backgroundColor: launching ? '#374151' : '#059669',
            border: 'none',
            borderRadius: '8px',
            color: '#fff',
            fontSize: '16px',
            fontWeight: 'bold',
            cursor: launching ? 'wait' : 'pointer',
            fontFamily: 'Courier New, monospace',
            marginBottom: '16px',
          }}
        >
          {launching ? 'Launching...' : 'Launch Node'}
        </button>
      ) : (
        <div style={{
          padding: '12px 16px',
          backgroundColor: '#065f46',
          borderRadius: '6px',
          color: '#4ade80',
          marginBottom: '16px',
          fontSize: '14px',
          display: 'flex',
          justifyContent: 'space-between',
        }}>
          <span>Node Running (PID: {nodeStatus.pid})</span>
          <span style={{ color: dutyColor(duty.state) }}>
            {duty.state}{duty.endpoint ? ` ${duty.endpoint}` : ''}
          </span>
          <span>Uptime: {nodeStatus.uptime_secs}s</span>
        </div>
      )}

      {launched && !nodeStatus.running && !error && (
        <div style={{ marginBottom: '16px' }}>
          <div style={{
            padding: '12px',
            backgroundColor: '#78350f',
            borderRadius: '6px',
            color: '#fbbf24',
            fontSize: '13px',
            marginBottom: crashLog.length > 0 ? '8px' : '0',
          }}>
            Node stopped. You can restart it from the Dashboard after finishing setup.
          </div>
          {crashLog.length > 0 && crashLog[0] !== 'No crash log found' && (
            <div style={{
              maxHeight: '150px',
              overflow: 'auto',
              backgroundColor: '#0a0a0a',
              borderRadius: '6px',
              border: '1px solid #78350f',
              padding: '10px',
              fontFamily: 'Courier New, monospace',
              fontSize: '11px',
              color: '#fbbf24',
            }}>
              <div style={{ color: '#6b7280', marginBottom: '4px' }}>CRASH LOG:</div>
              {crashLog.map((line, i) => (
                <div key={i} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{line}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div style={{
          padding: '12px',
          backgroundColor: '#7f1d1d',
          borderRadius: '6px',
          color: '#fca5a5',
          marginBottom: '16px',
          fontSize: '13px',
        }}>
          {error}
        </div>
      )}

      {/* Log viewer */}
      {logs.length > 0 && (
        <div
          ref={logRef}
          style={{
            maxHeight: '200px',
            overflow: 'auto',
            backgroundColor: '#0a0a0a',
            borderRadius: '6px',
            border: '1px solid #1f2937',
            padding: '10px',
            marginBottom: '20px',
            fontFamily: 'Courier New, monospace',
            fontSize: '11px',
            color: '#9ca3af',
          }}
        >
          {logs.map((line, i) => (
            <div key={i} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{line}</div>
          ))}
        </div>
      )}

      {/* Navigation */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          onClick={() => setWizardStep(6)}
          style={{
            padding: '12px 24px',
            backgroundColor: '#1f2937',
            border: 'none',
            borderRadius: '6px',
            color: '#9ca3af',
            cursor: 'pointer',
            fontFamily: 'Courier New, monospace',
          }}
        >
          Back
        </button>
        <button
          onClick={handleFinish}
          disabled={!walletId}
          style={{
            flex: 1,
            padding: '12px 24px',
            backgroundColor: walletId ? '#059669' : '#374151',
            border: 'none',
            borderRadius: '6px',
            color: '#fff',
            fontWeight: 'bold',
            cursor: walletId ? 'pointer' : 'not-allowed',
            fontFamily: 'Courier New, monospace',
          }}
        >
          Finish Setup
        </button>
      </div>
    </div>
  );
}
