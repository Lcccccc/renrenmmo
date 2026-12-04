import { Worker } from 'node:worker_threads';
import type { GameMap, Point } from '@mmo/shared';
import { errorText } from './errors';
import type { SyncBatch, SyncInput } from './snapshots';

export interface PathJob { id: number; seq: number; from: Point; to: Point }
export interface PathResult extends PathJob { path: Point[] | null }
// 远程角色会同时在障碍物两侧追停；保留有界批次，但避免突发绕墙请求排队数百毫秒。
export const PATH_BATCH = 32;
type Status = 'idle' | 'busy' | 'offline';
export interface WorldCompute {
  readonly pathCapacity: number;
  readonly hasPaths: boolean;
  readonly sync?: { readonly status: Status; run(input: SyncInput, done: (out: SyncBatch | null) => void): void };
  submit(jobs: PathJob[], done: (batch: PathJob[], result: PathResult[] | null) => void): void;
}

/** 每条线程至多占有一个批次。积压留在世界的每玩家单个目的地里。 */
class Lane<I, O> {
  private worker?: Worker;
  private done?: (value: O | null) => void;
  private stopped = false;
  private retry?: NodeJS.Timeout;

  constructor(private readonly role: 'path' | 'sync', private readonly map?: GameMap) { this.start(); }

  get status(): Status { return !this.worker ? 'offline' : this.done ? 'busy' : 'idle'; }

  private start(): void {
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { role: this.role, map: this.map } });
    this.worker = worker;
    worker.on('message', (result: O) => {
      const done = this.done;
      this.done = undefined;
      done?.(result);
    });
    worker.on('error', err => console.error(`[计算线程] ${this.role}：${errorText(err)}`));
    worker.on('exit', () => {
      this.worker = undefined;
      const done = this.done;
      this.done = undefined;
      if (!this.stopped) {
        done?.(null);
        this.retry = setTimeout(() => this.start(), 1000);
      }
    });
  }

  run(input: I, done: (value: O | null) => void): void {
    this.done = done;
    this.worker!.postMessage(input);
  }

  close(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    void this.worker?.terminate();
  }
}

export class ComputePool implements WorldCompute {
  private readonly paths: Lane<PathJob[], PathResult[]>[];
  readonly sync?: Lane<SyncInput, SyncBatch>;
  constructor(map: GameMap, pathCount: number, sync: boolean) {
    this.paths = Array.from({ length: pathCount }, () => new Lane('path', map));
    if (sync) this.sync = new Lane('sync');
  }
  get pathCapacity(): number {
    return this.paths.reduce((n, lane) => n + (lane.status === 'idle' ? PATH_BATCH : 0), 0);
  }
  get hasPaths(): boolean { return this.paths.some(lane => lane.status !== 'offline'); }
  submit(jobs: PathJob[], done: (jobs: PathJob[], result: PathResult[] | null) => void): void {
    let i = 0;
    for (const lane of this.paths) {
      if (i >= jobs.length) break;
      if (lane.status !== 'idle') continue;
      const batch = jobs.slice(i, i + PATH_BATCH);
      i += batch.length;
      lane.run(batch, result => done(batch, result));
    }
  }
  close(): void { this.sync?.close(); for (const lane of this.paths) lane.close(); }
}
