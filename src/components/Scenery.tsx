// Decorative layer behind the windows (drifting clouds or rising bubbles, set in CSS).
// Fixed to the screen and clipped, so it never adds scrolling; hidden for reduced motion.
export function Scenery() {
  return (
    <div className="scenery" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  )
}
