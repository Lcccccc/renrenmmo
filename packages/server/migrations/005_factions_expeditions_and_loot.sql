ALTER TABLE characters
  ADD COLUMN appearance jsonb CHECK (appearance IS NULL OR jsonb_typeof(appearance) = 'object'),
  ADD COLUMN expedition jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(expedition) = 'object');

-- 地上的 PvP 战利品要和角色物品一起存档，重启后仍按原来的时间开放和消失。
CREATE TABLE pvp_drops (
  id             text PRIMARY KEY,
  owner_id       integer NOT NULL,
  item           text NOT NULL,
  count          integer NOT NULL CHECK (count >= 0),
  x              real NOT NULL,
  z              real NOT NULL,
  settled_at     timestamptz NOT NULL
);
CREATE INDEX pvp_drops_settled_at ON pvp_drops (settled_at);

-- 查询结果丢失时，同一个事务标识可以安全地重试。
CREATE TABLE pvp_loot_transfers (
  id             uuid PRIMARY KEY,
  character_id   integer NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
  settled_at     timestamptz NOT NULL DEFAULT clock_timestamp()
);
