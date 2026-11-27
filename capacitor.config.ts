import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Must match `applicationId` in `android/app/build.gradle`
  // (com.parsec.collector); a mismatch leaves the WebView plugin config
  // pointing at a package that is never installed.
  appId: 'com.parsec.collector',
  appName: 'PARSEC',
  webDir: 'dist'
};

export default config;
