import { afterEach, expect, it, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import { CombatFeedback } from '../src/combatFeedback';
afterEach(() => vi.unstubAllGlobals());
it('镜头反馈不累积，不改变位置，关闭与减少动态效果即时清理', () => {
  const flash = { className: '', style: { opacity: '' }, setAttribute: vi.fn(), remove: vi.fn() };
  const reduced = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal('document', { createElement: () => flash, body: { append: vi.fn() } });
  vi.stubGlobal('window', { matchMedia: () => reduced });
  const fx = new CombatFeedback(), camera = new PerspectiveCamera(), position = camera.position.clone();
  fx.trigger(1000); fx.update(camera, 1030, 390, 844);
  expect(camera.view?.enabled).toBe(true); expect(Math.abs(camera.view!.offsetX)).toBeLessThanOrEqual(2);
  expect(Number(flash.style.opacity)).toBeLessThanOrEqual(.04); expect(camera.position).toEqual(position);
  fx.trigger(1050); fx.update(camera, 1141, 390, 844); expect(camera.view?.enabled).toBe(false);
  fx.trigger(1250); fx.update(camera, 1260, 390, 844); fx.setEnabled(false);
  expect(camera.view?.enabled).toBe(false); expect(flash.style.opacity).toBe('0');
  fx.setEnabled(true); reduced.matches = true; fx.trigger(1500); fx.update(camera, 1510, 390, 844);
  expect(camera.view?.enabled).toBe(false); fx.dispose(); expect(flash.remove).toHaveBeenCalledOnce();
});
