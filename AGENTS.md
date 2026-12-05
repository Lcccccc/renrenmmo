# AGENTS.md

给在这个仓库里工作的 AI 编程助手看的说明。项目介绍和运行步骤在 `README.md`，这里只写改代码时需要知道、但从代码里不容易看出来的事。

## 项目是什么

《人人大陆》是一款奇幻冒险3D网页MMO原型，采用 pnpm workspaces 单仓库，全部用 TypeScript 编写。

- `packages/shared`：客户端和服务器共用的协议、常量和游戏规则。
- `packages/server`：权威游戏服务器（Node.js + `ws`），PostgreSQL 存账号和角色，Redis 存会话。
- `packages/client`：浏览器客户端（Three.js + Vite）。

## 命令

都在仓库根目录执行。

```bash
pnpm install
pnpm dev          # 服务器 (8080) + 客户端 (5173)
pnpm typecheck    # 三个包的类型检查
pnpm test         # Vitest，不需要数据库和 Redis
pnpm build        # 构建客户端
pnpm bots --count 50 --duration 15   # 机器人压测，需要服务器在运行
pnpm capacity --count 1000 --suite   # 单世界容量测试，使用独立测试服；档位和验收指标见 README
deploy/deploy.sh  # 把已提交的代码部署到本机（需要 root，见“线上环境”）
```

启动服务器需要 PostgreSQL、Redis 和 `packages/server/.env`（参考 `.env.example`）。

## 改完代码怎么验证

1. 每次都跑 `pnpm typecheck` 和 `pnpm test`。
2. 改了服务器、协议或同步逻辑，再跑一次机器人压测。输出里“快照里的未知实体”必须是 0，结尾的服务端统计里 `skippedTicks` 必须是 0。机器人会打怪、捡东西、捡到武器就装备、攒够金币去找商人，“命中”和“拾取”应该大于 0（剑掉得少，“装备武器”可能是 0）；机器人很多时它们几乎不会死，也不喝药水，分到的金币也不够买东西，这些要用很少的机器人（`--count 30 --duration 60`）、单测或者自己进游戏验证。
3. 改了客户端的画面或交互，单测覆盖不到。可以用无头 Chromium 打开页面检查，启动参数加 `--use-angle=swiftshader --enable-unsafe-swiftshader` 才有 WebGL。做不了就在回复里明确说画面没有验证过。改了状态栏、面板或输入，还要用手机的尺寸再看一遍（Playwright 的 `isMobile: true, hasTouch: true`，竖屏 390×844 和横屏 844×390）；双指要用 CDP 的 `Input.dispatchTouchEvent` 发两个触点。声音听不了，但可以检查“该响的时候响了哪个、多大音量”：页面加载前用 `addInitScript` 包一层 `AudioBufferSourceNode.prototype.start` 把每次播放记下来，按缓冲区的长度认出是哪个声音（各个声效的长度都不一样）。这台机器上的无头 Chromium 同一个进程同时只有一个页面能打开音频设备，要两个页面同时有声音就各开一个浏览器。声效好不好听只能靠人听，改了 `synth.ts` 的参数要在回复里说明没有听过。

新增逻辑时把测试放在对应包的 `test/` 目录，文件名以 `.test.ts` 结尾。

## 必须遵守的设计约定

**服务器权威**

- 客户端只发送意图（`moveTo`：想去哪，`target`：想打谁，`use`：想用哪种物品，`equip`、`unequip`：想从哪个格子穿戴物品、卸下哪个部位，`buy`、`sell`：想和商人买卖什么），位置、血量、背包、装备、金币等状态一律由服务器计算。不要加“客户端上报自己位置”“客户端上报造成了多少伤害”“客户端上报捡到了什么”这类消息。
- 每一种客户端消息都要在 `shared/src/protocol.ts` 的 `decodeClientMsg` 里严格校验字段类型和范围，校验不过就丢弃。

**追击由客户端驱动，服务端只判定伤害**

