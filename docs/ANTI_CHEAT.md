# 反脚本与人机验证

服务器在玩家进入世界后持续观察客户端行为，累计可疑信号达到阈值时弹出一次人机验证；验证超时、答错或验证途中离线的账号会被临时锁定。真实浏览器客户端带有完整的浏览器握手、每秒心跳和可信的键鼠／触摸输入，正常游玩不会触发验证。

## 观察到的信号

所有信号都只使用服务器本来就能收到的数据，不依赖修改游戏判定。权重定义在 `packages/server/src/antiCheat.ts` 的 `ANTI_CHEAT_RULES`，合计 **50** 分触发验证。

| 信号 | 条件 | 权重 |
| --- | --- | --- |
| `nonBrowser` | WebSocket 握手缺少 Origin、Mozilla UA 或 Accept-Language 中任意一项 | 25 |
| `silentHeartbeat` | 进入世界 20 秒后已有至少 8 次游戏操作，却没有收到任何 `ping` | 30 |
| `pingClock` | 连续 `ping` 携带的客户端时间 `c` 出现回退 | 20 |
| `webdriver` | `ping.webdriver` 自报 `navigator.webdriver === true`（自动化浏览器或驱动打开的页面） | 40 |
| `noHumanInput` | `ping.human` 持续上报最近 60 秒没有可信输入，仍在 20 秒内操作了至少 30 次 | 30 |
| `mechanicalCadence` | 最近 24 个决策消息间隔（不含移动和攻击续报）跨度至少 30 秒，变异系数低于 0.15 | 25 |
| `timerCadence` | 同上 24 个间隔里至少 80% 落在 50 毫秒网格 ±6 毫秒内 | 15 |
| `routeLoop` | 最近 48 个 `moveTo` 落点（按 1 米取整）中，同一组连续三格出现至少 5 次 | 20 |
| `relentless` | 连续活跃 45 分钟且期间每次操作间隔都不到 60 秒 | 20 |
| `relentlessLong` | 连续活跃达到 2 小时 | 35 |
| `multiAccount` | 同一非回环 IP 同时有至少 5 个已入场账号（只作辅助信号） | 15 |

- 客户端按住普攻时每 500 毫秒续报一次 `attack`，自动追击每 250 毫秒重发一次 `moveTo`，这两个行为不计入节奏统计，避免正常玩家被误判。
- 节奏统计只看 `target`、`skill`、`use`、`interact` 等决策消息，以及场景、面板和社交操作。移动落点单独用来识别反复绕圈的脚本路线。
- 所有低权重信号都需要叠加才会触发。单独持续在线 45 分钟只会计 20 分，非浏览器握手或自动化浏览器标记单独也不足 50 分；通过验证后会重置连续活跃时间并清空节奏和路线样本，正常玩家最多偶尔看到一次验证。

### 心跳里的两个布尔标记

真实客户端在每秒 `ping` 里附带两个布尔字段，服务端只判断真假，不读取任何设备信息、按键内容或本机识别码：

- `webdriver`：仅在 `navigator.webdriver === true` 时附加。Playwright、Selenium 等驱动默认打开的是 `true`，普通浏览器为 `false`（省略）。
- `human`：最近 60 秒内是否出现过 `isTrusted` 的 `keydown`、`pointerdown`、`pointermove`、`wheel`、`touchstart` 或 `touchmove`。页面脚本调用 `dispatchEvent`、`element.click()` 产生的事件不算可信输入；正常玩家用键盘、鼠标或触屏操作都会持续为 `true`。
- 旧版客户端不上报这两个字段时按缺省处理，不会因为缺少字段被记 `noHumanInput`；协议对非布尔值直接丢弃整条消息。`noHumanInput` 还要求最近 20 秒仍在持续操作，玩家挂机或只是站在原地看着屏幕不会触发。

## 验证与处置

1. 分数达到 50 且不在冷静期内时，服务器发送 `{ t: 'verify', id, prompt, items }`：互不相同、按随机顺序排列的两位数，`prompt` 为 `asc` 或 `desc`。首次或没有被锁定前科的账号给 4 个；已有失败前科、自动答题放行记录，或本会话已经通过过一次验证，会增加到 5 个，增加自动答题的难度。
2. 客户端弹出「安全验证」，显示剩余时间，按提示从小到大或从大到小依次点击数字，随后发送 `{ t: 'verifyReply', id, picks }`；`picks` 是选项 `id` 的顺序。验证窗口在 75 秒（`HUMAN_VERIFY_TIMEOUT_MS`）后超时，不能按 Esc 关闭，也不能用 Tab 切换游戏目标。
3. 待答期间除 `ping` 和 `verifyReply` 外的客户端操作全部丢弃。
4. 通过后进入 5 分钟冷静期，并清空节奏、路线和连续活跃样本。答错、超时或验证途中离场都算失败。
5. 明显不是正常客户端的连接（`webdriver` 为真，或非浏览器握手且没有持续客户端心跳）即使答对也只放行一次：60 秒后立即复查，若再次答对就按**自动答题**处理，直接按失败锁定（30 分钟起）。真实浏览器玩家的正常验证不受这条限制。放行次数和最近一次时间随失败前科一起存 Redis，24 小时没有新增自动清零。
6. 失败时以关闭码 **4008** 断开连接并锁定：连续第 1、2、3 次分别锁定 30 分钟、24 小时、7 天。离线超过 7 天后再犯按第 1 次重新计算。锁定期间入场会立即被同一关闭码拒绝。
7. 失败次数、锁定截止时间和自动答题记录保存在 Redis 的 `mmo:anticheat:<账号编号>` 键（30 天过期），服务重启后仍能阻止锁定中的账号进入。服务端缓存最长 5 秒后会在下次入场时重新读取 Redis，因此管理员删除记录或修改锁定后无需重启服务。

