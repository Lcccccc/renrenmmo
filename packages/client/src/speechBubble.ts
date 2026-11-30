const SPEECH_DURATION_MS = 5000;
const FADE_MS = 300;

/** 气泡用屏幕上的时间计时，和角色动作的帧率无关。 */
export class SpeechBubble {
  private readonly bubble = document.createElement('div');
  private readonly text = document.createElement('span');
  private animation: Animation | null = null;

  constructor(private readonly label: HTMLElement) {
    this.bubble.className = 'speech-bubble';
    // 聊天记录已经朗读这条消息。
    this.bubble.setAttribute('aria-hidden', 'true');
    this.bubble.append(this.text);
  }

  get active(): boolean { return this.animation !== null; }

  align(projectedX: number): void {
    this.bubble.hidden = Math.abs(projectedX) > 1;
    if (!this.bubble.hidden) this.bubble.style.setProperty('--speaker-x', `${((projectedX + 1) * 50).toFixed(2)}vw`);
  }

  show(message: string): void {
    this.clear();
    this.text.textContent = message;
    this.label.prepend(this.bubble);
    this.animation = this.bubble.animate([
      { opacity: 1 }, { opacity: 1, offset: 1 - FADE_MS / SPEECH_DURATION_MS }, { opacity: 0 },
    ], { duration: SPEECH_DURATION_MS, fill: 'forwards' });
    this.animation.onfinish = () => this.clear();
  }

  clear(): void {
    if (this.animation) {
      this.animation.onfinish = null;
      this.animation.cancel();
      this.animation = null;
    }
    this.bubble.remove();
  }
}
