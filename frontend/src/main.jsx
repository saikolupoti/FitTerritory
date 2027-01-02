import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import { ThemeProvider } from './theme.jsx';
import LoadGuard from './components/LoadGuard.jsx';
import { watchErrors } from './errors';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import './experience.css';
import './social.css';
import './glass.css';

watchErrors();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <LoadGuard><App /></LoadGuard>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>
);
