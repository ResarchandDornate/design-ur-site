import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { useProject } from './store/project';
import { generateLayouts } from './store/derived';
import { startTabSync } from './services/tabSync';
// before app.css so the app's .map rules win (MapView itself now loads on demand)
import 'maplibre-gl/dist/maplibre-gl.css';
import './theme/fonts.css';
import './theme/app.css';

// dev-only handle for browser testing
if (import.meta.env.DEV) Object.assign(window, { __store: useProject, __generate: generateLayouts });

// white and teal everywhere (Aditya, 20.10.26: the dark theme does not fit the brand)
document.documentElement.classList.add('light');

startTabSync();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
