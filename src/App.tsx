import { lazy, Suspense } from 'react'
import { SoundButton } from './components/SoundButton'
import { TitleBarControls } from './components/titleBar'
import { XpWindow } from './components/XpWindow'
import { Player } from './screens/Player'

// Officer and host screens load only on their own pages, so phones download less.
const Admin = lazy(() => import('./screens/Admin').then((m) => ({ default: m.Admin })))
const Host = lazy(() => import('./screens/Host').then((m) => ({ default: m.Host })))

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'

  return (
    <main className={path === '/host' ? 'desktop desktop-host' : 'desktop'}>
      <Suspense
        fallback={
          <XpWindow title="MSC Poison Game">
            <p role="status">Loading…</p>
          </XpWindow>
        }
      >
        {path === '/' ? (
          <TitleBarControls.Provider value={<SoundButton />}>
            <Player />
          </TitleBarControls.Provider>
        ) : path === '/admin' ? (
          <Admin />
        ) : path === '/host' ? (
          <Host />
        ) : (
          <XpWindow title="Page not found">
            <p>
              This page does not exist. <a href="/">Go to the game</a>.
            </p>
          </XpWindow>
        )}
      </Suspense>
    </main>
  )
}
