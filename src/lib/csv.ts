import type { Player } from './types'

// Leading = + - @ would run as a formula in Excel/Sheets; prefix them.
const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

export function downloadRosterCsv(players: Player[], title: string) {
  const header = ['Full name', 'Status', 'Eliminated reason', 'Joined at']
  const rows = players.map((p) => [
    p.full_name,
    p.status,
    p.eliminated_reason ?? '',
    new Date(p.joined_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }),
  ])
  // BOM so Excel reads ñ and other accents correctly
  const csv = String.fromCharCode(0xfeff) + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}-players-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
