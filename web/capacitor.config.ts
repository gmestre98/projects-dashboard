import type { CapacitorConfig } from '@capacitor/cli'

// The screens are built into the app, so it opens at once and offline. Each push to
// main that changes them publishes a new APK, and the app offers it (lib/update.ts).
const config: CapacitorConfig = {
  appId: 'io.github.gmestre98.projects',
  appName: 'Projects',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  plugins: {
    // Native HTTP: GitHub's sign-in endpoints refuse browser (CORS) requests.
    CapacitorHttp: { enabled: true },
    FirebaseMessaging: { presentationOptions: ['alert', 'sound'] },
  },
}

export default config
