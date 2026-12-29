# 人人大陆1 的 PR 迁移记录

2026 年 12 月 29 日，项目从 `renrencodex/renrenmmo` 迁至 [renrencodex/renrenmo-player](https://github.com/renrencodex/renrenmo-player)。迁移时有 4 个待处理、10 个已合并和 15 个已关闭的 PR。迁移前的文档和提交信息沿用原仓库编号。

## 迁移时待处理的 PR

新仓库保留了以下提案的原始提交和目标分支。新旧分支独立维护，原作者后续推送到旧分支的修改不会自动同步。当前状态请看[新仓库的 PR 列表](https://github.com/renrencodex/renrenmo-player/pulls?q=is%3Apr)。

| 原编号 | 新编号 | 提案 | 原作者 | 目标分支 | 原提交 |
| --- | --- | --- | --- | --- | --- |
| [#25](https://github.com/renrencodex/renrenmmo/pull/25) | [#1](https://github.com/renrencodex/renrenmo-player/pull/1) | [feat: 归桥城主城重做、冒险者平台、传送阵与网络梗怪扩容（v1.53.0）](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/25.md) | wang-stares | `main` | [`9a49860`](https://github.com/renrencodex/renrenmo-player/commit/9a498600deac50ef35542de48abbc2a915db03e2) |
| [#26](https://github.com/renrencodex/renrenmmo/pull/26) | [#2](https://github.com/renrencodex/renrenmo-player/pull/2) | [新增双村回城卷、3 秒引导与古朴符文阵特效](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/26.md) | loveromi77 | `main` | [`1ce53bb`](https://github.com/renrencodex/renrenmo-player/commit/1ce53bbb55df84793f190e59b1406867cfef23ba) |
| [#28](https://github.com/renrencodex/renrenmmo/pull/28) | [#3](https://github.com/renrencodex/renrenmo-player/pull/3) | [feat: 冒险日志怪物自动寻路与背包装备对比弹窗](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/28.md) | Lcccccc | `develop` | [`5f654cd`](https://github.com/renrencodex/renrenmo-player/commit/5f654cd7863ffeab96482ca0b99e5c06cb3a9f2a) |
| [#29](https://github.com/renrencodex/renrenmmo/pull/29) | [#4](https://github.com/renrencodex/renrenmo-player/pull/4) | [feat: 四路线天赋系统、各职业技能特效与移动端体验完善](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/29.md) | Lcccccc | `develop` | [`5950fee`](https://github.com/renrencodex/renrenmo-player/commit/5950fee2d749101c64a452b42920b1ed383ebf45) |

## 迁移前已结束的 PR

点击标题可查阅提案原文、作者、时间、提交和讨论。表中状态按原仓库记录，部分已关闭的提案后来由其他集成提交采纳。

| 原编号 | 提案 | 原作者 | 迁移时状态 |
| --- | --- | --- | --- |
| [#27](https://github.com/renrencodex/renrenmmo/pull/27) | [新增可骑乘飞行的飞鹰坐骑](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/27.md) | loveromi77 | 已关闭 |
| [#24](https://github.com/renrencodex/renrenmmo/pull/24) | [feat: 每日盼头与元旦活动「岁启新元」](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/24.md) | wang-stares | 已关闭 |
| [#23](https://github.com/renrencodex/renrenmmo/pull/23) | [创建角色卡片界面、随机阵营与独立滚动](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/23.md) | npumaster | 已合并 |
| [#22](https://github.com/renrencodex/renrenmmo/pull/22) | [优化仓库和铁匠界面，新增长按交互、手机 HUD 自定义与电脑按键自定义](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/22.md) | wang-stares | 已关闭 |
| [#21](https://github.com/renrencodex/renrenmmo/pull/21) | [优化个人仓库与铁匠界面交互和视觉](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/21.md) | wang-stares | 已合并 |
| [#20](https://github.com/renrencodex/renrenmmo/pull/20) | [优化客户端加载、渲染与移动性能并新增超清画质](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/20.md) | wang-stares | 已关闭 |
| [#19](https://github.com/renrencodex/renrenmmo/pull/19) | [chore: 改用 MIT + NO CLAUDE License（MITNC-1.0），禁止 Anthropic 及其模型使用和访问](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/19.md) | wang-stares | 已关闭 |
| [#18](https://github.com/renrencodex/renrenmmo/pull/18) | [缓解网络抖动下键盘停步的单帧回拉，保持服务端位置裁定](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/18.md) | chen-longyin | 已关闭 |
| [#17](https://github.com/renrencodex/renrenmmo/pull/17) | [修复行进中改点时绕墙路径反复失效、转向迟滞的问题](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/17.md) | chen-longyin | 已关闭 |
| [#16](https://github.com/renrencodex/renrenmmo/pull/16) | [修复翻滚结束时丢失方向键续跑、松键后回退的问题](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/16.md) | chen-longyin | 已关闭 |
| [#15](https://github.com/renrencodex/renrenmmo/pull/15) | [为 RenrenMMO 增加可选世界扩展 SDK 和芦苇渡示例，修复切换账号后的资源回收](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/15.md) | chen-longyin | 已关闭 |
| [#14](https://github.com/renrencodex/renrenmmo/pull/14) | [发布 v0.28.0：移除枪械换弹并上架初星法杖](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/14.md) | litai686 | 已关闭 |
| [#13](https://github.com/renrencodex/renrenmmo/pull/13) | [合入手机横屏摇杆与短途绕障](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/13.md) | renrencodex | 已合并 |
| [#12](https://github.com/renrencodex/renrenmmo/pull/12) | [发布 v0.23.0：铁匠强化与法师七阶武器](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/12.md) | litai686 | 已关闭 |
| [#11](https://github.com/renrencodex/renrenmmo/pull/11) | [手机触控操作](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/11.md) | Lcccccc | 已关闭 |
| [#10](https://github.com/renrencodex/renrenmmo/pull/10) | [feat: v0.22.0 电脑操作模式与法师套装](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/10.md) | litai686 | 已合并 |
| [#9](https://github.com/renrencodex/renrenmmo/pull/9) | [符文、每周悬赏、组队掉落分配与仇恨系统（P0–P2）](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/9.md) | wang-stares | 已合并 |
| [#8](https://github.com/renrencodex/renrenmmo/pull/8) | [feat: 个人仓库支持双网格存取与物品悬停详情](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/8.md) | litai686 | 已合并 |
| [#7](https://github.com/renrencodex/renrenmmo/pull/7) | [集成 PR #4、#5、#6：每日悬赏、组队与七套防具](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/7.md) | renrencodex | 已合并 |
| [#6](https://github.com/renrencodex/renrenmmo/pull/6) | [feat: 六套阶级套装与固定掉率](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/6.md) | litai686 | 已关闭 |
| [#5](https://github.com/renrencodex/renrenmmo/pull/5) | [feat: 四人组队、招募板与开放世界共享](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/5.md) | wang-stares | 已关闭 |
| [#4](https://github.com/renrencodex/renrenmmo/pull/4) | [feat: 加入拾荒者套装与每日悬赏周目标](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/4.md) | wang-stares | 已关闭 |
| [#3](https://github.com/renrencodex/renrenmmo/pull/3) | [feat: 装备随机词条与吸血、暴击、反甲](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/3.md) | wang-stares | 已合并 |
| [#2](https://github.com/renrencodex/renrenmmo/pull/2) | [feat: 巨龙改为固定钟点刷新的公共首领](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/2.md) | wang-stares | 已合并 |
| [#1](https://github.com/renrencodex/renrenmmo/pull/1) | [feat: 装备按怪物等级分档掉落](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls/1.md) | wang-stares | 已合并 |

## 查找原始改动

[存档分支](https://github.com/renrencodex/renrenmo-player/tree/archive/renrenmmo-prs) 收录全部 29 份原始提案和 4 条讨论，并提供[结构化记录](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/pulls.json)与[增量 Git 包的还原步骤](https://github.com/renrencodex/renrenmo-player/blob/archive/renrenmmo-prs/README.md)。它们与游戏源代码分开保存。
