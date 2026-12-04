// 从实际网格离线绘制图标，供近战和枪械构建共用。
import * as THREE from 'three';
import sharp from 'sharp';

export async function weaponIcon(doc, kind) {
  const triangles = [];
  const bounds = new THREE.Box2();
  const rotation = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(kind === 'shield' ? 0.12 : 0.2, -0.46, kind === 'shield' ? 0.08 : -0.62, 'ZYX'),
  );
  const light = new THREE.Vector3(-0.45, 0.75, 0.65).normalize();
  const half = light.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
  const highlight = new THREE.Color(0xfff3d5);
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      const indices = primitive.getIndices();
      const count = indices?.getCount() ?? position.getCount();
      const factor = primitive.getMaterial()?.getBaseColorFactor() ?? [0.6, 0.6, 0.6, 1];
      const roughness = primitive.getMaterial()?.getRoughnessFactor() ?? 0.6;
      const metalness = primitive.getMaterial()?.getMetallicFactor() ?? 0;
      const raw = [0, 0, 0];
      for (let i = 0; i + 2 < count; i += 3) {
        const vertexIndices = [0, 1, 2].map((offset) => indices ? indices.getScalar(i + offset) : i + offset);
        const vertices = vertexIndices.map((index) => {
          position.getElement(index, raw);
          return new THREE.Vector3(raw[0], raw[1], raw[2]).applyMatrix4(rotation);
        });
        const normal = vertices[1].clone().sub(vertices[0]).cross(vertices[2].clone().sub(vertices[0])).normalize();
        if (normal.z <= 0) continue;
        for (const vertex of vertices) bounds.expandByPoint(new THREE.Vector2(vertex.x, vertex.y));
        const specular = Math.max(0, normal.dot(half)) ** (5 + (1 - roughness) * 28);
        const fill = new THREE.Color(factor[0], factor[1], factor[2])
          .multiplyScalar(0.5 + Math.max(0, normal.dot(light)) * 0.9)
          .lerp(highlight, specular * (0.05 + metalness * 0.8) * (1 - roughness))
          .getHexString(THREE.SRGBColorSpace);
        triangles.push({ vertices, fill, depth: vertices.reduce((sum, vertex) => sum + vertex.z, 0) });
      }
    }
  }
  if (bounds.isEmpty() || !triangles.length) throw new Error('武器模型无法生成图标');
  const size = bounds.getSize(new THREE.Vector2());
  const middle = bounds.getCenter(new THREE.Vector2());
  const scale = 56 / Math.max(size.x, size.y);
  const polygons = triangles.sort((a, b) => a.depth - b.depth).map(({ vertices, fill }) => {
    const points = vertices.map((vertex) =>
      `${(32 + (vertex.x - middle.x) * scale).toFixed(2)},${(32 - (vertex.y - middle.y) * scale).toFixed(2)}`).join(' ');
    return `<polygon points="${points}" fill="#${fill}" stroke="#${fill}" stroke-width=".18"/>`;
  });
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">${polygons.join('')}</svg>`))
    .png().toBuffer();
}
