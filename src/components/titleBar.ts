import { createContext, type ReactNode } from 'react'

/** Buttons shown at the right of every window's title bar (e.g. the player's sound switch). */
export const TitleBarControls = createContext<ReactNode>(null)
