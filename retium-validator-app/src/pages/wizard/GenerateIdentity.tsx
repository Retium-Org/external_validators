import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { useValidator } from '../../context/ValidatorContext';

export default function GenerateIdentity() {
  const { walletId, publicKeyHex, generateKeypair, loadKeypairFromFile, loadKeypairFromSecret, setWizardStep } = useValidator();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The secret lives only in this component's memory: shown once after
  // generation, gone when the user leaves the step. It is never persisted.
  const [secretHex, setSecretHex] = useState<string | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [restoreInput, setRestoreInput] = useState('');
  const [showRestore, setShowRestore] = useState(false);

  // A freshly generated key must be confirmed as saved before moving on.
  const canContinue = !!walletId && (!secretHex || savedConfirmed);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const result = await generateKeypair();
      setSecretHex(result.secret_hex ?? null);
      setSavedConfirmed(false);
    } catch (err) {
      setError(String(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleImport = async () => {
    setError(null);
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Secret Key', extensions: ['sk'] }],
      });
      if (selected) {
        await loadKeypairFromFile(selected as string);
        setSecretHex(null);
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRestore = async () => {
    setError(null);
    try {
      await loadKeypairFromSecret(restoreInput);
      setRestoreInput('');
      setSecretHex(null);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleCopy = async () => {
    if (!secretHex) return;
    try {
      await navigator.clipboard.writeText(secretHex);
      setCopied(true);
    } catch {
      setError('Copy failed. Select the key and copy it by hand.');
    }
  };

  const handleNext = () => {
    setSecretHex(null); // leaving the step: the secret is not shown again
    setWizardStep(4);
  };

  return (
    <div>
      <h2 style={{ color: '#4ade80', marginBottom: '8px' }}>Validator Identity</h2>
      <p style={{ color: '#6b7280', marginBottom: '20px', fontSize: '14px' }}>
        Generate a new keypair, import an existing .sk file, or restore from your secret key.
      </p>

      {!walletId ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '24px' }}>
          <button
            onClick={handleGenerate}
            disabled={generating}
            style={{
              padding: '16px',
              backgroundColor: '#059669',
              border: 'none',
              borderRadius: '8px',
              color: '#fff',
              fontSize: '16px',
              fontWeight: 'bold',
              cursor: generating ? 'wait' : 'pointer',
              fontFamily: 'Courier New, monospace',
            }}
          >
            {generating ? 'Generating...' : 'Generate New Keypair'}
          </button>

          <div style={{ textAlign: 'center', color: '#6b7280', fontSize: '13px' }}>or</div>

          <button
            onClick={handleImport}
            style={{
              padding: '14px',
              backgroundColor: '#1f2937',
              border: '1px solid #374151',
              borderRadius: '8px',
              color: '#d1d5db',
              fontSize: '14px',
              cursor: 'pointer',
              fontFamily: 'Courier New, monospace',
            }}
          >
            Import Existing .sk File
          </button>

          {!showRestore ? (
            <button
              onClick={() => setShowRestore(true)}
              style={{
                padding: '14px',
                backgroundColor: '#1f2937',
                border: '1px solid #374151',
                borderRadius: '8px',
                color: '#d1d5db',
                fontSize: '14px',
                cursor: 'pointer',
                fontFamily: 'Courier New, monospace',
              }}
            >
              Restore From Secret Key
            </button>
          ) : (
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="password"
                value={restoreInput}
                onChange={(e) => setRestoreInput(e.target.value)}
                placeholder="64-character secret key"
                autoComplete="off"
                spellCheck={false}
                style={{
                  flex: 1,
                  padding: '10px 14px',
                  backgroundColor: '#0a0a0a',
                  border: '1px solid #374151',
                  borderRadius: '6px',
                  color: '#fff',
                  fontFamily: 'Courier New, monospace',
                  fontSize: '13px',
                }}
              />
              <button
                onClick={handleRestore}
                disabled={!restoreInput.trim()}
                style={{
                  padding: '10px 16px',
                  backgroundColor: restoreInput.trim() ? '#059669' : '#374151',
                  border: 'none',
                  borderRadius: '6px',
                  color: '#fff',
                  cursor: restoreInput.trim() ? 'pointer' : 'not-allowed',
                  fontFamily: 'Courier New, monospace',
                }}
              >
                Restore
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div style={{
            padding: '16px',
            backgroundColor: '#0a0a0a',
            borderRadius: '8px',
            border: '1px solid #065f46',
            marginBottom: '16px',
          }}>
            <div style={{ color: '#4ade80', fontWeight: 'bold', marginBottom: '12px' }}>
              Identity Ready
            </div>
            <div style={{ marginBottom: '8px' }}>
              <span style={{ color: '#6b7280', fontSize: '12px' }}>WALLET ID</span>
              <div style={{ color: '#fff', fontFamily: 'monospace', fontSize: '14px', wordBreak: 'break-all' }}>
                {walletId}
              </div>
            </div>
            <div>
              <span style={{ color: '#6b7280', fontSize: '12px' }}>PUBLIC KEY</span>
              <div style={{
                color: '#9ca3af',
                fontFamily: 'monospace',
                fontSize: '11px',
                wordBreak: 'break-all',
                maxHeight: '60px',
                overflowY: 'auto',
              }}>
                {publicKeyHex}
              </div>
            </div>
          </div>

          {secretHex && (
            <div style={{
              padding: '16px',
              backgroundColor: '#450a0a',
              borderRadius: '8px',
              border: '2px solid #dc2626',
              marginBottom: '24px',
            }}>
              <div style={{ color: '#f87171', fontWeight: 'bold', fontSize: '15px', marginBottom: '8px' }}>
                SAVE YOUR SECRET KEY NOW. IT IS SHOWN ONLY ONCE
              </div>
              <p style={{ color: '#fca5a5', fontSize: '13px', margin: '0 0 12px 0' }}>
                This key controls your wallet, your seat and your validator. Write it down or store it
                somewhere safe and offline. Anyone who has it can take your funds. If you lose it, it
                cannot be recovered. Retium will never ask you for it.
              </p>
              <div style={{
                padding: '12px',
                backgroundColor: '#0a0a0a',
                border: '1px solid #dc2626',
                borderRadius: '6px',
                color: '#f87171',
                fontFamily: 'monospace',
                fontSize: '14px',
                wordBreak: 'break-all',
                userSelect: 'all',
                marginBottom: '10px',
              }}>
                {secretHex}
              </div>
              <button
                onClick={handleCopy}
                style={{
                  padding: '8px 14px',
                  backgroundColor: '#1f2937',
                  border: '1px solid #dc2626',
                  borderRadius: '6px',
                  color: '#fca5a5',
                  cursor: 'pointer',
                  fontFamily: 'Courier New, monospace',
                  fontSize: '13px',
                  marginBottom: '12px',
                }}
              >
                {copied ? 'Copied' : 'Copy Secret Key'}
              </button>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#fca5a5', fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={savedConfirmed}
                  onChange={(e) => setSavedConfirmed(e.target.checked)}
                />
                I have saved my secret key somewhere safe.
              </label>
            </div>
          )}
        </>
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

      {/* Navigation */}
      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          onClick={() => setWizardStep(2)}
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
          disabled={!canContinue}
          style={{
            flex: 1,
            padding: '12px 24px',
            backgroundColor: canContinue ? '#059669' : '#374151',
            border: 'none',
            borderRadius: '6px',
            color: '#fff',
            fontWeight: 'bold',
            cursor: canContinue ? 'pointer' : 'not-allowed',
            fontFamily: 'Courier New, monospace',
          }}
        >
          Next
        </button>
      </div>
    </div>
  );
}
