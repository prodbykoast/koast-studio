import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import { ContentProvider, loadOverrides } from './content/ContentContext.tsx'
import './index.css'

const root = createRoot(document.getElementById('root')!)

// The admin page loads its own data, so it skips the public overrides fetch.
const overrides = window.location.pathname.startsWith('/admin') ? Promise.resolve({}) : loadOverrides()

overrides.then((o) => {
  root.render(
    <StrictMode>
      <BrowserRouter>
        <ContentProvider overrides={o}>
          <App />
        </ContentProvider>
      </BrowserRouter>
    </StrictMode>,
  )
})