- 玩家的移动只有 `moveTo` 这一个入口。选中怪物后，是客户端（`client/src/targeting.ts`）不断发 `moveTo` 把角色带到怪物旁边、够近了再发一次 `moveTo` 到自己的位置停下。不要在服务器里加“替玩家追目标”的逻辑，那样客户端的本地预测就对不上了。
- 服务器的 `World.playerAttack` 只在“目标活着、玩家站定、距离不超过 `ATTACK_RANGE`、中间没有墙、冷却结束”时结算伤害。客户端停下的距离 `CLIENT_ATTACK_RANGE` 故意比 `ATTACK_RANGE` 小，给网络延迟留余量；改其中一个时要保持这个关系。
- 血量和死亡状态以快照为准。`hit` 消息只用来播放动作和伤害数字，发送缓冲积压时会和快照一样被丢掉，不要让任何状态依赖它。
- `hit.skillFx` 记录本次攻击的重击、战意强化与目标的坚守减伤，只用于特效。重击会先清除状态再发命中，不能靠当前光环或伤害值猜测。持续战技由 `skillState`／`effects` 驱动，进入视野只恢复状态，同一技能与截止时间必须去重；客户端 `skillEffects.ts` 使用服务器时钟清理，并按画质限制增强人数与粒子。新增特效贴图通过 `build-effects.mjs` 导入 Kenney CC0 原图，不能在每次释放时创建材质、几何体或灯光。
- 命中特效保留攻击者归属，选中状态只影响显示优先级；爆闪结束后剩余火星仍需保留到自然消散。近战接触回调的过期判定使用单调时钟，不能只累计被截断的动画 `dt`。收到 `leave` 时取消涉及该模型的待执行命中，包括攻击方和受击方；本人复活会复用模型，不能只依赖 `root.parent` 判断旧回调是否有效。
- 自动攻击由客户端 `autoAttack.ts` 在站定且没有手动选中目标时，每 200 毫秒扫描射程内最近、无遮挡且位于安全区外的怪物，通过普通 `target` 提交意图。射程使用 `attackProfile.range` 并计入怪物战斗半径；自动模式只原地攻击，目标超距、死亡或隔墙就取消，只有手动点选使用追击器。手动移动和选敌保留 1 秒保护期，目标序号仍按原规则递增；同一实体重连时服务端目标序号重新从 0 对齐。任务导航、剧情窗口、交互请求与读条、休息和打造优先；普通背包和聊天不阻止自动攻击，后台不启动新目标。开关只存本机，`autoAttack` 兼容旧 `autoRetaliate` 偏好；服务器保留 `retaliationHint` 供旧客户端使用，新客户端忽略它，不从 `hit` 或受击提示触发战斗。

**怪物和玩家是同一种实体**

- 怪物和玩家共用 id 空间、AOI、`enter`、`leave` 和快照。实体进出视野统一走 `World` 的 `addToView`、`removeFromView`，玩家复活、怪物尸体消失和重生都是用它们实现的“离开再进入”，没有专门的消息。
- 每个观察者最多同步 96 名其他玩家。更新名单时同步维护 `visiblePlayers` 与对方的 `observers`，先投递可靠的进出场，再发送引用这些编号的二进制快照。慢连接和重新进场的连接有各自的关键帧基线。
- 怪物 AI（`server/src/monsterAi.ts`）是同步的状态机，通过 `AiHost` 接口访问世界。怪物寻路有单独的每 tick 上限（`MAX_MONSTER_PATHFINDS_PER_TICK`），不占玩家的额度。
- 普通怪的固定栖息地由 `monsterSpawns.ts` 初始化，`homeX/homeZ` 只是本轮驻点，重生换点后巡逻和返回都围绕新驻点。`monsterRespawns.ts` 独立抽取死亡后 60–90 秒的冷却并限额、轮转选点，失败每秒重试，不能重抽冷却。不要再在 `World.kill` 覆盖 `respawnAt`，也不要使用掉落随机数。候选位置避让使用完整 AOI 和独立驻点索引，不能使用最多 96 人的观察者名单；驻点间距在死亡等待期间也必须保留，防止其他怪物抢占候选区域。世界首领不参与普通怪调度。
- 无人观察时，闲逛／巡逻中的普通怪先结束当前路线，再沿日常路线走到精确驻点后暂停，不能停在外面长期阻挡其他怪物重生。归位共用日常寻路预算与速度，仍可受击和索敌，不套用脱战 `return` 的回血、免伤或 0.6 米到达容差；到家后不重复寻路。
- 怪物用的是另一个寻路器，安全区里的格子在它眼里是障碍，所以怪物的任何路线都不会穿过安全区。安全区按格子判定（`World.inSafeZone`），判定玩家是否安全和怪物能不能走进去必须用同一个边界。

