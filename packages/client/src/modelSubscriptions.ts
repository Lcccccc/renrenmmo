type ModelListener<T> = (model: T | null) => void;

interface Request<T> {
  listeners: Set<ModelListener<T>>;
  retryMs: number;
  timer?: ReturnType<typeof setTimeout>;
}

/** 同一份素材共用下载和退避；最后一个使用者离场或换装时停止重试。 */
export class ModelSubscriptions<K, T> {
  private readonly waiting = new Map<K, Request<T>>();

  constructor(private readonly load: (key: K) => Promise<T | null>) {}

  watch(key: K, listener: ModelListener<T>): () => void {
    let request = this.waiting.get(key);
    if (!request) {
      request = { listeners: new Set([listener]), retryMs: 1000 };
      this.waiting.set(key, request);
      void this.fetch(key, request);
    } else {
      request.listeners.add(listener);
      if (request.timer !== undefined) listener(null);
    }
    return () => {
      if (this.waiting.get(key) !== request) return;
      request.listeners.delete(listener);
      if (!request.listeners.size) {
        clearTimeout(request.timer);
        this.waiting.delete(key);
      }
    };
  }

  /** 头像、预览或掉落先载入素材时，等待重试的穿戴者也可以立即使用。 */
  ready(key: K, model: T): void {
    const request = this.waiting.get(key);
    if (!request) return;
    clearTimeout(request.timer);
    this.waiting.delete(key);
    for (const listener of request.listeners) listener(model);
    request.listeners.clear();
  }

  private async fetch(key: K, request: Request<T>): Promise<void> {
    const model = await this.load(key);
    if (this.waiting.get(key) !== request) return;
    if (model !== null) {
      this.ready(key, model);
      return;
    }
    const firstFailure = request.timer === undefined;
    request.timer = setTimeout(() => void this.fetch(key, request), request.retryMs);
    request.retryMs = Math.min(request.retryMs * 2, 30_000);
    if (firstFailure) for (const listener of request.listeners) listener(null);
  }
}
