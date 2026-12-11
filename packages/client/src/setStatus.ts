import { EQUIPMENT_SETS } from '@mmo/shared';
import type { SetFxKind, SetId } from '@mmo/shared';

/** 客户端提示文案；服务器只发枚举，显示文字集中在这里。 */
export const SET_FX_LABELS: Record<SetFxKind, string> = {
  ambush: '伏击',
  block: '格挡',
  windExtra: '疾风追击',
  windHaste: '翻滚加速',
  breakerSpread: '碎甲扩散',
  oathShield: '守誓护盾',
  lastStand: '誓死坚守',
  dragonBlood: '龙血',
  firstStar: '初焰',
  frostRing: '霜环',
  spellEcho: '流萤回响',
  riftEcho: '裂界回响',
  moonRevive: '月幕回生',
  sundrake: '曜龙觉醒',
};

export interface SetStateEffect {
  set: SetId;
  effect: SetFxKind;
  until: number;
}

export interface SetStateView {
  shield?: number;
  effects: SetStateEffect[];
}

/**
 * HUD 左上角的套装状态条：护盾值、持续效果和一次性触发提示。
 * 时间全部由服务器给的 until 换算，客户端不自己推算冷却。
 */
export class SetStatusPanel {
  readonly element = document.createElement('section');
  private readonly name = document.createElement('span');
  private readonly shield = document.createElement('span');
  private readonly effects = document.createElement('div');
  private readonly flashRow = document.createElement('div');
  private state: SetStateView = { effects: [] };
  private flashUntil = 0;
  private lastSignature = '';

  constructor() {
    this.element.className = 'set-status';
    this.element.hidden = true;
    this.element.setAttribute('aria-live', 'polite');
    this.name.className = 'set-status-name';
    this.shield.className = 'set-status-shield';
    this.effects.className = 'set-status-effects';
    this.flashRow.className = 'set-status-flash';
    this.element.append(this.name, this.shield, this.effects, this.flashRow);
  }

  setState(state: SetStateView): void {
    this.state = { effects: state.effects.map(effect => ({ ...effect })), ...(state.shield ? { shield: state.shield } : {}) };
  }

  flash(effect: SetFxKind, amount?: number): void {
    this.flashRow.textContent = SET_FX_LABELS[effect] + (amount ? ` ${Math.round(amount)}` : '');
    this.flashRow.dataset.effect = effect;
    this.flashUntil = performance.now() + 1400;
    this.element.hidden = false;
  }

  reset(): void {
    this.state = { effects: [] };
    this.flashUntil = 0;
    this.flashRow.textContent = '';
    this.element.hidden = true;
    this.lastSignature = '';
  }

  update(now: number, serverNow: number): void {
    const effects = this.state.effects.filter(effect => effect.until > serverNow);
    const shield = this.state.shield;
    const signature = `${shield ?? ''}|${effects.map(effect => `${effect.effect}:${Math.ceil((effect.until - serverNow) / 1000)}`).join(',')}`;
    if (signature !== this.lastSignature) {
      this.lastSignature = signature;
      if (shield) this.shield.textContent = `护盾 ${Math.round(shield)}`;
      else this.shield.textContent = '';
      this.name.textContent = effects.length
        ? EQUIPMENT_SETS[effects[0]!.set].name
        : this.state.shield ? '守誓者护盾' : '';
      this.effects.replaceChildren(...effects.map(effect => {
        const chip = document.createElement('span');
        chip.className = 'set-status-chip';
        chip.dataset.set = effect.set;
        const seconds = Math.max(0, Math.ceil((effect.until - serverNow) / 1000));
        chip.textContent = `${SET_FX_LABELS[effect.effect]} ${seconds}s`;
        return chip;
      }));
    }
    if (now >= this.flashUntil && this.flashRow.textContent) {
      this.flashRow.textContent = '';
      this.flashRow.dataset.effect = '';
    }
    this.element.hidden = !this.name.textContent && !this.shield.textContent && !this.effects.childElementCount && !this.flashRow.textContent;
  }
}