验证消息、关闭码和新增的可选心跳字段不改变 `GAME_PROTOCOL_VERSION`。升级后请刷新页面：旧页面不会显示验证窗口，可疑连接会因未回复而在 75 秒后被断开。

## 关闭与运维

- 压测服（`pnpm bots`、`pnpm capacity`）的机器人不带浏览器握手，请在启动服务器时设置环境变量 `ANTI_CHEAT=off`。生产环境不要关闭。
- `/stats` 返回的 `antiCheat` 字段包含当前会话数、已发起／通过／失败的验证次数、`triggers` 各信号触发次数、锁定中的账号数和统计中的 IP 数。
- 每次失败会在服务日志输出 `[anti-cheat]`，记录账号编号、角色编号、失败原因、连续次数、锁定分钟数和当时的信号。
- 查看或解除某个账号的锁定使用管理脚本（以 root 在服务器上执行，输出实际数据库 schema 与 Redis 记录）：

```bash
cd /opt/renrenmmo/current/packages/server
node --env-file=/etc/renrenmmo/env --import tsx scripts/antiCheat.ts status 账号名
node --env-file=/etc/renrenmmo/env --import tsx scripts/antiCheat.ts unlock 账号名
```

`status` 和 `unlock` 也接受纯数字账号 ID。`unlock` 删除 Redis 记录，在线服务端在该账号下次入场重新同步后生效（最多约 5 秒）；也可以手动执行 `redis-cli DEL mmo:anticheat:<账号编号>`，效果相同。确认不是脚本后再操作；永久禁用账号仍使用 `scripts/accounts.ts disable`。

- 多开统计依赖反向代理传入的 `X-Forwarded-For`；回环地址不参与计数，避免本地多标签页测试误触发。校园网或家庭共享出口 IP 达到 5 个在线角色时也只会加 15 分，单独不会触发验证。

## 本地预览走一遍验证

没有数据库和 Redis 时，可以用 `packages/server/scripts/preview.ts` 的内存预览世界手动走通验证弹窗。默认不开启反脚本，只有设置 `PREVIEW_ANTI_CHEAT=1` 才启用；预览里的账号编号按连接临时分配，不落盘。

```bash
pnpm build
PREVIEW_ANTI_CHEAT=1 pnpm preview
```

1. 浏览器打开 `http://127.0.0.1:8791`，用任意账号密码进入游戏。
2. 请求 `GET /debug/verify` 给最近入场的连接强制发起一次验证，等同于行为分达到阈值：首次 4 个数字，同一会话通过过一次后变成 5 个。没有在线玩家返回 404，已有待答验证或没有开启 `PREVIEW_ANTI_CHEAT` 返回 409。强制发起不增加 `triggers` 计数。
3. 按提示顺序点完：验证通过后弹窗关闭并继续游戏；点错顺序会在提交时以 4008 断开，回到进入界面并显示「安全验证未通过，连接已断开，请稍后再试。」。验证期间关闭页面也会按验证途中离场记一次失败。
4. `GET /debug/antiCheat` 查看当前会话数、发起／通过／失败次数、各信号触发次数、锁定数和统计 IP 数。

用 Playwright 等自动化浏览器测试时 `navigator.webdriver` 默认为 `true`：想模拟真实浏览器玩家，需要在页面加载前用初始化脚本把 `navigator.webdriver` 改为 `false`；不修改则正好可以验证自动化连接「首次答对放行一次、再次答对按自动答题锁定」的分支。手机尺寸可以用 390×844 竖屏、`isMobile` 和 `hasTouch` 检查弹窗与选项是否都在视口内。

## 测试

- `packages/server/test/antiCheat.test.ts`：握手识别、脚本触发与超时处置、答错和连续失败锁定档位、真实浏览器与正常活跃不误报、机械节奏与重复路线、多开权重、自动化浏览器标记、可信输入缺失与旧客户端兼容、通过后加大难度、自动答题的连接再次答对被锁定、重连补发、验证途中离场、持久记录恢复与管理员解封同步、关闭开关。
- `packages/server/test/antiCheatTransport.test.ts`：真实 WebSocket 握手的浏览器特征与 `X-Forwarded-For` 读取；`packages/server/test/gateway.test.ts` 核对独立网关透传握手特征。
- `packages/shared/test/protocol.test.ts`：`verifyReply`、`verify` 与 `ping` 可选字段的编解码校验。
- `packages/client/test/humanVerify.test.ts` 与 `packages/client/test/humanInput.test.ts`：验证弹窗点选顺序、倒计时提示、禁止 Esc；可信输入只认真实浏览器事件。