// Recurring prompt rules: "daily 08:00", "weekdays 08:00", "weekly Mon 08:00",
// or a 5-field cron expression ("30 7 * * 1-5"), all in Lisbon time.

import { addDays, fromLisbon, lisbonParts } from './time.ts'

interface Cron {
  minutes: Set<number>
  hours: Set<number>
  days: Set<number> | null // null = any
  months: Set<number>
  weekdays: Set<number> | null // null = any; 0 = Sunday
}

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

function range(field: string, min: number, max: number): Set<number> {
  const out = new Set<number>()
  for (const part of field.split(',')) {
    const [base, stepText] = part.split('/')
    const step = stepText ? Number(stepText) : 1
    let lo = min
    let hi = max
    if (base !== '*') {
      const [a, b] = base.split('-').map((v) => {
        const named = DAY_NAMES.indexOf(v.toLowerCase())
        return named >= 0 ? named : Number(v)
      })
      lo = a
      hi = b ?? (stepText ? max : a)
    }
    if (![lo, hi, step].every(Number.isInteger) || lo < min || hi > max || lo > hi || step < 1) {
      throw new Error(`Invalid field "${field}"`)
    }
    for (let v = lo; v <= hi; v += step) out.add(v === 7 && max === 7 ? 0 : v)
  }
  return out
}

function clock(text: string): [number, number] {
  const m = text.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) throw new Error(`Invalid time "${text}"`)
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) throw new Error(`Invalid time "${text}"`)
  return [h, min]
}

/** Turns a rule into cron fields; throws a readable error for an invalid rule. */
export function parseRule(rule: string): Cron {
  const words = rule.trim().toLowerCase().split(/\s+/)
  if (words[0] === 'daily' && words.length === 2) {
    const [h, m] = clock(words[1])
    return { minutes: new Set([m]), hours: new Set([h]), days: null, months: range('*', 1, 12), weekdays: null }
  }
  if (words[0] === 'weekdays' && words.length === 2) {
    const [h, m] = clock(words[1])
    return { minutes: new Set([m]), hours: new Set([h]), days: null, months: range('*', 1, 12), weekdays: new Set([1, 2, 3, 4, 5]) }
  }
  if (words[0] === 'weekly' && words.length === 3) {
    const wd = DAY_NAMES.indexOf(words[1].slice(0, 3))
    if (wd < 0) throw new Error(`Invalid weekday "${words[1]}"`)
    const [h, m] = clock(words[2])
    return { minutes: new Set([m]), hours: new Set([h]), days: null, months: range('*', 1, 12), weekdays: new Set([wd]) }
  }
  if (words.length === 5) {
    const [mi, h, dom, mon, dow] = words
    return {
      minutes: range(mi, 0, 59),
      hours: range(h, 0, 23),
      days: dom === '*' ? null : range(dom, 1, 31),
      months: range(mon, 1, 12),
      weekdays: dow === '*' ? null : range(dow, 0, 7),
    }
  }
  throw new Error('Use "daily 08:00", "weekdays 08:00", "weekly Mon 08:00" or a cron expression')
}

/** First run strictly after `after`, or null if none within a year. */
export function nextRun(rule: string, after: Date): Date | null {
  const cron = parseRule(rule)
  const start = lisbonParts(after)
  let day = `${start.year}-${String(start.month).padStart(2, '0')}-${String(start.day).padStart(2, '0')}`
  const hours = [...cron.hours].sort((a, b) => a - b)
  const minutes = [...cron.minutes].sort((a, b) => a - b)
  for (let i = 0; i < 400; i++, day = addDays(day, 1)) {
    const [y, mo, d] = day.split('-').map(Number)
    const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay()
    if (!cron.months.has(mo)) continue
    // Cron semantics: when both day-of-month and weekday are set, either may match.
    const domOk = cron.days ? cron.days.has(d) : null
    const dowOk = cron.weekdays ? cron.weekdays.has(wd) : null
    const dayOk = domOk === null && dowOk === null ? true : domOk === null ? dowOk : dowOk === null ? domOk : domOk || dowOk
    if (!dayOk) continue
    for (const h of hours) {
      for (const m of minutes) {
        const t = fromLisbon(y, mo, d, h, m)
        if (t.getTime() > after.getTime()) return t
      }
    }
  }
  return null
}

/** Plain-English description, for the app. */
export function describeRule(rule: string): string {
  const words = rule.trim().split(/\s+/)
  const lower = words[0]?.toLowerCase()
  if (lower === 'daily') return `Every day · ${words[1]}`
  if (lower === 'weekdays') return `Every weekday · ${words[1]}`
  if (lower === 'weekly') return `Every ${words[1]} · ${words[2]}`
  return `Custom · ${rule.trim()}`
}
