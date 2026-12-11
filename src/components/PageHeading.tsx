import type { ReactNode } from 'react'

export default function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-12 sm:mb-16">
      <h1 className="text-5xl font-light tracking-tighter lowercase break-words sm:text-7xl lg:text-8xl">{title}</h1>
      {children && <p className="mt-5 max-w-xl text-base text-mute lowercase sm:text-lg">{children}</p>}
    </div>
  )
}
