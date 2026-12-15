import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
// Self-hosted fonts (no Google Fonts request: faster and GDPR-friendly).
// Each file declares all subsets with unicode-range, so browsers only download what a page uses.
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/playfair-display/400.css';
import '@fontsource/playfair-display/400-italic.css';
import '@fontsource/playfair-display/600.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './index.css';

// Guard against third-party extension errors (MetaMask inpage.js, web3 wallet extensions, etc.)
if (typeof window !== 'undefined') {
  const isExtensionError = (msg?: string, src?: string, stack?: string) => {
    const text = `${msg || ''} ${src || ''} ${stack || ''}`.toLowerCase();
    return (
      text.includes('metamask') ||
      text.includes('chrome-extension://') ||
      text.includes('moz-extension://') ||
      text.includes('failed to connect to metamask')
    );
  };

  window.addEventListener('unhandledrejection', (event) => {
    const reason = (event.reason || {}) as { message?: string; stack?: string };
    const msg = typeof reason === 'string' ? reason : reason.message || '';
    if (isExtensionError(msg, '', reason.stack)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  window.addEventListener(
    'error',
    (event) => {
      const err = (event.error || {}) as { stack?: string };
      if (isExtensionError(event.message, event.filename, err.stack)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
