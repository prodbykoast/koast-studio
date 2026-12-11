import { useEffect } from 'react'
import { SOUNDS_URL } from '../links.ts'

export default function SoundsRedirect() {
  useEffect(() => {
    window.location.replace(SOUNDS_URL)
  }, [])

  return (
    <main className="flex min-h-dvh items-center justify-center px-5 text-sm text-mute lowercase">
      <p>
        redirecting to <a href={SOUNDS_URL} className="text-paper underline">makewavs.studio</a>
      </p>
    </main>
  )
}
