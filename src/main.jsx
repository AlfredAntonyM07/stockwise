import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import { WorkspaceDataProvider } from './hooks/WorkspaceDataContext.jsx'
import { AuthProvider } from './hooks/AuthContext.jsx'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <WorkspaceDataProvider>
          <App />
        </WorkspaceDataProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
