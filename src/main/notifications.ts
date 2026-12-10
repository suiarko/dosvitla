import { Notification } from 'electron';
import { evaluateNotifications } from '../shared/schedule-logic';
import type { ScheduleSnapshot } from '../shared/types';
import { appStore } from './store';

export function checkAndSendNotifications(
  snapshot: ScheduleSnapshot | null,
  onNotificationClick: () => void,
  now: Date = new Date(),
): number {
  if (!snapshot || !Notification.isSupported()) return 0;

  const sentKeys = appStore.getSentNotificationKeys(snapshot.dateKey);
  const pending = evaluateNotifications(snapshot, sentKeys, now);

  for (const item of pending) {
    const notification = new Notification({
      title: item.title,
      body: item.body,
      silent: false,
    });

    notification.on('click', () => {
      onNotificationClick();
    });

    notification.show();
    appStore.markNotificationSent(item.key, snapshot.dateKey);
  }

  return pending.length;
}