**角色之间没有碰撞，怪物之间只有软分离**

- 没有物理引擎。墙靠寻路绕开，角色互相可以穿过去。不要加“角色挡住角色”的硬碰撞：窄路口会被堵死，算好的路线会因为别人走动而失效。
- 怪物离得比 `MONSTER_SEPARATION_DISTANCE` 近时，由 `server/src/separation.ts` 在每个 tick 的怪物 AI 之后慢慢推开。它只挪位置，不改路径和 AI 状态，每次挪动都用怪物的寻路器检查视线，所以不会把怪物推进墙里或安全区里。
- 只有两种怪物会被推：正在走路的（不往前推，所以不会超过 `MONSTER_SPEED`；`MONSTER_SEPARATION_SPEED` 必须比 `MONSTER_SPEED` 小，被挤着的怪物才能走到目标跟前），和站在目标旁边打的（只绕着目标转，离目标的距离不变，否则它会被推出 `MONSTER_STOP_DISTANCE` 又走回来，来回抖）。停留状态的怪物不推；闲逛和巡逻中的怪物沿用走路软分离，并检查出生点活动圈边界。
- 玩家不推怪物，也不会被推。玩家的位置客户端要预测，服务器在路径之外再挪它，客户端就会不断被纠正。
- 被推的怪物在快照里还是“站立”状态，客户端看到位置变了会自己播放跑步动作（`SnapshotBuffer.sample`）。所以分离必须能停下来：`separation.ts` 里该推的距离小于 `MIN_STEP` 就不推，改推力的算法时要保留“挤了很多只时最后都站住”这个单测。

**地上的物品和背包**

- 地上的物品（`Drop`）是第三种实体，和玩家、怪物共用 id 空间、AOI、`enter` 和 `leave`，但它不会动，**不出现在快照里**。`EntityInfo` 是 `CharacterInfo | DropInfo`，用到 `name`、`hp`、`state` 之前先按 `kind` 区分。
- 拾取没有客户端消息：`World.tick` 里每个活着的玩家检查脚边 `PICKUP_RADIUS` 内的物品（`server/src/drops.ts` 的小格子索引），捡到就移出视野。客户端点地上的物品只是发一次普通的 `moveTo`。
- 背包只有服务器能改，每次变化都把整个背包用 `inv` 发给玩家自己。客户端拿前后两次的背包比较，得出“捡到了什么”“是不是刚喝了药水”，不要为这些再加消息。`heal` 和 `hit` 一样只用来飘字，积压时会被丢掉。
- 物品定义和价格在 `shared/src/items.ts`。普通道具、武器和蒙皮服装分别由 `tools/models/build-items.mjs`、`build-weapons.mjs`、`build-outfits.mjs` 从 Quaternius 素材生成；运行时映射集中在客户端 `equipmentModels.ts`，不要重新加入程序化替代网格。`drops.ts` 只负责握点、掉落姿态、尺寸和表面校色，有特殊造型时可覆盖 `ITEM_LOOKS`。
- `shared/src/bag.ts` 管理 40 个真实格子。金币单列计数，拾取优先补同种堆栈，装不下的余量留在地上并重新通知观察者。数据库的 `bag_slots` 保存格子顺序和空位，`items` 保留数量汇总与金币。旧档的格子为空值，首次读取时展开，后续随正常存档写回。
- 行囊换位也是服务器权威操作：客户端的 `swapBag` 只提交两个真实格子序号，服务器只交换完整堆栈，不拆分也不合并，并在事务确认后通过完整 `inv` 发布结果。筛选视图不允许拖动，避免视觉顺序与真实格子序号混淆。
- 主动丢弃通过 `discard` 提交真实格子、原堆叠数量与带会话前缀的递增请求号。服务端校验站定、脱战和原格后，在拾取半径之外选可达落点；扣背包、补给委托进度与公开掉落复用同一幂等事务。`inv.discarded` 只发布一次确认，普通 `inv` 不能解除客户端的丢弃等待；药水反馈必须排除这笔已确认丢弃量，不能误触发饮用声和冷却。关闭面板保留等待状态，断线不自动重发。
- 掉什么、掉在哪用的是 `World` 构造函数的第二个参数（默认 `Math.random`）。单测里只要有怪物被打死，就传一个固定的函数进去，否则掉落的位置和拾取的时机每次都不一样。`dropLoot` 取随机数的顺序是固定的（金币数量、方向、金币的距离、药水、药水的距离、剑、剑的距离），单测按这个顺序给数；新增的掉落放在最后，否则已有的单测都要重排。

