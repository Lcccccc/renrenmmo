import { AnimationClip, AnimationMixer, Euler, type KeyframeTrack, LoopOnce, Matrix3, Matrix4, Object3D, Quaternion, Vector3, VectorKeyframeTrack } from 'three';

export const CLIP_IDLE = 'Idle_Loop';
export const CLIP_IDLE_VARIANTS = ['Idle_LookAround_Loop', 'Idle_Tired_Loop'] as const;

/** 手套按人物的静止手型贴合。只在穿戴时修正服装的逆绑定副本，
 * 保持人物骨骼为单位缩放，避免让武器、盾牌和施法挂点跟随手型变小。 */
export function outfitInverse(bone: Object3D, source: Matrix4): Matrix4 {
  const fit: unknown = bone.userData.gloveFit;
  if (!Array.isArray(fit) || fit.length !== 4 || !fit.every(Number.isFinite) || fit[0] <= 0) return source.clone();
  const [scale, x, y, z] = fit;
  return new Matrix4().makeScale(scale, scale, scale).setPosition(x, y, z).multiply(source);
}

interface MotionSource { scene: Object3D; animations: readonly AnimationClip[] }
interface MotionClips { upper: Map<string, AnimationClip>; lower: Map<string, AnimationClip> }
const motionClips = new WeakMap<MotionSource, MotionClips>();

/** 游戏和图鉴共用脊椎分层。只读轨道可以跨角色复用，播放进度由各自的混合器管理。 */
export function splitMotionClips(source: MotionSource): MotionClips {
  const cached = motionClips.get(source);
  if (cached) return cached;
  const upperBones = new Set<string>();
  source.scene.getObjectByName('spine_01')?.traverse(node => upperBones.add(node.name));
  const upper = new Map<string, AnimationClip>(), lower = new Map<string, AnimationClip>();
  for (const clip of source.animations) {
    for (const [group, keepUpper] of [[upper, true], [lower, false]] as const) {
      const tracks = clip.tracks.filter(track => upperBones.has(track.name.split('.')[0]) === keepUpper);
      if (tracks.length) group.set(clip.name, new AnimationClip(`${clip.name}_${keepUpper ? 'upper' : 'lower'}`, clip.duration, tracks));
    }
  }
  const result = { upper, lower };
  motionClips.set(source, result);
  return result;
}

// 空手时从食指到小指渐次弯曲，三个数对应每根手指从近到远的最大夹角（度）。
const idleBend: Record<string, number[]> = {
  index: [18, 26, 12], middle: [21, 30, 14], ring: [24, 36, 18], pinky: [28, 39, 20], thumb: [6, 13, 16],
};
const idleHands = new WeakMap<AnimationClip, AnimationClip>();

/** 只放松成年女性空手待机的手指。环顾时原本已张开的手指保留原动作。 */
export function freeHandIdle(clip: AnimationClip, source: Object3D): AnimationClip {
  if (!/^Idle_(?:LookAround_|Tired_)?Loop(?:_upper)?$/.test(clip.name) ||
      source.getObjectByName('hand_r')?.userData.gloveFit?.[0] !== .895) return clip;
  const cached = idleHands.get(clip);
  if (cached) return cached;
  const tracks = clip.tracks.map(track => {
    const joint = /^(index|middle|ring|pinky|thumb)_0([123])_[lr]\.quaternion$/.exec(track.name);
    if (!joint) return track;
    const rest = source.getObjectByName(track.name.split('.')[0]!)?.quaternion;
    if (!rest) return track;
    const limit = idleBend[joint[1]!]![Number(joint[2]) - 1]! * Math.PI / 180;
    const copy = track.clone(), q = new Quaternion();
    for (let i = 0; i < copy.values.length; i += 4) {
      q.fromArray(copy.values, i).normalize();
      const angle = q.angleTo(rest);
      if (angle > limit) q.slerp(rest, 1 - limit / angle).toArray(copy.values, i);
    }
    return copy;
  });
  const result = new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
  idleHands.set(clip, result);
  return result;
}

