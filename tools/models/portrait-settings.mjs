// 只为已有模型设置摄影机，不生成或替换怪物几何体。
export const PORTRAIT_SIZE = 256;
export const RENDER_SIZE = 512;
export const IDLE_TIME = 0.2;
export const WEBP_QUALITY = 92;
// 菇王的手臂和武器比伞盖更宽，取头颈与肩部，手机头像能同时辨认伞盖和成年体型。
export const MUSHROOM_KING_FRAME = { focus: ['Head', 'Neck', 'ShoulderL', 'ShoulderR'],
  direction: [.40, .14, 1], padding: 1.08, lower: .035 };
export const PORTRAIT_SETTINGS = {
  wolf: { focus: ['Head', 'Neck3'], direction: [.65, .18, 1], padding: 1.12 },
  slime: { focus: [], direction: [.3, .22, 1], padding: 1.10 },
  mushroom: { focus: [], direction: [.3, .18, 1], padding: 1.10 },
  bull: { focus: ['Head', 'Neck3'], direction: [.45, .15, 1], padding: 1.10 },
  ghost: { focus: ['Head', 'Neck'], direction: [.3, .10, 1], padding: 1.12 },
  skullGhost: { focus: ['Head', 'Neck'], direction: [.3, .10, 1], padding: 1.12 },
  demon: { focus: ['Head', 'Neck'], direction: [.4, .12, 1], padding: 1.12, zoom: 1.25, lower: .08 },
  ancientDragon: { focus: ['Head'], direction: [.65, .18, 1], padding: 1.12 },
};