**武器和装备**

- `Player.equipment` 的七个部位独立于行囊。装备请求带格子序号和物品，替换时旧装备回到原格。卸下请求带部位和原物品，行囊有空格时才执行。捡到的装备由玩家主动穿戴。
- `inv` 把格子、金币和全部装备发给本人。`CharacterInfo.equipment` 随进入视野下发，`equipment` 可靠消息覆盖之后的换装。比较拾取与消耗时，使用 `carriedItems` 把所有穿戴件计入前后总数。
- 攻击、间隔、护甲和脱战回复使用 `shared/src/items.ts` 的 `combatStats`。行尸和 PvP 对玩家的伤害共用 `armoredDamage`。
- 倒地期间无法换装。行尸击杀保留装备，PvP 死亡将金币、格子和穿戴件按物品种类合堆。PvP 事务同时保存 `equipment` 和 `bag_slots`。老档 `weapon` 按主手读取，新存档同时维护该列。
- 人形面板、自己和其他玩家共用 `EntityView`。右手使用 `Weapon_R`（握点为原点、武器朝 +Y），盾牌将源场景 `shieldGrip` 对准左手的 `Shield_L`，保留源节点变换和量化缩放。握把来自三种真实盾牌的独立标定，不能恢复成共用的手腕偏移。`shieldGripPose` 只覆盖左手手指，所有混合器推进都通过 `updateAnimation` 先恢复原动画姿态再叠加，避免静止轨道累积变形。其余穿戴部件按绑定姿势挂在同名骨骼；试穿使用面板的装备副本，确认后由服务器广播。
- 基础身体的 `Shirt`、`UpperSleeves`、`LowerSleeves`、`Hands` 独立显示；无袖胸甲只遮躯干，手套模块覆盖衣袖和双手。覆盖范围在 `equipmentModels.ts` 声明，必须等整件装备的全部子网格与骨骼绑定成功才隐藏对应基础部件，不能按物品槽是否有值直接隐藏。异步换装同时检查体型加载版本与部位请求序号，避免换回同一物品时旧请求再次挂载。
- 新角色出生、选角预览和玩家未装备部位使用 Universal Base Characters 原始身体，保留素材自带内衣／短裤，不再自动加载农夫服。身体保留旧分区名称供装备遮盖；各分区在构建时保留同一套 UV，玩家材质副本复用 `Skin` 贴图并标记 `entitySkin`，肤色更新必须覆盖所有露肤与暂时被装备隐藏的身体分区。各部位只在实际装备绑定完整后隐藏身体，卸装或加载失败恢复皮肤，不能套用旧纯色衣物与护甲衬层染色。NPC 配色与远景简模策略不变，农夫资源只保留兼容旧客户端。Source 套装部件与染色共用 `client/src/outfitCatalog.json`，胸甲与肩甲必须整组校验；`outfitMaterials.ts` 保留原颜色、法线和 ORM 分区，不能重新把板甲整件金属化。

**手枪与换弹**

