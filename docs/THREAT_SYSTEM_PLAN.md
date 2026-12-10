# 仇恨系统实施规格

基线：v0.21.0 + 符文系统（`GAME_PROTOCOL_VERSION` 28）。本文是实施规格，只写要做什么和判定标准，不写设计理由；数值、公式、文件路径以本文为准。

**状态：P0–P2 已实现，协议 28 → 29。** 规格没有写死的几处按下面处理：

- 嘲讽的解锁等级定为 5 级（规格只给了名字、消耗和冷却）。
- 怪物进入视野时 `CharacterInfo.combatTargetId` 带上当前目标，中途进场也能看到它正在打谁。
- `threatState.top` 最多三条（`THREAT_STATE_TOP`）；当前目标不在前三时用它换掉最后一条，客户端才能比较自己和它的占比。
- `THREAT_LINK_*` 和 `PARTY_THREAT_SHARE` 只留常量开关，默认关闭，没有实现联动与队友分摊。
- 单测在 `shared/test/threat.test.ts` 和 `server/test/threat.test.ts`。机器人压测、真实界面和声效没有验证。

## 1. 范围

做：

1. 仇恨值与怪物目标选择（普通怪、精锐、巨龙）。
2. 治疗仇恨两档。
3. 掉落归属队伍、归属人、达标资格按仇恨。
4. 巨龙给仇恨第一名额外材料。
5. 嘲讽技能。
6. 仇恨符文。
7. 客户端目标指示与仇恨条。

不做（保持现状）：经验、金币、任务计数、周悬赏口径；试炼场资格；普通怪自由拾取；数据库表结构；群体联动（留开关，默认关）。

## 2. 常量

全部放 `packages/shared/src/threat.ts`，别处不写死数字。

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `THREAT_ENABLED` | `true` | 总开关，关掉退回"最近 + 受击即切换" |
| `THREAT_PER_DAMAGE` | `1` | 每点实际扣血产生的仇恨 |
| `THREAT_MULTIPLIER_GUARD` | `1.3` | 坚守期间 |
| `THREAT_MULTIPLIER_KNOCKBACK` | `1.5` | 震退 |
| `THREAT_MULTIPLIER_BLAST` | `0.8` | 奥术爆破 |
| `HEAL_THREAT_RATIO_ATTACKED` | `0.6` | 治疗正被这只怪攻击的人 |
| `HEAL_THREAT_RATIO_OTHER` | `0.2` | 治疗其他人 |
| `THREAT_ATTACKED_MS` | `3000` | "正被攻击"的判定窗口 |
| `THREAT_DECAY_DELAY_MS` | `8000` | 多久没有新仇恨后开始衰减 |
| `THREAT_DECAY_RATE` | `0.05` | 每秒衰减比例 |
| `THREAT_SWITCH_MARGIN` | `1.1` | 切换倍率 |
| `THREAT_SWITCH_FLAT` | `5` | 切换附加值 |
| `THREAT_SWITCH_MIN_MS` | `1500` | 两次切换的最小间隔 |
| `THREAT_INITIAL` | `1` | 索敌命中时写入的初始仇恨 |
| `THREAT_MAX` | `1e9` | 单条上限 |
| `THREAT_OT_MARGIN` | `1.1` | OT 判定倍率 |
| `THREAT_OT_MIN_MS` | `500` | OT 需持续的时间 |
| `TAUNT_MARGIN` | `1.1` | 嘲讽后的仇恨倍率 |
| `TAUNT_FLAT` | `50` | 嘲讽的保底加成 |
| `TAUNT_MS` | `3000` | 嘲讽强制时间 |
| `TAUNT_COOLDOWN_MS` | `12000` | 嘲讽冷却 |
| `THREAT_ELIGIBLE_RATIO` | `0.05` | 仇恨占比达标线 |
| `LOOT_BLEND_DAMAGE` | `0.7` | 无队伍归属人的伤害权重 |
| `LOOT_BLEND_THREAT` | `0.3` | 无队伍归属人的仇恨权重 |
| `THREAT_RUNE_VALUES` | `[0.1, 0.2, 0.3]` | 仇恨符文三档 |
| `THREAT_RUNE_CAP` | `0.5` | 仇恨符文汇总上限 |
| `PARTY_THREAT_SHARE` | `0` | 队友仇恨记给队友的比例，0 为关 |
| `THREAT_LINK_ENABLED` | `false` | 群体联动 |
| `THREAT_LINK_RADIUS` | `10` | 群体联动半径 |
| `THREAT_LINK_RATIO` | `0.3` | 群体联动复制比例 |

