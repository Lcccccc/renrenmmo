import type { PerspectiveCamera } from 'three';

/** 反馈只使用投影偏移，不改变镜头的跟随、角度或距离。 */
export class CombatFeedback {
  private enabled = true;
  private started = -Infinity;
  private last = -Infinity;
  private camera?: PerspectiveCamera;
  private readonly flash = document.createElement('div');
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  constructor() {
    this.flash.className = 'combat-screen-flash';
    this.flash.setAttribute('aria-hidden', 'true');
    document.body.append(this.flash);
    this.reduced.addEventListener('change', this.clear);
  }
  setEnabled(value: boolean): void { this.enabled = value; if (!value) this.clear(); }
  trigger(now: number): void {
    if (!this.enabled || this.reduced.matches || now - this.last < 200) return;
    this.last = this.started = now;
  }
  update(camera: PerspectiveCamera, now: number, width: number, height: number): void {
    this.camera = camera;
    const age = now - this.started;
    if (!this.enabled || this.reduced.matches || age < 0 || age >= 140) { this.clear(); return; }
    const fade = (1 - age / 140) ** 2;
    camera.setViewOffset(width, height, Math.sin(age * .09) * 2 * fade, Math.sin(age * .13) * fade, width, height);
    this.flash.style.opacity = String(.04 * fade);
  }
  readonly clear = (): void => {
    this.started = -Infinity;
    if (this.camera?.view?.enabled) this.camera.clearViewOffset();
    this.flash.style.opacity = '0';
  };
  dispose(): void { this.clear(); this.reduced.removeEventListener('change', this.clear); this.flash.remove(); }
}
