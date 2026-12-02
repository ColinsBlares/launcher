import type { LauncherSettings, MintTrustEvent, UpdateState } from "../../shared/ipc";

export type DiscordStatus = { connected: boolean; message: string };

export const DEFAULT_SETTINGS: LauncherSettings = {
  mintPath: "D:\\\\MiNT\\\\Launcher.exe",
  gameDirectory: "",
  serverAddress: "127.0.0.1:22005",
  playerName: "Player",
  discordInviteUrl: "",
  discordSupportUrl: "",
  discordClientId: "",
  discordPresenceEnabled: false
};

export const DEFAULT_UPDATE: UpdateState = {
  status: "idle",
  message: "Загружаем состояние обновлений...",
  currentVersion: "0.1.16"
};

export const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error ? error.message : typeof error === "string" ? error : fallback;

export function isMintTrustEvent(value: unknown): value is MintTrustEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, unknown>;
  return (typeof event.id === "string" || typeof event.id === "number")
    && (typeof event.requestId === "string" || typeof event.requestId === "number")
    && typeof event.server === "string"
    && typeof event.previousKey === "string"
    && typeof event.candidateKey === "string";
}
