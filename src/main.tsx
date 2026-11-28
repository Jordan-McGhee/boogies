import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import RequestPage from './request/RequestPage.tsx'
import { Toaster } from "@/components/ui/sonner"

// The restock tracker. Loaded only when someone opens it, so the public site stays light.
const OpsApp = lazy(() => import('./ops/OpsApp.tsx'))

const host = window.location.hostname
const OPS_HOST = host.startsWith('ops.')
const MAIN_PROD_HOST = host === 'boogies-atl.com' || host === 'www.boogies-atl.com'

// eslint-disable-next-line react-refresh/only-export-components
function GoToOps() {
  // boogies-atl.com/ops/... -> ops.boogies-atl.com/...
  const rest = window.location.pathname.replace(/^\/ops/, '') || '/'
  window.location.replace(`https://ops.boogies-atl.com${rest}${window.location.search}${window.location.hash}`)
  return null
}

const ops = <Suspense fallback={null}><OpsApp /></Suspense>

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {OPS_HOST ? (
        <Routes>
          <Route path="/*" element={ops} />
        </Routes>
      ) : (
        <Routes>
          <Route
            path="/"
            element={
              <div className='bg-black'>
                <App />
                <Toaster />
              </div>
            }
          />
          <Route path="/request" element={<RequestPage />} />
          {/* On the live site /ops moves to its own address; elsewhere (local dev, previews) it runs here. */}
          <Route path="/ops/*" element={MAIN_PROD_HOST ? <GoToOps /> : ops} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </BrowserRouter>
  </StrictMode>,
)
