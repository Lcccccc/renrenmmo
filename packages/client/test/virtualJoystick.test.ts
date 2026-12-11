import { expect, it } from 'vitest';
import { VirtualJoystick } from '../src/virtualJoystick';

class TestElement extends EventTarget {
  readonly style: Record<string, string> = {};
  readonly captured = new Set<number>();
  hidden = false;
  className = '';
  readonly classList = {
    add: (name: string) => { this.className = name; },
    remove: () => { this.className = ''; },
  };
  ownerDocument!: Document;
  append(): void {}
  setAttribute(): void {}
  remove(): void {}
  getBoundingClientRect(): DOMRect {
    return { left: 10, top: 20, width: 300, height: 600 } as DOMRect;
  }
  setPointerCapture(id: number): void { this.captured.add(id); }
  hasPointerCapture(id: number): boolean { return this.captured.has(id); }
  releasePointerCapture(id: number): void { this.captured.delete(id); }
}

function setup() {
  const view = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    defaultView: view,
    visibilityState: 'visible',
    createElement: () => new TestElement(),
  }) as unknown as Document;
  const root = new TestElement();
  root.ownerDocument = doc;
  const directions: ({ x: number; z: number } | null)[] = [];
  const joystick = new VirtualJoystick(root as unknown as HTMLElement, root as unknown as HTMLElement, direction => directions.push(direction));
  return { root, joystick, directions };
}

function pointer(type: string, id: number, x: number, y: number): Event {
  return Object.assign(new Event(type, { cancelable: true }), {
    pointerType: 'touch', pointerId: id, button: 0, clientX: x, clientY: y,
  });
}

it('左半屏先保留点选，拖动后才显示浮动摇杆', () => {
  const { root, joystick, directions } = setup();
  joystick.setVisible(true);
  expect(joystick.element.hidden).toBe(true);

  root.dispatchEvent(pointer('pointerdown', 1, 250, 120));
  expect(joystick.element.hidden).toBe(true);
  root.dispatchEvent(pointer('pointerup', 1, 250, 120));

  root.dispatchEvent(pointer('pointerdown', 2, 110, 120));
  expect(joystick.element.hidden).toBe(true);
  root.dispatchEvent(pointer('pointermove', 2, 110, 125));
  expect(joystick.element.hidden).toBe(true);
  root.dispatchEvent(pointer('pointermove', 2, 110, 175));
  expect(joystick.element.hidden).toBe(false);
  expect(joystick.element.style.left).toBe('100px');
  expect(joystick.element.style.top).toBe('100px');
  expect(directions.at(-1)).toMatchObject({ x: 0, z: 1 });

  root.dispatchEvent(pointer('pointerup', 2, 110, 175));
  expect(joystick.element.hidden).toBe(true);
  expect(directions.at(-1)).toBeNull();
  joystick.dispose();
});

it('左半屏轻点不会被摇杆拦截，事件可继续到场景点选', () => {
  const { root, joystick } = setup();
  const events: string[] = [];
  root.addEventListener('pointerdown', () => events.push('down'));
  root.addEventListener('pointerup', () => events.push('up'));
  joystick.setVisible(true);
  const down = pointer('pointerdown', 7, 90, 100);
  root.dispatchEvent(down);
  root.dispatchEvent(pointer('pointerup', 7, 90, 100));
  expect(down.defaultPrevented).toBe(false);
  expect(events).toEqual(['down', 'up']);
  expect(joystick.element.hidden).toBe(true);
  joystick.dispose();
});

it.each([true, false])('左右半屏双指落下后保留缩放，不启动摇杆（左指先落下：%s）', (leftFirst) => {
  const { root, joystick, directions } = setup();
  joystick.setVisible(true);
  root.dispatchEvent(pointer('pointerdown', leftFirst ? 1 : 2, leftFirst ? 80 : 250, 100));
  root.dispatchEvent(pointer('pointerdown', leftFirst ? 2 : 1, leftFirst ? 250 : 80, 100));
  const move = pointer('pointermove', 1, 100, 100);
  root.dispatchEvent(move);
  expect(move.defaultPrevented).toBe(false);
  expect(joystick.element.hidden).toBe(true);
  expect(directions).toEqual([]);
  root.dispatchEvent(pointer('pointerup', 2, 250, 100));
  root.dispatchEvent(pointer('pointermove', 1, 130, 100));
  expect(directions).toEqual([]);
  root.dispatchEvent(pointer('pointerup', 1, 130, 100));
  root.dispatchEvent(pointer('pointerdown', 3, 80, 100));
  root.dispatchEvent(pointer('pointermove', 3, 100, 100));
  expect(joystick.active).toBe(true);
  joystick.dispose();
});

it('摇杆已启动后第二指不会中断角色移动', () => {
  const { root, joystick, directions } = setup();
  joystick.setVisible(true);
  root.dispatchEvent(pointer('pointerdown', 1, 80, 100));
  root.dispatchEvent(pointer('pointermove', 1, 100, 100));
  root.dispatchEvent(pointer('pointerdown', 2, 250, 100));
  root.dispatchEvent(pointer('pointermove', 1, 130, 100));
  expect(joystick.active).toBe(true);
  expect(directions.at(-1)).toEqual({ x: 1, z: 0 });
  root.dispatchEvent(pointer('pointerup', 2, 250, 100));
  expect(joystick.active).toBe(true);
  root.dispatchEvent(pointer('pointerup', 1, 130, 100));
  expect(directions.at(-1)).toBeNull();
  joystick.dispose();
});

it('关闭触控时会取消当前摇杆并忽略后续触点', () => {
  const { root, joystick } = setup();
  joystick.setVisible(true);
  root.dispatchEvent(pointer('pointerdown', 3, 80, 100));
  root.dispatchEvent(pointer('pointermove', 3, 90, 100));
  expect(joystick.element.hidden).toBe(false);

  joystick.setVisible(false);
  expect(joystick.element.hidden).toBe(true);
  root.dispatchEvent(pointer('pointerdown', 4, 80, 100));
  expect(joystick.element.hidden).toBe(true);
  joystick.dispose();
});