## 3. 数据结构

服务端 `packages/server/src/threat.ts`：

```ts
export interface ThreatEntry { threat: number; lastAt: number }
export type ThreatTable = Map<number, ThreatEntry>; // key = 玩家 id
```

`Monster`（`packages/server/src/entity.ts`）新增字段：

- `threat: ThreatTable`：这只怪的仇恨表。
- `lastAttacked: Map<number, number>`：玩家 id → 最近被这只怪造成伤害的时刻。
- `threatSwitchAt: number`：上次切换目标的时刻。
- `tauntUntil: number` 和 `tauntBy: number | null`：嘲讽强制目标与截止时间。

只存在内存，不落库、不进快照、不进存档。

## 4. 仇恨产生

| 来源 | 仇恨 |
| --- | --- |
| 对怪造成伤害（普攻、技能、法术） | 实际扣血 × `THREAT_PER_DAMAGE` × 来源倍率 |
| 反甲反弹、套装追加伤害 | 同上，记给来源玩家 |
| 有效治疗 | 有效回血 × `0.6`（被治疗者正被这只怪攻击）或 × `0.2`（其他） |
| 怪物打玩家、玩家之间互打、单挑 | 不产生 |
| 脱战自然回血、营火、行军口粮、守誓者免死 | 不产生 |

- 来源倍率：坚守 ×1.3、震退 ×1.5、奥术爆破 ×0.8，其余 ×1。坚守期间打出震退时按技能倍率 1.5 算。
- 玩家自己的仇恨符文按 `1 + threatRuneBonus` 乘在它产生的全部仇恨上。
- 必须接入的入口：`World.dealDamage`、`World.applyReflectedDamage`、`World.applySetDamage`、治疗入口（药水、绷带、吸血）。四个入口都调用同一个 `addThreat`。
- "正被这只怪攻击"：`被治疗者 id === monster.targetId`，或 `monster.lastAttacked.get(id)` 在 `THREAT_ATTACKED_MS` 之内。`lastAttacked` 在怪物 `fight` 命中玩家时更新。
- 溢出伤害、溢出治疗都不计，只算实际数值。

## 5. 衰减与清空

- 衰减：`now - lastAt > THREAT_DECAY_DELAY_MS` 时 `threat *= (1 - THREAT_DECAY_RATE) ^ ((now - lastAt - 8000) / 1000)`，`lastAt` 不变；只在读取或比较前惰性结算一次。
- 清空整表（连同 `lastAttacked`、`tauntUntil`、`tauntBy`）：怪物脱战、死亡、重生、巨龙 `resetDragonFight`。
- 删除单条：玩家死亡、离场或断线、进入安全区。
- 玩家死亡或离场时如果它是当前目标，按第 6 节重选；没有有效条目就脱战。

## 6. 目标选择

有效条目的条件：玩家在场、存活、不在安全区。

1. 嘲讽生效中（`tauntUntil > now` 且 `tauntBy` 有效）：强制以 `tauntBy` 为目标。
2. 否则取 `threat` 最大者，平局取实体编号小者。
3. 切换条件：候选 `threat >= 当前目标 threat × THREAT_SWITCH_MARGIN + THREAT_SWITCH_FLAT`，且 `now - threatSwitchAt >= THREAT_SWITCH_MIN_MS`；当前目标失效时直接换，不受间隔限制。
4. 没有有效条目：进入 `return`（回满血、清空贡献与仇恨表）。

- 索敌（表为空）：保持现在的"8 米内最近且不在安全区"，命中后写 `THREAT_INITIAL`。
- 保留现有脱战条件：目标死亡、目标进安全区、怪离家超过 24 米、目标离怪超过 16 米、寻路失败。
- `onDamaged`：表里没有有效目标时（idle / wander / patrol / return）把攻击者写成目标；已在 `chase` 时不再直接覆盖 `targetId`，由仇恨表决定。
- 换目标要取消旧路径并重新寻路，受 `MAX_MONSTER_PATHFINDS_PER_TICK` 限制。
- 嘲讽期间、位移（`combatMotion`）期间不换目标，位移结束后按最新仇恨重选。
- 巨龙不被嘲讽（与震退一致）。

