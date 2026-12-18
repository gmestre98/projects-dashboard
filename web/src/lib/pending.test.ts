import { beforeEach, describe, expect, it } from 'vitest'
import { loadPending, savePending } from './githubAuth.ts'

const code = { deviceCode: 'd', userCode: 'AB', verificationUri: 'u', interval: 5, expiresAt: 2000 }

beforeEach(() => localStorage.clear())

describe('sign-in in progress', () => {
  it('survives the app being closed while GitHub is open', () => {
    savePending(code)
    expect(loadPending(1000)).toEqual(code)
  })

  it('is dropped once the code has expired', () => {
    savePending(code)
    expect(loadPending(3000)).toBeNull()
    expect(loadPending(1000)).toBeNull()
  })
})
