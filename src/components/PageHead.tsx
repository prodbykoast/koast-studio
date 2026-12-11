import type { ReactNode } from 'react'

export default function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="pt-16 pb-12 sm:pt-24 sm:pb-16">
      <h1 data-reveal className="t-display break-words">
        {title}
      </h1>
      {children && (
        <p data-reveal className="mt-6 max-w-[46ch] text-mute">
          {children}
        </p>
      )}
    </header>
  )
}
