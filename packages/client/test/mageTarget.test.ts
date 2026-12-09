import { describe, expect, it, vi } from 'vitest';
import { Game } from '../src/game';
import type { MageCast } from '@mmo/shared';

function setup(casting: boolean) {
  const game: Game = Object.create(Game.prototype);
  const cast: MageCast = { id: 7, skill: 'arcaneBurst', start: 0, until: 1200, center: { x: 85, z: 80 } };
  const send = vi.fn(), hideTarget = vi.fn(), dispose = vi.fn();
  const targeting = { targetId: 2, clear() { this.targetId = 0; } };
  Object.assign(game, {
    selfId: 1, selectedId: 2, mageCast: casting ? cast : null, castRequestedUntil: 0,
    castVersions: new Map([[1, 7]]), selfView: { setMageCast: vi.fn() },
    remotes: new Map([[2, { view: { root: {}, dispose } }]]), drops: new Map(),
    net: { send, serverNow: () => 1200 }, targeting, targetSeq: 3,
    local: { display: { preparing: false }, cancelJumpRun: () => false }, input: { cancelAttack: vi.fn() },
    autoAttack: { active: false, finish: vi.fn() },
    sparks: { cancelFor: vi.fn() }, telegraphs: { remove: vi.fn() },
    skillEffects: { remove: vi.fn() }, mageEffects: { remove: vi.fn(), cast: vi.fn() },
    hud: { hideTarget, setCast: vi.fn() }, ring: { hide: vi.fn() },
    portraits: { queue: { bind: vi.fn() } },
  });
  const chase = () => Reflect.apply(Reflect.get(game, 'chaseTarget'), game, [1200]);
  return { game, send, hideTarget, dispose, targeting, chase };
}

describe('地面施法期间的目标离场', () => {
  it('收到权威读条结束通知后才同步清理离场目标，期间立即关闭头像菜单', () => {
    const s = setup(true);
    s.game.handleMessage({ t: 'leave', ids: [2] });
    expect(s.hideTarget).toHaveBeenCalledOnce();
    expect(s.dispose).toHaveBeenCalledOnce();
    s.chase();
    expect(s.send).not.toHaveBeenCalled();
    expect(s.targeting.targetId).toBe(2);
    s.game.handleMessage({ t: 'castState', id: 1, castId: 7, cast: null });
    s.chase();
    expect(s.send.mock.calls).toEqual([[{ t: 'target', id: 0, seq: 4, stopMove: undefined }]]);
    expect(s.targeting.targetId).toBe(0);
    s.chase();
    expect(s.send).toHaveBeenCalledOnce();
  });
  it('未施法时仍立即清理离场目标', () => {
    const s = setup(false);
    s.game.handleMessage({ t: 'leave', ids: [2] });
    expect(s.targeting.targetId).toBe(0);
    expect(s.send).toHaveBeenCalledWith({ t: 'target', id: 0, seq: 4, stopMove: undefined });
  });
});
