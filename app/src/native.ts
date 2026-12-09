import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { PhoneMessage } from './household';

/** 안드로이드 앱(APK)에서만 동작하는 카드 알림·문자 기능. 웹에서는 isApp이 false라 쓰이지 않는다. */
type CardInbox = {
  status(): Promise<{ listener: boolean; sms: boolean }>;
  openListenerSettings(): Promise<void>;
  pending(): Promise<{ items: PhoneMessage[] }>;
  clear(o: { count: number }): Promise<void>;
  readSms(o: { days: number }): Promise<{ items: PhoneMessage[] }>;
  addListener(event: 'cardNotification', fn: () => void): Promise<PluginListenerHandle>;
};

export const isApp = Capacitor.getPlatform() === 'android';
export const cardInbox = registerPlugin<CardInbox>('CardInbox');
