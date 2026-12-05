import * as THREE from 'three';

interface GripTransform { position: number[]; rotation: number[] }
interface FingerPose { bone: THREE.Object3D; target: THREE.Quaternion; animated: THREE.Quaternion }

function finiteTuple(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(n => typeof n === 'number' && Number.isFinite(n));
}

/** 握点在场景坐标中，不能丢掉 GLB 子节点上的量化缩放或原始变换。 */
export function createShieldMount(source: THREE.Object3D, bodyScale: number): THREE.Group | null {
  const grip = source.userData.shieldGrip as GripTransform | undefined;
  if (!grip || !finiteTuple(grip.position, 3) || !finiteTuple(grip.rotation, 4)) return null;
  const rotation = new THREE.Quaternion().fromArray(grip.rotation);
  if (Math.abs(rotation.lengthSq() - 1) > .001 || !Number.isFinite(bodyScale) || bodyScale <= 0) return null;
  const alignment = new THREE.Group();
  alignment.quaternion.copy(rotation).invert();
  alignment.position.fromArray(grip.position).negate().applyQuaternion(alignment.quaternion);
  alignment.add(source.clone(true));
  const mount = new THREE.Group();
  mount.scale.setScalar(bodyScale);
  mount.add(alignment);
  return mount;
}

/** 位于动画混合器之后的手指局部层；每次混合前还原原姿态，避免静止轨道被反复叠加。 */
export class ShieldGripPose {
  private weight = 0;
  private applied = false;
  private constructor(private readonly fingers: FingerPose[]) {}

  static fromModel(model: THREE.Object3D): ShieldGripPose | null {
    const data: unknown = model.getObjectByName('Shield_L')?.userData.shieldGripPose;
    if (!data || typeof data !== 'object') return null;
    const fingers: FingerPose[] = [];
    for (const finger of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (let joint = 1; joint <= 3; joint++) {
      const name = `${finger}_0${joint}_l`, value: unknown = Reflect.get(data, name);
      const bone = model.getObjectByName(name);
      if (!bone || !finiteTuple(value, 4)) return null;
      const target = new THREE.Quaternion().fromArray(value);
      if (Math.abs(target.lengthSq() - 1) > .001) return null;
      fingers.push({ bone, target, animated: bone.quaternion.clone() });
    }
    return new ShieldGripPose(fingers);
  }

  restore(): void {
    if (!this.applied) return;
    for (const { bone, animated } of this.fingers) bone.quaternion.copy(animated);
    this.applied = false;
  }

  apply(dt: number, holding: boolean, fadeSeconds: number): void {
    this.weight = THREE.MathUtils.clamp(this.weight + (holding ? 1 : -1) * Math.max(0, dt) / fadeSeconds, 0, 1);
    if (this.weight === 0) return;
    for (const { bone, target, animated } of this.fingers) {
      animated.copy(bone.quaternion);
      bone.quaternion.slerp(target, this.weight);
    }
    this.applied = true;
  }
}
