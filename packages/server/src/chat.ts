import { CHAT_NEARBY_RADIUS, CHAT_VERSION, CHAT_WINDOW_LIMIT, CHAT_WINDOW_MS } from '@mmo/shared';
import type { ChatDelivery, ChatMessage, ChatSend, Faction, SystemNotice } from '@mmo/shared';
import type { AoiGrid } from './aoi';
import type { Player } from './entity';
import { errorText } from './errors';

const LOOKUP_TIMEOUT_MS = 5_000;
type FindCharacter = (name: string) => Promise<number | undefined>;

async function resolveRecipient(name: string, findCharacter: FindCharacter): Promise<number | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // 查不到或超时均只回复本次请求；查询迟到时不可再投递。
    return await Promise.race([findCharacter(name), new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), LOOKUP_TIMEOUT_MS);
    })]);
  } catch (err) {
    console.error(`[chat] 查询私聊收件人失败：${errorText(err)}`);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function reachable(player?: Player): player is Player & { faction: Faction } {
  return !!player?.faction && player.disconnectedUntil === null && player.conn.chatVersion === CHAT_VERSION && player.conn.canSend?.() !== false;
}

/** 与世界共用角色和空间索引。只保留投递所需的在线索引、冷却和计数。 */
export class WorldChat {
  readonly stats = { nearby: 0, world: 0, party: 0, alliance: 0, whisper: 0, unavailable: 0, notInParty: 0, rateLimited: 0 };
  private readonly characters = new Map<number, Player>();
  private readonly windows = new Map<number, { times: number[]; worldAt: number }>();
  private nextId = 1;

  constructor(
    private readonly players: ReadonlyMap<number, Player>,
    private readonly aoi: AoiGrid,
    private readonly partyMembers: (characterId: number) => { id: number; members: readonly Player[] } | null,
  ) {}

  /** 系统公告与玩家发言共用编号，客户端按到达顺序去重并分别保留频道历史。 */
  systemNotice(text: string): SystemNotice {
    return { t: 'systemNotice', channel: 'system', id: this.nextId++, time: Date.now(), text };
  }

  add(player: Player): void {
    this.characters.set(player.characterId, player);
  }

  remove(player: Player): void {
    this.characters.delete(player.characterId);
  }

  async send(id: number, accountId: number, request: ChatSend, now: number, findCharacter: FindCharacter): Promise<void> {
    const sender = this.players.get(id);
    if (!reachable(sender)) return;
    const { channel, requestId, text } = request;
    const party = channel === 'party' ? this.partyMembers(sender.characterId) : null;
    if (channel === 'party' && !party?.members.some(member => member === sender)) {
      this.stats.notInParty++;
      sender.conn.send({ t: 'chatError', reason: 'notInParty', requestId });
      return;
    }
    const retryMs = this.reserve(accountId, channel === 'world', now);
    if (retryMs > 0) {
      this.stats.rateLimited++;
      sender.conn.send({ t: 'chatError', reason: 'rateLimited', requestId, retryMs });
      return;
    }

    let target: Player | undefined;
    let destination: ChatDelivery;
    if (request.channel === 'whisper') {
      const connection = sender.conn;
      const characterId = await resolveRecipient(request.to, findCharacter);
      // 查名期间可能离场或被顶号。旧请求只属于发起它的连接。
      if (this.players.get(id) !== sender || sender.conn !== connection || !reachable(sender)) return;
      if (characterId !== undefined) target = this.characters.get(characterId);
      if (!reachable(target)) {
        this.stats.unavailable++;
        sender.conn.send({ t: 'chatError', reason: 'unavailable', requestId });
        return;
      }
      destination = { channel: 'whisper', to: target.name };
    } else if (request.channel === 'party' && party) destination = { channel: 'party', partyId: party.id };
    else if (request.channel !== 'party') destination = { channel: request.channel };
    else return;

    const message: ChatMessage = {
      ...destination, t: 'chatMessage', id: this.nextId++, time: Date.now(), from: sender.name, faction: sender.faction, text,
    };
    this.stats[channel]++;
    sender.conn.send({ ...message, requestId });
    if (target) {
      if (target !== sender) target.conn.send(message);
    } else if (channel === 'party') {
      for (const member of party!.members) {
        if (member !== sender && reachable(member)) member.conn.send(message);
      }
    } else if (channel === 'world') {
      for (const other of this.players.values()) {
        if (other !== sender && reachable(other)) other.conn.send(message);
      }
    } else if (channel === 'alliance') {
      for (const other of this.players.values()) {
        if (other !== sender && reachable(other) && other.faction === sender.faction) other.conn.send(message);
      }
    } else {
      const cell = this.aoi.cellOf(id);
      if (cell === undefined) return;
      for (const near of this.aoi.neighbors(cell)) {
        for (const otherId of this.aoi.idsIn(near)) {
          const other = this.players.get(otherId);
          if (!reachable(other) || other === sender || other.faction !== sender.faction) continue;
          const dx = other.x - sender.x, dz = other.z - sender.z;
          if (dx * dx + dz * dz <= CHAT_NEARBY_RADIUS ** 2) other.conn.send(message);
        }
      }
    }
  }

  private reserve(accountId: number, world: boolean, now: number): number {
    const cutoff = now - CHAT_WINDOW_MS;
    // 按最近一次占用配额的时间排列，过期账号在队首，换连接也保留窗口。
    for (const [key, entry] of this.windows) {
      if (entry.times[entry.times.length - 1] > cutoff) break;
      this.windows.delete(key);
    }
    const entry = this.windows.get(accountId) ?? { times: [], worldAt: -Infinity };
    while (entry.times.length && entry.times[0] <= cutoff) entry.times.shift();
    const until = Math.max(entry.times.length >= CHAT_WINDOW_LIMIT ? entry.times[0] : -Infinity, world ? entry.worldAt : -Infinity);
    if (until > cutoff) return Math.ceil(until - cutoff);
    entry.times.push(now);
    if (world) entry.worldAt = now;
    this.windows.delete(accountId);
    this.windows.set(accountId, entry);
    return 0;
  }
}
