import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useValidator } from '../../context/ValidatorContext';
import { ROLES } from '../../roles';

export default function RolePicker() {
  const { config, updateConfig, setWizardStep } = useValidator();
  const [selectedRole, setSelectedRole] = useState<string>('');
  const [port, setPort] = useState<string>('9500');

  // Auto-detect next available port
  useEffect(() => {
    invoke<number>('get_next_port').then(p => setPort(p.toString())).catch(() => {});
  }, []);

  // Show role distribution
  const roleCounts = config.validators.reduce((acc, v) => {
    acc[v.role] = (acc[v.role] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const handleNext = async () => {
    if (!selectedRole || !port) return;

    // Store the wizard state in config
    const updated = {
      ...config,
      wizard_step: 3,
    };
    await updateConfig(updated);
    // Store role/port temporarily: will be used when creating the entry at finish
    // We store them in a way the StartNode can read them
    sessionStorage.setItem('wizard_role', selectedRole);
    sessionStorage.setItem('wizard_port', port);
    setWizardStep(3);
  };

  return (
    <div>
      <h2 style={{ color: '#4ade80', marginBottom: '8px' }}>Choose Your Role</h2>
      <p style={{ color: '#6b7280', marginBottom: '20px', fontSize: '14px' }}>
        Select which type of validator you want to run.
      </p>

      {/* Current distribution */}
      {config.validators.length > 0 && (
        <div style={{
          padding: '10px 14px',
          backgroundColor: '#0a0a0a',
          borderRadius: '6px',
          border: '1px solid #374151',
          marginBottom: '16px',
          fontSize: '12px',
          color: '#6b7280',
          display: 'flex',
          gap: '16px',
        }}>
          <span>Current: </span>
          {ROLES.map(({ id, label }) => (
            <span key={id}>
              {label}s: <span style={{ color: '#d1d5db' }}>{roleCounts[id] || 0}</span>
            </span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '24px' }}>
        {ROLES.map(({ id, label, seatPriceRtm, desc, color }) => (
          <div
            key={id}
            onClick={() => setSelectedRole(id)}
            style={{
              padding: '16px',
              borderRadius: '8px',
              border: selectedRole === id ? `2px solid ${color}` : '2px solid #1f2937',
              backgroundColor: selectedRole === id ? '#111' : '#0a0a0a',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ color, fontWeight: 'bold', fontSize: '16px' }}>{label}</span>
              <span style={{
                padding: '4px 10px',
                backgroundColor: `${color}22`,
                color,
                borderRadius: '4px',
                fontSize: '12px',
              }}>
                Seat {seatPriceRtm.toLocaleString()} RTM
              </span>
            </div>
            <p style={{ color: '#9ca3af', fontSize: '13px', margin: 0 }}>{desc}</p>
          </div>
        ))}
      </div>

      {/* Port input */}
      <div style={{ marginBottom: '24px' }}>
        <label style={{ color: '#9ca3af', fontSize: '13px', display: 'block', marginBottom: '6px' }}>
          Node Port
        </label>
        <input
          type="number"
          value={port}
          onChange={(e) => setPort(e.target.value)}
          placeholder="9500"
          style={{
            width: '100%',
            padding: '10px 14px',
            backgroundColor: '#0a0a0a',
            border: '1px solid #374151',
            borderRadius: '6px',
            color: '#fff',
            fontFamily: 'Courier New, monospace',
            fontSize: '14px',
          }}
        />
        <p style={{ color: '#6b7280', fontSize: '12px', marginTop: '4px' }}>
          Auto-assigned next available port. Change if needed.
        </p>
      </div>

      {/* Navigation */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          onClick={() => setWizardStep(1)}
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
          onClick={handleNext}
          disabled={!selectedRole || !port}
          style={{
            flex: 1,
            padding: '12px 24px',
            backgroundColor: selectedRole && port ? '#059669' : '#374151',
            border: 'none',
            borderRadius: '6px',
            color: '#fff',
            fontWeight: 'bold',
            cursor: selectedRole && port ? 'pointer' : 'not-allowed',
            fontFamily: 'Courier New, monospace',
          }}
        >
          Next
        </button>
      </div>
    </div>
  );
}
