import { HUMAN_INPUT_WINDOW_MS } from '@mmo/shared';

const INPUT_EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart', 'touchmove'] as const;

/**
 * 记录玩家最近一次真实输入。只有浏览器派发的可信事件（isTrusted）才算数，
 * 页面脚本 dispatchEvent / element.click() 产生的事件不算。心跳用这个结果告诉服务器
 * “最近 60 秒是不是有真人操作”，用来识别绕开操作节奏的在页脚本。
 */
export class HumanInputTracker {
  private lastAt = -Infinity;

  watch(target: Pick<Window, 'addEventListener'>): void {
    const record = (event: Event): void => {
      if (event.isTrusted) this.lastAt = performance.now();
    };
    for (const type of INPUT_EVENTS) target.addEventListener(type, record, { capture: true, passive: true });
  }

  recent(now = performance.now()): boolean {
    return now - this.lastAt <= HUMAN_INPUT_WINDOW_MS;
  }
}