export type LauncherSettings = {
  mintPath: string;
  gameDirectory: string;
  serverAddress: string;
  playerName: string;
  discordInviteUrl: string;
  discordSupportUrl: string;
  discordClientId: string;
  discordPresenceEnabled: boolean;
};

export type UpdateStatus =
  | "idle" | "development" | "not-configured" | "checking" | "available"
  | "up-to-date" | "downloading" | "downloaded" | "cancelled" | "error";

export type UpdateState = {
  status: UpdateStatus;
  currentVersion: string;
  version?: string;
  releaseName?: string;
  releaseNotes?: string | Array<{ note?: string }>;
  releaseUrl?: string;
  message: string;
  percent?: number;
  transferred?: number;
  total?: number;
  bytesPerSecond?: number;
};

export type MintOperationSnapshot = { active: string | null; queued: number };

export type MintStatus = {
  installed: boolean;
  mintPath: string;
  running: boolean;
  error?: string;
};

export type MintStateEvent = {
  state: "ready" | "stopped" | "error" | string;
  commands?: string[];
  message?: string;
  code?: number | null;
  signal?: string | null;
};

export type MintProgressEvent = {
  event: string;
  stage?: string;
  phase?: string;
  message?: string;
  completedBytes: number;
  totalBytes: number;
  [key: string]: unknown;
};

export type MintTrustEvent = {
  id: string | number;
  requestId: string | number;
  server: string;
  previousKey: string;
  candidateKey: string;
  [key: string]: unknown;
};

export interface LauncherEventMap {
  "mint:state": MintStateEvent;
  "mint:event": MintProgressEvent;
  "mint:trust-required": MintTrustEvent;
  "mint:log": string;
  "mint:operation-state": MintOperationSnapshot;
  "app:close-requested": Record<string, never>;
  "updater:status": UpdateState;
  "discord:status": { connected: boolean; message: string };
}

export interface LauncherApi {
  getUpdateStatus(): Promise<UpdateState>;
  checkForUpdates(): Promise<UpdateState>;
  openUpdateRelease(url?: string): Promise<boolean>;
  downloadUpdate(): Promise<UpdateState>;
  cancelUpdateDownload(): Promise<UpdateState>;
  getDiscordStatus(): Promise<{ connected: boolean; message: string }>;
  openDiscordLink(kind: "community" | "support"): Promise<boolean>;
  installUpdate(): Promise<boolean>;
  getSettings(): Promise<LauncherSettings>;
  detectGameDirectory(): Promise<string>;
  isGameRunning(): Promise<boolean>;
  minimizeWindow(): Promise<void>;
  closeWindow(): Promise<void>;
  confirmCloseWindow(): Promise<boolean>;
  setSettings(patch: Partial<LauncherSettings>): Promise<LauncherSettings>;
  getMintStatus(): Promise<MintStatus>;
  startMint(): Promise<{ running: boolean; commands: string[] }>;
  listServers(): Promise<unknown>;
  prepare(server: string): Promise<unknown>;
  launch(server: string): Promise<{ status?: string; [key: string]: unknown }>;
  cancel(targetId: number): Promise<unknown>;
  confirmTrust(data: Record<string, unknown>): Promise<unknown>;
  shutdownMint(): Promise<boolean>;
  on<K extends keyof LauncherEventMap>(channel: K, callback: (data: LauncherEventMap[K]) => void): () => void;
}
