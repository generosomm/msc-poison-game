import type { ReactNode } from 'react'
import { useId } from 'react'

export function XpWindow({
  title,
  children,
  tone,
  wide,
}: {
  title: string
  children: ReactNode
  tone?: 'error'
  wide?: boolean
}) {
  const titleId = useId()
  const className = ['window', tone === 'error' && 'window-error', wide && 'window-wide'].filter(Boolean).join(' ')
  return (
    <section className={className} aria-labelledby={titleId}>
      <header className="title-bar">
        <h1 id={titleId}>{title}</h1>
      </header>
      <div className="window-body">{children}</div>
    </section>
  )
}
