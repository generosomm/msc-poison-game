const ROUTES: Record<string, string> = {
  '/': 'Player',
  '/admin': 'Admin',
  '/host': 'Host',
}

export default function App() {
  const screen = ROUTES[window.location.pathname] ?? 'Not found'

  return (
    <main className="desktop">
      <section className="window" aria-labelledby="title">
        <header className="title-bar">
          <h1 id="title">MSC Poison Game</h1>
        </header>
        <div className="window-body">
          <p>
            Setting up. <strong>{screen}</strong> screen coming soon.
          </p>
        </div>
      </section>
    </main>
  )
}
