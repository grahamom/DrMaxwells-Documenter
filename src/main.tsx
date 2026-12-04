/**
 * @file main.tsx
 * @author Ruaidhrí Maxwell
 * @description React application entry point and PWA service worker registration.
 */

import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({immediate: true});

createRoot(document.getElementById('root')!).render(<App />);
