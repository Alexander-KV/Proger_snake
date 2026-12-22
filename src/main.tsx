import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import ToastProvider from './components/ToastProvider'

const ToastPreview =
  import.meta.env.DEV &&
  new URLSearchParams(location.search).has('toast-preview')
    ? lazy(() => import('./components/ToastPreview'))
    : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      {ToastPreview ? (
        <Suspense
          fallback={<p role="status">Открываем проверку уведомлений…</p>}
        >
          <ToastPreview />
        </Suspense>
      ) : (
        <App />
      )}
    </ToastProvider>
  </StrictMode>,
)
