import { describe, expect, it } from 'vitest'
import { pushTarget } from './native.ts'
import { parentOf } from './model.ts'

describe('tapping a push', () => {
  it('opens the session when there is one, else the prompt in the app', () => {
    expect(pushTarget({ link: 'https://claude.ai/code/session_1', issue: '7' })).toEqual({
      link: 'https://claude.ai/code/session_1',
    })
    expect(pushTarget({ link: '', issue: '7' })).toEqual({ hash: '#/i/7' })
    expect(pushTarget({ link: 'https://elsewhere.example', issue: 'x' })).toEqual({ hash: '#/' })
    expect(pushTarget(undefined)).toEqual({ hash: '#/' })
  })
})

describe('the back button', () => {
  it('goes up one level and leaves from Home', () => {
    expect(parentOf('#/i/7', 'khiimori')).toBe('#/p/khiimori')
    expect(parentOf('#/i/7', null)).toBe('#/')
    expect(parentOf('#/p/khiimori', null)).toBe('#/')
    expect(parentOf('#/settings', null)).toBe('#/')
    expect(parentOf('#/', null)).toBeNull()
  })
})
