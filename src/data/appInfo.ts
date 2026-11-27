/**
 * Single source of truth for the About / Credits surface.
 *
 * `APP_VERSION` mirrors `package.json` by hand on purpose: importing the
 * manifest into the bundle would ship `devDependencies` (and the whole
 * dependency tree) to the client just to read one string. Bump every copy
 * together when the release number changes:
 *
 *   package.json + package-lock.json (root `version`)
 *   src/data/appInfo.ts             (APP_VERSION — About modal + Stats chip)
 *   public/manifest.webmanifest     (`version`)
 *   android/app/build.gradle        (versionName; versionCode goes +1 per upload)
 */
export const APP_NAME = 'PARSEC';
export const APP_VERSION = '1.0.0';
export const APP_TAGLINE = 'REAL OBJECTS. COSMIC SCALE.';
export const APP_DESCRIPTION =
  'An offline-first collector of real objects and phenomena, from Earth to the observable universe.';
export const CREATOR_NAME = 'Mark Harvey Dolera';
export const CREATOR_HANDLE = 'marky0-commit';
export const CREATOR_URL = 'https://github.com/marky0-commit';
export const APP_STACK = ['React', 'TypeScript', 'Vite', 'Capacitor'] as const;
