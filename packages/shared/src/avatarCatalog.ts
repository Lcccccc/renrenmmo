// 由 tools/models/build.mjs 按实际导出的素材生成。
export const AVATAR_BODIES = [
  "male-superhero",
  "female-superhero"
] as const;

export const AVATAR_HAIRSTYLES = {
  "beard": "络腮胡",
  "buns": "双丸子头",
  "buzzed": "寸头",
  "buzzed-female": "短寸",
  "long": "披肩长发",
  "simple-parted": "侧分短发"
} as const;

export const AVATAR_HAIR_ANCHORS = {
  "beard": "male",
  "buns": "female",
  "buzzed": "male",
  "buzzed-female": "female",
  "long": "female",
  "simple-parted": "male"
} as const;