- `pistol_1` 使用 `attackProfile` 的 10 米服务端射程、9.5 米追击停止和 9.8 米保持距离，近战继续使用原规则。手枪在安全区内不能攻击任何目标。
- 弹匣 6 发、无限备用弹药、换弹 2 秒。弹量只在 `Player.firearm` 保存，不落库、不进入背包、不从 `hit` 推算。私有可靠 `firearmState` 同步弹量，可靠 `reloadPose` 和 `CharacterInfo.reloadUntil` 恢复旁观者动画。移动、用药、交互、换装、死亡、断线中断，受击不中断；自动换弹必须等最后一枪的冷却结束。
- 移动排队、后台寻路和结果等待应用期间都不能射击或换弹。`Player.pathJobSeq` 保留当前后台任务的命令序号，主线程应用结果或重新排队后才解除；新命令、断线、重连和死亡使旧任务失效，迟到的结果不能清除新任务的等待状态。
- 切枪不重置弹量；同一实体重连保留剩余弹量并取消换弹，新实体和死亡从 0 发开始。待确认的装备事务不能开火。`prepareEquipFromBag` 原子归还互斥的盾牌／手枪，容量不足整笔拒绝；试穿和属性比较使用 `equipmentWithItem`。
- 手枪模型由 `build-firearms.mjs` 读取 Ultimate Gun Pack 原始 OBJ/MTL，枪管沿 +Z，人物独立握点 `Pistol_R`，枪口节点 `Muzzle`；不能更改剑使用的 `Weapon_R` 坐标。六种体型都有 `Pistol_Idle_Loop`、三个 `Pistol_Aim_*`、`Pistol_Shoot` 和 `Pistol_Reload`，不做枪体拆件动画。
- 游戏协议通过独立 `GAME_PROTOCOL_VERSION` 校验。不要为了协议更新改 `MAP_LAYOUT_VERSION`，它还参与宝箱持久化主键。
- `pnpm capacity ... --pistols --local-cleanup` 仅给本次新注册的开发账号准备手枪，必须核验 `pistolShots` 和 `reloadsCompleted` 大于 0，结束后清理。

**商人和买卖**

- 商人不是服务器的实体：他不会动，位置由 `shared/src/shop.ts` 的 `merchantPosition(地图大小)` 算出来，没有 id，不进 AOI、`enter`、`leave` 和快照。客户端自己在那个位置画一个人（`EntityView` 的 `kind: 'npc'`）和一块地毯。不要为了“让客户端知道商人在哪”加消息。
- 走到商人跟前是客户端发的普通 `moveTo`，服务器不知道“去找商人”这回事。服务器只在 `World.buy`、`World.sell` 里判定：活着、按服务器算的位置离商人不超过 `SHOP_RANGE`、通过 `buyProblem` / `sellProblem`。成了就发一次 `inv`，不成什么也不发；没有“买卖结果”这种消息，客户端也是从前后两次 `inv` 看出结果的。
- `buyProblem`、`sellProblem`、`maxBuy` 在 `shared/src/shop.ts`，服务器靠它们决定买卖成不成，客户端靠它们决定按钮能不能点、Shift 一次买几个。改规则只改这一处。
- 客户端打开商店的距离 `CLIENT_SHOP_RANGE` 故意比 `SHOP_RANGE` 小，和攻击距离是同一个道理；改其中一个时保持这个关系。商人的位置加上 `SHOP_RANGE` 必须还在出生点的空地（`SPAWN_CLEAR_RADIUS`）里面，这样不用判断中间有没有墙（`shared/test/shop.test.ts` 里有检查）。
- 价格写在 `ITEMS` 的 `buyPrice`（商人卖多少钱，没有就是不卖）和 `sellPrice`（商人收多少钱，没有就是不收）里。`sellPrice` 必须比 `buyPrice` 低，否则可以倒手刷金币。
- 一笔买卖要么全成要么不成，不会只买一部分。已经穿戴的装备不在行囊里，所以卖不掉，要先卸下放回行囊。
- 商店列表按物品总量出售；背包右键的单件出售会额外携带真实格子序号，服务器必须同时校验该格的物品与数量，不能从另一堆同名物品里扣除。

**营火、宝箱和铁匠**

- 静态交互点和阻挡一起在 `shared/src/worldObjects.ts` 生成，不是移动实体，不进入二进制快照。改布局时更新 `MAP_LAYOUT_VERSION`；操作点必须可走且能从村庄到达。
- `worldInteractions.ts` 是同步状态机。奖励随机源独立于怪物掉落；开箱读条完成后，通过 `queueLoot` 原子保存钥匙、宝箱轮次、冷却和掉落，确认后才广播奖励。数据库失败重试同一事务和奖励，不能重新抽取。
- `world_chests` 以地图种子、布局版本和对象 ID 为键。条件冲突与网络失败分别处理：冲突清理该角色依赖快照并断开连接，从存档恢复；网络失败保留事务排队重试。冷却从数据库确认时间开始，重启不重置。
- 宝箱存档键统一使用 `chestWorldKey` 与独立的 `CHEST_LAYOUT_VERSION`；新增剧情点只递增地图版本，不能顺带重置已有宝箱。调整宝箱布局时另行处理存档兼容。
- 休息姿态通过可靠 `restPose` 和进入视野时的 `restAt` 同步，不增加移动快照字段或存档。客户端等插值停止移动后恢复坐姿，移动和受击立即抢占。成功声效、火花和成品提示必须跟随已确认的状态／背包变化，不能跟随请求。
- 打造只调用 shared 的 `prepareForge`，校验原格和原物品后原格替换，不操作穿戴件。营火不是安全区，休息必须显式启动，行动或受伤立即中断。
- `build-props.mjs` 读取真实素材生成四个场景包；宝箱要保留骨骼动画并独立克隆骨架，静态装饰按分块和材质合批。禁止生成替代模型。

