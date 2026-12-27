import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useValidator } from '../../context/ValidatorContext';
import NodeStatusPanel from './NodeStatus';
import EarningsPanel from './EarningsPanel';
import NetworkPanel from './NetworkPanel';
import LogViewer from './LogViewer';
import type { NodeStatus } from '../../types';

type Tab = 'status' | 'earnings' | 'network' | 'logs';

const getRoleColor = (role: string) => {
  switch (role.toLowerCase()) {
    case 'suit': return '#a78bfa';
    case 'worker': return '#34d399';
    default: return '#9ca3af';
  }
};

export default function DashboardShell() {
  const { config, activeValidator, walletId, selectValidator, startAddingValidator, removeValidator } = useValidator();
  const [activeTab, setActiveTab] = useState<Tab>('status');
  const [validatorStatuses, setValidatorStatuses] = useState<Record<string, boolean>>({});
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  // Poll status of all validators
  useEffect(() => {
    const poll = async () => {
      const statuses: Record<string, boolean> = {};
      for (const v of config.validators) {
        try {
          const status = await invoke<NodeStatus>('get_node_status', { validatorId: v.wallet_id });
          statuses[v.wallet_id] = status.running;
        } catch {
          statuses[v.wallet_id] = false;
        }
      }
      setValidatorStatuses(statuses);
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [config.validators]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'status', label: 'Node Status' },
    { id: 'earnings', label: 'Earnings' },
    { id: 'network', label: 'Network' },
    { id: 'logs', label: 'Logs' },
  ];

  const handleStartAll = async () => {
    try {
      await invoke('start_all_nodes');
    } catch (err) {
      console.error('Failed to start all:', err);
    }
  };

  const handleStopAll = async () => {
    try {
      await invoke('stop_all_nodes');
    } catch (err) {
      console.error('Failed to stop all:', err);
    }
  };

  const handleRemove = async (walletId: string) => {
    // Stop node first if running
    try {
      await invoke('stop_node', { validatorId: walletId });
    } catch { /* may not be running */ }
    await removeValidator(walletId);
    setConfirmRemove(null);
  };

  const runningCount = Object.values(validatorStatuses).filter(Boolean).length;

  return (
    <div style={{ minHeight: '100vh', display: 'flex' }}>
      {/* Left Sidebar: Validator List */}
      <div style={{
        width: '260px',
        borderRight: '1px solid #1f2937',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
      }}>
        {/* Sidebar Header */}
        <div style={{
          padding: '14px 16px',
          borderBottom: '1px solid #1f2937',
        }}>
          <div style={{ color: '#4ade80', fontSize: '16px', fontWeight: 'bold', marginBottom: '8px' }}>
            Retium Validators
          </div>
          <div style={{ color: '#6b7280', fontSize: '11px' }}>
            {config.validators.length} validator{config.validators.length !== 1 ? 's' : ''} | {runningCount} running
          </div>
        </div>

        {/* Validator List */}
        <div style={{ flex: 1, overflow: 'auto', padding: '8px' }}>
          {config.validators.map((v) => {
            const isActive = v.wallet_id === (config.active_validator_id || config.validators[0]?.wallet_id);
            const isRunning = validatorStatuses[v.wallet_id] || false;

            return (
              <div
                key={v.wallet_id}
                onClick={() => selectValidator(v.wallet_id)}
                style={{
                  padding: '10px 12px',
                  marginBottom: '4px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  backgroundColor: isActive ? '#1f2937' : 'transparent',
                  border: isActive ? '1px solid #374151' : '1px solid transparent',
                  position: 'relative',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  {/* Status dot */}
                  <div style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: isRunning ? '#4ade80' : '#6b7280',
                    flexShrink: 0,
                  }} />
                  {/* Role badge */}
                  <span style={{
                    padding: '2px 6px',
                    backgroundColor: `${getRoleColor(v.role)}22`,
                    color: getRoleColor(v.role),
                    borderRadius: '3px',
                    fontSize: '11px',
                    textTransform: 'capitalize',
                  }}>
                    {v.role}
                  </span>
                  <span style={{ color: '#6b7280', fontSize: '11px' }}>:{v.port}</span>
                </div>
                <div style={{
                  color: '#9ca3af',
                  fontFamily: 'monospace',
                  fontSize: '10px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}>
                  {v.wallet_id}
                </div>

                {/* Remove button (only show on hover/active) */}
                {isActive && (
                  <button
                    onClick={(e) => { e.stopPropagation(); setConfirmRemove(v.wallet_id); }}
                    style={{
                      position: 'absolute',
                      top: '6px',
                      right: '6px',
                      background: 'none',
                      border: 'none',
                      color: '#6b7280',
                      cursor: 'pointer',
                      fontSize: '14px',
                      padding: '2px 4px',
                    }}
                    title="Remove validator"
                  >
                    x
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Remove confirmation dialog */}
        {confirmRemove && (
          <div style={{
            padding: '12px',
            margin: '8px',
            backgroundColor: '#7f1d1d',
            borderRadius: '6px',
            fontSize: '12px',
          }}>
            <div style={{ color: '#fca5a5', marginBottom: '8px' }}>
              Remove this validator?
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={() => handleRemove(confirmRemove)}
                style={{
                  flex: 1, padding: '6px', backgroundColor: '#dc2626', border: 'none',
                  borderRadius: '4px', color: '#fff', cursor: 'pointer', fontSize: '11px',
                }}
              >
                Remove
              </button>
              <button
                onClick={() => setConfirmRemove(null)}
                style={{
                  flex: 1, padding: '6px', backgroundColor: '#374151', border: 'none',
                  borderRadius: '4px', color: '#9ca3af', cursor: 'pointer', fontSize: '11px',
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Sidebar Footer: Actions */}
        <div style={{
          padding: '12px',
          borderTop: '1px solid #1f2937',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}>
          <button
            onClick={startAddingValidator}
            style={{
              width: '100%',
              padding: '8px',
              backgroundColor: '#059669',
              border: 'none',
              borderRadius: '6px',
              color: '#fff',
              cursor: 'pointer',
              fontFamily: 'Courier New, monospace',
              fontSize: '12px',
              fontWeight: 'bold',
            }}
          >
            + Add Validator
          </button>
          {config.validators.length > 0 && (
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                onClick={handleStartAll}
                style={{
                  flex: 1, padding: '6px', backgroundColor: '#1f2937', border: '1px solid #374151',
                  borderRadius: '4px', color: '#4ade80', cursor: 'pointer', fontSize: '11px',
                  fontFamily: 'Courier New, monospace',
                }}
              >
                Start All
              </button>
              <button
                onClick={handleStopAll}
                style={{
                  flex: 1, padding: '6px', backgroundColor: '#1f2937', border: '1px solid #374151',
                  borderRadius: '4px', color: '#f87171', cursor: 'pointer', fontSize: '11px',
                  fontFamily: 'Courier New, monospace',
                }}
              >
                Stop All
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <div style={{
          padding: '14px 24px',
          borderBottom: '1px solid #1f2937',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <div style={{ color: '#4ade80', fontSize: '18px', fontWeight: 'bold' }}>
            Retium Validator
          </div>
          {activeValidator && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <span style={{
                padding: '4px 10px',
                backgroundColor: `${getRoleColor(activeValidator.role)}22`,
                color: getRoleColor(activeValidator.role),
                borderRadius: '4px',
                fontSize: '12px',
                textTransform: 'capitalize',
              }}>
                {activeValidator.role}
              </span>
              <span style={{ color: '#6b7280', fontFamily: 'monospace', fontSize: '12px' }}>
                {walletId}
              </span>
            </div>
          )}
        </div>

        {/* Tab bar */}
        <div style={{
          display: 'flex',
          gap: '4px',
          padding: '8px 24px',
          borderBottom: '1px solid #111',
        }}>
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              style={{
                padding: '10px 20px',
                backgroundColor: activeTab === id ? '#374151' : 'transparent',
                border: activeTab === id ? '1px solid #4ade80' : '1px solid transparent',
                borderRadius: '4px',
                color: activeTab === id ? '#4ade80' : '#6b7280',
                cursor: 'pointer',
                fontFamily: 'Courier New, monospace',
                fontSize: '13px',
                fontWeight: activeTab === id ? 'bold' : 'normal',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div style={{ flex: 1, padding: '20px 24px', overflow: 'auto' }}>
          {config.validators.length === 0 ? (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              color: '#6b7280',
              fontSize: '16px',
              gap: '16px',
            }}>
              <div>No validators configured yet.</div>
              <button
                onClick={startAddingValidator}
                style={{
                  padding: '12px 24px',
                  backgroundColor: '#059669',
                  border: 'none',
                  borderRadius: '6px',
                  color: '#fff',
                  cursor: 'pointer',
                  fontFamily: 'Courier New, monospace',
                  fontSize: '14px',
                  fontWeight: 'bold',
                }}
              >
                Add Your First Validator
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'status' && <NodeStatusPanel />}
              {activeTab === 'earnings' && <EarningsPanel />}
              {activeTab === 'network' && <NetworkPanel />}
              {activeTab === 'logs' && <LogViewer />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
