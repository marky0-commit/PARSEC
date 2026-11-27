import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

export async function triggerRareHaptic(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Haptics.impact({ style: ImpactStyle.Heavy });
      return;
    } catch (error) {
      console.warn('Native haptics failed; trying browser vibration.', error);
    }
  }

  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }

  try {
    navigator.vibrate([70, 35, 90]);
  } catch (error) {
    console.warn('Browser vibration failed.', error);
  }
}
