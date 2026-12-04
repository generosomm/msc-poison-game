import { setMusic, setSoundEffects, sfx, useSoundPrefs } from '../lib/sound'
import { Icon } from './Icon'

/** XP-style title-bar button that turns the game sounds on or off. */
export function SoundButton() {
  const { sfx: on } = useSoundPrefs()
  return (
    <button
      type="button"
      className="title-button"
      aria-pressed={on}
      aria-label={on ? 'Game sounds on. Tap to mute' : 'Game sounds off. Tap to turn on'}
      title={on ? 'Mute game sounds' : 'Turn on game sounds'}
      onClick={() => {
        setSoundEffects(!on)
        if (!on) window.setTimeout(sfx.lockIn, 60)
      }}
    >
      <Icon name={on ? 'speaker' : 'muted'} size={18} />
    </button>
  )
}

/** XP-style title-bar button for the opt-in lobby music (lobby screen only). */
export function MusicButton() {
  const { music } = useSoundPrefs()
  return (
    <button
      type="button"
      className="title-button"
      aria-pressed={music}
      aria-label={music ? 'Lobby music on. Tap to stop' : 'Lobby music off. Tap to play'}
      title={music ? 'Stop the lobby music' : 'Play lobby music'}
      onClick={() => setMusic(!music)}
    >
      <Icon name="music" size={18} />
    </button>
  )
}
