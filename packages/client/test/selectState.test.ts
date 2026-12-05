import { expect, it } from 'vitest';
import { SelectState } from '../src/selectState';

function selector() {
  const state = new SelectState();
  state.setOptions([
    { value: 'nearby', label: '附近' },
    { value: 'locked', label: '锁定频道', disabled: true },
    { value: 'world', label: '世界' },
    { value: 'whisper', label: '私聊' },
  ]);
  state.setValue('nearby');
  return state;
}

it('浏览跳过禁用项，取消保留原值，再打开回到已选项', () => {
  const state = selector();
  state.open(); state.move(1);
  expect(state.active).toBe('world');
  expect(state.selected).toBe('nearby');
  state.close();
  expect(state.commit()).toBeUndefined();
  state.open();
  expect(state.active).toBe('nearby');
  state.edge(true);
  expect(state.active).toBe('whisper');
  state.move(1);
  expect(state.active).toBe('whisper');
  state.edge(false); state.move(-1);
  expect(state.active).toBe('nearby');
});

it('只确认一次实际变化，重复确认和选择原值不产生变更', () => {
  const state = selector();
  state.open(); state.activate('whisper');
  expect(state.commit()).toBe('whisper');
  expect(state.commit()).toBeUndefined();
  state.open();
  expect(state.commit()).toBeUndefined();
  expect(state.selected).toBe('whisper');
});

it('刷新和重排联系人按稳定值保留选择与浏览位置', () => {
  const state = selector();
  state.setValue('world'); state.open(); state.activate('whisper');
  state.setOptions([
    { value: 'whisper', label: '私聊（2）' },
    { value: 'world', label: '世界（10）' },
    { value: 'new', label: '新频道' },
  ]);
  expect(state.selected).toBe('world');
  expect(state.choice?.label).toBe('世界（10）');
  expect(state.active).toBe('whisper');
  expect(state.commit()).toBe('whisper');
});

it('动态移除或禁用候选时不会提交过期值，清空列表会关闭', () => {
  const state = selector();
  state.open(); state.activate('world');
  state.setOptions([{ value: 'world', label: '世界', disabled: true }, { value: 'whisper', label: '私聊' }]);
  expect(state.selected).toBeNull();
  expect(state.active).toBe('whisper');
  state.activate('world');
  expect(state.active).toBe('whisper');
  state.setOptions([]);
  expect(state.expanded).toBe(false);
  expect(state.commit()).toBeUndefined();
  expect(state.open()).toBe(false);
  state.setOptions([{ value: 'locked', label: '不可用', disabled: true }]);
  expect(state.open()).toBe(false);
});

it('业务层可静默指定有效值，空字符串也是有效的联系人占位值', () => {
  const state = new SelectState();
  state.setOptions([{ value: '', label: '最近私聊' }, { value: '云杉', label: '云杉' }]);
  state.setValue(''); state.open();
  expect(state.active).toBe('');
  state.activate('云杉');
  expect(state.commit()).toBe('云杉');
  state.setValue('');
  expect(state.choice?.label).toBe('最近私聊');
  state.setValue('不存在');
  expect(state.selected).toBeNull();
});

it('键入连续前缀匹配，重复首字循环，停顿后重新搜索且跳过禁用项', () => {
  const state = new SelectState();
  state.setOptions([
    { value: 'one', label: 'Atlas' }, { value: 'two', label: 'Amber' },
    { value: 'locked', label: 'Aztec', disabled: true }, { value: 'three', label: 'Birch' },
    { value: 'four', label: '松林' }, { value: 'five', label: '松风' },
  ]);
  state.setValue('three'); state.open();
  state.search('a', 0); expect(state.active).toBe('one');
  state.search('A', 100); expect(state.active).toBe('two');
  state.search('a', 200); expect(state.active).toBe('one');
  state.search('a', 1000); state.search('t', 1100); expect(state.active).toBe('one');
  state.search('松', 2000); state.search('风', 2100); expect(state.active).toBe('five');
  state.search('x', 3000); expect(state.active).toBe('five');
  expect(state.selected).toBe('three');
});
