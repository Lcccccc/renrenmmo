import { describe, expect, it, vi } from 'vitest';
import { Client } from 'pg';
import { CharacterStore } from '../src/characters';
import { CHAT_NEARBY_RADIUS, CHAT_VERSION, CHAT_WINDOW_LIMIT, CHAT_WINDOW_MS, defaultAppearance, emptyMap, TICK_MS } from '@mmo/shared';
import type { ChatDestination, Faction, ServerMsg } from '@mmo/shared';
import { World } from '../src/world';

function room() {
  const world = new World(emptyMap(256), () => 0.5);
  const registered = new Map<string, number>();
  const findCharacter = async (name: string) => registered.get(name);
  let account = 0, seq = 0;
  function join(name: string, x: number, faction: Faction = 'stonewatch', chat = true, accountId = ++account, hp?: number) {
    registered.set(name, accountId);
    const messages: ServerMsg[] = [];
    const conn = { chatVersion: chat ? CHAT_VERSION : undefined, send: (m: ServerMsg) => messages.push(m) } as const;
    const id = world.join(name, conn, 0, { x, z: 70 }, hp, undefined, undefined,
      { faction, characterId: accountId, appearance: defaultAppearance('male') });
    return {
      id, accountId, messages, conn,
      chats: () => messages.splice(0).filter(m => m.t === 'chatMessage' || m.t === 'chatError'),
      say: (dest: ChatDestination, time = 0, lookup = findCharacter) =>
        world.chat.send(id, accountId, { ...dest, t: 'chatSend', requestId: ++seq, text: '集合' }, time, lookup),
    };
  }
  return { world, join };
}

