import type { Point } from '@mmo/shared';

const RADIUS = 42;
const DEAD_ZONE = 0.12;
const START_SLOP_PX = 6;

/** 左半屏按下时在触点位置出现；只提交方向，角色移动仍由服务器权威的 moveTo 控制。 */
export class VirtualJoystick {
  readonly element: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private pointerId: number | null = null;
  private candidateId: number | null = null;
  private readonly touchPointers = new Set<number>();
  private enabled = false;
  private centerX = 0;
  private centerY = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly surface: HTMLElement,
    private readonly onChange: (direction: Point | null) => void,
    private readonly onTakeover: (pointerId: number) => void = () => {},
  ) {
    const doc = root.ownerDocument;
    this.element = doc.createElement('div');
    this.element.className = 'virtual-joystick';
    this.element.setAttribute('role', 'application');
    this.element.setAttribute('aria-label', '移动摇杆');
    this.element.hidden = true;
    this.knob = doc.createElement('div');
    this.knob.className = 'virtual-joystick-knob';
    this.element.append(this.knob);
    root.append(this.element);
    root.addEventListener('pointerdown', this.onPointerDown, true);
    root.addEventListener('pointermove', this.onPointerMove, true);
    root.addEventListener('pointerup', this.onPointerEnd, true);
    root.addEventListener('pointercancel', this.onPointerEnd, true);
    root.addEventListener('lostpointercapture', this.onPointerEnd, true);
    doc.defaultView?.addEventListener('blur', this.onBlur);
    doc.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  get active(): boolean { return this.pointerId !== null; }

  setVisible(visible: boolean): void {
    this.enabled = visible;
    if (!visible) this.stop();
  }

  cancel(): void { this.stop(); }

  dispose(): void {
    this.stop();
    const doc = this.root.ownerDocument;
    this.root.removeEventListener('pointerdown', this.onPointerDown, true);
    this.root.removeEventListener('pointermove', this.onPointerMove, true);
    this.root.removeEventListener('pointerup', this.onPointerEnd, true);
    this.root.removeEventListener('pointercancel', this.onPointerEnd, true);
    this.root.removeEventListener('lostpointercapture', this.onPointerEnd, true);
    doc.defaultView?.removeEventListener('blur', this.onBlur);
    doc.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.element.remove();
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.enabled || event.pointerType !== 'touch' ||
        event.button !== 0 || event.target !== this.surface) return;
    this.touchPointers.add(event.pointerId);
    if (this.pointerId !== null) return;
    // 尚未开始移动时，两指应完整交给缩放器；不能用左指的后续移动抢走捏合。
    if (this.touchPointers.size > 1) { this.candidateId = null; return; }
    const rect = this.root.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    if (x >= rect.width / 2) return;
    this.candidateId = event.pointerId;
    this.centerX = x;
    this.centerY = y;
    this.surface.setPointerCapture(event.pointerId);
  };

  private start(event: PointerEvent, x: number, y: number): void {
    this.candidateId = null;
    this.pointerId = event.pointerId;
    event.preventDefault();
    event.stopPropagation();
    this.element.hidden = false;
    this.element.style.left = `${this.centerX}px`;
    this.element.style.top = `${this.centerY}px`;
    this.element.classList.add('active');
    this.onTakeover(event.pointerId);
    this.update(x, y);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerId === this.candidateId) {
      const rect = this.root.getBoundingClientRect();
      const x = event.clientX - rect.left, y = event.clientY - rect.top;
      if (Math.hypot(x - this.centerX, y - this.centerY) > START_SLOP_PX) this.start(event, x, y);
      return;
    }
    if (event.pointerId !== this.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = this.root.getBoundingClientRect();
    this.update(event.clientX - rect.left, event.clientY - rect.top);
  };

  private readonly onPointerEnd = (event: PointerEvent): void => {
    this.touchPointers.delete(event.pointerId);
    if (event.pointerId === this.candidateId) {
      this.candidateId = null;
      return;
    }
    if (event.pointerId !== this.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    this.stop();
  };

  private readonly onBlur = (): void => this.stop();
  private readonly onVisibilityChange = (): void => {
    if (this.root.ownerDocument.visibilityState !== 'visible') this.stop();
  };

  private update(x: number, y: number): void {
    const dx = x - this.centerX, dy = y - this.centerY;
    const length = Math.hypot(dx, dy);
    const scale = length > RADIUS ? RADIUS / length : 1;
    this.knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    if (length / RADIUS <= DEAD_ZONE) {
      this.onChange(null);
      return;
    }
    const magnitude = Math.min(1, length / RADIUS);
    this.onChange({ x: dx / length * magnitude, z: dy / length * magnitude });
  }

  private stop(): void {
    this.touchPointers.clear();
    if (this.pointerId === null) {
      if (this.candidateId === null) return;
      const id = this.candidateId;
      this.candidateId = null;
      this.onTakeover(id);
      if (this.surface.hasPointerCapture(id)) this.surface.releasePointerCapture(id);
      return;
    }
    const id = this.pointerId;
    this.pointerId = null;
    if (this.surface.hasPointerCapture(id)) this.surface.releasePointerCapture(id);
    this.element.classList.remove('active');
    this.element.hidden = true;
    this.element.style.left = '';
    this.element.style.top = '';
    this.knob.style.transform = '';
    this.onChange(null);
  }
}
