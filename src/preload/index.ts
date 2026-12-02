import { contextBridge, ipcRenderer } from "electron";
import type { LauncherApi, LauncherEventMap } from "../shared/ipc";

const allowedEvents: Array<keyof LauncherEventMap> = [
  "mint:state",
  "mint:event",
  "mint:trust-required",
  "mint:log",
  "mint:operation-state",
  "app:close-requested",
  "updater:status",
  "discord:status"
];

const api: LauncherApi = {
  getUpdateStatus: () => ipcRenderer.invoke("updater:get-status"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  openUpdateRelease: (url?: string) => ipcRenderer.invoke("updater:open-release", url),
  downloadUpdate: () => ipcRenderer.invoke("updater:download"),
  cancelUpdateDownload: () => ipcRenderer.invoke("updater:cancel-download"),
  getDiscordStatus: () => ipcRenderer.invoke("discord:get-status"),
  openDiscordLink: (kind: "community" | "support") => ipcRenderer.invoke("discord:open-link", kind),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  getSettings: () => ipcRenderer.invoke("app:get-settings"),
  detectGameDirectory: () => ipcRenderer.invoke("game:detect"),
  isGameRunning: () => ipcRenderer.invoke("game:is-running"),
  minimizeWindow: () => ipcRenderer.invoke("window:minimize"),
  closeWindow: () => ipcRenderer.invoke("window:close"),
  confirmCloseWindow: () => ipcRenderer.invoke("window:confirm-close"),
  setSettings: (patch) => ipcRenderer.invoke("app:set-settings", patch),
  getMintStatus: () => ipcRenderer.invoke("mint:status"),
  startMint: () => ipcRenderer.invoke("mint:start"),
  listServers: () => ipcRenderer.invoke("mint:servers"),
  prepare: (server: string) => ipcRenderer.invoke("mint:prepare", server),
  launch: (server: string) => ipcRenderer.invoke("mint:launch", server),
  cancel: (targetId: number) => ipcRenderer.invoke("mint:cancel", targetId),
  confirmTrust: (data: Record<string, unknown>) => ipcRenderer.invoke("mint:trust-confirm", data),
  shutdownMint: () => ipcRenderer.invoke("mint:shutdown"),
  on: <K extends keyof LauncherEventMap>(channel: K, callback: (data: LauncherEventMap[K]) => void) => {
    if (!allowedEvents.includes(channel)) return () => undefined;
    const listener = (_event: Electron.IpcRendererEvent, data: LauncherEventMap[K]) => callback(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  }
};

contextBridge.exposeInMainWorld("launcher", api);
