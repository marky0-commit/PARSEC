# PARSEC (`v1.0.0`)

A black-and-white incremental/rolling game I made purely because I was bored and wanted to tinker with something. No grand master plan—just rolling, hoarding, converting stuff for Energy, and watching numbers climb until the safe integer limit complains.

## Why does this exist?
Boredom + late-night coding + wanting a clean monochrome UI where you can just let auto-roll run while you do other things.

## What's in it
- **ROLL & AUTO Roll:** Spin for drops, turn on auto-roll, and let it keep ticking even when you wander over to other tabs.
- **VAULT & Endless Slot Upgrades:** Upgrade vault capacity with Energy without a hard 1M wall—scales up until JavaScript's safe integer limit (`Number.MAX_SAFE_INTEGER`).
- **Convert / Salvage (Even Single Copies):** Don't want a 1-of-1 item clogging up your vault? Convert it for Energy anyway without wiping your Codex discovery history.
- **SYNTHESIS & CODEX:** Combine things, track what you've found, and keep playing endlessly because there's no real ending here.
- **Minimalist B&W Aesthetic:** Kept things stark, simple, and easy on the eyes on both web and Android.

## Running / Building It
Built with Web + Capacitor for Android.

```bash
npm install
npm run build
npx cap sync android