/** 背包试穿时让骨盆和双腿连续播放站姿，只在脊椎以上切换呼吸、环顾和低头。 */
export function bagIdleClips(source: MotionSource) {
  const { upper, lower } = splitMotionClips(source);
  const stance = lower.get(CLIP_IDLE), breathing = upper.get(CLIP_IDLE);
  if (!stance || !breathing) return;
  const gestures = new Map<string, AnimationClip>();
  for (const name of CLIP_IDLE_VARIANTS) {
    const clip = upper.get(name);
    if (clip) gestures.set(name, clip);
  }
  return { stance, breathing, gestures };
}

// 游戏和图鉴共用。装备不改骨骼名称，成年女体的胯高和腿长有变化。
// 身体自带的动作已在制作时校正。这里只适配外部动作包中带有绝对骨盆轨道的片段。
const cache = new WeakMap<AnimationClip, WeakMap<Object3D, AnimationClip>>();
const chain = ['pelvis', 'spine_01', 'spine_02', 'thigh_l', 'calf_l', 'foot_l', 'ball_l',
  'thigh_r', 'calf_r', 'foot_r', 'ball_r'];

/** 成年女性缩掌后的握杖姿势。每节依次给出原动作的静握角、贴合直径约 65 mm 杖柄的角度。
 * 只处理持杖右手的副本。左手施法、手腕和武器挂点始终沿用原轨道。 */
const staffFingers: Record<string, ([number, number] | null)[]> = {
  index:  [[66, 31], [71, 48], [42, 24]],
  middle: [[68, 47], [74, 42], [45, 30]],
  ring:   [[67, 49], [75, 38], [46, 30]],
  pinky:  [[62, 33], [78, 44], [48, 39]],
  thumb:  [null,     [32, 16], [32, 41]],
};

function fitStaffFinger(track: KeyframeTrack, source: Object3D) {
  const match = /^(index|middle|ring|pinky|thumb)_0([123])_r\.quaternion$/.exec(track.name);
  if (!match) return track;
  const bone = source.getObjectByName(track.name.split('.')[0]!);
  if (!bone) return track;
  const angles = staffFingers[match[1]!]![Number(match[2]) - 1];
  const rad = Math.PI / 180, x = new Vector3(1, 0, 0);
  // 拇指根部对掌，其他指节绕局部 X 轴弯曲。保留施法时两成收紧幅度，避免指尖穿进杖心。
  const delta = angles ? new Quaternion().setFromAxisAngle(x, (angles[1] - angles[0]) * rad)
    : new Quaternion().setFromEuler(new Euler(-9 * rad, -18 * rad, -18 * rad, 'ZYX'));
  const relaxed = angles && bone.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(x, angles[1] * rad));
  const copy = track.clone(), turn = new Quaternion();
  for (let i = 0; i < copy.values.length; i += 4) {
    turn.fromArray(copy.values, i).multiply(delta).normalize();
    if (relaxed) turn.slerp(relaxed, .8);
    turn.toArray(copy.values, i);
  }
  return copy;
}

