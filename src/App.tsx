import { XpWindow } from './components/XpWindow'
import { Admin } from './screens/Admin'
import { Host } from './screens/Host'
import { Player } from './screens/Player'

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'

  return (
    <main className={path === '/host' ? 'desktop desktop-host' : 'desktop'}>
      {path === '/' ? (
        <Player />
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
    </main>
  )
}
