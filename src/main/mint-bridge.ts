import { ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { dirname } from "node:path";
import { createInterface } from "node:readline";

type MintMessage = {
  event?: string;
  commands?: unknown;
  id?: number;
  ok?: boolean;
  result?: unknown;
  error?: { code?: string; message?: string };
};
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

export class MintBridge {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((error: Error) => void) | null = null;
  private readyTimer: NodeJS.Timeout | null = null;
  private startPromise: Promise<{ running: boolean; commands: string[] }> | null = null;
  private ready = false;
  private notify: (channel: string, data: unknown) => void;
  private commandSet = new Set<string>();

  constructor(notify: (channel: string, data: unknown) => void) { this.notify = notify; }
  isRunning() { return !!this.child && !this.child.killed; }

  start(executable: string, workingDirectory = dirname(executable)): Promise<{ running: boolean; commands: string[] }> {
    if (this.startPromise) return this.startPromise;
    if (this.isRunning() && this.ready) return Promise.resolve({ running: true, commands: [...this.commandSet] });

    this.ready = false;
    this.commandSet.clear();
    this.child = spawn(executable, ["--api"], {
      cwd: workingDirectory,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    const current = this.child;
    const ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
      this.readyTimer = setTimeout(() => {
        const error = new Error("MiNT API не прислал событие ready за 20 секунд");
        this.failAll(error);
        if (this.child === current && !current.killed) current.kill();
        reject(error);
      }, 20000);
      this.readyTimer.unref();
    });

    const lines = createInterface({ input: current.stdout });
    lines.on("line", line => this.handleLine(line));
    current.stderr.on("data", chunk => {
      const message = String(chunk).trim();
      if (message) this.notify("mint:log", message);
    });
    current.on("error", err => {
      this.failAll(err);
      this.notify("mint:state", { state: "error", message: err.message });
    });
    current.on("exit", (code, signal) => {
      this.failAll(new Error(`MiNT завершился (code=${code}, signal=${signal})`));
      if (this.child === current) this.child = null;
      this.notify("mint:state", { state: "stopped", code, signal });
    });

    const startPromise = ready.then(() => {
      this.ready = true;
      this.notify("mint:state", { state: "ready", commands: [...this.commandSet] });
      return { running: true, commands: [...this.commandSet] };
    }).finally(() => {
      if (this.readyTimer) clearTimeout(this.readyTimer);
      this.readyTimer = null;
      this.readyResolve = null;
      this.readyReject = null;
      this.startPromise = null;
    });
    this.startPromise = startPromise;
    return startPromise;
  }

  private handleLine(line: string) {
    let message: MintMessage;
    try { message = JSON.parse(line) as MintMessage; }
    catch { this.notify("mint:log", `Не JSON от MiNT: ${line}`); return; }

    if (message.event === "ready") {
      const commands = Array.isArray(message.commands)
        ? message.commands.filter((command): command is string => typeof command === "string")
        : [];
      this.commandSet = new Set(commands);
      this.ready = true;
      if (this.readyTimer) clearTimeout(this.readyTimer);
      this.readyTimer = null;
      this.readyResolve?.();
      this.readyResolve = null;
      this.readyReject = null;
      return;
    }
    if (message.event) {
      this.notify("mint:event", message);
      if (message.event === "trust.required") this.notify("mint:trust-required", message);
      return;
    }
    if (typeof message.id === "number" && this.pending.has(message.id)) {
      const item = this.pending.get(message.id)!;
      clearTimeout(item.timer);
      this.pending.delete(message.id);
      if (message.ok) item.resolve(message.result);
      else item.reject(new Error(`${message.error?.code ?? "MINT_ERROR"}: ${message.error?.message ?? "Неизвестная ошибка MiNT"}`));
    }
  }

  request(command: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.child || !this.child.stdin.writable || !this.ready) return Promise.reject(new Error("MiNT API не запущен или ещё не готов"));
    if (this.commandSet.size && !this.commandSet.has(command)) return Promise.reject(new Error(`Команда ${command} не поддерживается этой версией MiNT`));
    const id = this.nextId++;
    const payload = JSON.stringify({ id, command, ...params }) + "\n";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Таймаут команды MiNT: ${command}`));
      }, 120000);
      this.pending.set(id, { resolve, reject, timer });
      this.child!.stdin.write(payload, "utf8", error => {
        if (error) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(error);
        }
      });
    });
  }

  private failAll(error: Error) {
    this.ready = false;
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.reject(error);
    }
    this.pending.clear();
    this.readyReject?.(error);
    this.readyReject = null;
    this.readyResolve = null;
  }

  kill() {
    this.failAll(new Error("Лаунчер закрывается"));
    if (this.child && !this.child.killed) this.child.kill();
    this.child = null;
  }
}
