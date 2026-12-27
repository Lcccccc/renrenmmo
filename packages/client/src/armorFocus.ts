import { Matrix4, type BufferGeometry, type Object3D, type SkinnedMesh, type Vector3 } from 'three';

const fromUnitBox = new Matrix4();
const radii = new WeakMap<BufferGeometry, number>();

// 斜伸的双角和长羽会越出单位框的内切球。每份几何只需量一次，换装后旧缓存可回收。
function normalizedRadius(geometry: BufferGeometry): number {
  const known = radii.get(geometry);
  if (known !== undefined) return known;
  const pos = geometry.attributes.position;
  const count = geometry.userData.firstPartVertices ?? pos.count;
  let squared = 1;
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    squared = Math.max(squared, x * x + y * y + z * z);
  }
  const radius = Math.sqrt(squared);
  radii.set(geometry, radius);
  return radius;
}

/** 求取当前头部的世界中心与安全取景边长。只读骨骼，不改动穿戴、材质与动画。 */
export function helmetFrame(root: Object3D, center: Vector3): number {
  const skull = root.getObjectByName('Head');
  if (!skull) return 0;
  skull.getWorldPosition(center);
  const mesh = root.getObjectByName('Outfit_head') as SkinnedMesh | undefined;
  if (mesh?.isSkinnedMesh && mesh.geometry.attributes.position.normalized) {
    // 位置按单件等比量化。逆绑定中保留该件的中心和半边长。
    // 游戏按槽位顺序合批，头部始终排在第一件，取第一组 Head 的逆绑定。
    const index = mesh.skeleton.bones.findIndex(bone => bone === skull);
    const inverse = mesh.skeleton.boneInverses[index];
    if (inverse) {
      fromUnitBox.multiplyMatrices(skull.matrixWorld, inverse).multiply(mesh.bindMatrix);
      const radius = fromUnitBox.getMaxScaleOnAxis();
      if (radius > .05 && radius < .55) {
        center.setFromMatrixPosition(fromUnitBox);
        center.y -= .008;
        return Math.max(.49, radius * normalizedRadius(mesh.geometry) * 2.33);
      }
    }
  }
  // 原版分件、少年与正在加载的模型没有单件量化框。
  center.y += .05;
  return .60;
}
