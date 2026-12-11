import { Link } from 'react-router-dom'

export default function Wordmark({ className = '' }: { className?: string }) {
  return (
    <Link to="/" className={`inline-flex shrink-0 items-center ${className}`} aria-label="koast.studio home">
      <img
        src="/assets/koast.studio-logo.png"
        alt="koast.studio"
        width={1056}
        height={332}
        className="block h-7 w-auto sm:h-8"
      />
    </Link>
  )
}
