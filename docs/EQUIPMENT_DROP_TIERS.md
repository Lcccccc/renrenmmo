# 装备按怪物等级分档掉落（开发说明）

对应 PR：`feat/equipment-drop-tiers`。改的是野外掉落规则，不涉及存档、协议和版本号。

## 为什么改

改之前装备混在两个随机杂物池里，单只掉率与怪物等级无关：

- 普通池总掉率 40%，池里混着 1 阶商店装；
- 珍品池总掉率 7%（火点附近 22%），池里混着 2–5 阶装备；
- 另有三段特判：按怪物种类 1% 掉手枪、25 / 30 级怪 2% 掉 6 / 7 阶。

结果是低级兽因为击杀数多、离火点近，实际爆率反而比高级兽高，而高阶装备并不比低阶更难出。

## 现在的规则

装备不再进杂物池，改由 `equipmentDrop(level, random)` 按怪物等级分档掉落（`shared/src/items.ts`）。

| 档位 | 怪物等级 | 单只掉率 | 掉落池 |
| --- | --- | --- | --- |
| 1 阶 | 1–6 | 10% | 1 阶剑/斧/锤、1 阶盾、1 阶防具 |
| 2 阶 | 4–12 | 3% | 2 阶剑/斧/锤、2 阶手枪、2 阶盾、2 阶防具 |
| 3 阶 | 10–18 | 1% | 3 阶剑/斧/锤、3 阶手枪、3 阶盾 |
| 4 阶 | 16–25 | 0.2% | 4 阶剑/斧/锤、4 阶手枪 |
| 5 阶 | 19–30 | 0.08% | 5 阶剑/斧/锤、5 阶手枪 |
| 6 阶 | 25–30 | 0.02% | 6 阶剑/斧/锤、6 阶手枪、4 阶盾、25 级防具三件 |
| 7 阶 | 30 | 0.02% | 7 阶剑/斧/锤、7 阶手枪、5 阶盾、30 级防具三件 |

- 抽法：一次 roll 依次扣掉该等级可用档位的 `chance`（档位之间互斥），命中后从该档池里等概率取一件。一只怪最多掉一件装备。
- 青铜剑仍是 5%，但只有 1–6 级怪会掉（`SWORD_DROP_MAX_LEVEL`）。随机数照读，只是高等级怪永远不命中，这样既有掉落测试的固定序列不用改。
- 杂物池改成**单件掉率**：`FIELD_LOOT_ITEM_CHANCE`、`TREASURE_LOOT_ITEM_CHANCE`、`FIRE_TREASURE_LOOT_ITEM_CHANCE`，总概率 = 单件掉率 × 池内物品数。以后往池里增删物品，不会连带改动其它物品的爆率。
- 原来的「按怪物种类掉手枪」和「25 / 30 级怪掉 6 / 7 阶」两段特判已删除，统一进档位表。

## 代码地图

| 位置 | 内容 |
| --- | --- |
| `shared/src/constants.ts` | `EQUIPMENT_DROP_TIERS`（档位、等级区间、掉率）、`FIELD_LOOT_ITEM_CHANCE` / `TREASURE_LOOT_ITEM_CHANCE` / `FIRE_TREASURE_LOOT_ITEM_CHANCE`、`SWORD_DROP_MAX_LEVEL` |
| `shared/src/items.ts` | `FIELD_LOOT` / `TREASURE_LOOT` 过滤掉带 `slot` 的装备；`EQUIPMENT_DROP_POOLS`；`equipmentDrop(level, random)` |
| `server/src/world.ts` | `dropLoot()` 末尾调用 `equipmentDrop`，命中后 `scatterDrop` |

## 掉落随机数顺序

`dropLoot` 读取 `lootRandom` 的顺序保持不变，装备档位 roll 追加在最后（顺序与 `AGENTS.md` 记录的一致）。单测按固定序列给数时，新增掉落不会影响前面的金币、药水、剑、杂物、徽记和材料。

## 验证

- `npx vitest run packages/server/test/loot.test.ts`、`armory.test.ts`、`advancedItems.test.ts`
- 全量 `npx vitest run` 与 `pnpm typecheck`

## 后续调整

- 档位表是纯数据，调数值只改 `EQUIPMENT_DROP_TIERS`；掉落池只改 `EQUIPMENT_DROP_POOLS`。
- 想加保底或按累计击杀数补偿时，在 `equipmentDrop` 里加，不要改杂物池。
- 青铜剑可在商店购买，也会从 1–6 级怪物身上以独立的 5% 概率掉落；工坊手枪只在商店出售，两者都不在分档装备池里。