**共用的规则放在 shared**

- 剧情文本与调查定义在 `story.ts`，前两章要求接令、讨伐与调查，后六章保持讨伐交付。`readQuestState` 兼容旧档并保留原有待领奖资格，不能把新档再次当成旧档补齐线索。`storyAccept`、`storyInspect`、`storyClaim` 都带预期章节，由服务器检查本人阵营、站定、距离、视线与当前进度；章节与经验一并保存到已有 `quests`／`xp`，回顾不产生奖励。调查点不阻挡、不进背包，点击仍走普通 `moveTo`。
- 任务导航由客户端 `questNavigation.ts` 沿可走路线分段，不能扩大单次移动上限或让服务器替玩家追路。自动续行不能触发手动操作的导航取消；移动失败要清除待访问地点并显示原因，不能保留等待或逐帧重发。

- 地图生成、寻路、移动这些代码客户端预测和服务器模拟用的是同一份。只改一边会让客户端不断被服务器纠正。
- 协议的类型和编解码都集中在 `protocol.ts`，游戏参数集中在 `constants.ts`，物品的定义集中在 `items.ts`，不要在别处写死数字。
- `shared` 没有构建步骤，其他包直接引用它的 TypeScript 源码。

**游戏循环里不能等待 I/O**

- `World.tick` 及它调用的代码必须是同步的，不能访问数据库或 Redis。
- 位置和血量通过 `CharacterStore.markVitals` 分批落库，退出时通过 `markDirty` 保存完整角色。拾取、交易、用药与换装通过 `queueLoot` 在确认写库后发布背包和装备。后台寻路和视野线程只计算数据，由主线程校验结果的命令序号和视野版本，再应用到世界。
- 可靠控制消息由 `connection.ts` 有界分批发送，避免千人团战的 socket 写入长期占满微任务队列。每条二进制快照之前仍须同步提交该连接已排队的控制消息，保证先进入视野再引用实体编号。
- `World` 不依赖 `ws`、`pg`、`redis`，只通过 `Connection` 接口发消息；`CharacterStore` 只依赖 `Queryable` 接口。保持这一点，它们才能脱离外部服务做单测。

**进入世界的流程**

`server/src/index.ts` 的 `enter()` 里，读完会话和存档之后的那一段（检查是否已在线、顶号、`world.join`）中间没有 `await`，这样同一个账号的两个连接不会交错。往这一段里加异步操作会引入竞态。

**数据库**

- 改表结构时在 `packages/server/migrations/` 新增一个编号更大的 `.sql` 文件。已有的迁移文件不要改，它们在别的环境里已经执行过了。
- 查询一律用参数占位符（`$1`），不要拼接 SQL。

**账号和安全**

- 密码只存 scrypt 哈希，Redis 里只存会话令牌的哈希。不要把密码、令牌或连接串写进日志或错误信息。
- Redis 的键都要带 `redis.ts` 里的 `KEY_PREFIX`。
- 改密的密码哈希与 `auth_version` 原子更新，进场最终检查必须同步完成。内存会话失效版本只能递增，不能被迟到的数据库应答覆盖。改密写入报错不代表没有提交：先撤销连接并禁止进场，再只提高数据库会话版本确认失效；恢复未确认前不能放行，也不能直接重试改密覆盖密码。
- 返回给客户端的错误信息不要包含内部细节，细节写服务器日志。

**手机和触摸**

