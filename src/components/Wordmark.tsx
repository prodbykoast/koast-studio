import { Link } from 'react-router-dom'

export default function Wordmark({ className = '' }: { className?: string }) {
  return (
    <Link to="/" className={`font-medium tracking-tight lowercase ${className}`} aria-label="koast.studio home">
      koast.studio
    </Link>
  )
}
