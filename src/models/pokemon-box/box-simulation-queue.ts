export interface BoxWorker {
  call(
    progress: unknown,
    parameters: (index: number, length: number) => unknown,
  ): Promise<unknown[]>;
}

interface WorkerPool extends BoxWorker {
  reject(): void;
  close(): void;
}

// 画面を開き直しても、前の画面で開始したIndexedDB読込や圧縮が終わるまで待つ。
let lastSimulation = Promise.resolve();

export class BoxSimulationQueue {
  private pending = false;
  private running = false;
  private needsConfig = true;
  private closed = false;
  private worker?: WorkerPool;

  constructor(
    private createWorker: () => WorkerPool,
    private simulate: (worker: BoxWorker, setConfig: boolean) => Promise<void>,
  ) {}

  get busy() {
    return this.pending || this.running;
  }

  get canApplyResult() {
    return !this.closed && !this.pending;
  }

  async waitUntilIdle() {
    while (this.busy) await lastSimulation;
    return !this.closed;
  }

  request(setConfig = false) {
    if (this.closed) return;
    this.needsConfig ||= setConfig;
    if (this.pending) return;
    this.pending = true;

    lastSimulation = lastSimulation.then(async () => {
      if (this.closed) return;
      this.pending = false;
      this.running = true;
      try {
        const worker = (this.worker ??= this.createWorker());
        const updateConfig = this.needsConfig;
        this.needsConfig = false;
        await this.simulate(
          {
            call: (...args) => {
              // テーブル読込中に画面を離れた場合、破棄済みWorkerへ送ると応答が返らない。
              if (this.closed) throw new Error('ボックス画面は終了しました');
              return worker.call(...args);
            },
          },
          updateConfig,
        );
      } catch (error) {
        if (!this.closed) {
          this.disposeWorker();
          console.error('ボックス一覧の計算に失敗しました', error);
        }
      } finally {
        this.running = false;
      }
    });
  }

  private disposeWorker() {
    this.worker?.reject();
    this.worker?.close();
    this.worker = undefined;
    this.needsConfig = true;
  }

  close() {
    this.closed = true;
    this.pending = false;
    this.disposeWorker();
  }
}
