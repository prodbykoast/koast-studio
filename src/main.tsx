import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import { ContentProvider } from './content/ContentContext.tsx'
import './index.css'
import { trackInputModality } from './motion/inputModality.ts'

trackInputModality()

// Paint immediately with the built-in defaults. Admin overrides from /api/content are applied
// when (and if) they arrive; the admin page loads its own data, so it skips that fetch.
const fetchOverrides = !window.location.pathname.startsWith('/admin')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ContentProvider fetchOverrides={fetchOverrides}>
        <App />
      </ContentProvider>
    </BrowserRouter>
  </StrictMode>,
)
