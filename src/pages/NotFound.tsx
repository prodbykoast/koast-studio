import { Link } from 'react-router-dom'
import PageHead from '../components/PageHead.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function NotFound() {
  usePageTitle('not found')
  return (
    <div className="gutter pb-24">
      <PageHead title="not found.">this page doesn't exist.</PageHead>
      <Link to="/" className="link-quiet">
        back home
      </Link>
    </div>
  )
}
