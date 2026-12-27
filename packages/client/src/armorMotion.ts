import { AnimationClip, AnimationMixer, LoopOnce, Matrix3, Object3D, Vector3, VectorKeyframeTrack } from 'three';

// 游戏和图鉴共用。装备不改骨骼名称，成年女体的胯高和腿长有变化。
// 身体自带的动作已在制作时校正。这里只适配外部动作包中带有绝对骨盆轨道的片段。
const cache = new WeakMap<AnimationClip, WeakMap<Object3D, AnimationClip>>();
const chain = ['pelvis', 'spine_01', 'spine_02', 'thigh_l', 'calf_l', 'foot_l', 'ball_l',
  'thigh_r', 'calf_r', 'foot_r', 'ball_r'];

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
  const fit = new AnimationClip(clip.name, clip.duration, clip.tracks.map(t => {
    if (t === hip) return new VectorKeyframeTrack(t.name,samples,adjusted);
    if (prop && t.name === 'AxeSocket.position') return new VectorKeyframeTrack(t.name,samples,points);
    return t;
  }),clip.blendMode);
  fits.set(target,fit);
  return fit;
}
