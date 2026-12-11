import { Link } from 'react-router-dom'
import PageHeading from '../components/PageHeading.tsx'
import { usePageTitle } from '../usePageTitle.ts'

export default function NotFound() {
  usePageTitle('not found')
  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
      <PageHeading title="not found.">this page doesn't exist.</PageHeading>
      <Link to="/" className="link-underline text-sm">back home</Link>
    </section>
  )
}
