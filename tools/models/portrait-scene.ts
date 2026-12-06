import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CreatureMaterials } from '../../packages/client/src/creatureMaterials';
import { creatureLook } from '../../packages/client/src/creatureLooks';
import { WorldReflections } from '../../packages/client/src/daylight';
import { IDLE_TIME, MUSHROOM_KING_FRAME, PORTRAIT_SETTINGS, RENDER_SIZE } from './portrait-settings.mjs';

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(RENDER_SIZE, RENDER_SIZE);
renderer.setClearColor(0, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const reflections = new WorldReflections(renderer.extensions);
const scene = new THREE.Scene();
const key = new THREE.DirectionalLight(0xfff0dd, 2.5);
key.position.set(2, 3, 4);
const rim = new THREE.DirectionalLight(0xaedbe8, 1.4);
rim.position.set(-3, 2, -2);
scene.add(key, rim, new THREE.HemisphereLight(0xe1ebf8, 0x685141, 1.3));
document.body.append(renderer.domElement);

/** 从蒙皮后的头颈顶点取景，避免把巨龙的翅膀、动物的躯干算进头像尺寸。 */
async function renderMonsterPortrait(kind: keyof typeof PORTRAIT_SETTINGS, level: number) {
  const look = creatureLook(kind, level);
  const settings = look.model === 'mushroomKing' ? MUSHROOM_KING_FRAME : PORTRAIT_SETTINGS[kind];
  if (!settings) throw new Error('未知怪物头像种类');
  // 生成素材时必须严格读取本物种；不能使用运行时加载器的软泥降级。
  const gltf = await new GLTFLoader().loadAsync(`/packages/client/public/models/monster_${look.model ?? kind}.glb`);
  const model = gltf.scene;
  model.scale.multiplyScalar(look.scale);
  const materials = new CreatureMaterials();
  const originals = new Set<THREE.Material>();
  const copies = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();
  const geometries = new Set<THREE.BufferGeometry>();
  const mixer = new THREE.AnimationMixer(model);
  try {
    const idle = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
    if (!idle) throw new Error(`${kind} 缺少待机动作`);
    for (const bone of settings.focus) if (!model.getObjectByName(bone)) throw new Error(`${kind} 缺少取景挂点 ${bone}`);
    mixer.clipAction(idle).play();
    mixer.setTime(IDLE_TIME);
    model.updateMatrixWorld(true);
    const points: THREE.Vector3[] = [];
    model.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const source = Array.isArray(object.material) ? object.material : [object.material];
      const cloned = source.map(material => {
        originals.add(material);
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
        const copy = materials.clone(material as THREE.MeshStandardMaterial, reflections, look);
        copies.add(copy);
        return copy;
      });
      object.material = Array.isArray(object.material) ? cloned : cloned[0];
      object.frustumCulled = false;
      geometries.add(object.geometry);
      if (object instanceof THREE.SkinnedMesh) {
        skeletons.add(object.skeleton);
        object.skeleton.update();
      }
      const positions = object.geometry.getAttribute('position');
      const indices = object.geometry.getAttribute('skinIndex'), weights = object.geometry.getAttribute('skinWeight');
      for (let i = 0; i < positions.count; i++) {
        if (settings.focus.length) {
          if (!(object instanceof THREE.SkinnedMesh) || !indices || !weights) continue;
          let weight = 0;
          for (let channel = 0; channel < 4; channel++) {
            const bone = object.skeleton.bones[indices.getComponent(i, channel)];
            if (bone && settings.focus.includes(bone.name)) weight += weights.getComponent(i, channel);
          }
          if (weight < .35) continue;
        }
        points.push(object.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(object.matrixWorld));
      }
    });
    if (!points.length) throw new Error(`${kind} 没有有效的头像顶点`);
    const bounds = new THREE.Box3().setFromPoints(points);
    const center = bounds.getCenter(new THREE.Vector3());
    const direction = new THREE.Vector3(...settings.direction).normalize();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction, right);
    let radius = 0;
    for (const point of points) {
      const offset = point.clone().sub(center);
      radius = Math.max(radius, Math.hypot(offset.dot(right), offset.dot(up)));
    }
    let span = radius * 2 * settings.padding;
    center.addScaledVector(up, -span * (settings.lower ?? 0));
    span /= settings.zoom ?? 1;
    if (!(span > 0)) throw new Error(`${kind} 的头像取景无效`);
    const distance = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).length() * 2 + span;
    const camera = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, .01, distance * 3);
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.lookAt(center);
    scene.add(model);
    renderer.render(scene, camera);
    return { image: renderer.domElement.toDataURL('image/png'), frame: { center: center.toArray(), span } };
  } finally {
    scene.remove(model);
    mixer.stopAllAction(); mixer.uncacheRoot(model);
    for (const skeleton of skeletons) skeleton.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of [...originals, ...copies]) material.dispose();
    for (const texture of textures) texture.dispose();
    materials.clear();
  }
}

Object.assign(window, { renderMonsterPortrait });
