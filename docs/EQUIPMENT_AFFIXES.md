# 装备随机词条：吸血 / 暴击 / 反甲（开发说明）

对应 PR：`feat/equipment-affixes`。给装备加随机词条与铁匠洗练，并落地暴击、吸血、反甲三种战斗效果。

## 为什么做

装备原本只有「攻击、护甲、脱战回复」三种固定属性，成长只是数值线性叠加，缺少玩法选择。目标是让「剑 = 暴击率、锤 = 暴击伤害、斧 = 吸血、板甲 / 盾 = 反甲」成为可读的构筑方向，同时不破坏现有的 4–5 人巨龙战和 PvP 平衡。

## 数值

基础：全员 **5% 暴击率、150% 暴击伤害**，词条在此基础上叠加。

| 词条 | 1 档 | 2 档 | 3 档 | 汇总上限 | 单次上限 |
| --- | --- | --- | --- | --- | --- |
| 暴击率 | +2% | +4% | +6% | 50% | — |
| 暴击伤害 | +10% | +20% | +30% | 250% | — |
| 吸血 | +2% | +3% | +4% | 15% | 自身最大生命 4% |
| 反甲 | +3% | +5% | +7% | 30% | 自身最大生命 5% |

- 每件装备随机 **1 或 2 条**词条（各 50%），同类不重复。
- 档位上限由品质决定：普通 1 档、精良 2 档、稀有与传说 3 档（`affixMaxTier`）。
- 汇总上限在现有装备量下到不了，只是防极端叠加的安全网。
- **PvP 中吸血与反甲减半**（`PVP_AFFIX_FACTOR`）。
- 暴击期望伤害只 +2.5%，波动可接受。

## 战斗结算

- **暴击**：在 `playerAttack` 的所有加成之后（等级倍率 → 战意爆发 → 蓄力重击 → 破甲 → 破甲怪物加成 → 手枪移动惩罚）roll，命中则伤害 × 暴击伤害并置 `skillFx.crit`。所以蓄力重击、战意爆发都能被暴击放大。
- **吸血**：按**实际造成**的伤害回复，单次不超过自身最大生命的 4%，并广播 `heal`（`source: 'lifesteal'`）。
- **反甲**：只对 `damageKind === 'melee'` 生效；反弹量按**减伤前**的伤害计算，坚守期间翻倍，并让攻击者破甲 2 秒（比破甲打击的 6 秒短，避免被动常驻破甲）。首领的吐息 / 震地不触发反甲。
- 反弹伤害走**独立**的 `applyReflectedDamage`：直接扣血 + 广播 `hit`（`skillFx.thorns`）+ 必要时 `kill()`，**不调用 `dealDamage`**，因此不递归，也不会触发吸血或对方的反甲。
- 反甲反弹在同阵营切磋中只把对手打到剩 1 点血并判负（`duels.defeated`），不会真的击杀。

## 数据模型：轻量实例化

`Equipment` 仍然是「装备位 → 物品 ID」的映射，不改成实例对象，避免改动大量客户端 view 代码。词条单独保存：

- 装备位词条：与 `Equipment` 平行的 `AffixMap = Partial<Record<EquipSlot, readonly Affix[]>>`。
- 背包格子词条：`BagStack.affixes?`。带词条的装备每格一件，**不与同名装备合并**（`putInBag` 遇到词条只占空格，且 `count` 必须为 1）。

装备位和背包格子是两份词条状态，任何搬运装备的路径漏同步就会丢词条，这是本功能最大的维护风险。

## 生成与洗练

- 抽词条统一走 `rollAffixes(item, random)`：掉落 / 宝箱 / 巨龙奖励 / 功勋兑换 / 商店购买 / 委托补给。巨龙装备词条在击败时抽出并随领奖凭据保存，重试不得重抽。
- **洗练**：铁匠新增「洗练词条」，消耗 120 金币 + 磨刀石 ×2 + 铁链 ×1 + 精铁矿 ×1（传奇另加龙心余烬 ×1），重洗背包里一件 `count === 1` 的装备。规则在 `prepareReforge`，距离、阵营、忙碌校验与打造共用。

## 代码地图

### shared

