export type LogItem = { title: string; detail: string; time: string };

export const formatBytes = (bytes?: number): string =>
  bytes == null ? "" : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export const timeNow = (): string =>
  new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

export const formatSpeed = (bytesPerSecond?: number): string => {
  if (bytesPerSecond == null || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return "—";
  if (bytesPerSecond < 1024) return `${Math.round(bytesPerSecond)} Б/с`;
  if (bytesPerSecond < 1024 * 1024) return `${(bytesPerSecond / 1024).toFixed(1)} КБ/с`;
  return `${(bytesPerSecond / 1024 / 1024).toFixed(2)} МБ/с`;
};
