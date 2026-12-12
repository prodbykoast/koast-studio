import { Link } from 'react-router-dom'
import PageHead from '../components/PageHead.tsx'
import { usePageMeta } from '../usePageMeta.ts'
import { PAGES } from '../seo.ts'

export default function NotFound() {
  usePageMeta(PAGES.notFound)
  return (
    <div className="gutter page">
      <PageHead title="not found.">this page doesn't exist.</PageHead>
      <Link to="/" className="link-quiet">
        back home
      </Link>
    </div>
  )
}
