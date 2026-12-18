import { isNative } from './native.ts'

// The Android app carries its own screens, so it looks for a newer build on GitHub
// Releases. The release is named "Android app · build 42".

export interface Update {
  build: number
  url: string
}

const RELEASE =
  'https://api.github.com/repos/gmestre98/projects-dashboard/releases/tags/android-latest'

export function newerBuild(
  release: { name?: string | null; assets?: { name: string; browser_download_url: string }[] },
  current: number,
): Update | null {
  const build = Number(release.name?.match(/build (\d+)/)?.[1] ?? 0)
  const apk = release.assets?.find((a) => a.name === 'projects.apk')
  return apk && build > current ? { build, url: apk.browser_download_url } : null
}

export async function findUpdate(current = __APP_BUILD__): Promise<Update | null> {
  // The browser version updates itself. App versions from before build numbers load this
  // page from the website: for them every numbered build is newer.
  if (!isNative()) return null
  const res = await fetch(RELEASE, { cache: 'no-cache' })
  return res.ok ? newerBuild(await res.json(), current) : null
}
