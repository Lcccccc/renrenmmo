// 由 tools/models/build.mjs 按实际导出的素材生成。
export const AVATAR_BODIES = [
  "male-superhero",
  "male-regular",
  "male-teen",
  "female-superhero",
  "female-regular",
  "female-teen"
] as const;

export const AVATAR_HAIRSTYLES = {
  "balding": "秃顶",
  "balding-teen": "秃顶",
  "beard": "络腮胡",
  "beard-teen": "络腮胡",
  "bob": "波波头",
  "bob-teen": "波波头",
  "buns": "双丸子头",
  "buns-teen": "双丸子头",
  "buzzed": "寸头",
  "buzzed-female": "短寸",
  "buzzed-female-teen": "短寸",
  "buzzed-teen": "寸头",
  "dreads": "脏辫",
  "dreads-teen": "脏辫",
  "long": "披肩长发",
  "long-dreads": "长脏辫",
  "long-dreads-teen": "长脏辫",
  "long-teen": "披肩长发",
  "mohawk": "莫西干",
  "mohawk-teen": "莫西干",
  "moustache": "小胡子",
  "moustache-teen": "小胡子",
  "mutton-chops": "络腮鬓角",
  "mutton-chops-teen": "络腮鬓角",
  "ponytail": "马尾",
  "ponytail-2": "高马尾",
  "ponytail-2-teen": "高马尾",
  "ponytail-teen": "马尾",
  "simple-parted": "侧分短发",
  "simple-parted-teen": "侧分短发",
  "slick-back": "背头",
  "slick-back-teen": "背头"
} as const;

export const AVATAR_HAIR_ANCHORS = {
  "balding": "male",
  "balding-teen": "male-teen",
  "beard": "male",
  "beard-teen": "male-teen",
  "bob": "female",
  "bob-teen": "female-teen",
  "buns": "female",
  "buns-teen": "female-teen",
  "buzzed": "male",
  "buzzed-female": "female",
  "buzzed-female-teen": "female-teen",
  "buzzed-teen": "male-teen",
  "dreads": "male",
  "dreads-teen": "male-teen",
  "long": "female",
  "long-dreads": "female",
  "long-dreads-teen": "female-teen",
  "long-teen": "female-teen",
  "mohawk": "male",
  "mohawk-teen": "male-teen",
  "moustache": "male",
  "moustache-teen": "male-teen",
  "mutton-chops": "male",
  "mutton-chops-teen": "male-teen",
  "ponytail": "male",
  "ponytail-2": "female",
  "ponytail-2-teen": "female-teen",
  "ponytail-teen": "male-teen",
  "simple-parted": "male",
  "simple-parted-teen": "male-teen",
  "slick-back": "male",
  "slick-back-teen": "male-teen"
} as const;

export const AVATAR_HAIR_COMPATIBILITY = {
  "balding": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "balding-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "beard": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "beard-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "bob": {
    "model": "female",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "bob-teen": {
    "model": "female",
    "bodies": [
      "teen"
    ]
  },
  "buns": {
    "model": "female",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "buns-teen": {
    "model": "female",
    "bodies": [
      "teen"
    ]
  },
  "buzzed": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "buzzed-female": {
    "model": "female",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "buzzed-female-teen": {
    "model": "female",
    "bodies": [
      "teen"
    ]
  },
  "buzzed-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "dreads": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "dreads-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "long": {
    "model": "female",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "long-dreads": {
    "model": "female",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "long-dreads-teen": {
    "model": "female",
    "bodies": [
      "teen"
    ]
  },
  "long-teen": {
    "model": "female",
    "bodies": [
      "teen"
    ]
  },
  "mohawk": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "mohawk-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "moustache": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "moustache-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "mutton-chops": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "mutton-chops-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "ponytail": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "ponytail-2": {
    "model": "female",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "ponytail-2-teen": {
    "model": "female",
    "bodies": [
      "teen"
    ]
  },
  "ponytail-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "simple-parted": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "simple-parted-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  },
  "slick-back": {
    "model": "male",
    "bodies": [
      "superhero",
      "regular"
    ]
  },
  "slick-back-teen": {
    "model": "male",
    "bodies": [
      "teen"
    ]
  }
} as const;

export const AVATAR_HAIR_FAMILIES = {
  "balding": "balding",
  "balding-teen": "balding",
  "beard": "beard",
  "beard-teen": "beard",
  "bob": "bob",
  "bob-teen": "bob",
  "buns": "buns",
  "buns-teen": "buns",
  "buzzed": "buzzed",
  "buzzed-female": "buzzed-female",
  "buzzed-female-teen": "buzzed-female",
  "buzzed-teen": "buzzed",
  "dreads": "dreads",
  "dreads-teen": "dreads",
  "long": "long",
  "long-dreads": "long-dreads",
  "long-dreads-teen": "long-dreads",
  "long-teen": "long",
  "mohawk": "mohawk",
  "mohawk-teen": "mohawk",
  "moustache": "moustache",
  "moustache-teen": "moustache",
  "mutton-chops": "mutton-chops",
  "mutton-chops-teen": "mutton-chops",
  "ponytail": "ponytail",
  "ponytail-2": "ponytail-2",
  "ponytail-2-teen": "ponytail-2",
  "ponytail-teen": "ponytail",
  "simple-parted": "simple-parted",
  "simple-parted-teen": "simple-parted",
  "slick-back": "slick-back",
  "slick-back-teen": "slick-back"
} as const;

export const AVATAR_BODY_SCALES = {
  "male-superhero": 1,
  "male-regular": 1,
  "male-teen": 0.86587,
  "female-superhero": 1,
  "female-regular": 0.99987,
  "female-teen": 0.85844
} as const;
