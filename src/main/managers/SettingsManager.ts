import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export class SettingsManager<T extends Record<string, unknown>> {
  constructor(
    private readonly filePath: string,
    private readonly defaults: T,
    private readonly normalize: (value: Record<string, unknown>) => T
  ) {}

  exists(): boolean {
    return existsSync(this.filePath);
  }

  load(): T {
    let stored: Record<string, unknown> = {};
    if (this.exists()) {
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        stored = parsed as Record<string, unknown>;
      }
    }
    return this.normalize({ ...this.defaults, ...stored });
  }

  save(value: T): T {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    try {
      writeFileSync(temporaryPath, JSON.stringify(value, null, 2), { encoding: "utf8", mode: 0o600 });
      renameSync(temporaryPath, this.filePath);
      return value;
    } catch (error) {
      try {
        if (existsSync(temporaryPath)) {
          const { unlinkSync } = require("node:fs") as typeof import("node:fs");
          unlinkSync(temporaryPath);
        }
      } catch {
        // Preserve the original persistence error.
      }
      throw error;
    }
  }
}
