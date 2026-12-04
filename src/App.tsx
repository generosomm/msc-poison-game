import { XpWindow } from './components/XpWindow'
import { Admin } from './screens/Admin'

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'

  return (
    <main className="desktop">
      {path === '/admin' ? (
        <Admin />
      ) : path === '/' || path === '/host' ? (
        <XpWindow title="MSC Poison Game">
          <p>The game opens soon. Keep this link handy for the event.</p>
        </XpWindow>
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
