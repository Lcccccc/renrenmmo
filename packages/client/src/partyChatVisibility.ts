import type { QuestRect } from './questLayout';

/** 最新消息必须到达末尾且至少有一行真实可见，外层滚动面板也参与裁剪。 */
export function partyMessageVisible(atBottom: boolean, latest: QuestRect, clips: readonly QuestRect[], lineHeight: number): boolean {
  if (!atBottom || latest.bottom <= latest.top || latest.right <= latest.left) return false;
  const left = Math.max(latest.left, ...clips.map(r => r.left));
  const right = Math.min(latest.right, ...clips.map(r => r.right));
  const top = Math.max(latest.top, ...clips.map(r => r.top));
  const bottom = Math.min(latest.bottom, ...clips.map(r => r.bottom));
  return right > left && latest.bottom <= bottom + 1 && bottom - top + 1 >= Math.min(lineHeight, latest.bottom - latest.top);
}