- 鼠标和触摸走的是同一套指针事件。哪些算“按下”、哪些算“双指缩放”由 `client/src/gestures.ts` 的 `PointerGestures` 判断，它不碰 DOM，有单测。触摸的按下会晚 `TOUCH_PRESS_DELAY_MS` 才算数（很快抬起的轻点不用等），这是为了双指缩放时先落下的那根手指不被当成点击；鼠标没有这个延迟。
- 镜头远近只通过 `CameraRig.zoomBy` 改（滚轮和双指都走它）。画面比 `MIN_ASPECT` 窄时镜头按比例拉远，雾也要跟着变远（`WorldScene.setViewScale`），改其中一个时看一下另一个。拉远之后的实际距离有上限（`MAX_VIEW_DISTANCE`），再远画面上下就会超出服务器下发实体的范围。
- 每个操作都要有屏幕上的按钮，不能只有快捷键或者只有 Shift+点击。
- 物品属性浮层只由鼠标悬停或键盘可见焦点触发；触摸仍用背包现有的点击详情，不能用长按拦截购买、使用或换位。
- 触摸屏上的按钮大小、手机横屏的排布都写在 `style.css` 末尾的媒体查询里（`pointer: coarse`、`orientation: landscape`），不要在脚本里判断是不是手机。
- 目标头像请求在 `portraitQueue.ts` 区分玩家造型与怪物物种，共用有限缓存并丢弃过期结果。怪物使用 `tools/models/build-portraits.mjs` 从现有 GLB 离线渲染的静态图，不在客户端新建 WebGL 画布，也不使用旧人形或其他怪物冒充失败的头像。源模型、材质或取景改变后重建图片与清单，资源单测会检查来源哈希。
- 背包、商店或菜单打开时，`#hud` 带 `panel-open`，整块拦住点击。常驻聊天只在记录区和控件上接收滚动、点击和输入，画面空白处的指针操作交给地图。

**聊天与目标头像**

- 私聊允许两个阵营的在线玩家互相发送，服务端只向收发双方投递；附近聊天仍限同阵营及距离范围，不能一并去掉附近频道的阵营过滤。私聊不触发头顶气泡。
- 目标头像菜单由 HUD 根据真实实体身份更新，目标改变、离场或面板遮挡时关闭。它只调用 `ChatPanel.openWhisper`，不发送移动、攻击或取消战斗的消息；打开私聊不自动发送正文。
- 头像入口和聊天记录名字都复用聊天草稿与输入法处理；触摸来源通过指针事件传递，不能依赖 UA 判断。菜单挂在 HUD 外时必须在隐藏 HUD 和切换账号时清理。

**声效**

- 声效是合成的，没有音频文件。`client/src/synth.ts` 只做计算（每个声音是几层波形和噪声，参数在 `RECIPES`），不碰浏览器的接口，有单测；`client/src/sound.ts` 的 `SoundPlayer` 负责播放。加一种声音要改三处：`synth.ts` 的 `SOUND_IDS` 和 `RECIPES`、`sound.ts` 的 `MIX`（音量和音高浮动），然后在 `game.ts` 里触发。
- 不要为声音加消息。它们都从已有的消息和状态里推出来：攻击和挨打跟着 `hit`，自己喝药水、捡东西、买卖靠比较前后两次的背包（`inventorySound`），换装跟着 `equipment`，倒下和复活看快照里的状态。`hit`、`heal` 积压时会被丢掉，那一下就没有声音，这是可以接受的。
- 和自己直接有关的声音用原本的音量，别人的经过 `Game.playAt` 按距离变小（`distanceVolume`），超过 `HEARING_DISTANCE` 不响。别人和怪物的脚步不响。
- 浏览器只允许在用户操作之后出声。`SoundPlayer` 在第一次点击或按键时才创建 `AudioContext`，静音时根本不创建；设备没在运行（还没操作过、页面在后台、被系统打断）时 `play` 直接返回，不要改成把声音排进去等恢复，那样它们会攒着一起响。
- 声音的开关要有按钮（状态栏的“音效”），不能只有 M 键。

## 线上环境

这台开发机同时也是线上环境，改代码之前要知道：

