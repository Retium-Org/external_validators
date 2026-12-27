import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { AppConfig, ValidatorEntry, KeypairResult, WizardStep } from '../types';

interface ValidatorState {
  config: AppConfig;
  activeValidator: ValidatorEntry | null;
  walletId: string | null;
  publicKeyHex: string | null;
  wizardStep: WizardStep;
  loading: boolean;

  // Actions
  setWizardStep: (step: WizardStep) => void;
  updateConfig: (config: AppConfig) => Promise<void>;
  generateKeypair: () => Promise<KeypairResult>;
  loadKeypairFromFile: (path: string) => Promise<KeypairResult>;
  loadKeypairFromSecret: (secretHex: string) => Promise<KeypairResult>;
  refreshConfig: () => Promise<void>;
  selectValidator: (walletId: string) => Promise<void>;
  removeValidator: (walletId: string) => Promise<void>;
  addValidatorEntry: (entry: ValidatorEntry) => Promise<void>;
  startAddingValidator: () => void;
  cancelAddingValidator: () => void;
  isAddingValidator: boolean;
}

const ValidatorContext = createContext<ValidatorState | undefined>(undefined);

export function ValidatorProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig>({
    validators: [],
    active_validator_id: null,
    wizard_validator_id: null,
    wizard_step: null,
  });
  const [walletId, setWalletId] = useState<string | null>(null);
  const [publicKeyHex, setPublicKeyHex] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState<WizardStep>(1);
  const [loading, setLoading] = useState(true);
  const [isAddingValidator, setIsAddingValidator] = useState(false);

  // Initialize: setup app directory, load config, restore all keypairs
  useEffect(() => {
    const init = async () => {
      try {
        await invoke('setup_app_directory');
        const saved = await invoke<AppConfig>('load_config');
        setConfig(saved);

        if (saved.validators.length > 0) {
          // Restore all keypairs into Rust AppState
          await invoke<KeypairResult[]>('restore_all_keypairs');

          // Set active validator state
          const activeId = saved.active_validator_id || saved.validators[0].wallet_id;
          const active = saved.validators.find(v => v.wallet_id === activeId);
          if (active) {
            setWalletId(active.wallet_id);
            setPublicKeyHex(active.public_key_hex);
          }
        }

        // Restore wizard step if in progress
        if (saved.wizard_step && saved.wizard_step >= 1 && saved.wizard_step <= 7) {
          setWizardStep(saved.wizard_step as WizardStep);
        }
      } catch (err) {
        console.error('Failed to initialize:', err);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  const activeValidator = config.validators.find(
    v => v.wallet_id === (config.active_validator_id || config.validators[0]?.wallet_id)
  ) || null;

  // Persist wizard step whenever it changes
  const setWizardStepAndSave = useCallback(async (step: WizardStep) => {
    setWizardStep(step);
    try {
      const current = await invoke<AppConfig>('load_config');
      await invoke('save_config', { config: { ...current, wizard_step: step } });
    } catch (_e) {
      // non-critical
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    const saved = await invoke<AppConfig>('load_config');
    setConfig(saved);
  }, []);

  const updateConfig = useCallback(async (newConfig: AppConfig) => {
    await invoke('save_config', { config: newConfig });
    setConfig(newConfig);
  }, []);

  const generateKeypair = useCallback(async () => {
    const result = await invoke<KeypairResult>('generate_keypair');
    setWalletId(result.wallet_id);
    setPublicKeyHex(result.public_key_hex);
    return result;
  }, []);

  const loadKeypairFromFile = useCallback(async (path: string) => {
    const result = await invoke<KeypairResult>('load_keypair_from_file', { path });
    setWalletId(result.wallet_id);
    setPublicKeyHex(result.public_key_hex);
    return result;
  }, []);

  const loadKeypairFromSecret = useCallback(async (secretHex: string) => {
    const result = await invoke<KeypairResult>('load_keypair_from_secret', { secretHex });
    setWalletId(result.wallet_id);
    setPublicKeyHex(result.public_key_hex);
    return result;
  }, []);

  const selectValidator = useCallback(async (id: string) => {
    await invoke('set_active_validator', { walletId: id });
    const updated = await invoke<AppConfig>('load_config');
    setConfig(updated);

    const active = updated.validators.find(v => v.wallet_id === id);
    if (active) {
      setWalletId(active.wallet_id);
      setPublicKeyHex(active.public_key_hex);

      // Restore this validator's keypair into Rust AppState
      await invoke<KeypairResult>('restore_keypair', { validatorId: id });
    }
  }, []);

  const removeValidator = useCallback(async (id: string) => {
    const updated = await invoke<AppConfig>('remove_validator_entry', { walletId: id });
    setConfig(updated);

    if (updated.active_validator_id) {
      const active = updated.validators.find(v => v.wallet_id === updated.active_validator_id);
      if (active) {
        setWalletId(active.wallet_id);
        setPublicKeyHex(active.public_key_hex);
      }
    } else {
      setWalletId(null);
      setPublicKeyHex(null);
    }
  }, []);

  const addValidatorEntry = useCallback(async (entry: ValidatorEntry) => {
    const updated = await invoke<AppConfig>('add_validator_entry', { entry });
    setConfig(updated);
    setIsAddingValidator(false);
    setWizardStep(1);
  }, []);

  const startAddingValidator = useCallback(() => {
    setIsAddingValidator(true);
    setWizardStep(1);
    setWalletId(null);
    setPublicKeyHex(null);
  }, []);

  const cancelAddingValidator = useCallback(async () => {
    setIsAddingValidator(false);
    setWizardStep(1);
    // Restore active validator state
    if (config.active_validator_id) {
      const active = config.validators.find(v => v.wallet_id === config.active_validator_id);
      if (active) {
        setWalletId(active.wallet_id);
        setPublicKeyHex(active.public_key_hex);
      }
    }
  }, [config]);

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        color: '#4ade80',
        fontSize: '18px',
      }}>
        Loading Retium Validator...
      </div>
    );
  }

  return (
    <ValidatorContext.Provider value={{
      config,
      activeValidator,
      walletId,
      publicKeyHex,
      wizardStep,
      loading,
      setWizardStep: setWizardStepAndSave,
      updateConfig,
      generateKeypair,
      loadKeypairFromFile,
      loadKeypairFromSecret,
      refreshConfig,
      selectValidator,
      removeValidator,
      addValidatorEntry,
      startAddingValidator,
      cancelAddingValidator,
      isAddingValidator,
    }}>
      {children}
    </ValidatorContext.Provider>
  );
}

export function useValidator(): ValidatorState {
  const ctx = useContext(ValidatorContext);
  if (!ctx) throw new Error('useValidator must be used within ValidatorProvider');
  return ctx;
}