## 7. 掉落与奖励挂钩

### 7.1 归属队伍

`lootOwnerParty`：有队伍时取**队伍仇恨总和**（成员仇恨相加）最高的队伍，平局取队伍编号小者；没有队伍的玩家不参与比较。

### 7.2 归属人（没有队伍时）

`pickBlendOwner(candidates, random)`：先在"能装备本次掉落"的候选里抽，没有可装备者再用全部达标者；权重 `w = 0.7 × damage / Σdamage + 0.3 × threat / Σthreat`；`damage` 或 `threat` 全为 0 时退化为等概率。

### 7.3 达标资格

- 巨龙：现有条件（60 秒窗口 + 1% 生命伤害）**或**（60 秒窗口内有仇恨条目，且仇恨占比 ≥ `THREAT_ELIGIBLE_RATIO`）。
- 精锐：击杀者 + 其队友 **或** 仇恨占比 ≥ `THREAT_ELIGIBLE_RATIO` 的在场玩家。
- 试炼场：不变。
- 名单在击杀瞬间按永久角色编号冻结，仇恨表同时冻结成快照；结算失败重试沿用原结果，不重算。

### 7.4 巨龙额外材料

`dragonChallenge.finish` 里给仇恨第一名额外 +1 `dragon_ember`：必须在达标者名单内，平局取实体编号小者，随同一笔事务落库；断线滞留者重连时按现有凭据补领。

### 7.5 不动的口径

经验、金币、任务计数、周悬赏、普通怪自由拾取。

## 8. 嘲讽技能

- `packages/shared/src/progression.ts`：`SKILL_IDS` / `SKILLS` / `SKILL_DESCRIPTIONS` 加 `taunt`（显示名"嘲讽"），`skillForClass` 允许战士，消耗 1 个战技徽记。
- 效果：`threat = max(当前最高 × TAUNT_MARGIN, 自身 threat + TAUNT_FLAT)`，`tauntBy = 自己`，`tauntUntil = now + TAUNT_MS`，冷却 `TAUNT_COOLDOWN_MS`。
- 服务端校验：存活、冷却结束、有战技徽记、目标有效（视野内活着的怪）；目标为巨龙时返回 `skillError`。
- 走现有 `skill` 消息，不需要新消息，不进 `combatMotion`，不需要方向。
- 客户端：按技能种类绑定快捷栏（`actionBindings`），动画复用现有攻击动作，不新增素材。

## 9. 仇恨符文

- `packages/shared/src/affixes.ts`：`AffixKind` 加 `'threat'`，`AFFIX_KINDS` 追加，`AFFIX_VALUES.threat = THREAT_RUNE_VALUES`；不进 `AFFIX_CAPS`。
- `packages/shared/src/runes.ts`：符文 id、文案、候选生成跟随；确认 `rollRuneCandidates` 仍然抽 3 个不重复种类。
- 汇总：`threatRuneBonus(affixes)` = 各槽 `threat` 符文之和，夹到 `THREAT_RUNE_CAP`；不进 `combatStats` 的战斗属性。
- 生效：玩家产生的全部仇恨乘 `1 + threatRuneBonus`。
- 文档同步：`README.md`、`docs/EQUIPMENT_AFFIXES.md`、`docs/PLAYER_CATALOG.md`；写明候选池从 4 种变 5 种，指定种类的单次概率从 3/4 降到 3/5。

## 10. 协议与客户端

- `GAME_PROTOCOL_VERSION` 28 → 29；不动 `MAP_LAYOUT_VERSION`。
- 新增服务端 → 客户端消息：
  - `{ t: 'monsterTarget'; id: number; targetId: number | null }`：可靠，怪物目标变化时发给所有能看到它的连接。
  - `{ t: 'threatState'; id: number; targetId: number | null; top: { playerId: number; share: number }[]; you: { threat: number; share: number } | null }`：非可靠，只发给当前选中这只怪的玩家，2 Hz。
