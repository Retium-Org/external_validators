import { useState, useEffect, useRef } from 'react';
import { useValidator } from '../../context/ValidatorContext';
import { freeSeats, getWalletInfo } from '../../api/rpc';
import { roleInfo, GAS_HEADROOM_RTM } from '../../roles';
import { fromAtomicUnits } from '../../utils/crypto';

export default function FundWallet() {
  const { walletId, setWizardStep } = useValidator();
  const [balance, setBalance] = useState<string>('0');
  const [funded, setFunded] = useState(false);
  const [polling, setPolling] = useState(true);
  const intervalRef = useRef<number | null>(null);

  const role = roleInfo(sessionStorage.getItem('wizard_role'));
  const needed = role.seatPriceRtm + GAS_HEADROOM_RTM;

  useEffect(() => {
    if (!walletId || !polling) return;

    const check = async () => {
      try {
        const info = await getWalletInfo(walletId);
        if (info && info.balance_rtm) {
          const bal = parseFloat(info.balance_rtm);
          setBalance(info.balance_rtm);
          // Enough for the seat and gas, or a free seat is already there and gas is all that is needed.
          if (bal >= needed || (bal > 0 && freeSeats(info, role.label) > 0)) {
            setFunded(true);
            setPolling(false);
          }
        }
      } catch {
        // Wallet may not exist yet: keep polling
      }
    };

    check();
    intervalRef.current = window.setInterval(check, 5000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [walletId, polling]);

  return (
    <div>
      <h2 style={{ color: '#4ade80', marginBottom: '8px' }}>Fund Your Wallet</h2>
      <p style={{ color: '#6b7280', marginBottom: '20px', fontSize: '14px' }}>
        Send {needed.toLocaleString()} RTM to your wallet address: {role.seatPriceRtm.toLocaleString()} RTM for one {role.label} seat, the rest for gas.
      </p>

      {/* Wallet address display */}
      <div style={{
        padding: '16px',
        backgroundColor: '#0a0a0a',
        borderRadius: '8px',
        border: '1px solid #374151',
        marginBottom: '20px',
      }}>
        <span style={{ color: '#6b7280', fontSize: '12px' }}>YOUR WALLET ADDRESS</span>
        <div style={{
          color: '#4ade80',
          fontFamily: 'monospace',
          fontSize: '16px',
          marginTop: '4px',
          wordBreak: 'break-all',
          userSelect: 'all',
        }}>
          {walletId}
        </div>
      </div>

      {/* Balance status */}
      <div style={{
        padding: '16px',
        backgroundColor: funded ? '#065f4620' : '#0a0a0a',
        borderRadius: '8px',
        border: funded ? '1px solid #065f46' : '1px solid #374151',
        marginBottom: '24px',
        textAlign: 'center',
      }}>
        <div style={{ color: '#6b7280', fontSize: '12px', marginBottom: '8px' }}>BALANCE</div>
        <div style={{
          fontSize: '28px',
          fontWeight: 'bold',
          color: funded ? '#4ade80' : '#6b7280',
        }}>
          {balance} RTM
        </div>
        {!funded && (
          <div style={{ color: '#6b7280', fontSize: '12px', marginTop: '8px' }}>
            Checking every 5 seconds...
          </div>
        )}
        {funded && (
          <div style={{ color: '#4ade80', fontSize: '13px', marginTop: '8px' }}>
            Wallet funded! You can proceed.
          </div>
        )}
      </div>

      {/* Navigation */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          onClick={() => setWizardStep(3)}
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
          onClick={() => setWizardStep(5)}
          disabled={!funded}
          style={{
            flex: 1,
            padding: '12px 24px',
            backgroundColor: funded ? '#059669' : '#374151',
            border: 'none',
            borderRadius: '6px',
            color: '#fff',
            fontWeight: 'bold',
            cursor: funded ? 'pointer' : 'not-allowed',
            fontFamily: 'Courier New, monospace',
          }}
        >
          {funded ? 'Next' : 'Waiting for funds...'}
        </button>
      </div>
    </div>
  );
}
