import { expect, it } from 'vitest';
import { crowdFigure, detailedCrowd } from '../src/crowd';

it('拥挤时为选中者和攻击者保留细节，低画质有独立名额', () => {
  const people = Array.from({ length: 96 }, (_, id) => ({ id, distance2: id * id, pinned: id >= 94, detailed: id === 23 }));
  for (const low of [true, false]) {
    const ids = detailedCrowd(people, low);
    expect(ids.size).toBe(low ? 12 : 24);
    expect([...ids]).toEqual(expect.arrayContaining([0, 94, 95]));
    expect(ids.has(50)).toBe(false);
  }
});

it('远景人物使用共享的人形几何体，两个阵营能通过顶点色辨认', () => {
  const a = crowdFigure('stonewatch', 'male'), b = crowdFigure('stonewatch', 'male'), c = crowdFigure('tidebound', 'male');
  expect(a.geometry).toBe(b.geometry);
  expect(a.material).toBe(c.material);
  expect(a.geometry.getAttribute('color').getX(0)).not.toBe(c.geometry.getAttribute('color').getX(0));
});
