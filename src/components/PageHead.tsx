import type { ReactNode } from 'react'

export default function PageHead({ title, children, aside, selectable = false }: { title: string; children?: ReactNode; aside?: ReactNode; selectable?: boolean }) {
  return (
    <header className="page-head grid gap-6 md:grid-cols-12 md:items-end md:gap-8">
      <h1 data-reveal className="t-display break-words md:col-span-8">
        {title}
      </h1>
      {(children || aside) && (
        <div data-reveal className="md:col-span-4 md:pb-2">
          {children && <p className={selectable ? 't-lead selectable' : 't-lead'}>{children}</p>}
          {aside}
        </div>
      )}
    </header>
  )
}
