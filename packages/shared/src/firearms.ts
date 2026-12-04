/** 本次世界会话的弹匣，不是物品存档；只能从可靠消息更新，不能从 hit 推算。 */
export interface FirearmState {
  rounds: number;
  /** 服务器时钟；null 表示没有装填。 */
  reloadUntil: number | null;
}
