import { useValidator } from '../../context/ValidatorContext';
import type { WizardStep } from '../../types';
import Welcome from './Welcome';
import RolePicker from './RolePicker';
import GenerateIdentity from './GenerateIdentity';
import FundWallet from './FundWallet';
import BuySeat from './BuySeat';
import Register from './Register';
import StartNode from './StartNode';

const STEPS: { num: WizardStep; label: string }[] = [
  { num: 1, label: 'Welcome' },
  { num: 2, label: 'Role' },
  { num: 3, label: 'Identity' },
  { num: 4, label: 'Fund' },
  { num: 5, label: 'Seat' },
  { num: 6, label: 'Register' },
  { num: 7, label: 'Start' },
];

export default function WizardShell() {
  const { wizardStep, isAddingValidator, cancelAddingValidator } = useValidator();

  const renderStep = () => {
    switch (wizardStep) {
      case 1: return <Welcome />;
      case 2: return <RolePicker />;
      case 3: return <GenerateIdentity />;
      case 4: return <FundWallet />;
      case 5: return <BuySeat />;
      case 6: return <Register />;
      case 7: return <StartNode />;
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{
        padding: '16px 24px',
        borderBottom: '1px solid #1f2937',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div style={{ color: '#4ade80', fontSize: '20px', fontWeight: 'bold' }}>
          {isAddingValidator ? 'Add Validator' : 'Retium Validator Setup'}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ color: '#6b7280', fontSize: '13px' }}>
            Step {wizardStep} of 7
          </div>
          {isAddingValidator && (
            <button
              onClick={cancelAddingValidator}
              style={{
                padding: '6px 14px',
                backgroundColor: '#1f2937',
                border: '1px solid #374151',
                borderRadius: '4px',
                color: '#9ca3af',
                cursor: 'pointer',
                fontFamily: 'Courier New, monospace',
                fontSize: '12px',
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Step indicator */}
      <div style={{
        display: 'flex',
        gap: '4px',
        padding: '12px 24px',
        borderBottom: '1px solid #111',
      }}>
        {STEPS.map(({ num, label }) => (
          <div key={num} style={{
            flex: 1,
            textAlign: 'center',
            padding: '8px 4px',
            borderRadius: '4px',
            fontSize: '12px',
            backgroundColor: num === wizardStep ? '#374151' : '#0a0a0a',
            color: num < wizardStep ? '#4ade80' : num === wizardStep ? '#fff' : '#6b7280',
            border: num === wizardStep ? '1px solid #4ade80' : '1px solid transparent',
          }}>
            {num}. {label}
          </div>
        ))}
      </div>

      {/* Step content */}
      <div style={{ flex: 1, padding: '24px', maxWidth: '700px', margin: '0 auto', width: '100%' }}>
        {renderStep()}
      </div>
    </div>
  );
}