| 文件 | 内容 |
| --- | --- |
| `affixes.ts`（新增） | `AffixKind` / `Affix`、`AFFIX_VALUES`、`AFFIX_CAPS`、`BASE_CRIT_RATE` / `BASE_CRIT_DAMAGE`、`MAX_AFFIXES`、`LIFESTEAL_CAP_PER_HIT`、`THORNS_CAP_PER_HIT`、`THORNS_ARMOR_BREAK_MS`、`PVP_AFFIX_FACTOR`、`affixValue`、`sameAffixes`、`rollAffixList`、`readAffixList`、`lifestealHeal`、`thornsDamage` |
| `items.ts` | `AffixMap`、`affixMaxTier`、`rollAffixes`、`readAffixes`、`readAffixMap`、`equipmentAffixesWithItem`、`combatStats(gear, affixes)` |
| `bag.ts` | `BagStack.affixes`、`putInBag(bag, item, count, affixes?)`、`prepareEquipFromBag` / `equipFromBag` / `unequipToBag` 传词条、`takeStackFromBag`、`cloneSlots` 深拷贝、**`sortBag` 改为按格子排序** |
| `interactions.ts` | `prepareForge` 输出格沿用输入格词条；`REFORGE_GOLD`、`REFORGE_MATERIALS`、`prepareReforge` |
| `relics.ts` | `warehouseTransfer` 整格搬移保留词条；`exchangeMerit(bag, merit, id, random)` 装备逐件抽词条 |
| `protocol.ts` | `SkillHitFx.crit` / `thorns`、`DropInfo.affixes`、`inv.equipmentAffixes`、`heal.source`、客户端消息 `reforge` |

### server

| 文件 | 内容 |
| --- | --- |
| `world.ts` | 构造函数第 6 / 7 个参数 `affixRandom`、`critRandom`；`PlayerProfile.equipmentAffixes`；`join` 用 `readAffixMap` + `combatStats(equipment, equipmentAffixes)`；`equip` / `unequip`；`spawnDrop` / `restoreLoot` / `scatterDrop`；拾取、丢弃、购买、巨龙奖励、`lootKey(transferId, item, index)`、`sendInventory`、`transferLoot`（确认时用 `sameAffixes` 判断是否重算属性）、`reforge()`、`playerAttack` 暴击、`dealDamage`（`raw` / `guarded`、吸血、反甲）、`applyReflectedDamage` |
| `worldInteractions.ts` | 构造函数新增 `affixRandom`；宝箱 stacks 抽词条；`reforge()` |
| `characters.ts` | `CharacterState` / `SavedCharacter.equipmentAffixes`，读写 `characters.equipment_affixes` |
| `pvpLoot.ts` | `LootStack.affixes`；`lootKey` 加序号；写入 `pvp_drops.affixes` |
| `entity.ts` | `Player.equipmentAffixes` / `publishedAffixes`；`Drop.affixes` |
| `index.ts` | `case 'reforge'` |
| `migrations/017_equipment_affixes.sql` | `characters.equipment_affixes jsonb`、`pvp_drops.affixes jsonb` |
| `migrations/018_dragon_reward_affixes.sql` | `dragon_rewards.equipment_affixes jsonb`，巨龙装备词条随场次凭据保存 |

### client

`itemTooltip.ts`（词条行与装备对比 delta、`setEquipment`、`equipmentSlotTooltipRequest`）、`hud.ts`、`bag.ts`、`bagActions.ts`、`game.ts`（`onHeal` 的 `source`、暴击 / 反伤飘字、`onInventory` 带词条）、`forgePanel.ts` + `interactionView.ts`（洗练按钮与消息）、`style.css`（`.damage-text.crit` / `.thorns`、`.heal-text.lifesteal`）。

## 随机源隔离

词条和暴击各用独立注入的随机源（`affixRandom`、`critRandom`），**绝不能复用 `lootRandom` 或 `interactionRandom`**，否则 `loot.test.ts` 依赖的固定掉落序列会变。断言精确伤害的测试统一注入 `affixRandom = () => 0`、`critRandom = () => 1`。

## 存档与版本

- 上线前必须先执行迁移 `017_equipment_affixes.sql`，并与代码同批发布。
- 旧存档零迁移：`readAffixes` 缺字段返回空数组；没有 `bag_slots` 的旧档展开为无词条装备。
- `lootKey` 必须带序号：同一笔交易里同种装备可能有多件（词条不同），否则会撞键。
- 基于已合入 #2 的协议 21 → 22，游戏版本 v0.18.0，README 版本号同步（`documentation.test.ts` 会校验）。

## 测试

- 新增 `shared/test/affixes.test.ts`（13 项）与 `server/test/affixes.test.ts`（10 项，含「切磋中的反甲只判负，不会真的击杀对手」）。
- `armory` / `firearms` / `combat` / `combatSkills` / `equip` / `loot` / `shop` / `pvp` / `skillVisuals` / `progression` 等既有测试已适配新签名并注入固定随机源。
- 全量 `npx vitest run`、`pnpm typecheck`、`pnpm build`。

## 已知取舍

- 装备位与背包格子是两份词条状态，新增涉及装备搬运的路径时必须补「词条不丢」的回归测试（装备 / 卸下 / 交换 / 整理 / 存仓 / 打造 / 丢弃 / 出售）。
- 反甲的 2 秒破甲对近战怪偏强，靠 PvP 减半和 5% 单次上限兜底；实测过强可以降到 1 秒。
- 商店买的普通装只有 1 档词条，想拿 3 档必须打高级怪、开宝箱或走巨龙。
