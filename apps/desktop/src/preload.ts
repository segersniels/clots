import type {
  AppUpdateState,
  DesktopAppBridge,
  DesktopBridge,
  InstallStep,
} from "@clots/contracts";
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

/** The calls of the setup page. Only the app's own setup page gets them, never the web client of a server. */
const bridge: DesktopBridge = {
  checks: () => ipcRenderer.invoke("setup:checks"),
  loginClaude: () => ipcRenderer.invoke("setup:login"),
  cancelLogin: () => ipcRenderer.invoke("setup:cancel-login"),
  installServer: async (onStep) => {
    const listener = (_event: IpcRendererEvent, step: InstallStep) => onStep(step);
    ipcRenderer.on("setup:install-step", listener);

    try {
      return await ipcRenderer.invoke("setup:install");
    } finally {
      ipcRenderer.removeListener("setup:install-step", listener);
    }
  },
  openLocal: (addServers) => ipcRenderer.invoke("setup:open-local", addServers),
  openStart: () => ipcRenderer.invoke("setup:open-start"),
  connect: (address, mode) => ipcRenderer.invoke("setup:connect", address, mode),
};

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("clotsDesktop", bridge);
}

/** The calls that every page gets: notifications that lead back to the app, and the app's own update. */
const appBridge: DesktopAppBridge = {
  revealWindow: () => ipcRenderer.invoke("app:reveal-window"),
  updateState: () => ipcRenderer.invoke("app:update-state"),
  onUpdateState: (onState) => {
    const listener = (_event: IpcRendererEvent, state: AppUpdateState) => onState(state);
    ipcRenderer.on("app:update-changed", listener);

    return () => ipcRenderer.removeListener("app:update-changed", listener);
  },
  checkForUpdates: () => ipcRenderer.invoke("app:check-for-updates"),
  onCheckForUpdates: (onCheck) => {
    const listener = () => onCheck();
    ipcRenderer.on("app:check-for-updates-requested", listener);

    return () => ipcRenderer.removeListener("app:check-for-updates-requested", listener);
  },
  downloadUpdate: () => ipcRenderer.invoke("app:download-update"),
  installUpdate: () => ipcRenderer.invoke("app:install-update"),
  setBadgeCount: (count) => ipcRenderer.invoke("app:set-badge-count", count),
  serverMode: () => ipcRenderer.invoke("app:server-mode"),
  notificationsBlocked: () => ipcRenderer.invoke("app:notifications-blocked"),
  openNotificationSettings: () => ipcRenderer.invoke("app:open-notification-settings"),
  onAddServer: (onAdd) => {
    const listener = () => onAdd();
    ipcRenderer.on("app:add-server-requested", listener);

    return () => ipcRenderer.removeListener("app:add-server-requested", listener);
  },
  runOnThisMachine: (servers) => ipcRenderer.invoke("app:run-on-this-machine", servers),
  onRunOnThisMachine: (onRun) => {
    const listener = () => onRun();
    ipcRenderer.on("app:run-on-this-machine-requested", listener);

    return () => ipcRenderer.removeListener("app:run-on-this-machine-requested", listener);
  },
  forgetServer: () => ipcRenderer.invoke("app:forget-server"),
  speechAvailable: () => ipcRenderer.invoke("app:speech-available"),
  prepareSpeech: () => ipcRenderer.invoke("app:prepare-speech"),
  transcribe: (pcm) => ipcRenderer.invoke("app:transcribe", pcm),
};

contextBridge.exposeInMainWorld("clotsApp", appBridge);
