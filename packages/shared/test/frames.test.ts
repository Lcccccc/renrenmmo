import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot, SNAPSHOT_VERSION } from '../src/index';
import type { SnapshotFrame } from '../src/index';

const frame: SnapshotFrame = { seq: 123456789, base: 8, time: 8589934691.25,
  entities: [[4200000000, 255.999, 3.125, 2, 0], [17, 1.23, 4.56, 1, 600]] };
describe('二进制快照', () => {
  it('保留长时间戳、32 位编号和百分位坐标，可解码合包中的切片', () => {
    const bytes = encodeSnapshot(frame);
    const batch = new Uint8Array(bytes.length + 6);
    batch.set(bytes, 3);
    expect(decodeSnapshot(batch.subarray(3, -3))).toEqual({ ...frame,
      entities: [[4200000000, 256, 3.13, 2, 0], frame.entities[1]] });
  });
  it('拒绝截断、错误版本、倒序基线和非法状态', () => {
    const bytes = encodeSnapshot(frame);
    expect(decodeSnapshot(bytes.subarray(1))).toBeNull();
    expect(decodeSnapshot(bytes.subarray(0, -1))).toBeNull();
    bytes[1] = SNAPSHOT_VERSION + 1;
    expect(decodeSnapshot(bytes)).toBeNull();
    bytes[1] = SNAPSHOT_VERSION; bytes[28] = 3;
    expect(decodeSnapshot(bytes)).toBeNull();
    expect(decodeSnapshot(encodeSnapshot({ ...frame, base: frame.seq }))).toBeNull();
  });
});
