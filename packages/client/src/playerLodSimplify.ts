import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import type { LodIndex, LodInput } from './playerLod.ts';

// 盔甲上的细条有时会整个塌缩，连同末端的受保护顶点一起消失。
// 骨架权重随 UV 拆点可有差异，不能只靠坐标相同认定顶点可替换。
function missingJoints(indices: Uint32Array, candidate: Uint32Array, locked: Uint8Array): Set<number> {
  const alive = new Uint8Array(locked.length);
  for (let i = 0; i < candidate.length; i++) alive[candidate[i]] = 1;
  const lost = new Set<number>();
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (locked[v] && !alive[v]) lost.add(v);
  }
  return lost;
}

function stabilize(indices: Uint32Array, candidate: Uint32Array, locked: Uint8Array,
  again: (locks: Uint8Array) => Uint32Array): Uint32Array {
  const lost = missingJoints(indices, candidate, locked);
  if (!lost.size) return candidate;
  const ring = locked.slice();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (lost.has(a) || lost.has(b) || lost.has(c)) ring[a] = ring[b] = ring[c] = 1;
  }
  const retried = again(ring);
  // 极小的重合三角面仍可能被移除。此时只让受影响的部件保留原索引。
  return missingJoints(indices, retried, locked).size ? indices : retried;
}

function reduce({ detail, indices, positions, surface, locked }: LodInput): Uint32Array | null {
  if (indices.length < 768) return null;
  // 甲边、垂饰和环甲以细长三角面为主，保留原法线和 UV 的误差权重，
  // 允许细长三角形。单件按自身尺度限制误差，头部再收紧以保住冠带与盔角。
  const error = detail === 'helmet' ? .003 : detail === 'armor' ? .004 : .005;
  const target = Math.floor(indices.length * (detail ? .35 : .42) / 3) * 3;
  const calculate = (lockSet: Uint8Array) => MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3,
    surface, 5, [.25, .25, .25, .5, .5], lockSet,
    target, error, detail ? ['LockBorder'] : ['LockBorder', 'Regularize'])[0];
  const attempted = calculate(locked);
  const result = detail ? stabilize(indices, attempted, locked, calculate) : attempted;
  return result.length && result.length < indices.length * .95 ? result : null;
}

/** 仅在 Worker 或离线验收中使用。锁定穿戴边界，保留关节及全部顶点属性。 */
export async function simplifyPlayer(input: LodInput): Promise<LodIndex | null> {
  if (!MeshoptSimplifier.supported) return null;
  await MeshoptSimplifier.ready;
  const { indices, positions, surface, locked, parts } = input;
  // 16 位索引的 65535 保留给图元重启。
  const Index = locked.length > 65535 ? Uint32Array : Uint16Array;
  if (!parts) {
    const result = reduce(input);
    return result ? new Index(result) : null;
  }
  // 合批后各件仍在自己的单位框内，混合简化会误认重合点。分件处理后恢复批内偏移。
  const output = new Index(indices.length);
  let vertex = 0, start = 0, count = 0;
  for (const part of parts) {
    const end = vertex + part.vertices, next = start + part.indices;
    if (part.indices % 3 || next > indices.length || end > locked.length) return null;
    const local = indices.slice(start, next);
    for (let i = 0; i < local.length; i++) {
      if (local[i] < vertex || local[i] >= end) return null;
      local[i] -= vertex;
    }
    const result = reduce({ detail: part.detail, indices: local, positions: positions.subarray(vertex * 3, end * 3),
      surface: surface.subarray(vertex * 5, end * 5), locked: locked.subarray(vertex, end) }) ?? local;
    for (let i = 0; i < result.length; i++) output[count++] = result[i] + vertex;
    vertex = end;
    start = next;
  }
  if (vertex !== locked.length || start !== indices.length || count === indices.length) return null;
  return output.slice(0, count);
}
