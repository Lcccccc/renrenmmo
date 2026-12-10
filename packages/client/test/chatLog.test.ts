import { expect, it } from 'vitest';
import type { ChatMessage } from '@mmo/shared';
import { ChatLog } from '../src/chatLog';

function viewport() {
  const rows: HTMLLIElement[] = [];
  let scrollTop = 0;
  const list = {
    clientHeight: 40,
    get scrollHeight() { return rows.reduce((height, row) => height + row.offsetHeight, 0); },
    get scrollTop() { return scrollTop; },
    set scrollTop(px: number) { scrollTop = Math.max(0, Math.min(px, this.scrollHeight - this.clientHeight)); },
    append(row: HTMLLIElement) { rows.push(row); },
    replaceChildren() { rows.length = 0; this.scrollTop = 0; },
  };
  const history = new ChatLog(list as unknown as HTMLOListElement);
  const render = (ids: number[]) => history.render(ids.map(id => ({
    t: 'chatMessage', id, time: id, channel: 'nearby', from: '松风', faction: 'stonewatch', text: '集合',
  } satisfies ChatMessage)), m => {
    const row = {
      offsetHeight: m.id === 3 ? 40 : 20,
      get offsetTop() { return rows.slice(0, rows.indexOf(node)).reduce((y, r) => y + r.offsetHeight, 0); },
      remove() { rows.splice(rows.indexOf(node), 1); },
    };
    const node = row as HTMLLIElement;
    return node;
  });
  return { history, list, render };
}

it('跟随最新、回看时追加新消息，以及前方某一频道的旧行过期都保持正确位置', () => {
  const { history, list, render } = viewport();
  render([1, 2, 3, 4, 5, 6]);
  expect(list.scrollTop).toBe(100); expect(history.isVisible(6)).toBe(true);
  expect(history.recentHeight(4)).toBe(100);
  list.scrollTop = 47; history.scrolled();
  expect(history.following).toBe(false);
  render([1, 2, 3, 4, 5, 6, 7]);
  expect(list.scrollTop).toBe(47); expect(history.isVisible(4)).toBe(false); expect(history.isVisible(7)).toBe(false);
  // 第二行过期后，玩家仍在读第三行的第 7 个像素。
  render([1, 3, 4, 5, 6, 7, 8]);
  expect(list.scrollTop).toBe(27); expect(history.isVisible(3)).toBe(true);
  expect(history.isVisible(2)).toBe(false);
  history.goToLatest(); render([1, 3, 4, 5, 6, 7, 8, 9]);
  expect(list.scrollTop).toBe(list.scrollHeight - list.clientHeight);
});

it('定位未读按实际行高滚动，只有进入可视区域的消息算读到，重进游戏恢复跟随', () => {
  const { history, list, render } = viewport();
  render([1, 2, 3, 4, 5]); history.reveal(3);
  expect(history.following).toBe(false); expect(list.scrollTop).toBe(40);
  expect([2, 3, 4].map(id => history.isVisible(id))).toEqual([false, true, false]);
  list.clientHeight = 0; expect(history.isVisible(3)).toBe(false);
  history.reset(); expect(history.following).toBe(true); expect(list.scrollHeight).toBe(0);
});

it('队伍栏把聊天记录压到不足一行时，不会把边缘露出的未读消息算作已读', () => {
  const { history, list, render } = viewport();
  list.clientHeight = 4;
  render([1, 2]);
  expect(history.isVisible(2)).toBe(false);
  list.clientHeight = 18;
  history.goToLatest();
  expect(history.isVisible(2)).toBe(true);
});
