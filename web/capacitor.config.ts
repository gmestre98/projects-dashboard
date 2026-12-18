import type { CapacitorConfig } from '@capacitor/cli'

// The Android app is a thin shell around the live web app on GitHub Pages, so every
// push to main reaches the phone without reinstalling. The bundled dist/ is only a
// fallback for the first launch offline.
const config: CapacitorConfig = {
  appId: 'io.github.gmestre98.projects',
  appName: 'Projects',
  webDir: 'dist',
  server: {
    url: 'https://gmestre98.github.io/projects-dashboard/',
    androidScheme: 'https',
  },
  plugins: {
    // Native HTTP: GitHub's sign-in endpoints refuse browser (CORS) requests.
    CapacitorHttp: { enabled: true },
    FirebaseMessaging: { presentationOptions: ['alert', 'sound'] },
  },
}

export default config
