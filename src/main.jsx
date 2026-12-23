/**
 * Application entry point for the Kite Counter dApp.
 *
 * This module is loaded by `index.html` and mounts the React component tree
 * into the `#root` element. It is intentionally minimal: all UI and state
 * logic lives in `App.jsx`.
 *
 * The tree is wrapped in `StrictMode` so React surfaces potential issues
 * (such as unsafe lifecycle usage and legacy APIs) during development.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Mount the app into the `#root` container declared in `index.html`.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

