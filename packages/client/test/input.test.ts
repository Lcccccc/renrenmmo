import { expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { CameraRig } from '../src/camera';
import { Input } from '../src/input';

function makeCanvas(): HTMLElement {
  const captured = new Set<number>();
  const canvas = new EventTarget();
  return Object.assign(canvas, {
    ownerDocument: { elementFromPoint: () => canvas },
    setPointerCapture: (id: number) => captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
    releasePointerCapture: (id: number) => captured.delete(id),
    classList: { add() {}, remove() {} },
    getBoundingClientRect: () => ({ left: 5, top: 8, width: 100, height: 100 }),
  }) as unknown as HTMLElement;
}

function mouse(canvas: HTMLElement, type: string, x: number, y: number, button: number, buttons: number): void {
  canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
    pointerType: 'mouse', pointerId: 1, clientX: x, clientY: y, button, buttons,
  }));
}

it('点商人用指针事件触发一次，抬指不再给刚打开的商品补发点击', () => {
  const canvas = makeCanvas();
  const picks: number[][] = [];
  new Input(canvas, new PerspectiveCamera(), () => {}, (x, y) => {
    picks.push([x, y]);
    return true;
  });
  const point = { pointerType: 'touch', pointerId: 1, clientX: 35, clientY: 44 };
  canvas.dispatchEvent(Object.assign(new Event('pointerdown'), point));
  canvas.dispatchEvent(Object.assign(new Event('pointerup'), point));
  const end = new Event('touchend', { cancelable: true });
  canvas.dispatchEvent(end);
  expect(picks).toEqual([[30, 36]]);
  expect(end.defaultPrevented).toBe(true);
});

it('按住左键再按右键，只有在画布上才能从移动切到旋转', () => {
  const canvas = makeCanvas();
  const rotate = vi.fn(), move = vi.fn();
  const input = new Input(canvas, new PerspectiveCamera(), move, () => false, undefined, rotate);
  mouse(canvas, 'pointerdown', 50, 50, 0, 1);
  move.mockClear();
  mouse(canvas, 'pointermove', 50, 50, 2, 3);
  mouse(canvas, 'pointermove', 70, 42, -1, 3);
  expect(rotate).toHaveBeenCalledWith(5, 1);
  mouse(canvas, 'pointermove', 70, 42, 2, 1);
  input.update(performance.now() + 1000);
  expect(move).not.toHaveBeenCalled();
  mouse(canvas, 'pointerup', 70, 42, 0, 0);

  vi.spyOn(canvas.ownerDocument, 'elementFromPoint').mockReturnValue(null);
  mouse(canvas, 'pointerdown', 50, 50, 0, 1);
  mouse(canvas, 'pointermove', 160, 50, 2, 3);
  mouse(canvas, 'pointermove', 180, 50, -1, 3);
  expect(rotate).toHaveBeenCalledTimes(1);
});

it('右键只旋转，之后左键按新视角命中同一个地面坐标', () => {
  const canvas = makeCanvas();
  const rig = new CameraRig(canvas, 1);
  rig.snapTo(10, 20);
  const move = vi.fn<(x: number, z: number) => void>();
  const pick = vi.fn(() => false);
  const rotate = vi.fn((yaw: number, pitch: number) => rig.rotateBy(yaw, pitch));
  const input = new Input(canvas, rig.camera, move, pick, undefined, rotate);
  mouse(canvas, 'pointerdown', 50, 50, 2, 2);
  expect(canvas.hasPointerCapture(1)).toBe(true);
  mouse(canvas, 'pointermove', 130, 10, -1, 2);
  expect(rotate).toHaveBeenCalledWith(20, 5);
  mouse(canvas, 'pointerup', 130, 10, 2, 0);
  mouse(canvas, 'pointermove', 300, 80, -1, 0);
  input.update(2000);
  expect(canvas.hasPointerCapture(1)).toBe(false);
  expect(rotate).toHaveBeenCalledTimes(1);
  expect(pick).not.toHaveBeenCalled();
  expect(move).not.toHaveBeenCalled();

  rig.camera.updateMatrixWorld();
  const projected = new Vector3(12, 0, 19).project(rig.camera);
  mouse(canvas, 'pointerdown', 5 + (1 + projected.x) * 50, 8 + (1 - projected.y) * 50, 0, 1);
  expect(pick).toHaveBeenCalledOnce();
  expect(move).toHaveBeenCalledOnce();
  const [x, z] = move.mock.calls[0];
  expect(x).toBeCloseTo(12);
  expect(z).toBeCloseTo(19);
});

it.each(['pointercancel', 'lostpointercapture', 'blur', 'release'])('拖动遇到 %s 后必须重新按右键', (reason) => {
  const canvas = makeCanvas();
  const rotate = vi.fn(), pick = vi.fn(() => true);
  const input = new Input(canvas, new PerspectiveCamera(), vi.fn(), pick, undefined, rotate);
  mouse(canvas, 'pointerdown', 50, 50, 2, 2);
  if (reason === 'blur') input.cancelRotation();
  else if (reason === 'release') mouse(canvas, 'pointermove', 50, 50, 2, 1);
  else mouse(canvas, reason, 50, 50, -1, 0);
  mouse(canvas, 'pointermove', 190, 50, -1, 2);
  expect(rotate).not.toHaveBeenCalled();
  expect(pick).not.toHaveBeenCalled();
  expect(canvas.hasPointerCapture(1)).toBe(false);
});
