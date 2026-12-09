import { expect, it } from 'vitest';
import { partyMessageVisible } from '../src/partyChatVisibility';
import type { QuestRect } from '../src/questLayout';

const rect = (top: number, height: number, left = 10, width = 200): QuestRect => ({ left, right: left + width, top, bottom: top + height });

it('浏览历史时收到新消息，队伍状态刷新不能算成读到末尾', () => {
  const clips = [rect(300, 108), rect(100, 350), rect(0, 844)];
  expect(partyMessageVisible(false, rect(900, 20), clips, 20)).toBe(false);
  expect(partyMessageVisible(false, rect(388, 20), clips, 20)).toBe(false);
});

it('最新消息和末尾真实可见后才清除未读', () => {
  expect(partyMessageVisible(true, rect(388, 20), [rect(300, 108), rect(100, 350), rect(0, 844)], 20)).toBe(true);
});

it('聊天自身到了底部，但位于队伍面板裁剪区外时仍保留未读', () => {
  expect(partyMessageVisible(true, rect(388, 20), [rect(300, 108), rect(100, 250)], 20)).toBe(false);
});

it('软键盘挡住最新消息、只露出几个像素或父面板隐藏时不能标记已读', () => {
  expect(partyMessageVisible(true, rect(388, 20), [rect(300, 108), rect(0, 390)], 20)).toBe(false);
  expect(partyMessageVisible(true, rect(388, 20), [rect(406, 40)], 20)).toBe(false);
  expect(partyMessageVisible(true, rect(388, 20), [rect(0, 0)], 20)).toBe(false);
});

it('多行长消息读到最后一行即可，不要求整段同时装进聊天窗口', () => {
  expect(partyMessageVisible(true, rect(200, 208), [rect(300, 108), rect(100, 350)], 20)).toBe(true);
});

it('考虑水平裁剪与小数像素，滚动到末尾不会残留未读标记', () => {
  expect(partyMessageVisible(true, rect(388, 20), [rect(300, 108, 220)], 20)).toBe(false);
  expect(partyMessageVisible(true, rect(388, 20.3), [rect(300, 108)], 20)).toBe(true);
});
