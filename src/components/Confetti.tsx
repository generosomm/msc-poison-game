// CSS-only confetti for winners. Hidden for people who prefer reduced motion.
const COLORS = ['#1c66d0', '#2e7d22', '#f8b636', '#c8382a', '#5b1f8a', '#4f9be8']

const PIECES = Array.from({ length: 48 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 53) % 30) / 10,
  duration: 3 + ((i * 29) % 20) / 10,
  color: COLORS[i % COLORS.length],
  rotate: (i * 47) % 360,
}))

export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {PIECES.map((p, i) => (
        <span
          key={i}
          style={{
            left: `${p.left}%`,
            background: p.color,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            rotate: `${p.rotate}deg`,
          }}
        />
      ))}
    </div>
  )
}
