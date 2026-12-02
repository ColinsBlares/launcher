import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";

type LogEntry = {
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
  data?: unknown;
};

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ROTATED_FILES = 5;

function redact(value: unknown, key = ""): unknown {
  if (/token|password|passwd|secret|authorization|cookie|api[-_]?key/i.test(key)) return "[REDACTED]";
  if (Array.isArray(value)) return value.map(item => redact(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => [childKey, redact(childValue, childKey)]));
  }
  if (typeof value === "string" && value.length > 4000) return value.slice(0, 4000) + "…[truncated]";
  return value;
}

export class LogManager {
  private readonly directory: string;

  constructor(userDataDirectory: string) {
    this.directory = join(userDataDirectory, "logs");
    mkdirSync(this.directory, { recursive: true });
  }

  debug(scope: string, message: string, data?: unknown): void { this.write("debug", scope, message, data); }
  info(scope: string, message: string, data?: unknown): void { this.write("info", scope, message, data); }
  warn(scope: string, message: string, data?: unknown): void { this.write("warn", scope, message, data); }
  error(scope: string, message: string, data?: unknown): void { this.write("error", scope, message, data); }

  private write(level: LogLevel, scope: string, message: string, data?: unknown): void {
    try {
      mkdirSync(this.directory, { recursive: true });
      const file = join(this.directory, "launcher.log");
      if (existsSync(file) && statSync(file).size >= MAX_FILE_BYTES) this.rotate(file);
      const entry: LogEntry = {
        timestamp: new Date().toISOString(),
        level,
        scope: scope.slice(0, 80),
        message: message.slice(0, 2000),
        ...(data === undefined ? {} : { data: redact(data) })
      };
      appendFileSync(file, JSON.stringify(entry) + "\n", { encoding: "utf8", mode: 0o600 });
    } catch (error) {
      // Logging must never crash or interrupt launcher operations.
      console.error("Remember RP logging failed:", error);
    }
  }

  private rotate(file: string): void {
    for (let index = MAX_ROTATED_FILES; index >= 1; index -= 1) {
      const source = index === 1 ? file : `${file}.${index - 1}`;
      const destination = `${file}.${index}`;
      if (!existsSync(source)) continue;
      if (index === MAX_ROTATED_FILES && existsSync(destination)) unlinkSync(destination);
      if (index < MAX_ROTATED_FILES && existsSync(destination)) unlinkSync(destination);
      renameSync(source, destination);
    }
  }
}
