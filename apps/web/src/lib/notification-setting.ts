/** The storage key of the notification setting. Each device has its own. */
const NOTIFICATIONS_KEY = "clots.notifications";

/** Reads the stored setting. A missing value or a blocked storage gives `true`. */
const readStoredSetting = () => {
  try {
    return localStorage.getItem(NOTIFICATIONS_KEY) !== "false";
  } catch {
    return true;
  }
};

let wanted = readStoredSetting();

/** Tells whether the operator wants system notifications on this device. */
export const notificationsWanted = () => wanted;

/** Turns the notifications of this device on or off at once and keeps the choice for the next start. */
export const setNotificationsWanted = (next: boolean) => {
  wanted = next;

  try {
    localStorage.setItem(NOTIFICATIONS_KEY, String(next));
  } catch {
    // The next start turns the notifications on again.
  }
};
