import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useValidator } from '../../context/ValidatorContext';

export default function Welcome() {
  const { setWizardStep } = useValidator();
  const [checking, setChecking] = useState(false);
  const [connected, setConnected] = useState<boolean | null>(null);

  const handleStart = async () => {
    setChecking(true);
    try {
      const ok = await invoke<boolean>('check_network_connectivity');
      setConnected(ok);
      if (ok) {
        setTimeout(() => setWizardStep(2), 500);
      }
    } catch {
      setConnected(false);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div>
      <h2 style={{ color: '#4ade80', marginBottom: '16px', fontSize: '24px' }}>
        Welcome to Retium
      </h2>

      <p style={{ color: '#d1d5db', lineHeight: '1.6', marginBottom: '20px' }}>
        This wizard will guide you through becoming a Retium validator.
        You will:
      </p>

      <div style={{ marginBottom: '24px' }}>
        {[
          'Choose your role (Worker or Suit)',
          'Generate your validator identity (ed25519 keypair)',
          'Fund your wallet with RTM tokens',
          'Buy a seat for your role',
          'Register on the network',
          'Start your validator node',
        ].map((step, i) => (
          <div key={i} style={{
            padding: '10px 16px',
            marginBottom: '6px',
            backgroundColor: '#0a0a0a',
            borderRadius: '6px',
            border: '1px solid #1f2937',
            color: '#9ca3af',
            fontSize: '14px',
          }}>
            <span style={{ color: '#4ade80', marginRight: '10px' }}>{i + 1}.</span>
            {step}
          </div>
        ))}
      </div>

      {connected === false && (
        <div style={{
          padding: '12px 16px',
          backgroundColor: '#7f1d1d',
          borderRadius: '6px',
          color: '#fca5a5',
          marginBottom: '16px',
          fontSize: '14px',
        }}>
          Cannot reach the Retium network (rpc.retium.org). Check your internet connection and try again.
        </div>
      )}

      <button
        onClick={handleStart}
        disabled={checking}
        style={{
          padding: '14px 32px',
          backgroundColor: checking ? '#374151' : '#059669',
          border: 'none',
          borderRadius: '6px',
          color: '#fff',
          fontSize: '16px',
          fontWeight: 'bold',
          cursor: checking ? 'wait' : 'pointer',
          fontFamily: 'Courier New, monospace',
          width: '100%',
        }}
      >
        {checking ? 'Checking network...' : 'Get Started'}
      </button>
    </div>
  );
}
