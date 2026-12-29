import * as THREE from 'three';
import type { Appearance, Equipment } from '@mmo/shared';
import { EntityView } from './entities';
import type { CharacterAssets } from './entities';
import type { ItemAssets } from './drops';
import { helmetFrame } from './armorFocus';
import { PreviewStudio } from './previewStudio';
import { createGameRenderer } from './renderer';
import { uiIcon } from './ui';

/** 选角和装备窗口共用地图上的人物渲染。关闭时释放绘图上下文，模型仍可从资源缓存取回。 */
export class CharacterPreview {
  readonly surface = document.createElement('div');
  private readonly status = document.createElement('span');
  private readonly stage = new THREE.Scene();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  private readonly resize = new ResizeObserver(() => this.fit());
  private renderer: THREE.WebGLRenderer | null = null;
  private studio: PreviewStudio | null = null;
  private view: EntityView | null = null;
  private viewName = '';
  private viewClass?: import('@mmo/shared').CharacterClass;
  private request = 0;
  private replacing = false;
  private gear: Equipment = {};
  private yaw = -0.37;
  private last = 0;

  private readonly headButton?: HTMLButtonElement;
  private readonly center = new THREE.Vector3();
  private closeUp = false;
  private frameScale = 1;

  constructor(private readonly options: { inspectHead?: boolean; bagPreview?: boolean } = {}) {
    this.surface.className = 'avatar-preview';
    this.status.className = 'avatar-preview-status';
    this.status.setAttribute('role', 'status');
    this.surface.append(this.status);
    if (options.inspectHead) {
      const button = this.headButton = document.createElement('button');
      button.type = 'button';
      button.className = 'avatar-focus';
      button.hidden = true;
      button.onclick = () => this.focusHead(!this.closeUp);
      this.focusHead(false);
      this.surface.append(button);
    }
    for (const [label, icon, angle] of [
      ['向左旋转', 'rotate-left', -1],
      ['向右旋转', 'rotate-right', 1],
    ] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'avatar-rotate';
      button.ariaLabel = label;
      // 手机系统字体可能缺少旋转箭头字形，统一使用矢量图标。
      button.append(uiIcon(icon));
      button.onclick = () => {
        this.yaw += (angle * Math.PI) / 6;
      };
      this.surface.append(button);
    }
    const base = new THREE.Group();
    for (const [top, bottom, height, y, color] of [
      [0.62, 0.7, 0.09, -0.07, 0x424641],
      [0.64, 0.65, 0.015, -0.022, 0xb38b51],
      [0.6, 0.63, 0.022, -0.009, 0x46544d],
    ]) {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(top, bottom, height, 48),
        new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.2 }),
      );
      disc.position.y = y;
      disc.receiveShadow = true;
      base.add(disc);
    }
    this.scene.add(this.stage, base);
  }

  show(name: string, appearance: Appearance, assets: CharacterAssets, items: ItemAssets, classId?: import('@mmo/shared').CharacterClass): void {
    if (!this.renderer) {
      try {
        const renderer = createGameRenderer(true);
        this.renderer = renderer;
        const canvas = renderer.domElement;
        canvas.setAttribute('aria-label', '角色造型预览，拖动旋转');
        this.bindRotation(canvas);
        this.surface.prepend(canvas);
        this.resize.observe(this.surface);
        this.fit();
        this.last = performance.now();
        renderer.setAnimationLoop(this.frame);
      } catch {
        this.hide();
        this.status.textContent = '当前浏览器无法显示人物预览';
        return;
      }
    }
    const request = ++this.request;
    const current = this.view?.characterAppearance;
    if (this.view && this.viewName === name && this.viewClass === classId && current?.model === appearance.model &&
      current.body === appearance.body && current.hair === appearance.hair) {
      this.view.setAppearance(appearance);
      if (this.replacing) this.setEquipment(this.gear);
      this.replacing = false;
      this.status.textContent = '';
      return;
    }
    this.replacing = true;
    this.status.textContent = '正在加载造型…';
    void assets.load(appearance).then((outfit) => {
      if (!this.renderer || request !== this.request) return;
      if (!outfit) {
        this.status.textContent = '造型暂时无法加载';
        return;
      }
      this.view?.dispose();
      this.studio ??= new PreviewStudio(this.renderer, this.scene);
      this.viewName = name;
      this.viewClass = classId;
      this.view = new EntityView(
        { id: 0, kind: 'player', name, hp: 1, maxHp: 1, appearance, classId, bagPreview: this.options.bagPreview },
        true,
        assets,
        items,
        this.studio.reflections,
      );
      this.replacing = false;
      this.view.setEquipment(this.gear);
      this.stage.add(this.view.root);
      this.status.textContent = '';
    });
  }

  demonstrate(skill: import('@mmo/shared').SkillId): void {
    if (!this.view) return;
    if (skill === 'fireBolt' || skill === 'starfall' || skill === 'frostStorm' || skill === 'frostBolt') this.view.releaseSpell(skill, 0, 2);
    else this.view.performTechnique(skill, 0, 2);
  }

  setEquipment(gear: Equipment): void {
    this.gear = gear;
    if (this.headButton) {
      this.headButton.hidden = !gear.head;
      if (this.closeUp && !gear.head) this.focusHead(false);
    }
    // 新体型尚未到达时，保留上一幅预览。不能拿待装配的物品去请求旧体型的整套模型。
    // 选角和军装窗口会先交装备再换人，背包也可能先换人再交装备。合并同一轮的更新。
    const current = this.view;
    if (!current) return;
    queueMicrotask(() => {
      if (!this.replacing && this.view === current && this.gear === gear) current.setEquipment(gear);
    });
  }
  hide(): void {
    this.request++;
    this.replacing = false;
    this.resize.disconnect();
    if (this.closeUp) this.focusHead(false);
    this.view?.dispose();
    this.view = null;
    if (!this.renderer) return;
    this.renderer.setAnimationLoop(null);
    this.studio?.dispose();
    this.studio = null;
    this.renderer.domElement.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer = null;
  }
  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.surface;
    if (!this.renderer || !w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.closeUp) this.measureFrame();
    else this.frameBody();
  }
  private frameBody(): void {
    this.camera.position.set(0, 1.35, Math.max(4.28, (this.surface.closest('#character-creation') ? 4.35 : 2.2) / this.camera.aspect));
    this.camera.lookAt(0, 0.92, 0);
  }
  private focusHead(enabled: boolean): void {
    const button = this.headButton;
    if (!button) return;
    this.closeUp = enabled;
    button.textContent = enabled ? '全身' : '近看';
    button.title = button.ariaLabel = enabled ? '查看全身' : '近看头部';
    button.classList.toggle('active', enabled);
    if (enabled) this.measureFrame();
    else this.frameBody();
  }
  private measureFrame(): void {
    // 只在进入近看和窗口尺寸变动时量取画布中心到各控件的净空。
    // 装备格相对人物栏定位，背包预览的原点与它重合。军装页只需避让自身按钮。
    const { clientWidth: w, clientHeight: h } = this.surface;
    const box = this.surface.closest('.paperdoll') ?? this.surface;
    let diameter = Math.min(w, h);
    for (const el of box.querySelectorAll<HTMLElement>('.gear-socket,.avatar-rotate,.avatar-focus')) {
      if (!el.offsetWidth) continue;
      const x = Math.max(0, el.offsetLeft - w / 2, w / 2 - el.offsetLeft - el.offsetWidth);
      const y = Math.max(0, el.offsetTop - h / 2, h / 2 - el.offsetTop - el.offsetHeight);
      diameter = Math.min(diameter, 2 * Math.hypot(x, y));
    }
    this.frameScale = h / Math.max(1, diameter);
  }
  private frameHead(): void {
    if (!this.view) return;
    const span = helmetFrame(this.view.root, this.center);
    if (!span) return this.frameBody();
    const height = span * this.frameScale;
    const distance = height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * .5)));
    this.camera.position.copy(this.center);
    this.camera.position.z += distance;
    this.camera.position.y += distance * .065;
    this.camera.lookAt(this.center);
  }
  private bindRotation(canvas: HTMLCanvasElement): void {
    let pressed: { id: number; x: number } | null = null;
    canvas.onpointerdown = (e) => {
      if (pressed || e.button !== 0) return;
      pressed = { id: e.pointerId, x: e.clientX };
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (pressed?.id !== e.pointerId) return;
      this.yaw += (e.clientX - pressed.x) * 0.018;
      pressed.x = e.clientX;
    };
    canvas.onlostpointercapture = () => {
      pressed = null;
    };
  }
  private readonly frame = (now: number) => {
    if (!this.surface.clientWidth || !this.surface.clientHeight) {
      this.last = now;
      return;
    }
    this.stage.rotation.y = this.yaw;
    this.view?.update(THREE.MathUtils.clamp((now - this.last) / 1000, 0, 0.06));
    this.last = now;
    if (this.closeUp) this.frameHead();
    this.studio?.update(this.stage, now);
    this.renderer?.render(this.scene, this.camera);
  };
}
