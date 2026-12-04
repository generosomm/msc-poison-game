import { type ReactNode, useEffect, useState } from 'react'

/**
 * Two-click button for actions that are easy to undo but bad to do by
 * accident: the first click arms it ("Sure? Click again"), the second runs it.
 * It disarms itself after 4 s. No browser dialog, so it never blocks the page.
 */
export function ConfirmButton({
  children,
  confirmLabel = 'Click again to confirm',
  onConfirm,
  disabled,
  className,
}: {
  children: ReactNode
  confirmLabel?: string
  onConfirm: () => void
  disabled?: boolean
  className?: string
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const id = window.setTimeout(() => setArmed(false), 4000)
    return () => window.clearTimeout(id)
  }, [armed])
  return (
    <button
      type="button"
      className={[className, armed && 'armed'].filter(Boolean).join(' ')}
      disabled={disabled}
      onClick={() => {
        if (armed) {
          setArmed(false)
          onConfirm()
        } else setArmed(true)
      }}
    >
      {armed ? confirmLabel : children}
    </button>
  )
}
