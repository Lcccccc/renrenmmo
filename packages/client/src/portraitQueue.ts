import { appearanceSeed, isMonsterKind, skinToneFor } from '@mmo/shared';
import type { Appearance, MonsterKind } from '@mmo/shared';
import { creaturePortraitId } from './creatureLooks';

export interface PlayerPortraitRequest { kind: 'player'; name: string; appearance: Appearance }
export type PortraitRequest = PlayerPortraitRequest | { kind: 'monster'; monsterKind: MonsterKind; level?: number };
export function monsterPortraitRequest(kind: unknown, level?: number): PortraitRequest | null {
  return isMonsterKind(kind) ? { kind: 'monster', monsterKind: kind, level } : null;
}
type Slot = 'self' | 'target';
interface Binding { key: string; request: PortraitRequest; show: (image: string | null) => void }

export function portraitKey(request: PortraitRequest): string {
  if (request.kind === 'monster') return `monster:${creaturePortraitId(request.monsterKind, request.level)}`;
  const { name, appearance } = request;
  return ['player', appearanceSeed(name), appearance.model, appearance.body, appearance.hair, skinToneFor(name, appearance)].join(':');
}

/** 只为当前需要的头像排队，切换目标后的旧结果不能覆盖新头像。 */
export class PortraitQueue {
  private readonly bindings = new Map<Slot, Binding>();
  private readonly cache = new Map<string, string | null>();
  private busy = false;
  private disposed = false;

  constructor(private readonly render: (request: PortraitRequest) => Promise<string>, private readonly limit = 32) {}

  bind(slot: Slot, request: PortraitRequest | null, show: Binding['show']): void {
    if (this.disposed) return;
    if (!request) { this.bindings.delete(slot); show(null); return; }
    const key = portraitKey(request);
    const previous = this.bindings.get(slot);
    this.bindings.set(slot, { key, request: request.kind === 'player'
      ? { ...request, appearance: { ...request.appearance } } : { ...request }, show });
    if (previous?.key === key) return;
    const image = this.cache.get(key);
    if (image !== undefined) { this.cache.delete(key); this.cache.set(key, image); }
    show(image ?? null);
  }

  update(): void {
    if (this.disposed || this.busy) return;
    const next = [...this.bindings.values()].find(binding => !this.cache.has(binding.key));
    if (!next) return;
    this.busy = true;
    void this.render(next.request).then(image => this.complete(next.key, image), () => this.complete(next.key, null));
  }

  dispose(): void {
    this.disposed = true;
    this.bindings.clear();
    this.cache.clear();
  }

  private complete(key: string, image: string | null): void {
    this.busy = false;
    if (this.disposed) return;
    // 失败也记入有限缓存，避免不支持读回的设备每帧重复尝试。
    this.cache.set(key, image);
    while (this.cache.size > this.limit) this.cache.delete(this.cache.keys().next().value!);
    for (const binding of this.bindings.values()) if (binding.key === key) binding.show(image);
  }
}