- 线上版本是 systemd 服务 `renrenmmo`，代码在 `/opt/renrenmmo/current`（某个提交的副本），配置在 `/etc/renrenmmo/env`，监听 `[::1]:5173`，玩家通过预览域名访问。工作区里的改动不会影响它，直到执行 `deploy/deploy.sh`。
- 旧的 `renrengame` 服务和 `/opt/renrengame`、`/etc/renrengame` 只保留作更名迁移的回退备份，不能同时启动新旧服务。新版部署脚本会迁移旧线上配置并在切换失败时回退；不要从开发 `.env` 覆盖线上配置，也不要手工启动旧发布目录中的旧部署脚本。
- **只有用户明确要求时才部署或重启线上服务。** 部署会让在线的玩家断线。
- 线上占用了 5173 端口，`pnpm dev` 的客户端会自动换到下一个端口；游戏服务器的开发端口还是 8080。
- 线上用的是 `mmo` 数据库的 `public` schema 和 Redis 的 0 号库，里面有真实玩家的账号。这台机器上的 `packages/server/.env` 已经改成开发专用：同一个库的 `dev` schema（连接串末尾的 `options=-c%20search_path%3Ddev`）和 Redis 的 1 号库。启动开发服务器、跑压测或测试脚本之前确认 `.env` 仍然是这样；用 `psql` 手工查数据时注意自己连的是哪个 schema。
- `deploy/deploy.sh` 生成 systemd 单元和配置文件；要改服务的运行方式就改脚本，不要手工改 `/etc/systemd/system/renrenmmo.service`，下次部署会被覆盖。

## 代码风格

- `tsconfig` 开了 `verbatimModuleSyntax`：只用作类型的导入必须写 `import type`。
- 开了 `noUnusedLocals` 和 `noUnusedParameters`，没用到的变量会让类型检查失败。
- 注释、日志和给玩家看的文案用中文。注释解释“为什么这样做”，不复述代码。
- 写日志里的错误信息用 `server/src/errors.ts` 的 `errorText`，连接失败时 `err.message` 经常是空的。

## 容易踩的坑

- **不要提交 `packages/server/.env`**，里面有数据库密码，已经在 `.gitignore` 里。
- `pnpm dev` 运行时，改动服务器或 `shared` 的文件会让服务器自动重启，在线的玩家会断线（位置、血量和背包会在关闭前保存），怪物全部重新生成，地上的物品消失。
- 单测里把几只怪物放得比 `MONSTER_SEPARATION_DISTANCE` 还近时，它们一开始追人就会被互相推开，位置不再是算好的那几个点。要精确的位置就把它们隔开放。
- 单测里要放障碍物时，在 `new World(map)` 之前改 `map.blocked`。`World` 在构造时为怪物复制了一份地图，之后再改，怪物看不到。
- 数据库和 Redis 可能和别的项目共用同一个实例。只操作 `DATABASE_URL` 指向的库和带 `mmo:` 前缀的键，不要停止或重启这些服务，不要执行 `DROP`、`TRUNCATE`、`FLUSHALL`。
- 测试时创建的账号用完要删掉。压测脚本的“机器人N”账号用的是公开的默认密码，只能出现在本地环境。
- `packages/client/public/models/` 里的生成文件不要手工改。人物由 `tools/models/build.mjs` 生成到 `characters-v2/`，旧路径的六个身体文件保留兼容旧客户端。客户端按名字找材质（`Skin`、`Hands`、`Shirt`、`UpperSleeves`、`LowerSleeves`、`Pants`、`Boots`、`Hair`、`Eyes`）、节点（`Hair`、`Weapon_R`）和动作（`Idle_Loop`、`Jog_Fwd_Loop`、`Punch_Jab`、`Punch_Cross`、`Sword_Idle`、`Sword_Attack`、`Death01`），改脚本里的名字要同时改 `packages/client/src/entities.ts`。身体最后的袖子和手掌分区必须放在量化之后，只重分索引，不能重新量化共享蒙皮属性。普通道具、武器和蒙皮服装分别由 `build-items.mjs`、`build-weapons.mjs` 和 `build-outfits.mjs` 生成；客户端按 `item_<物品名>.glb` 或 `outfits-v2/<造型>_<套装>.glb` 加载，旧 `outfits/` 保留兼容旧页面。重新生成的步骤和素材来源、授权见 README 的“素材”。
- 存档只在角色进过世界之后才读：`CharacterStore.load` 对位置为空的角色返回 `null`，这时 `items` 列也不会被读。测试时想预先给角色放物品或装备，要把 `x`、`z` 一起填上。
- `packages/client/vite.config.ts` 的 `allowedHosts` 里放行了一个远程预览域名，换预览环境时要在这里加新的域名。