export function fitArmorMotion(clip: AnimationClip, source: Object3D, target: Object3D): AnimationClip {
  const hip = clip.tracks.find(t => t.name === 'pelvis.position');
  // 单手跑步的上半身分层不动骨盆，直接复用身体步态。
  if (!hip) return clip;
  const fits = cache.get(clip) ?? new WeakMap<Object3D, AnimationClip>();
  const known = fits.get(target);
  if (known) return known;
  cache.set(clip, fits);

  // 在轻量的骨架副本中采样，不能改动共享动作源或在播角色。
  const nodes = new Map<Object3D, Object3D>();
  function copy(original: Object3D): Object3D {
    const found = nodes.get(original);
    if (found) return found;
    const node = new Object3D();
    node.name = original.name;
    node.position.copy(original.position);
    node.quaternion.copy(original.quaternion);
    node.scale.copy(original.scale);
    if (original !== source && original.parent) copy(original.parent).add(node);
    nodes.set(original, node);
    return node;
  }
  const root = copy(source);
  for (const name of chain) {
    const joint = source.getObjectByName(name);
    if (joint) copy(joint);
  }
  const pelvis = root.getObjectByName('pelvis');
  const socket = source.getObjectByName('AxeSocket');
  // 图鉴的原始双手动作把道具挂在 Armature，游戏已烘焙到右手，不能重复平移。
  const prop = socket?.parent?.name === 'Armature' &&
    clip.tracks.some(t => t.name === 'AxeSocket.position') ? copy(socket) : null;
  if (!pelvis?.parent) return clip;
  const shifts = new Map<Object3D, Vector3>();
  for (const joint of nodes.values()) {
    if (!joint.parent || !chain.includes(joint.name) || joint === pelvis) continue;
    const bind = target.getObjectByName(joint.name);
    if (!bind) continue;
    const shift = bind.position.clone().sub(joint.position);
    if (shift.lengthSq() > 1e-12) shifts.set(joint, shift);
  }
  const feet = ['foot_l','foot_r','ball_l','ball_r'].map(name => root.getObjectByName(name))
    .filter((n): n is Object3D => !!n);
  if (feet.length < 2 || !shifts.size) return clip;
  const tracks = clip.tracks.filter(t => !!root.getObjectByName(t.name.split('.')[0]!));
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(new AnimationClip(clip.name, clip.duration, tracks));
  action.setLoop(LoopOnce, 1).play();
  action.clampWhenFinished = true;
  const times = new Set<number>([0, clip.duration, ...hip.times]);
  for (const track of tracks) if (track.name === 'AxeSocket.position')
    for (const time of track.times) times.add(time);
  for (let i = 1; i < clip.duration * 60; i++) times.add(Math.fround(i / 60));
  const samples = [...times].sort((a,b) => a-b);
  const adjusted: number[] = [], points: number[] = [];
  const delta = new Vector3(), tmp = new Vector3(), mat = new Matrix3();
  function sum(node: Object3D) {
    delta.set(0,0,0);
    for (let n: Object3D | null = node; n && n.parent; n = n.parent) {
      const offset = shifts.get(n);
      if (offset) delta.add(tmp.copy(offset).applyMatrix3(mat.setFromMatrix4(n.parent.matrixWorld)));
    }
    return delta;
  }
  const up = new Vector3();
  for (const time of samples) {
    action.paused = false;
    mixer.setTime(time);
    root.updateMatrixWorld(true);
    let base = Infinity, changed = Infinity;
    for (const foot of feet) {
      const before = foot.matrixWorld.elements[13];
      base = Math.min(base, before);
      changed = Math.min(changed, before + sum(foot).y);
    }
    up.set(0, base - changed, 0);
    tmp.copy(up).applyMatrix3(mat.setFromMatrix4(pelvis.parent.matrixWorld).invert()).add(pelvis.position);
    adjusted.push(tmp.x,tmp.y,tmp.z);
    if (prop?.parent) {
      const shift = sum(root.getObjectByName('spine_02') ?? pelvis).add(up);
      tmp.copy(shift).applyMatrix3(mat.setFromMatrix4(prop.parent.matrixWorld).invert()).add(prop.position);
      points.push(tmp.x,tmp.y,tmp.z);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  const staff = clip.name.startsWith('Staff_') && source.getObjectByName('StaffSocket') &&
    target.getObjectByName('hand_r')?.userData.gloveFit?.[0] === .895;
  const fit = new AnimationClip(clip.name, clip.duration, clip.tracks.map(t => {
    if (t === hip) return new VectorKeyframeTrack(t.name,samples,adjusted);
    if (prop && t.name === 'AxeSocket.position') return new VectorKeyframeTrack(t.name,samples,points);
    return staff ? fitStaffFinger(t, source) : t;
  }),clip.blendMode);
  fits.set(target,fit);
  return fit;
}
