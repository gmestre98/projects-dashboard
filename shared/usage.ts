// Token usage totals and an API-equivalent cost estimate.
// On a subscription you pay the plan, not per token: the cost is a guide only.

import type { Item, Usage } from './issues.ts'

/** USD per million tokens [input, output], by model family. Cache reads cost 0.1x input, cache writes 1.25x. */
const PRICES: [RegExp, number, number][] = [
  [/haiku/i, 1, 5],
  [/sonnet/i, 3, 15],
  [/opus/i, 5, 25],
]
const FALLBACK: [number, number] = [5, 25]

export function costUSD(model: string, counts: number[]): number {
  const hit = PRICES.find(([re]) => re.test(model))
  const [pin, pout] = hit ? [hit[1], hit[2]] : FALLBACK
  const [inp = 0, out = 0, cr = 0, cw = 0] = counts
  return (inp * pin + out * pout + cr * pin * 0.1 + cw * pin * 1.25) / 1e6
}

export function tokens(counts: number[]): number {
  return counts.slice(0, 4).reduce((a, b) => a + (Number(b) || 0), 0)
}

export interface DayTotals {
  day: string
  byProject: Record<string, number>
  tokens: number
  usd: number
}

/** Usage of one item, as a valid Usage or nothing. */
export function usageOf(item: Item): Usage {
  const u = item.marker.usage
  return u && typeof u === 'object' ? u : {}
}

export function totalTokens(usage: Usage, fromDay?: string, toDay?: string): number {
  let n = 0
  for (const [day, models] of Object.entries(usage)) {
    if ((fromDay && day < fromDay) || (toDay && day > toDay)) continue
    for (const counts of Object.values(models)) n += tokens(counts)
  }
  return n
}

/** Tokens and cost per day per project over [fromDay, toDay]. */
export function byDay(items: Item[], fromDay: string, toDay: string): Map<string, DayTotals> {
  const out = new Map<string, DayTotals>()
  for (const item of items) {
    const project = item.project ?? 'other'
    for (const [day, models] of Object.entries(usageOf(item))) {
      if (day < fromDay || day > toDay) continue
      const row = out.get(day) ?? { day, byProject: {}, tokens: 0, usd: 0 }
      for (const [model, counts] of Object.entries(models)) {
        const t = tokens(counts)
        row.byProject[project] = (row.byProject[project] ?? 0) + t
        row.tokens += t
        row.usd += costUSD(model, counts)
      }
      out.set(day, row)
    }
  }
  return out
}

export function projectTokens(items: Item[], project: string, fromDay: string, toDay?: string): number {
  return items
    .filter((i) => i.project === project)
    .reduce((n, i) => n + totalTokens(usageOf(i), fromDay, toDay), 0)
}

export function formatTokens(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`
  return String(n)
}
