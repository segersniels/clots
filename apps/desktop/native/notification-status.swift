// Prints whether macOS allows the notifications of the app that contains this helper: "denied",
// "allowed" or "unknown". Electron has no call for it. The helper sits in Clots.app/Contents/MacOS,
// so its main bundle is the app, and the setting that it reads is the app's.
import Foundation
import UserNotifications

let done = DispatchSemaphore(value: 0)
var status = "unknown"

UNUserNotificationCenter.current().getNotificationSettings { settings in
  status = settings.authorizationStatus == .denied ? "denied" : "allowed"
  done.signal()
}

// A helper that gets no answer reports "unknown", so the app shows the normal row.
_ = done.wait(timeout: .now() + 2)
print(status)
