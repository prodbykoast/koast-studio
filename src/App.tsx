import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout.tsx'
import Home from './pages/Home.tsx'
import Beats from './pages/Beats.tsx'
import Sounds, { KitPage } from './pages/Sounds.tsx'
import Music from './pages/Music.tsx'
import About from './pages/About.tsx'
import Contact from './pages/Contact.tsx'
import NotFound from './pages/NotFound.tsx'
import Privacy from './pages/Privacy.tsx'

// Hidden admin (not linked anywhere). Own chunk so the public bundle stays the same size.
const Admin = lazy(() => import('./admin/Admin.tsx'))
// one page per beat: own chunk (loop engine + lyrics pad) so /beats and the rest stay lean
const BeatPage = lazy(() => import('./pages/BeatPage.tsx'))

export default function App() {
  return (
    <Routes>
      <Route
        path="/admin"
        element={
          <Suspense fallback={null}>
            <Admin />
          </Suspense>
        }
      />
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/beats" element={<Beats />} />
        <Route
          path="/beats/:slug"
          element={
            <Suspense fallback={<div className="gutter page" aria-busy="true" />}>
              <BeatPage />
            </Suspense>
          }
        />
        <Route path="/sounds" element={<Sounds />} />
        <Route path="/sounds/:kit" element={<KitPage />} />
        <Route path="/music" element={<Music />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
