import { describe, expect, it } from 'vitest'
import { newerBuild } from './update.ts'

const assets = [{ name: 'projects.apk', browser_download_url: 'https://x/projects.apk' }]

describe('app updates', () => {
  it('offers only a newer build that has an APK', () => {
    const release = { name: 'Android app · build 42', assets }
    expect(newerBuild(release, 41)).toEqual({ build: 42, url: 'https://x/projects.apk' })
    expect(newerBuild(release, 42)).toBeNull()
    expect(newerBuild({ name: 'Android app', assets }, 1)).toBeNull()
    expect(newerBuild({ name: 'Android app · build 42', assets: [] }, 1)).toBeNull()
  })
})