describe('聊天投递', () => {
  it('系统公告只投递给两个阵营的在线连接，与世界发言共用有序编号', async () => {
    const { world, join } = room();
    const west = join('石溪旅人', 32), east = join('晨潮旅人', 220, 'tidebound');
    const offline = join('离线旅人', 32);
    world.disconnect(offline.id);
    for (const player of [west, east, offline]) player.messages.splice(0);
    expect(world.announceSystem('游戏即将升级。')).toBe(2);
    const notice = { t: 'systemNotice', channel: 'system', id: expect.any(Number), time: expect.any(Number), text: '游戏即将升级。' };
    expect(west.messages).toEqual([notice]);
    expect(east.messages).toEqual([notice]);
    expect(offline.messages).toEqual([]);
    const noticeId = (west.messages[0] as { id: number }).id;
    await west.say({ channel: 'world' });
    expect(west.chats()[0]).toMatchObject({ id: noticeId + 1, channel: 'world' });
  });

  it('在跨格的 32 米边界内只发同阵营，移动后用当前位置。世界频道广播至两个阵营', async () => {
    const { world, join } = room();
    const a = join('队长', 63.5), b = join('边界同伴', 63.5 + CHAT_NEARBY_RADIUS);
    const c = join('敌人', 64, 'tidebound'), d = join('远处同伴', 97);
    await a.say({ channel: 'nearby' });
    const own = a.chats();
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ t: 'chatMessage', channel: 'nearby', from: '队长', faction: 'stonewatch', requestId: 1 });
    const first = b.chats();
    expect(first).toHaveLength(1);
    expect(first[0]).not.toHaveProperty('requestId');
    expect(c.chats()).toEqual([]); expect(d.chats()).toEqual([]);
    world.moveTo(b.id, 99.5, 70);
    for (let n = 1; n <= 25; n++) world.tick(n * TICK_MS);
    await a.say({ channel: 'nearby' }, 1400);
    expect(a.chats()).toHaveLength(1); expect(b.chats()).toEqual([]);
    await a.say({ channel: 'world' }, 1500);
    for (const p of [a, b, c, d]) expect(p.chats()).toHaveLength(1);
  });

  it('跨距离私聊，回显一次，统一拒绝离线、不存在与旧版', async () => {
    const { world, join } = room();
    const a = join('勇士', 32), b = join('Friend远', 201), enemy = join('敌方', 32, 'tidebound');
    const old = join('旧客户端', 32, 'stonewatch', false);
    expect(old.messages[0]).not.toHaveProperty('chatVersion');
    expect(a.messages[0]).toMatchObject({ chatVersion: CHAT_VERSION });
    await a.say({ channel: 'whisper', to: 'Friend远' });
    expect(a.chats()[0]).toMatchObject({ to: 'Friend远', requestId: 1 });
    expect(b.chats()[0]).toMatchObject({ to: 'Friend远', from: '勇士' });
    expect(enemy.chats()).toEqual([]); expect(old.chats()).toEqual([]);
    world.disconnect(b.id);
    for (const name of ['Friend远', '不存在', '旧客户端']) {
      await a.say({ channel: 'whisper', to: name });
      expect(a.chats()).toEqual([{ t: 'chatError', reason: 'unavailable', requestId: expect.any(Number) }]);
    }
    await b.say({ channel: 'world' }); await old.say({ channel: 'world' });
    await a.say({ channel: 'world' }, CHAT_WINDOW_MS);
    expect(a.chats()).toHaveLength(1); expect(enemy.chats()).toHaveLength(1); expect(b.chats()).toEqual([]); expect(old.chats()).toEqual([]);
    world.reconnect(b.id, b.conn, CHAT_WINDOW_MS);
    await b.say({ channel: 'whisper', to: 'Friend远' }, CHAT_WINDOW_MS);
    expect(b.chats()).toHaveLength(1);
  });

  it('两个阵营可以跨距离双向私聊，只有双方收到，附近频道仍不跨阵营', async () => {
    const { join } = room();
    const a = join('石溪信使', 32), b = join('晨潮信使', 220, 'tidebound');
    const ally = join('石溪旁观', 33), enemy = join('晨潮旁观', 34, 'tidebound');
    for (const [sender, target, to, faction] of [
      [a, b, '晨潮信使', 'stonewatch'], [b, a, '石溪信使', 'tidebound'],
    ] as const) {
      await sender.say({ channel: 'whisper', to });
      const own = sender.chats(), received = target.chats();
      expect(own).toHaveLength(1); expect(received).toHaveLength(1);
      expect(own[0]).toMatchObject({ t: 'chatMessage', channel: 'whisper', to, faction, requestId: expect.any(Number) });
      expect(received[0]).toMatchObject({ t: 'chatMessage', channel: 'whisper', to, faction });
      expect(received[0]).not.toHaveProperty('requestId');
      expect(ally.chats()).toEqual([]); expect(enemy.chats()).toEqual([]);
    }
    await a.say({ channel: 'nearby' });
    expect(ally.chats()).toHaveLength(1);
    expect(enemy.chats()).toEqual([]); expect(b.chats()).toEqual([]);
  });

  it('同盟消息覆盖本阵营全图在线玩家，不投递给敌方、断线或旧版连接', async () => {
    const { world, join } = room();
    const sender = join('石溪队长', 32), far = join('远处同盟', 220);
    const enemy = join('晨潮玩家', 33, 'tidebound');
    const offline = join('离线同盟', 34), old = join('旧连接', 35, 'stonewatch', false);
    world.disconnect(offline.id);
    for (const p of [sender, far, enemy, offline, old]) p.messages.splice(0);
    await sender.say({ channel: 'alliance' });
    expect(sender.chats()[0]).toMatchObject({ channel: 'alliance', from: '石溪队长', requestId: 1 });
    expect(far.chats()[0]).toMatchObject({ channel: 'alliance', from: '石溪队长' });
    expect(enemy.chats()).toEqual([]);
    expect(offline.chats()).toEqual([]);
    expect(old.chats()).toEqual([]);
  });

  it('队伍消息只发给当前在线成员，离队立即失去权限且不占用未组队者的配额', async () => {
    const { world, join } = room();
    const a = join('队长', 32), b = join('队友', 200), outsider = join('同盟路人', 33);
    const enemy = join('敌人', 33, 'tidebound');
    await a.say({ channel: 'party' });
    expect(a.chats()[0]).toMatchObject({ reason: 'notInParty', requestId: 1 });
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invitation = b.messages.find(m => m.t === 'partyInvite');
    if (invitation?.t !== 'partyInvite') throw new Error('缺少组队邀请');
    world.party(b.id, { t: 'partyReply', inviteId: invitation.invitation.inviteId, accept: true }, 0);
    for (const p of [a, b, outsider, enemy]) p.messages.splice(0);
    await a.say({ channel: 'party' }, 10);
    expect(a.chats()[0]).toMatchObject({ channel: 'party', from: '队长', requestId: 2 });
    const received = b.chats()[0];
    expect(received).toMatchObject({ channel: 'party', from: '队长' });
    expect(received).not.toHaveProperty('requestId');
    expect(outsider.chats()).toEqual([]); expect(enemy.chats()).toEqual([]);
    world.disconnect(b.id);
    b.messages.splice(0);
    await a.say({ channel: 'party' }, 1000);
    expect(b.chats()).toEqual([]);
    world.reconnect(b.id, b.conn, 2000);
    b.messages.splice(0);
    await a.say({ channel: 'party' }, 2001);
    expect(b.chats()).toHaveLength(1);
    world.party(b.id, { t: 'partyLeave' }, 3000);
    b.messages.splice(0);
    await a.say({ channel: 'party' }, 3001);
    expect(b.chats()).toEqual([]);
    await b.say({ channel: 'party' }, 3002);
    expect(b.chats()[0]).toMatchObject({ reason: 'notInParty' });
    expect(world.chat.stats).toMatchObject({ party: 4, notInParty: 2 });
  });

  it('倒地时仍能与队友交流，断线留场后立即停止投递', async () => {
    const { world, join } = room();
    const fallen = join('斥候', 70, 'stonewatch', true, 70, 1);
    const ally = join('同伴', 70), enemy = join('对手', 71, 'tidebound');
    world.setTarget(enemy.id, fallen.id);
    world.tick(TICK_MS);
    expect(world.getPlayer(fallen.id)?.dead).toBe(true);
    await fallen.say({ channel: 'nearby' }, 100);
    expect(ally.chats()[0]).toMatchObject({ from: '斥候' });
    await ally.say({ channel: 'whisper', to: '斥候' }, 200);
    expect(fallen.chats().at(-1)).toMatchObject({ from: '同伴' });
    await enemy.say({ channel: 'whisper', to: '斥候' }, 250);
    expect(fallen.chats()).toEqual([expect.objectContaining({ t: 'chatMessage', channel: 'whisper', from: '对手' })]);
    world.disconnect(fallen.id);
    expect(world.canLeave(fallen.id, 300)).toBe(false);
    await ally.say({ channel: 'whisper', to: '斥候' }, 300);
    expect(ally.chats().at(-1)).toMatchObject({ reason: 'unavailable' });
    expect(fallen.chats()).toEqual([]);
    await enemy.say({ channel: 'whisper', to: '斥候' }, 350);
    expect(enemy.chats().at(-1)).toMatchObject({ reason: 'unavailable' });
    expect(fallen.chats()).toEqual([]);
  });

  it('各玩家频道共用滚动配额，世界单独冷却，账号重新进场也不能重置', async () => {
    const { world, join } = room();
    const a = join('旅行者', 32);
    await a.say({ channel: 'world' }, 100);
    await a.say({ channel: 'world' }, 101);
    expect(a.chats().at(-1)).toMatchObject({ reason: 'rateLimited', retryMs: CHAT_WINDOW_MS - 1 });
    for (let i = 1; i < CHAT_WINDOW_LIMIT; i++) await a.say({ channel: 'nearby' }, 100 + i);
    expect(a.chats()).toHaveLength(CHAT_WINDOW_LIMIT - 1);
    world.leave(a.id);
    const again = join('旅行者', 160, 'stonewatch', true, a.accountId);
    await again.say({ channel: 'whisper', to: '旅行者' }, 105);
    expect(again.chats()[0]).toMatchObject({ reason: 'rateLimited', retryMs: CHAT_WINDOW_MS - 5 });
    await again.say({ channel: 'world' }, CHAT_WINDOW_MS + 100);
    expect(again.chats()[0]).toMatchObject({ channel: 'world' });
    await again.say({ channel: 'nearby' }, CHAT_WINDOW_MS + 100);
    expect(again.chats()[0]).toMatchObject({ reason: 'rateLimited', retryMs: 1 });
    expect(world.chat.stats).toEqual({ world: 2, nearby: CHAT_WINDOW_LIMIT - 1, party: 0, alliance: 0,
      whisper: 0, unavailable: 0, notInParty: 0, rateLimited: 3 });
  });

  it('同盟和队伍频道与附近、私聊、世界共用五条总配额', async () => {
    const { world, join } = room();
    const a = join('队长', 32), b = join('同伴', 160);
    world.party(a.id, { t: 'partyInvite', targetId: b.id }, 0);
    const invitation = b.messages.find(m => m.t === 'partyInvite');
    if (invitation?.t !== 'partyInvite') throw new Error('缺少组队邀请');
    world.party(b.id, { t: 'partyReply', inviteId: invitation.invitation.inviteId, accept: true }, 0);
    a.messages.splice(0);
    for (const channel of ['world', 'alliance', 'party', 'nearby'] as const) await a.say({ channel }, 100);
    await a.say({ channel: 'whisper', to: '同伴' }, 100);
    expect(a.chats()).toHaveLength(CHAT_WINDOW_LIMIT);
    await a.say({ channel: 'alliance' }, 101);
    expect(a.chats()[0]).toMatchObject({ reason: 'rateLimited', retryMs: CHAT_WINDOW_MS - 1 });
    expect(world.chat.stats).toMatchObject({ world: 1, alliance: 1, party: 1, nearby: 1, whisper: 1, rateLimited: 1 });
  });

  it('查名期间被顶号时，旧请求不会交给新连接或收件人', async () => {
    const { world, join } = room();
    const sender = join('旅人', 32), target = join('同伴', 170);
    let finish!: (id: number) => void;
    const sending = sender.say({ channel: 'whisper', to: '同伴' }, 0, () => new Promise(resolve => { finish = resolve; }));
    const next: ServerMsg[] = [];
    world.reconnect(sender.id, { chatVersion: CHAT_VERSION, send: m => next.push(m) }, 10);
    finish(target.accountId);
    await sending;
    expect(sender.chats()).toEqual([]);
    expect(next.filter(m => m.t === 'chatMessage' || m.t === 'chatError')).toEqual([]);
    expect(target.chats()).toEqual([]);
  });

  it('两个名字在 JavaScript 中转小写相同时，仍只按查到的角色 ID 投递', async () => {
    const { world, join } = room();
    const sender = join('信使', 32), first = join('ΟΣ', 70), second = join('ος', 150);
    await sender.say({ channel: 'whisper', to: 'ΟΣ' });
    expect(first.chats()[0]).toMatchObject({ to: 'ΟΣ' });
    expect(second.chats()).toEqual([]);
    world.leave(first.id);
    await sender.say({ channel: 'whisper', to: 'ΟΣ' });
    expect(sender.chats().at(-1)).toMatchObject({ t: 'chatError', reason: 'unavailable' });
    expect(second.chats()).toEqual([]);
    await sender.say({ channel: 'whisper', to: 'ος' });
    expect(second.chats()[0]).toMatchObject({ to: 'ος' });
  });

  it('查完名字后再次检查目标是否在线，失败请求也先占用账号配额', async () => {
    const { world, join } = room();
    const sender = join('旅人', 32), target = join('同伴', 170);
    const lookup = vi.fn(async () => target.accountId);
    const sending = sender.say({ channel: 'whisper', to: '同伴' }, 0, lookup);
    world.disconnect(target.id);
    await sending;
    expect(sender.chats()[0]).toMatchObject({ t: 'chatError', reason: 'unavailable' });
    expect(target.chats()).toEqual([]);
    for (let i = 0; i < CHAT_WINDOW_LIMIT; i++) await sender.say({ channel: 'whisper', to: '同伴' }, 1, lookup);
    expect(lookup).toHaveBeenCalledTimes(CHAT_WINDOW_LIMIT);
    expect(sender.chats().at(-1)).toMatchObject({ reason: 'rateLimited' });
  });

  it('查名超时给出一次失败回执，迟到的结果不会再投递', async () => {
    vi.useFakeTimers();
    try {
      const { join } = room();
      const sender = join('旅人', 32), target = join('同伴', 170);
      let finish!: (id: number) => void;
      const sending = sender.say({ channel: 'whisper', to: '同伴' }, 0, () => new Promise(resolve => { finish = resolve; }));
      await vi.runAllTimersAsync();
      await sending;
      expect(sender.chats()).toEqual([{ t: 'chatError', reason: 'unavailable', requestId: 1 }]);
      finish(target.accountId);
      await Promise.resolve();
      expect(sender.chats()).toEqual([]);
      expect(target.chats()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.runIf(process.env.MMO_TEST_DATABASE_URL)('私聊按 PostgreSQL 登录规则解析角色，包括全角输入和希腊字母词尾', async () => {
    const db = new Client({ connectionString: process.env.MMO_TEST_DATABASE_URL });
    await db.connect();
    try {
      await db.query('CREATE TEMP TABLE accounts (id integer PRIMARY KEY, username text NOT NULL)');
      await db.query('CREATE UNIQUE INDEX ON accounts (lower(username))');
      await db.query('CREATE TEMP TABLE characters (id integer PRIMARY KEY, account_id integer NOT NULL UNIQUE)');
      const variants = ['ΟΣ', 'ος', 'οσ', 'Friends远'];
      for (const [i, name] of variants.entries()) {
        await db.query('INSERT INTO accounts VALUES ($1, $2) ON CONFLICT DO NOTHING', [i + 1, name]);
      }
      await db.query('INSERT INTO characters SELECT id + 100, id FROM accounts');
      const store = new CharacterStore(db);
      const lookup = (name: string) => store.findChatCharacterId(name);
      const { world, join } = room();
      const sender = join('发件人', 32);
      const peers = (await db.query<{ id: number; username: string }>(
        'SELECT c.id, a.username FROM accounts a JOIN characters c ON c.account_id = a.id',
      )).rows.map(row => ({ ...row, player: join(row.username, 150, 'stonewatch', true, row.id) }));
      let now = 0;
      for (const name of [...variants, '　Ｆｒｉｅｎｄｓ远　']) {
        // 预期身份取自同一环境的账号规则，兼容采用不同排序规则的 PostgreSQL。
        const login = await db.query('SELECT id FROM accounts WHERE lower(username) = lower($1)', [name.normalize('NFKC').trim()]);
        const id = login.rows[0].id + 100;
        expect(await lookup(name)).toBe(id);
        await sender.say({ channel: 'whisper', to: name }, now += CHAT_WINDOW_MS, lookup);
        expect(sender.chats()[0]).toMatchObject({ t: 'chatMessage', to: peers.find(p => p.id === id)!.username });
        for (const peer of peers) expect(peer.player.chats()).toHaveLength(peer.id === id ? 1 : 0);
      }
      const first = peers.find(peer => peer.username === variants[0])!;
      world.leave(first.player.id);
      await sender.say({ channel: 'whisper', to: first.username }, now + CHAT_WINDOW_MS, lookup);
      expect(sender.chats()[0]).toMatchObject({ reason: 'unavailable' });
      for (const peer of peers) expect(peer.player.chats()).toEqual([]);
    } finally {
      await db.end();
    }
  });
});
