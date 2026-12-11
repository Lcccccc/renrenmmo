# 巨龙改为固定钟点刷新的公共首领（开发说明）

对应 PR：`feat/dragon-public-boss`。把中桥「远古巨龙」从「击败后冷却 30 分钟、每击败一次升 1 级」改成每 4 小时一只、必须 4–5 人才能勉强打过的公共 BOSS。

## 为什么改

- 满配单人就能磨死（毕业装单人 20 级约 3.4 分钟、30 级约 7.9 分钟），没有组队压力。
- 重生太快，传奇产出节奏与「公共 BOSS」定位不符。

## 刷新规则

- 每天 **0 / 4 / 8 / 12 / 16 / 20 点整**各刷新一只（服务器本地时区，由 `nextDragonSpawnAt(now)` 按墙钟推导）。
- 到点**移除旧龙并刷新新的**，包括没打完的那场；提前 5 分钟全图预告一次。
- 重启不改变节奏：启动时用 `world_dragons.defeated_at` 判断当前窗口是否已经被击败过（`dragonWindowStart`），已击败就等到下一个钟点，否则直接开一场新的。
- 巨龙不再走普通怪重生（`monsterAi.ts` 里的巨龙分支已删除），生命周期完全由 `World` 调度。

## 世界难度

`dragonLevelFor(levels)`：在线玩家等级**前 5 名**的平均，夹到 20–30 级；没有玩家在线时沿用上一场的等级。每场刷新时定级，整场战斗不再变级。

| 等级 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 生命 | 78,000 | 79,000 | 80,000 | 81,000 | 82,000 | 96,000 | 97,000 | 98,000 | 99,000 | 100,000 | 110,000 |
| 普攻 | 40 | 41 | 42 | 43 | 44 | 45 | 46 | 47 | 48 | 49 | 50 |
| 吐息 | 55 | 56 | 57 | 58 | 59 | 60 | 61 | 62 | 63 | 64 | 65 |
| 震地 | 60 | 61 | 62 | 63 | 64 | 65 | 66 | 67 | 68 | 69 | 70 |

- 25 级和 30 级是玩家换装档位，生命在这两级上一个台阶。
- 经验 = 1,200 + 100 ×（等级 − 20），金币 = 100–160 + 10 ×（等级 − 20）。
- 数值用真实地图 + 机器人模拟校准：22 级标准装备队伍 5 人约 4.1 分钟击杀、4 人约 5.8 分钟、3 人打到狂暴后回血打不死。

## 狂暴与脱战

- **狂暴**：开战（第一次挨打或出手）6 分钟后，普攻、吐息、震地伤害全部 ×2，并且每秒回复 1% 最大生命。真正封死击杀的是回复，伤害翻倍只是压人。
- **脱战**：仇恨范围内连续 10 秒没有玩家就回满血、清空本场贡献和仇恨、狂暴计时重新开始，防止单人风筝磨死。

## 奖励

- 达标（贡献 ≥ 1% 最大生命且在 60 秒贡献窗口内，或窗口内仇恨占比 ≥ 5%）者每人：经验、金币、战技徽记 ×6、龙心余烬 ×1，**新增精铁矿 ×2、裂隙结晶 ×3、守军骨片 ×3**；仇恨第一名额外 +1 龙心余烬。
- 装备仍是每场抽一件；传奇率沿用等级规则（25 级起 10% + 每级 5%，30 级必出）。装备不再进任何人的背包：整场结算确认后落在巨龙倒下的位置，按队伍模式分配——随机分配抽一名归属人独占 10 秒，全员拾取由达标者谁先捡到归谁，30 秒后对所有人开放，60 秒没人捡就消失。归属队伍是队伍仇恨总和最高的一队；没有队伍时归属人按伤害和仇恨加权抽。

## 代码地图

| 位置 | 内容 |
| --- | --- |
| `shared/src/monsters.ts` | `ANCIENT_DRAGON`（`spawnIntervalMs`、`warnMs`、`worldDifficultyPlayers`、`enrageMs` / `enrageMultiplier` / `enrageRegenPerSecond`、`resetMs`、`reward.materials`）、`DRAGON_LEVEL_STATS`、`dragonStats`、`dragonLevelFor`、`nextDragonSpawnAt`、`dragonWindowStart`、`BossStatus`（去掉 `round`，冷却改为 `nextSpawnAt`） |
| `server/src/world.ts` | 构造函数新增 `wallClock`；`spawnWorldBoss`、`scheduleDragonByClock`、`updateDragonSchedule`（预告 + 到点刷新；旧场次结算未确认时延后补刷）、`removeDragon`、`resetDragonFight`、`dragonLevelForSpawn`、`dragonEnraged`、`engageDragon`、`updateBosses`（狂暴倍率与回血、脱战判定）、`settleDragon`（固定击败墙钟时间，冻结装备归属与落点，等下一个钟点）、`grantDragonReward`（发材料与旧凭据里的装备）、`dropDragonEquipment`（落库确认后发布装备） |
| `server/src/dragonChallenge.ts` | `DragonCycle { defeats, defeatedAt }`；`restore` / `awaken(level)` / `sleep(nextSpawnAt)` / `reset()` / `confirm(encounter, nextSpawnAt)`；`DragonReward.items` |
| `server/src/dragonStore.ts` | `loadDragonCycle` 读 `defeated_at`；`writeDragonBattle` 在同一 SQL 中保存实际击败时间、个人奖励凭据与装备掉落，重试命中同一场次即视为成功 |
| `server/src/monsterAi.ts` | 删除巨龙的重生分支 |
| `server/src/index.ts` | 启动时 `world.spawnWorldBoss(cycle, now)` + `world.scheduleDragonByClock()`；`settleDragon` 的确认回调带落库时间，用于落地窗口 |
| `server/migrations/016_dragon_schedule.sql` | `world_dragons.defeated_at timestamptz`；`dragon_rewards.items jsonb NOT NULL DEFAULT '[]'` |
| `client/src/game.ts` | `updateBossStatus`：标题改为「已击败 N 场」，冷却显示「下次刷新 · h:mm:ss」 |

## 存档与版本

- 上线前必须先执行迁移 `016_dragon_schedule.sql`，并与代码同批发布。
- 装备落地需要迁移 `021_loot_party.sql`（`pvp_drops.party jsonb`）：达标者名单、公开时间和归属人窗口随场次和个人凭据原子保存，重启按剩余时间恢复，不重抽。升级前已经写进 `dragon_rewards.equipment` 的未领装备仍按老规则直接进背包。
- 基于 `develop` 的协议 20 → 21（`BossStatus` 形状变化，旧页面会被要求刷新），游戏版本 v0.17.0，README 版本号同步（`documentation.test.ts` 会校验）。

## 测试

- 新增 `server/test/dragonBalance.test.ts`；更新 `dragonChallenge.test.ts`、`monsterRespawns.test.ts`、`progression.test.ts`。
- `dragonPersistence.test.ts` 需要 `MMO_TEST_DATABASE_URL`，没有数据库时 skipped。
- 测试不调用 `scheduleDragonByClock()` 就不会自动刷新，`wallClock` 可注入固定时间。

## 已知取舍

- 到点刷新会打断进行中的战斗，靠提前 5 分钟预告缓解。
- 传奇产出下降：原来约 5.5 小时一件，现在每 4 小时一场。
- 钟点按服务器本地时区，改时区会改变刷新时刻。
- 狂暴与脱战参数都在 `ANCIENT_DRAGON` 里，开服初期过难可以直接放宽。
