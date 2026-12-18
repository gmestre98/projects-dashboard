// A short on-device log of sign-in and loading events, shown in Settings, so problems
// on the phone can be diagnosed without a debugger. Never holds tokens or codes.

const KEY = 'pd.diag'
const MAX = 30

export function note(event: string) {
  try {
    const lines = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
    const time = new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Lisbon' })
    lines.push(`${time} ${event}`)
    localStorage.setItem(KEY, JSON.stringify(lines.slice(-MAX)))
  } catch {
    // storage unavailable
  }
}

export function notes(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
  } catch {
    return ['(app storage unavailable)']
  }
}
