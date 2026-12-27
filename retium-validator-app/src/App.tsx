import { useValidator } from './context/ValidatorContext';
import WizardShell from './pages/wizard/WizardShell';
import DashboardShell from './pages/dashboard/DashboardShell';

export default function App() {
  const { config, isAddingValidator } = useValidator();

  // If adding a new validator, show wizard
  if (isAddingValidator) {
    return <WizardShell />;
  }

  // If no validators exist, show wizard for first setup
  const hasCompletedValidators = config.validators.some(v => v.setup_complete);
  if (!hasCompletedValidators && config.validators.length === 0) {
    return <WizardShell />;
  }

  // Show dashboard with validator list
  return <DashboardShell />;
}
