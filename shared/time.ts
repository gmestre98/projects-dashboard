// Europe/Lisbon wall-clock helpers. All user-facing times in the dashboard are Lisbon time.

export const TZ = 'Europe/Lisbon'

export interface WallTime {
  year: number
  month: number // 1-12
  day: number
  hour: number
  minute: number
  weekday: number // 0 = Sunday
}

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
})

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function lisbonParts(date: Date): WallTime {
  const parts: Record<string, string> = {}
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday),
  }
}

/** The instant at which Lisbon's clock shows the given wall time. */
export function fromLisbon(year: number, month: number, day: number, hour: number, minute: number): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute)
  let guess = target
  // Two passes settle the offset (Lisbon is UTC+0 or UTC+1).
  for (let i = 0; i < 2; i++) {
    const p = lisbonParts(new Date(guess))
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    guess += target - shown
  }
  return new Date(guess)
}

/** Lisbon calendar day as YYYY-MM-DD. */
export function lisbonDay(date: Date): string {
  const p = lisbonParts(date)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/** Monday of the Lisbon week containing `date`, as YYYY-MM-DD. */
export function weekStart(date: Date): string {
  const p = lisbonParts(date)
  const back = (p.weekday + 6) % 7
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day - back))
  return d.toISOString().slice(0, 10)
}

/** Adds days to a YYYY-MM-DD string. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Parses "2026-12-19 08:00" (Lisbon time). Returns null when it can't. */
export function parseLisbon(text: string): Date | null {
  const m = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/)
  if (!m) return null
  const [, y, mo, d, h, mi] = m.map(Number)
  return fromLisbon(y, mo, d, h, mi)
}

export function formatLisbon(date: Date): string {
  const p = lisbonParts(date)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`
}
