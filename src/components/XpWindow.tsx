import type { ReactNode } from 'react'
import { useId } from 'react'

export function XpWindow({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId()
  return (
    <section className="window" aria-labelledby={titleId}>
      <header className="title-bar">
        <h1 id={titleId}>{title}</h1>
      </header>
      <div className="window-body">{children}</div>
    </section>
  )
}
