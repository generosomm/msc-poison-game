import { lazy, Suspense } from 'react'
import { Scenery } from './components/Scenery'
import { SoundButton } from './components/SoundButton'
import { TitleBarControls } from './components/titleBar'
import { XpWindow } from './components/XpWindow'
import { Player } from './screens/Player'

// Officer and host screens load only on their own pages, so phones download less.
const Admin = lazy(() => import('./screens/Admin').then((m) => ({ default: m.Admin })))
const Host = lazy(() => import('./screens/Host').then((m) => ({ default: m.Host })))
// Screen previews for development; import.meta.env.DEV is false in the live build, so this is left out of it.
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/Gallery').then((m) => ({ default: m.Gallery }))) : null

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'

  return (
    <main className={path === '/host' ? 'desktop desktop-host' : 'desktop'}>
      <Scenery />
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
        ) : Gallery && path === '/dev' ? (
          <Gallery />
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
