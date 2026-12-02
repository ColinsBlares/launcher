export type MintOperationSnapshot = {
  active: string | null;
  queued: number;
};

type QueueTask<T> = {
  name: string;
  operation: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

export class MintOperationQueue {
  private tasks: QueueTask<unknown>[] = [];
  private active: string | null = null;
  private draining = false;
  private readonly onState: (state: MintOperationSnapshot) => void;

  constructor(onState: (state: MintOperationSnapshot) => void = () => undefined) {
    this.onState = onState;
  }

  snapshot(): MintOperationSnapshot {
    return { active: this.active, queued: this.tasks.length };
  }

  run<T>(name: string, operation: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.tasks.push({
        name,
        operation,
        resolve: resolve as (value: unknown) => void,
        reject
      });
      this.publish();
      void this.drain();
    });
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.tasks.length > 0) {
        const task = this.tasks.shift()!;
        this.active = task.name;
        this.publish();
        try {
          task.resolve(await task.operation());
        } catch (error) {
          task.reject(error);
        } finally {
          this.active = null;
          this.publish();
        }
      }
    } finally {
      this.draining = false;
      // A task may be queued between the final loop check and clearing the flag.
      if (this.tasks.length > 0) void this.drain();
    }
  }

  private publish(): void {
    this.onState(this.snapshot());
  }
}
