import { useState, useEffect } from 'react';
import { useValidator } from '../../context/ValidatorContext';
import { getMyIp, signAndSend, waitForHardFinal } from '../../api/rpc';
import { roleInfo } from '../../roles';

export default function Register() {
  const { walletId, setWizardStep } = useValidator();
  const [endpoint, setEndpoint] = useState('');
  const [detectingIp, setDetectingIp] = useState(false);
  const [status, setStatus] = useState<'idle' | 'signing' | 'confirming' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [txId, setTxId] = useState<string | null>(null);

  const info = roleInfo(sessionStorage.getItem('wizard_role'));
  const port = parseInt(sessionStorage.getItem('wizard_port') || '9500');

  // Auto-detect IP on mount
  useEffect(() => {
    detectIp();
  }, []);

  const detectIp = async () => {
    setDetectingIp(true);
    try {
      const ip = await getMyIp();
      setEndpoint(ip.includes(':') ? `YOUR_IP:${port}` : `${ip}:${port}`);
    } catch {
      setEndpoint(`YOUR_IP:${port}`);
    } finally {
      setDetectingIp(false);
    }
  };

  const handleRegister = async () => {
    if (!walletId || !endpoint) return;
    setError(null);
    setStatus('signing');

    try {
      // The signing tool builds the node's key tree the first time (about a minute).
      const result = await signAndSend(walletId, { action: 'register', role: info.label, endpoint });
      setTxId(result.tx_id);

      // The node's messages are only accepted once the registration is final.
      setStatus('confirming');
      await waitForHardFinal(result.tx_id);
      setStatus('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('error');
    }
  };

  return (
    <div>
      <h2 style={{ color: '#4ade80', marginBottom: '8px' }}>Register on Network</h2>
      <p style={{ color: '#6b7280', marginBottom: '20px', fontSize: '14px' }}>
        Register your validator with the Retium network.
      </p>

      {/* Registration info */}
      <div style={{
        padding: '16px',
        backgroundColor: '#0a0a0a',
        borderRadius: '8px',
        border: '1px solid #374151',
        marginBottom: '20px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
          <span style={{ color: '#6b7280' }}>Role</span>
          <span style={{ color: '#fff' }}>{info.label}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#6b7280' }}>Wallet</span>
          <span style={{ color: '#9ca3af', fontFamily: 'monospace', fontSize: '12px' }}>{walletId}</span>
        </div>
      </div>

      {/* Endpoint input */}
      <div style={{ marginBottom: '20px' }}>
        <label style={{ color: '#9ca3af', fontSize: '13px', display: 'block', marginBottom: '6px' }}>
          Your Public Endpoint (IP:Port)
        </label>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="text"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder="203.0.113.1:9500"
            style={{
              flex: 1,
              padding: '10px 14px',
              backgroundColor: '#0a0a0a',
              border: '1px solid #374151',
              borderRadius: '6px',
              color: '#fff',
              fontFamily: 'Courier New, monospace',
              fontSize: '14px',
            }}
          />
          <button
            onClick={detectIp}
            disabled={detectingIp}
            style={{
              padding: '10px 16px',
              backgroundColor: '#1f2937',
              border: '1px solid #374151',
              borderRadius: '6px',
              color: '#9ca3af',
              cursor: 'pointer',
              fontFamily: 'Courier New, monospace',
              fontSize: '13px',
              whiteSpace: 'nowrap',
            }}
          >
            {detectingIp ? '...' : 'Detect IP'}
          </button>
        </div>
        <p style={{ color: '#6b7280', fontSize: '12px', marginTop: '4px' }}>
          This must be reachable from the internet. If behind NAT, set up port forwarding first.
        </p>
      </div>

      {/* Status messages */}
      {status === 'signing' && (
        <div style={{ padding: '12px', backgroundColor: '#1e3a5f', borderRadius: '6px', color: '#93c5fd', marginBottom: '16px', fontSize: '13px' }}>
          Signing registration (about a minute the first time)...
        </div>
      )}
      {status === 'confirming' && (
        <div style={{ padding: '12px', backgroundColor: '#1e3a5f', borderRadius: '6px', color: '#93c5fd', marginBottom: '16px', fontSize: '13px' }}>
          Waiting for the network to finalise the registration (TX {txId})...
        </div>
      )}
      {status === 'done' && (
        <div style={{ padding: '12px', backgroundColor: '#065f46', borderRadius: '6px', color: '#4ade80', marginBottom: '16px', fontSize: '13px' }}>
          Registration confirmed. Your validator is now registered.
        </div>
      )}
      {error && (
        <div style={{ padding: '12px', backgroundColor: '#7f1d1d', borderRadius: '6px', color: '#fca5a5', marginBottom: '16px', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {/* Navigation */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          onClick={() => setWizardStep(5)}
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

        {status === 'done' ? (
          <button
            onClick={() => setWizardStep(7)}
            style={{
              flex: 1,
              padding: '12px 24px',
              backgroundColor: '#059669',
              border: 'none',
              borderRadius: '6px',
              color: '#fff',
              fontWeight: 'bold',
              cursor: 'pointer',
              fontFamily: 'Courier New, monospace',
            }}
          >
            Next
          </button>
        ) : (
          <button
            onClick={handleRegister}
            disabled={!endpoint || status === 'signing' || status === 'confirming'}
            style={{
              flex: 1,
              padding: '12px 24px',
              backgroundColor: endpoint && (status === 'idle' || status === 'error') ? '#059669' : '#374151',
              border: 'none',
              borderRadius: '6px',
              color: '#fff',
              fontWeight: 'bold',
              cursor: endpoint && (status === 'idle' || status === 'error') ? 'pointer' : 'not-allowed',
              fontFamily: 'Courier New, monospace',
            }}
          >
            Sign & Register
          </button>
        )}
      </div>
    </div>
  );
}
