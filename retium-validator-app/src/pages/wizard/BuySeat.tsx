import { useState } from 'react';
import { useValidator } from '../../context/ValidatorContext';
import { freeSeats, getWalletInfo, signAndSend, waitForHardFinal } from '../../api/rpc';
import { roleInfo } from '../../roles';

export default function BuySeat() {
  const { walletId, setWizardStep } = useValidator();
  const [status, setStatus] = useState<'idle' | 'signing' | 'confirming' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [txId, setTxId] = useState<string | null>(null);

  const info = roleInfo(sessionStorage.getItem('wizard_role'));
  const price = info.seatPriceRtm.toLocaleString();

  const handleBuy = async () => {
    if (!walletId) return;
    setError(null);
    setStatus('signing');

    try {
      // A free seat is already there: bought earlier, or transferred to this wallet.
      if (freeSeats(await getWalletInfo(walletId), info.label) > 0) {
        setStatus('done');
        return;
      }

      const result = await signAndSend(walletId, { action: 'seat_buy', role: info.label });
      setTxId(result.tx_id);

      // Registration checks the seat, so wait until the purchase is final.
      setStatus('confirming');
      await waitForHardFinal(result.tx_id);
      if (freeSeats(await getWalletInfo(walletId), info.label) < 1) {
        throw new Error('The purchase is final but the wallet shows no free seat.');
      }
      setStatus('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('error');
    }
  };

  return (
    <div>
      <h2 style={{ color: '#4ade80', marginBottom: '8px' }}>Buy Seat</h2>
      <p style={{ color: '#6b7280', marginBottom: '20px', fontSize: '14px' }}>
        One {info.label} seat lets this wallet run one {info.label} node.
      </p>

      {/* Seat summary */}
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
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
          <span style={{ color: '#6b7280' }}>Seat Price</span>
          <span style={{ color: '#4ade80', fontWeight: 'bold' }}>{price} RTM</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#6b7280' }}>From</span>
          <span style={{ color: '#9ca3af', fontFamily: 'monospace', fontSize: '12px' }}>{walletId}</span>
        </div>
      </div>

      {/* Status messages */}
      {status === 'signing' && (
        <div style={{ padding: '12px', backgroundColor: '#1e3a5f', borderRadius: '6px', color: '#93c5fd', marginBottom: '16px', fontSize: '13px' }}>
          Signing seat purchase...
        </div>
      )}
      {status === 'confirming' && (
        <div style={{ padding: '12px', backgroundColor: '#1e3a5f', borderRadius: '6px', color: '#93c5fd', marginBottom: '16px', fontSize: '13px' }}>
          Waiting for the network to finalise the purchase (TX {txId})...
        </div>
      )}
      {status === 'done' && (
        <div style={{ padding: '12px', backgroundColor: '#065f46', borderRadius: '6px', color: '#4ade80', marginBottom: '16px', fontSize: '13px' }}>
          {txId ? `Seat bought. TX: ${txId}` : 'Your wallet already holds a free seat.'}
        </div>
      )}
      {error && (
        <div style={{ padding: '12px', backgroundColor: '#7f1d1d', borderRadius: '6px', color: '#fca5a5', marginBottom: '16px', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {/* Actions */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          onClick={() => setWizardStep(4)}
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
            onClick={() => setWizardStep(6)}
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
            onClick={handleBuy}
            disabled={status === 'signing' || status === 'confirming'}
            style={{
              flex: 1,
              padding: '12px 24px',
              backgroundColor: status === 'idle' || status === 'error' ? '#059669' : '#374151',
              border: 'none',
              borderRadius: '6px',
              color: '#fff',
              fontWeight: 'bold',
              cursor: status === 'idle' || status === 'error' ? 'pointer' : 'wait',
              fontFamily: 'Courier New, monospace',
            }}
          >
            Buy Seat for {price} RTM
          </button>
        )}
      </div>
    </div>
  );
}
