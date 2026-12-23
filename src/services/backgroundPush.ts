import { Capacitor, registerPlugin } from '@capacitor/core';

export interface BackgroundPushStatus {
  ignoringBattery: boolean;
  notificationsEnabled: boolean;
  hasAutoStartPage: boolean;
  aggressiveMaker: boolean;
  manufacturer: string;
}

interface BackgroundPushApi {
  getStatus(): Promise<BackgroundPushStatus>;
  requestIgnoreBattery(): Promise<{ opened: boolean; already?: boolean }>;
  openAutoStart(): Promise<{ opened: boolean; kind?: string }>;
  openNotificationSettings(): Promise<{ opened: boolean }>;
}

const BackgroundPush = registerPlugin<BackgroundPushApi>('BackgroundPush');

/** Sirf Android app (APK) me ye plugin hota hai; purane APK me nahi. */
export const isBackgroundPushSupported = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export async function getBackgroundPushStatus(): Promise<BackgroundPushStatus | null> {
  if (!isBackgroundPushSupported()) return null;
  try {
    return await BackgroundPush.getStatus();
  } catch {
    return null; // purana APK — plugin nahi hai
  }
}

export const requestIgnoreBattery = () => BackgroundPush.requestIgnoreBattery().catch(() => ({ opened: false }));
export const openAutoStart = () => BackgroundPush.openAutoStart().catch(() => ({ opened: false }));
export const openNotificationSettings = () =>
  BackgroundPush.openNotificationSettings().catch(() => ({ opened: false }));
