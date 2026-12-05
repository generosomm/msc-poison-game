import { type ReactNode, useContext, useId } from 'react'
import { TitleBarControls } from './titleBar'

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
  const controls = useContext(TitleBarControls)
  const className = ['window', tone === 'error' && 'window-error', wide && 'window-wide'].filter(Boolean).join(' ')
  return (
    <div className={['window-stack', wide && 'window-stack-wide'].filter(Boolean).join(' ')}>
      <img className="window-logo" src="/logo.svg" alt="MS Teams Party 26" width={673} height={145} />
      <section className={className} aria-labelledby={titleId}>
        <header className="title-bar">
          <h1 id={titleId}>{title}</h1>
          {controls && <div className="title-controls">{controls}</div>}
        </header>
        <div className="window-body">{children}</div>
      </section>
    </div>
  )
}
