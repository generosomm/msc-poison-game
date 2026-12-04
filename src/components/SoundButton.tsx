import { setSoundEffects, sfx, useSoundPrefs } from '../lib/sound'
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
