import { Matrix4, Quaternion, Vector3 } from 'three';

/** 从已有待机手型提取局部握姿；不修改身体、手腕或任何原动画轨道。 */
export function addShieldSocket(doc) {
  const nodes = new Map(doc.getRoot().listNodes().map(node => [node.getName(), node]));
  const node = name => {
    const result = nodes.get(name);
    if (!result) throw new Error(`持盾骨架缺少 ${name}`);
    return result;
  };
  const at = name => new Vector3().fromArray(node(name).getWorldTranslation());
  const hand = node('hand_l');
  if (hand.getWorldScale().some(s => Math.abs(s - 1) > 1e-4)) throw new Error('左手骨骼带有缩放');
  const index = at('index_01_l'), pinky = at('pinky_01_l');
  const y = index.clone().sub(pinky).normalize();
  const x = at('middle_01_l').sub(at('hand_l'));
  x.addScaledVector(y, -x.dot(y)).normalize();
  // 左手的 X × Y 指向掌心，与右手武器挂点的手背方向相反。
  const z = x.clone().cross(y).normalize();
  const idle = doc.getRoot().listAnimations().find(clip => clip.getName() === 'Idle_Loop');
  if (!idle) throw new Error('持盾手型缺少待机动作');
  const rotations = {}, rest = new Map();
  for (const channel of idle.listChannels()) {
    const bone = channel.getTargetNode(), name = bone.getName();
    if (channel.getTargetPath() !== 'rotation' || !/^(index|middle|ring|pinky|thumb)_0[123]_l$/.test(name)) continue;
    rest.set(bone, [...bone.getRotation()]);
    const rotation = new Quaternion().fromArray(channel.getSampler().getOutput().getElement(0, []));
    // 待机为紧握拳，指根稍张开，为真实的木质握把留出空间。
    if (!name.startsWith('thumb') && name.endsWith('_01_l')) {
      const parent = new Quaternion().fromArray(bone.getParentNode().getWorldRotation());
      const axis = y.clone().applyQuaternion(parent.invert());
      rotation.premultiply(new Quaternion().setFromAxisAngle(axis, 25 * Math.PI / 180));
    }
    rotations[name] = rotation.normalize().toArray();
  }
  if (Object.keys(rotations).length !== 15) throw new Error('左手握姿必须包含五根手指的全部关节');
  for (const [name, rotation] of Object.entries(rotations)) node(name).setRotation(rotation);
  // 握把中心取弯曲后中指包围的空间；各体型使用自己的指长，而非同一组米数偏移。
  const origin = at('middle_01_l');
  const curve = ['middle_01_l', 'middle_02_l', 'middle_03_l', 'middle_04_leaf_l'].map(name => at(name).sub(origin));
  const middle = axis => (Math.min(...curve.map(p => p.dot(axis))) + Math.max(...curve.map(p => p.dot(axis)))) / 2;
  const center = origin.clone().addScaledVector(x, middle(x)).addScaledVector(z, middle(z));
  center.addScaledVector(y, index.clone().add(pinky).multiplyScalar(.5).sub(center).dot(y));
  for (const [bone, rotation] of rest) bone.setRotation(rotation);
  const inverse = new Quaternion().fromArray(hand.getWorldRotation()).invert();
  // 手指绕住背面的握把，盾板应在手背外侧；掌心朝身体，不能把盾板放进手臂与躯干之间。
  const rotation = inverse.clone().multiply(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y.clone().negate(), z.clone().negate())));
  hand.addChild(doc.createNode('Shield_L')
    .setTranslation(center.sub(at('hand_l')).applyQuaternion(inverse).toArray())
    .setRotation(rotation.toArray())
    .setExtras({ shieldGripPose: rotations }));
}
