import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ValidatorProvider } from './context/ValidatorContext';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ValidatorProvider>
      <App />
    </ValidatorProvider>
  </StrictMode>,
);
