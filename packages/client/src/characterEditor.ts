import * as THREE from 'three';
import {
  AVATAR_HAIRSTYLES, BODY_TYPES, BODY_TYPE_NAMES, bodyAvailable, defaultAppearance,
  FACTIONS, FACTION_NAMES, VILLAGE_NAMES,
} from '@mmo/shared';
import type { Appearance, BodyType, Faction } from '@mmo/shared';
import { EntityView } from './entities';
import type { CharacterAssets } from './entities';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function labeled(text: string, select: HTMLSelectElement): HTMLElement {
  const label = element('label', 'auth-field');
  const caption = element('span');
  caption.textContent = text;
  select.setAttribute('aria-label', text);
  label.append(caption, select);
  return label;
}

/** 选角和游戏共用同一个模型缓存，预览只绘制当前选择。 */
export class CharacterEditor {
  private readonly factionButtons = new Map<Faction, HTMLButtonElement>();
  private readonly body = element('select');
  private readonly hair = element('select');
  private readonly surface = element('div', 'avatar-preview');
  private readonly previewStatus = element('p', 'avatar-preview-status');
  private readonly rotateLeft = this.rotateButton('向左旋转', '↶', -Math.PI / 6);
  private readonly rotateRight = this.rotateButton('向右旋转', '↷', Math.PI / 6);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
  private readonly resize = new ResizeObserver(() => this.resizePreview());
  private readonly stage = new THREE.Group();
  private renderer: THREE.WebGLRenderer | null = null;
  private preview: EntityView | null = null;
  private appearance = defaultAppearance('male');
  private name = '';
  private loadingId = 0;
  private yaw = 0.28;
  private lastFrame = 0;

  constructor(private readonly root: HTMLElement, private readonly assets: CharacterAssets) {
    const heading = element('h2');
    heading.textContent = '创建角色';
    const factions = element('div', 'avatar-factions');
    factions.setAttribute('role', 'group');
    factions.setAttribute('aria-label', '阵营');
    for (const faction of FACTIONS) {
      const button = element('button');
      button.type = 'button';
      const title = element('strong');
      title.textContent = FACTION_NAMES[faction];
      const village = element('span');
      village.textContent = VILLAGE_NAMES[faction];
      button.append(title, village);
      button.addEventListener('click', () => this.selectFaction(faction));
      this.factionButtons.set(faction, button);
      factions.append(button);
    }
    for (const [id, label] of Object.entries(AVATAR_HAIRSTYLES)) this.hair.add(new Option(label, id));
    this.body.addEventListener('change', () => {
      const value = BODY_TYPES.find((type) => type === this.body.value);
      if (value) this.updateChoice(value, this.hair.value);
    });
    this.hair.addEventListener('change', () => this.updateChoice(this.appearance.body, this.hair.value));

    const options = element('div', 'avatar-options');
    const fields = element('div', 'avatar-fields');
    const note = element('p', 'avatar-note');
    note.textContent = '确认后，阵营、体型与发型将随角色保存。';
    fields.append(factions, labeled('体型', this.body), labeled('发型', this.hair), note);
    this.previewStatus.setAttribute('role', 'status');
    this.surface.append(this.previewStatus, this.rotateLeft, this.rotateRight);
    options.append(this.surface, fields);
    this.root.append(heading, options);

    const key = new THREE.DirectionalLight(0xffe8c6, 2.6);
    key.position.set(3, 5, 4);
    const rim = new THREE.DirectionalLight(0xb9d8f2, 1.3);
    rim.position.set(-3, 2, -3);
    this.scene.add(this.stage, key, rim, new THREE.HemisphereLight(0xdde5ff, 0x625345, 1.7));
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.92, 0.12, 16),
      new THREE.MeshStandardMaterial({ color: 0x575040, roughness: 0.83 }));
    base.position.y = -0.06;
    this.scene.add(base);
    this.camera.position.set(0, 1.2, 4.3);
    this.camera.lookAt(0, 0.95, 0);
  }

  get selection(): Appearance {
    return { ...this.appearance };
  }

  open(name: string): void {
    this.name = name;
    this.root.hidden = false;
    this.selectFaction(this.appearance.faction);
    try {
      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.bindRotation(renderer.domElement);
      this.surface.prepend(renderer.domElement);
      this.renderer = renderer;
      this.resize.observe(this.surface);
      this.resizePreview();
      this.lastFrame = performance.now();
      renderer.setAnimationLoop(this.frame);
    } catch {
      this.previewStatus.textContent = '当前浏览器无法显示 3D 预览。';
      this.rotateLeft.hidden = this.rotateRight.hidden = true;
    }
  }

  close(): void {
    this.root.hidden = true;
    this.loadingId++;
    this.resize.disconnect();
    this.preview?.dispose();
    this.preview = null;
    if (this.renderer) {
      this.renderer.setAnimationLoop(null);
      this.renderer.domElement.remove();
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer = null;
    }
  }

  setBusy(busy: boolean): void {
    for (const button of this.factionButtons.values()) button.disabled = busy;
    this.body.disabled = this.hair.disabled = busy;
  }

  private selectFaction(faction: Faction): void {
    if (this.appearance.faction !== faction) this.appearance = defaultAppearance(faction);
    const choices = BODY_TYPES.filter((body) => bodyAvailable(faction, body));
    this.body.replaceChildren(...choices.map((body) => new Option(BODY_TYPE_NAMES[body], body)));
    for (const [id, button] of this.factionButtons) button.setAttribute('aria-pressed', String(id === faction));
    this.updateChoice(this.appearance.body, this.appearance.hair);
  }

  private updateChoice(body: BodyType, hair: string): void {
    const appearance = { ...this.appearance, body, hair };
    this.appearance = appearance;
    this.body.value = body;
    this.hair.value = hair;
    const request = ++this.loadingId;
    this.previewStatus.textContent = '正在加载造型…';
    void this.assets.load(appearance).then((outfit) => {
      if (request !== this.loadingId || !this.renderer) return;
      if (!outfit) {
        this.previewStatus.textContent = '造型暂时无法加载，可切换选项后重试。';
        return;
      }
      this.preview?.dispose();
      this.preview = new EntityView({ id: 0, kind: 'player', name: this.name, hp: 1, maxHp: 1, appearance },
        true, this.assets, {});
      this.stage.add(this.preview.root);
      this.previewStatus.textContent = '';
    });
  }

  private rotateButton(label: string, text: string, delta: number): HTMLButtonElement {
    const button = element('button', 'avatar-rotate');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.textContent = text;
    button.addEventListener('click', () => { this.yaw += delta; });
    return button;
  }

  private bindRotation(canvas: HTMLCanvasElement): void {
    let pressed: { id: number; x: number } | undefined;
    canvas.setAttribute('aria-label', '角色造型预览，拖动旋转');
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || pressed) return;
      pressed = { id: event.pointerId, x: event.clientX };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (pressed?.id !== event.pointerId) return;
      this.yaw += (event.clientX - pressed.x) * 0.018;
      pressed.x = event.clientX;
    });
    canvas.addEventListener('lostpointercapture', () => { pressed = undefined; });
  }

  private resizePreview(): void {
    const width = this.surface.clientWidth;
    const height = this.surface.clientHeight;
    if (!this.renderer || width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private readonly frame = (now: number): void => {
    this.stage.rotation.y = this.yaw;
    this.preview?.update(Math.min(0.06, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    this.renderer?.render(this.scene, this.camera);
  };
}