- 客户端：目标框显示"它正在打谁"；选中时显示自己的仇恨占比条和 OT 提示（自己占比 ≥ `THREAT_OT_MARGIN` × 当前目标占比，持续 `THREAT_OT_MIN_MS`）。
- 不新增上行消息；服务端消息解码要校验新字段。

## 11. 文件清单

| 文件 | 改动 |
| --- | --- |
| `packages/shared/src/threat.ts` | 新增：常量、`addThreat`、`decayThreat`、`validThreatIds`、`chooseThreatTarget`、`threatShare`、`pickBlendOwner`、`lootOwnerParty`、`threatRuneBonus` |
| `packages/shared/src/index.ts` | 导出 threat |
| `packages/shared/src/progression.ts` | 加 `taunt` |
| `packages/shared/src/affixes.ts`、`runes.ts` | 加 `threat` 符文 |
| `packages/shared/src/protocol.ts` | 两个新消息、版本号 |
| `packages/server/src/threat.ts` | 新增：`ThreatTable` 封装与冻结快照 |
| `packages/server/src/entity.ts` | `Monster` 加四个字段 |
| `packages/server/src/monsterAi.ts` | 选目标、索敌写初始仇恨、命中记 `lastAttacked`、脱战清表 |
| `packages/server/src/world.ts` | 四个仇恨入口、掉落归属与资格、玩家离场清条目 |
| `packages/server/src/dragonChallenge.ts` | 资格加仇恨占比、额外余烬、快照冻结 |
| `packages/client/src/*` | 目标指示、仇恨条、OT 提示、嘲讽快捷栏 |
| 文档 | `README.md`、`AGENTS.md`、`docs/LOOT_DISTRIBUTION_PLAN.md`、`docs/PARTY.md`、`docs/DRAGON_PUBLIC_BOSS.md`、`docs/EQUIPMENT_AFFIXES.md`、`docs/PLAYER_CATALOG.md` |

## 12. 边界与异常

| 情况 | 处理 |
| --- | --- |
| 玩家死亡、离场、断线 | 删条目；若是当前目标则重选，没有有效条目就脱战 |
| 玩家进安全区 | 删条目，同上 |
| 怪物脱战、死亡、重生 | 清空整表、`lastAttacked`、嘲讽状态 |
| 巨龙重置 | 同上 |
| 嘲讽生效中 | 不换目标 |
| 位移中 | 不换目标，结束后重选 |
| 表为空但怪在战斗状态 | 脱战 |
| 伤害或治疗溢出 | 只算实际数值 |
| 结算重试 | 用冻结快照，不重算 |

## 13. 测试与验收

单测（`packages/shared/test/threat.test.ts`、`packages/server/test/threat.test.ts`）：

- 伤害与治疗两档仇恨；坚守、震退、爆破倍率。
- 衰减：8 秒后开始、每秒 5%、惰性结算不重复扣。
- 切换：1.1 + 5 阈值、1.5 秒间隔、当前目标失效直接换、平局取编号小者。
- 嘲讽：拉仇恨、强制 3 秒、巨龙免疫、冷却。
- 清空：脱战、死亡、重生、玩家离场。
- 掉落：归属队伍按队伍仇恨、blend 权重、资格加仇恨占比、巨龙额外余烬、重试不重算。
- 符文：加成、上限 0.5、候选 3 个不重复。

验收：

1. `pnpm typecheck`、`pnpm test` 全绿。
2. `pnpm bots --count 30 --duration 60`：快照里的未知实体 0、`skippedTicks` 0，新增统计 `threatSwitches > 0`、`threatEntries > 0`。
3. 巨龙结算在单测里覆盖；需要真实环境时按 README 的压测命令跑。
4. 客户端在桌面和手机尺寸下各看一遍目标指示和仇恨条。

## 14. 分阶段提交

- **P0**：第 2–6 节、第 10 节的 `monsterTarget`、第 11 节里除掉落与巨龙外的文件、对应单测。完成后怪物按仇恨换目标，掉落和奖励不变。
- **P1**：第 7 节、第 10 节的 `threatState`、客户端仇恨条与 OT 提示。
- **P2**：第 8、9 节、群体联动开关。

每个阶段单独提交，文档和代码放在同一个提交里。

## 15. 回退

`THREAT_ENABLED = false` 时怪物退回"最近 + 受击即切换"，掉落归属和资格回到伤害口径，不影响贡献、任务与存档。
